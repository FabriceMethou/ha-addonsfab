import 'package:flutter_test/flutter_test.dart';
import 'package:myfinance/domain/models/home.dart';

/// The shapes the Home tab reads from server 2.32–2.35, as the server sends
/// them (see the backend's tests test_release_2_34_0 and 2_35_0).
void main() {
  group('UpcomingBills', () {
    final json = {
      'soon': [
        {'payee': 'Landlord', 'category': 'Housing', 'amount': 950, 'kind': 'monthly', 'due_date': '2026-12-01', 'late': true},
        {'payee': 'Allianz', 'category': 'Insurance', 'amount': 480.5, 'kind': 'yearly', 'due_date': '2026-12-15', 'late': 0},
      ],
      'later': [
        {'payee': 'Car tax', 'category': 'Transport', 'amount': 120, 'kind': 'yearly', 'due_date': '2027-04-02', 'late': false},
      ],
      'soon_total': 1430.5,
      'currency': 'EUR',
    };

    test('parses both lists and keeps the server total', () {
      final bills = UpcomingBills.fromJson(json);
      expect(bills.soon.map((b) => b.payee), ['Landlord', 'Allianz']);
      expect(bills.soon.first.late, isTrue);
      expect(bills.soon.last.late, isFalse, reason: 'SQLite-style 0 is false');
      expect(bills.soonTotal, 1430.5);
      expect(bills.later.single.kind, 'yearly');
    });

    test('survives the cache round trip', () {
      final again = UpcomingBills.fromJson(UpcomingBills.fromJson(json).toJson());
      expect(again.soon.first.dueDate, '2026-12-01');
      expect(again.soonTotal, 1430.5);
    });
  });

  group('YearlyReturn', () {
    test('a yearly rate, or none under a year', () {
      expect(YearlyReturn.fromJson({'since': '2023-03-01', 'yearly_return_pct': 6.2, 'period_return_pct': 21}).yearlyPct, 6.2);
      final young = YearlyReturn.fromJson({'since': '2026-09-01', 'yearly_return_pct': null, 'period_return_pct': 1.5});
      expect(young.yearlyPct, isNull);
      expect(young.periodPct, 1.5);
    });
  });

  test('Appearance falls back to classic and the device theme', () {
    final a = Appearance.fromJson(const {});
    expect((a.look, a.theme), ('classic', 'device'));
  });
}
