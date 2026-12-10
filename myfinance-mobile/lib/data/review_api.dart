import 'package:dio/dio.dart';

import '../core/net/api_exception.dart';
import '../domain/models/proposal.dart';

/// Reviewing the payments the phone reported (server 2.67.0+): the second
/// write this app makes, agreed with the user in Dec 2026.
///
/// Kept apart from [FinanceApi], like [CaptureApi], so that class stays
/// GET-only. The server lets a phone key accept a proposal exactly as it
/// suggests it, skip it, or mark it already entered, and nothing else: no
/// choice is ever sent from here. Changing a suggestion is done on the website.
class ReviewApi {
  const ReviewApi(this._dio);

  final Dio _dio;

  /// The payments waiting for review, newest first. Null on a server without
  /// the review (older than 2.44).
  Future<List<PaymentProposal>?> waiting() async {
    try {
      final r = await _dio.get<Map<String, dynamic>>(
        '/api/phone/proposals',
        queryParameters: {'status': 'new'},
      );
      final list = (r.data?['proposals'] as List?) ?? const [];
      return [for (final p in list) PaymentProposal.fromJson((p as Map).cast<String, dynamic>())];
    } on DioException catch (e) {
      final inner = e.error;
      if (inner is ApiException && inner.failure == ApiFailure.notFound) return null;
      throw _wrapped(e);
    }
  }

  /// Add it as the server suggests.
  Future<String> accept(int id) => _post(id, 'accept');

  /// Not a line to add.
  Future<String> skip(int id) => _post(id, 'skip');

  /// The line exists already.
  Future<String> already(int id) => _post(id, 'already');

  Future<String> _post(int id, String action) async {
    try {
      final r = await _dio.post<Map<String, dynamic>>('/api/phone/proposals/$id/$action');
      return r.data?['message'] as String? ?? 'Done';
    } on DioException catch (e) {
      throw _wrapped(e);
    }
  }

  ApiException _wrapped(DioException e) {
    final inner = e.error;
    if (inner is ApiException) return inner;
    return ApiException(ApiFailure.unknown, e.message ?? defaultMessage(ApiFailure.unknown));
  }
}
