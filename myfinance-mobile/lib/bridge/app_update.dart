import 'dart:io';

import 'package:dio/dio.dart';
import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import '../core/auth/session_store.dart';
import '../core/net/api_exception.dart';
import '../core/net/dio_client.dart';

/// Updates of this app, from the user's own server (2.29.0+), not a store.
///
/// The website uploads a new APK; `/api/phone-app/latest` says which version
/// it is and its SHA-256. A newer one is downloaded with the phone's key
/// (a read, which the key may do) and handed to Android's installer, which
/// checks the signature: an APK signed with another key than this app's will
/// not install over it. The SHA-256 is checked natively before that.
class AppUpdate {
  const AppUpdate();

  static const _channel = MethodChannel('com.methou.myfinance/update');

  /// This app's versionCode, from Android.
  Future<int> installedVersionCode() async =>
      (await _channel.invokeMethod<int>('versionCode')) ?? 0;

  /// The newer version the server offers, or null. Never throws.
  Future<AvailableUpdate?> check() async {
    try {
      final store = SessionStore();
      final baseUrl = await store.readBaseUrl();
      if (baseUrl == null || baseUrl.isEmpty) return null;
      final dio = buildDio(baseUrl: baseUrl, store: store);
      try {
        final r = await dio.get<Map<String, dynamic>>('/api/phone-app/latest');
        final data = r.data ?? const {};
        if (data['available'] != true) return null;
        final update = AvailableUpdate(
          versionName: data['version_name'] as String,
          versionCode: (data['version_code'] as num).toInt(),
          size: (data['size'] as num?)?.toInt() ?? 0,
          sha256: data['sha256'] as String,
        );
        return update.versionCode > await installedVersionCode() ? update : null;
      } finally {
        dio.close();
      }
    } catch (_) {
      // An older server has no updates to offer; offline, try another time.
      return null;
    }
  }

  /// Downloads [update] and opens Android's installer.
  ///
  /// Returns 'installing', or 'permission' when Android first asks to allow
  /// installs from MyFinance (then call again). Throws [ApiException] with a
  /// readable message when something fails.
  Future<String> downloadAndInstall(
    AvailableUpdate update, {
    void Function(double progress)? onProgress,
  }) async {
    final store = SessionStore();
    final baseUrl = await store.readBaseUrl();
    if (baseUrl == null) {
      throw const ApiException(ApiFailure.unknown, 'No server is configured');
    }
    final dir = Directory('${(await getTemporaryDirectory()).path}/updates');
    await dir.create(recursive: true);
    final file = File('${dir.path}/myfinance-${update.versionCode}.apk');

    if (!await file.exists() || await file.length() != update.size) {
      final dio = buildDio(baseUrl: baseUrl, store: store);
      try {
        final r = await dio.download(
          '/api/phone-app/download',
          file.path,
          options: Options(receiveTimeout: const Duration(minutes: 10)),
          onReceiveProgress: (got, total) {
            if (total > 0 && onProgress != null) onProgress(got / total);
          },
        );
        if ((r.statusCode ?? 500) >= 400) {
          if (await file.exists()) await file.delete();
          throw const ApiException(ApiFailure.unknown, 'The server could not send the update');
        }
      } on DioException catch (e) {
        if (await file.exists()) await file.delete();
        final inner = e.error;
        if (inner is ApiException) throw inner;
        throw ApiException(ApiFailure.unknown, e.message ?? 'The download failed');
      } finally {
        dio.close();
      }
    }

    try {
      return (await _channel.invokeMethod<String>(
            'install',
            {'path': file.path, 'sha256': update.sha256},
          )) ??
          'installing';
    } on PlatformException catch (e) {
      throw ApiException(ApiFailure.unknown, e.message ?? 'The update could not be installed');
    }
  }
}

class AvailableUpdate {
  const AvailableUpdate({
    required this.versionName,
    required this.versionCode,
    required this.size,
    required this.sha256,
  });

  final String versionName;
  final int versionCode;
  final int size;
  final String sha256;
}
