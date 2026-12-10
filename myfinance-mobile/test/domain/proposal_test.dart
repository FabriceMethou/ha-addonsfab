import 'package:flutter_test/flutter_test.dart';
import 'package:myfinance/domain/models/proposal.dart';

Map<String, dynamic> proposal(String kind, Map<String, dynamic> suggestion, {num? amount = 12.5}) => {
      'id': 7,
      'kind': kind,
      'app': 'Trade Republic',
      'date': '2026-12-04',
      'amount': amount,
      'payee': 'Kiosk',
      'suggestion': suggestion,
      'possible_duplicate': null,
    };

void main() {
  test('a card payment with its account and category can be accepted', () {
    final p = PaymentProposal.fromJson(proposal('card', {
      'account_id': 3,
      'category': {'type_id': 1, 'subtype_id': 2, 'name': 'Food › Groceries'},
    }));
    expect(p.ready, isTrue);
    expect(p.categoryName, 'Food › Groceries');
    expect(p.isMoneyOut, isTrue);
    expect(p.date, DateTime(2026, 12, 4));
  });

  test('anything still to choose is finished on the website', () {
    expect(PaymentProposal.fromJson(proposal('card', {'account_id': 3})).ready, isFalse);
    expect(PaymentProposal.fromJson(proposal('card', {'category': {'subtype_id': 2}})).ready, isFalse);
    expect(PaymentProposal.fromJson(proposal('transfer_out', {'account_id': 3})).ready, isFalse);
    expect(PaymentProposal.fromJson(proposal('unknown', {'account_id': 3})).ready, isFalse);
    expect(PaymentProposal.fromJson(proposal('card', {'account_id': 3}, amount: null)).ready, isFalse);
  });

  test('transfers and investments follow the server', () {
    expect(PaymentProposal.fromJson(proposal('transfer_out', {'account_id': 3, 'loan_id': 1})).ready, isTrue);
    expect(PaymentProposal.fromJson(proposal('transfer_in', {'account_id': 3, 'from_account_id': 4})).ready, isTrue);
    expect(PaymentProposal.fromJson(proposal('dividend', {'holding_id': 5})).ready, isTrue);
    expect(PaymentProposal.fromJson(proposal('savings_plan', {'account_id': 3, 'holding_id': 5})).ready, isFalse);
    expect(PaymentProposal.fromJson(proposal('savings_plan', {'account_id': 3, 'holding_id': 5, 'shares': 0.2})).ready,
        isTrue);
  });
}
