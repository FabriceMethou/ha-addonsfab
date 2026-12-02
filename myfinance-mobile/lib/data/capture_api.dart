import 'package:dio/dio.dart';

import '../core/net/api_exception.dart';

/// The one write this app makes: handing the server the payment-app
/// notifications the phone saw (server `api/capture.py`, 2.29.0+).
///
/// Kept apart from [FinanceApi] on purpose, so that class stays GET-only and
/// this exception stays visible. The server lets a phone access key post to
/// `/api/capture/notifications` and nowhere else; the user agreed to exactly
/// that, and nothing here may grow beyond it.
class CaptureApi {
  const CaptureApi(this._dio);

  final Dio _dio;

  /// The packages whose notifications are collected, from the server, so a
  /// new payment app needs no new phone app.
  Future<List<String>> paymentApps() => _call(() async {
        final r = await _dio.get<Map<String, dynamic>>('/api/capture/apps');
        final apps = (r.data?['apps'] as Map<String, dynamic>?) ?? const {};
        return apps.keys.toList();
      });

  /// Sends notifications as the listener recorded them. Returns how many the
  /// server stored (a resend is not stored twice).
  Future<int> send(List<Map<String, dynamic>> items) => _call(() async {
        final r = await _dio.post<Map<String, dynamic>>(
          '/api/capture/notifications',
          data: {'items': items},
        );
        return (r.data?['stored'] as num?)?.toInt() ?? 0;
      });

  Future<T> _call<T>(Future<T> Function() body) async {
    try {
      return await body();
    } on DioException catch (e) {
      final inner = e.error;
      if (inner is ApiException) throw inner;
      throw ApiException(
        ApiFailure.unknown,
        e.message ?? defaultMessage(ApiFailure.unknown),
      );
    }
  }
}
