/// What the Home tab adds to the existing reports (server 2.32–2.35).
///
/// Plain classes rather than freezed: three small read-only shapes, each with
/// its own toJson so the cache can store them like every other screen's data.
library;

double _num(Object? value) => value is num ? value.toDouble() : 0.0;

/// A bill the server expects from past payments (`/api/reports/upcoming-bills`).
class UpcomingBill {
  const UpcomingBill({
    required this.payee,
    required this.category,
    required this.amount,
    required this.kind,
    required this.dueDate,
    required this.late,
  });

  factory UpcomingBill.fromJson(Map<String, dynamic> json) => UpcomingBill(
        payee: json['payee'] as String? ?? '',
        category: json['category'] as String? ?? '',
        amount: _num(json['amount']),
        kind: json['kind'] as String? ?? 'monthly',
        dueDate: json['due_date'] as String? ?? '',
        late: json['late'] == true || json['late'] == 1,
      );

  final String payee;
  final String category;

  /// Already in the display currency.
  final double amount;

  /// `monthly`, `quarterly` or `yearly`.
  final String kind;

  /// `YYYY-MM-DD`.
  final String dueDate;

  /// Its usual day has passed without a payment.
  final bool late;

  Map<String, dynamic> toJson() => {
        'payee': payee,
        'category': category,
        'amount': amount,
        'kind': kind,
        'due_date': dueDate,
        'late': late,
      };
}

class UpcomingBills {
  const UpcomingBills({required this.soon, required this.later, required this.soonTotal, required this.currency});

  factory UpcomingBills.fromJson(Map<String, dynamic> json) => UpcomingBills(
        soon: [
          for (final b in (json['soon'] as List? ?? const []))
            UpcomingBill.fromJson(b as Map<String, dynamic>),
        ],
        later: [
          for (final b in (json['later'] as List? ?? const []))
            UpcomingBill.fromJson(b as Map<String, dynamic>),
        ],
        soonTotal: _num(json['soon_total']),
        currency: json['currency'] as String? ?? 'EUR',
      );

  final List<UpcomingBill> soon;
  final List<UpcomingBill> later;

  /// Computed by the server: the phone never adds amounts up (CLAUDE.md).
  final double soonTotal;
  final String currency;

  Map<String, dynamic> toJson() => {
        'soon': [for (final b in soon) b.toJson()],
        'later': [for (final b in later) b.toJson()],
        'soon_total': soonTotal,
        'currency': currency,
      };
}

/// The money-weighted return since the first investment
/// (`/api/reports/investments/yearly-return`).
class YearlyReturn {
  const YearlyReturn({this.since, this.yearlyPct, this.periodPct});

  factory YearlyReturn.fromJson(Map<String, dynamic> json) => YearlyReturn(
        since: json['since'] as String?,
        yearlyPct: (json['yearly_return_pct'] as num?)?.toDouble(),
        periodPct: (json['period_return_pct'] as num?)?.toDouble(),
      );

  final String? since;

  /// Per year; null under a year of history.
  final double? yearlyPct;
  final double? periodPct;

  Map<String, dynamic> toJson() => {
        'since': since,
        'yearly_return_pct': yearlyPct,
        'period_return_pct': periodPct,
      };
}

/// The look chosen on the website (Settings › Appearance), which the phone
/// follows for light and dark.
class Appearance {
  const Appearance({required this.look, required this.theme});

  factory Appearance.fromJson(Map<String, dynamic> json) => Appearance(
        look: json['look'] as String? ?? 'classic',
        theme: json['theme'] as String? ?? 'device',
      );

  /// `classic` or `new`.
  final String look;

  /// `device`, `light` or `dark`.
  final String theme;
}
