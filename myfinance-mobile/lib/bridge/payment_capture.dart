import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';
import 'package:path_provider/path_provider.dart';

import '../core/auth/session_store.dart';
import '../core/net/api_exception.dart';
import '../core/net/dio_client.dart';
import '../data/capture_api.dart';

/// Sends the payment-app notifications the Android listener recorded.
///
/// The listener (`capture/PaymentNotificationListener.kt`) writes one JSON
/// line per notification to `capture/queue.jsonl` and never touches the
/// network. This side holds the access key and sends the file. To never lose
/// a line an append is making, the queue is renamed to `sending.jsonl` before
/// it is read; a failed send leaves that file for the next try, which sends it
/// before taking a new queue.
///
/// Usable from the background isolate, except [hasAccess] and
/// [openAccessSettings], which need the app's activity.
class PaymentCapture {
  const PaymentCapture();

  static const _channel = MethodChannel('com.methou.myfinance/capture');
  static const _batch = 200;

  Future<Directory> _dir() async {
    final d = Directory('${(await getApplicationSupportDirectory()).path}/capture');
    if (!await d.exists()) await d.create(recursive: true);
    return d;
  }

  Future<File> _file(String name) async => File('${(await _dir()).path}/$name');

  // ------------------------------------------------------------ settings

  Future<bool> isEnabled() async => (await _file('enabled')).exists();

  Future<void> setEnabled(bool on) async {
    final f = await _file('enabled');
    if (on) {
      await f.writeAsString('1');
    } else if (await f.exists()) {
      await f.delete();
    }
  }

  /// Whether Android lets the listener read notifications.
  Future<bool> hasAccess() async =>
      (await _channel.invokeMethod<bool>('hasAccess')) ?? false;

  /// Opens Android's "Notification access" screen for MyFinance.
  Future<void> openAccessSettings() => _channel.invokeMethod('openAccessSettings');

  // -------------------------------------------------------------- status

  /// Notifications recorded and not sent yet.
  Future<int> pendingCount() async {
    var count = 0;
    for (final name in ['sending.jsonl', 'queue.jsonl']) {
      final f = await _file(name);
      if (await f.exists()) {
        count += (await f.readAsLines()).where((l) => l.trim().isNotEmpty).length;
      }
    }
    return count;
  }

  /// The last send: when, whether it worked, how many, or why not.
  Future<CaptureStatus?> lastStatus() async {
    final f = await _file('status.json');
    if (!await f.exists()) return null;
    try {
      return CaptureStatus.fromJson(
          jsonDecode(await f.readAsString()) as Map<String, dynamic>);
    } catch (_) {
      return null;
    }
  }

  Future<void> _writeStatus(CaptureStatus s) async =>
      (await _file('status.json')).writeAsString(jsonEncode(s.toJson()));

  // ---------------------------------------------------------------- send

  /// Sends what is waiting. Never throws: it runs unattended.
  Future<CaptureStatus?> flush() async {
    try {
      if (!await isEnabled() && await pendingCount() == 0) return null;
      final store = SessionStore();
      final baseUrl = await store.readBaseUrl();
      if (baseUrl == null || baseUrl.isEmpty) return null;

      final dio = buildDio(baseUrl: baseUrl, store: store);
      try {
        final api = CaptureApi(dio);
        await _refreshApps(api);

        var sent = 0;
        // At most two rounds: what failed last time, then the new queue.
        for (var round = 0; round < 2; round++) {
          final sending = await _file('sending.jsonl');
          if (!await sending.exists()) {
            final queue = await _file('queue.jsonl');
            if (!await queue.exists()) break;
            await queue.rename(sending.path);
          }
          final items = <Map<String, dynamic>>[];
          for (final line in await sending.readAsLines()) {
            if (line.trim().isEmpty) continue;
            try {
              items.add(jsonDecode(line) as Map<String, dynamic>);
            } catch (_) {
              // A torn line cannot be sent; skip it rather than block the rest.
            }
          }
          for (var i = 0; i < items.length; i += _batch) {
            await api.send(items.sublist(i, (i + _batch).clamp(0, items.length)));
          }
          sent += items.length;
          try {
            await sending.delete();
          } on FileSystemException {
            // Another send (app start, the listener's send-soon) got there
            // first; the server keeps each notification once.
          }
        }
        final status = CaptureStatus(at: DateTime.now(), ok: true, sent: sent);
        await _writeStatus(status);
        return status;
      } finally {
        dio.close();
      }
    } on ApiException catch (e) {
      final status = CaptureStatus(at: DateTime.now(), ok: false, error: e.message);
      await _writeStatus(status);
      return status;
    } catch (e) {
      final status = CaptureStatus(at: DateTime.now(), ok: false, error: '$e');
      await _writeStatus(status);
      return status;
    }
  }

  /// Keeps the listener's list of apps in step with the server's.
  Future<void> _refreshApps(CaptureApi api) async {
    try {
      final apps = await api.paymentApps();
      if (apps.isNotEmpty) await (await _file('apps.txt')).writeAsString(apps.join('\n'));
    } on ApiException {
      // An older server has no list: the listener keeps its built-in one.
    }
  }
}

class CaptureStatus {
  const CaptureStatus({required this.at, required this.ok, this.sent = 0, this.error});

  final DateTime at;
  final bool ok;
  final int sent;
  final String? error;

  factory CaptureStatus.fromJson(Map<String, dynamic> j) => CaptureStatus(
        at: DateTime.parse(j['at'] as String),
        ok: j['ok'] as bool,
        sent: (j['sent'] as num?)?.toInt() ?? 0,
        error: j['error'] as String?,
      );

  Map<String, dynamic> toJson() =>
      {'at': at.toIso8601String(), 'ok': ok, 'sent': sent, 'error': error};
}
