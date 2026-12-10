import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:myfinance/features/settings/settings_screen.dart';
import 'package:myfinance/ui/theme.dart';

/// 1.5.1: Settings is a page that scrolls (opened from the round button since 2.0.0). As a bottom sheet it grew taller
/// than the screen and "Check for updates" at its foot could not be reached.
void main() {
  setUp(() {
    FlutterSecureStorage.setMockInitialValues({});
    // The phone's plugins are not here: every channel answers "nothing".
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(const MethodChannel('home_widget'), (_) async => null);
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
        .setMockMethodCallHandler(const MethodChannel('com.methou.myfinance/update'), (_) async => 7);
  });

  testWidgets('every row can be reached on a small phone', (tester) async {
    tester.view.physicalSize = const Size(720, 1280);   // 360 × 640 dp
    tester.view.devicePixelRatio = 2.0;
    addTearDown(tester.view.reset);

    await tester.pumpWidget(ProviderScope(
      child: MaterialApp(theme: buildLightTheme(), home: const SettingsScreen()),
    ));
    await tester.pumpAndSettle();

    expect(find.text('Settings'), findsOneWidget);
    expect(find.byType(Scrollable), findsWidgets);
    for (final label in ['Check for updates', 'Server', 'Sign out']) {
      await tester.scrollUntilVisible(find.text(label), 200, scrollable: find.byType(Scrollable).first);
      expect(find.text(label), findsOneWidget, reason: '"$label" must be reachable by scrolling');
    }
    expect(find.textContaining('Installed: build 7'), findsOneWidget);
  });
}
