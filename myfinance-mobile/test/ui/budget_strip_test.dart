import 'package:flutter_test/flutter_test.dart';
import 'package:myfinance/ui/pace_widgets.dart';

/// The budget bar (2.0.0): green up to today's even pace, amber for what was
/// spent beyond it, all red once over.
void main() {
  test('all green while spending is behind the month', () {
    final p = stripParts(0.40, 0.70);
    expect((p.green, p.amber, p.red), (0.40, 0.0, 0.0));
  });

  test('amber for the part spent beyond today', () {
    final p = stripParts(0.93, 0.71);
    expect(p.green, 0.71);
    expect(p.amber, closeTo(0.22, 1e-9));
    expect(p.red, 0);
  });

  test('all red once the budget is used up', () {
    final p = stripParts(1.22, 0.71);
    expect((p.green, p.amber, p.red), (0.0, 0.0, 1.0));
  });

  test('a past month (pace 1) is green until over', () {
    final p = stripParts(0.95, 1);
    expect((p.green, p.amber), (0.95, 0.0));
  });
}
