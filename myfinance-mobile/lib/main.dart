import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:home_widget/home_widget.dart';

import 'app.dart';
import 'bridge/background_task.dart';
import 'bridge/payment_capture.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // The bundled Nunito ships with its licence (SIL OFL), as that licence asks.
  LicenseRegistry.addLicense(() async* {
    yield LicenseEntryWithLineBreaks(['Nunito'], await rootBundle.loadString('assets/fonts/OFL.txt'));
  });

  // Wired up before the first frame so a launch from the widget's ↻ button is
  // handled rather than dropped. Both calls are cheap and idempotent.
  await HomeWidget.registerInteractivityCallback(widgetInteractionCallback);
  await scheduleWidgetRefresh();
  // Collected payment notifications: keep the schedule in step with the
  // switch, and send what waited while the app was closed. Not awaited: the
  // first frame must not wait on the network.
  final capture = const PaymentCapture();
  scheduleCaptureSend(enabled: await capture.isEnabled());
  capture.flush();

  runApp(const ProviderScope(child: MyFinanceApp()));
}
