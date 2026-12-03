/// The home-screen widget's look (1.4.0): liquid glass (the default) or solid.
///
/// Stored next to the widget's snapshot, under its own key, so changing the
/// look never touches the versioned payload: a widget already on the home
/// screen keeps drawing while the app updates. Read by `BudgetWidget.kt`.
library;

import 'package:home_widget/home_widget.dart';

import 'widget_sync.dart';

enum WidgetStyle {
  /// See-through with a bright rim and a sheen, white text. Android cannot
  /// blur behind a widget, so the wallpaper shows sharp, not frosted.
  glass('glass'),

  /// The new look's solid card: readable on any wallpaper.
  solid('solid');

  const WidgetStyle(this.key);
  final String key;

  static const storageKey = 'widget_style';

  static WidgetStyle parse(String? raw) => raw == 'solid' ? solid : glass;

  static Future<WidgetStyle> read() async =>
      parse(await HomeWidget.getWidgetData<String>(storageKey));

  /// Saves the look and redraws the widget at once.
  Future<void> apply() async {
    await HomeWidget.saveWidgetData<String>(storageKey, key);
    await WidgetSync.redraw();
  }
}
