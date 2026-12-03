import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myfinance/core/auth/session_store.dart';
import 'package:myfinance/core/net/dio_client.dart';

/// 1.4.1: one 401 no longer throws a valid phone key away. The server is
/// asked (`/api/auth/me` with the key) and only a confirmed refusal signs out.

/// Answers each path with the status given; counts the calls.
class FakeServer implements HttpClientAdapter {
  FakeServer(this.statusFor);
  final int Function(String path) statusFor;
  final calls = <String>[];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<Uint8List>? body, Future<void>? cancel) async {
    calls.add(options.path);
    final status = statusFor(options.path);
    return ResponseBody.fromString(
      jsonEncode(status == 200 ? {'username': 'alice'} : {'detail': 'Could not validate credentials'}),
      status,
      headers: {Headers.contentTypeHeader: [Headers.jsonContentType]},
    );
  }

  @override
  void close({bool force = false}) {}
}

Future<(Dio, SessionStore, List<int>)> _setUp(FakeServer server) async {
  FlutterSecureStorage.setMockInitialValues({});
  final store = SessionStore();
  await store.writeDeviceKey('mfk_valid', null);
  final lost = <int>[];
  final dio = buildDio(baseUrl: 'https://finance.example', store: store, onSessionLost: () => lost.add(1));
  dio.httpClientAdapter = server;
  return (dio, store, lost);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('a one-off 401 keeps the key when the server still accepts it', () async {
    final server = FakeServer((path) => path == '/api/auth/me' ? 200 : 401);
    final (dio, store, lost) = await _setUp(server);

    await expectLater(dio.get<Object?>('/api/reports/net-worth'), throwsA(isA<DioException>()));

    expect(await store.readDeviceKey(), 'mfk_valid');
    expect(lost, isEmpty);
    expect(server.calls, ['/api/reports/net-worth', '/api/auth/me']);
  });

  test('a key the server refuses is dropped and the app signs out', () async {
    final server = FakeServer((_) => 401);
    final (dio, store, lost) = await _setUp(server);

    await expectLater(dio.get<Object?>('/api/reports/net-worth'), throwsA(isA<DioException>()));

    expect(await store.readDeviceKey(), isNull);
    expect(lost, [1]);
  });

  test('a burst of 401s asks the server once', () async {
    final server = FakeServer((path) => path == '/api/auth/me' ? 200 : 401);
    final (dio, _, _) = await _setUp(server);

    await Future.wait([
      for (final p in ['/a', '/b', '/c']) dio.get<Object?>(p).then<Object?>((r) => r, onError: (Object _) => null),
    ]);

    expect(server.calls.where((p) => p == '/api/auth/me').length, 1);
  });
}
