/// A payment the phone reported, waiting for review (server 2.44.0+;
/// accepted from the phone since 2.67.0). Plain Dart: the screen reads a few
/// fields and nothing is cached.
class PaymentProposal {
  const PaymentProposal({
    required this.id,
    required this.kind,
    required this.app,
    this.date,
    this.amount,
    this.payee,
    this.categoryName,
    this.ready = false,
    this.possibleDuplicate = false,
  });

  final int id;

  /// card, wallet_card, transfer_out, transfer_in, savings_plan, saveback,
  /// dividend or unknown.
  final String kind;

  /// The app the notification came from ("Trade Republic").
  final String app;
  final DateTime? date;

  /// What was read, always positive; [isMoneyOut] gives the direction.
  final double? amount;
  final String? payee;

  /// The suggested category, "Food › Groceries", for a card payment.
  final String? categoryName;

  /// The server knows enough to add it as it is: the phone may accept it.
  /// Anything else is finished on the website.
  final bool ready;
  final bool possibleDuplicate;

  bool get isMoneyOut => const {'card', 'wallet_card', 'transfer_out', 'savings_plan'}.contains(kind);

  factory PaymentProposal.fromJson(Map<String, dynamic> j) {
    final s = (j['suggestion'] as Map?)?.cast<String, dynamic>() ?? const <String, dynamic>{};
    final kind = j['kind'] as String? ?? 'unknown';
    final category = (s['category'] as Map?)?.cast<String, dynamic>();
    return PaymentProposal(
      id: (j['id'] as num).toInt(),
      kind: kind,
      app: j['app'] as String? ?? '',
      date: DateTime.tryParse(j['date'] as String? ?? ''),
      amount: (j['amount'] as num?)?.toDouble(),
      payee: j['payee'] as String?,
      categoryName: category?['name'] as String?,
      ready: _ready(kind, s, category, j['amount']),
      possibleDuplicate: j['possible_duplicate'] != null,
    );
  }

  /// The same checks as the server's accept (api/phone.py): it refuses
  /// anything else with "finish it on the website".
  static bool _ready(String kind, Map<String, dynamic> s, Map<String, dynamic>? category, Object? amount) {
    if (kind == 'unknown' || amount == null) return false;
    const invest = {'savings_plan', 'saveback', 'dividend'};
    if (invest.contains(kind)) {
      if (s['holding_id'] == null) return false;
      if (kind != 'dividend' && s['shares'] == null) return false;
      return kind == 'dividend' || s['account_id'] != null;
    }
    if (s['account_id'] == null) return false;
    if (kind == 'card' || kind == 'wallet_card') return category?['subtype_id'] != null;
    if (kind == 'transfer_out') return s['loan_id'] != null || s['to_account_id'] != null;
    if (kind == 'transfer_in') return s['from_account_id'] != null;
    return true;
  }
}
