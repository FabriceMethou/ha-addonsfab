import 'package:flutter_test/flutter_test.dart';
import 'package:myfinance/bridge/widget_style.dart';

/// BudgetWidget.kt reads the same key and values: "solid", anything else glass.
void main() {
  test('liquid glass unless solid was chosen', () {
    expect(WidgetStyle.parse(null), WidgetStyle.glass);
    expect(WidgetStyle.parse('glass'), WidgetStyle.glass);
    expect(WidgetStyle.parse('solid'), WidgetStyle.solid);
    expect(WidgetStyle.parse('something else'), WidgetStyle.glass);
  });

  test('the stored values match what the widget reads', () {
    expect(WidgetStyle.storageKey, 'widget_style');
    expect(WidgetStyle.solid.key, 'solid');
  });
}
