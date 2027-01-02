"""
2.81.0: the statement page names the older line behind a difference.

The real case: an account agreed with the bank on a day in December, then a
transfer of April, already entered by another route, was added again. The next
import started after that check, found every line, was 1,000 off, and only said
to check the opening balance. Pinned here, through the real routes:
- `before_start` names the line left over before the days compared, with the
  other line of the same amount;
- a bank line missing there is named too, several lines are all listed, and
  what no line explains is said;
- nothing is said when the balances agreed at the start, nor for a line booked
  by the bank on the other side of the start;
- the accounts list gives the add window the last good check.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_81_0.py -v
"""
import pytest

from tests.test_release_2_46_0 import add_cash, expense, upload

HEAD = ("Type,Product,Started Date,Completed Date,Description,Amount,Fee,"
        "Currency,State,Balance\n")
NAME = 'account-statement_2026-01-01_2026-06-30_en-us_test.csv'


def revolut(*lines, opening=1000.0):
    """A Revolut statement: (day, amount, description)."""
    text, balance = HEAD, opening
    for day, amount, name in lines:
        balance = round(balance + amount, 2)
        text += f"Transfer,Current,{day} 10:00:00,{day} 10:00:00,{name},{amount},0,EUR,COMPLETED,{balance}\n"
    return text.encode()


STATEMENT = revolut(('2026-02-10', 500.0, 'Payment from Work'), ('2026-04-03', -300.0, 'To Jane'),
                    ('2026-06-10', -20.0, 'Bakery'))


@pytest.fixture
def book(api):
    """Agreed with the bank on 31 May, 20 June's line to come."""
    account = add_cash(api.db)
    expense(api.db, account, 500.0, '2026-02-10', 'Work')
    jane = expense(api.db, account, -300.0, '2026-04-03', 'Jane')
    stamp = api.post('/api/reconciliation/complete', json={
        'account_id': account, 'validation_date': '2026-05-31', 'actual_balance': 1200.0,
        'matched_count': 2, 'added_count': 0, 'flagged_count': 0})
    assert stamp.json()['is_match'] is True
    expense(api.db, account, -20.0, '2026-06-10', 'Bakery')
    return {'account': account, 'jane': jane}


def compare(api, book, statement=STATEMENT, **dates):
    response = upload(api, book['account'], statement, NAME, **dates)
    assert response.status_code == 200, response.text
    return response.json()


def test_nothing_is_said_when_the_start_agreed(api, book):
    result = compare(api, book)
    assert result['balance_check']['agrees'] and result['before_start'] is None


def test_an_old_line_added_twice_since_the_check_is_named(api, book):
    again = expense(api.db, book['account'], -300.0, '2026-04-03', 'Other account')
    result = compare(api, book)

    assert result['period']['start'] == '2026-06-01'
    assert result['missing_from_system'] == result['not_in_csv'] == []
    before = result['before_start']
    assert (before['start'], before['end'], before['difference']) == ('2026-01-01', '2026-05-31', -300.0)
    assert (before['already'], before['unexplained']) == (0, 0)
    [line] = before['lines']
    # Which of the two is wrong, only the person knows: both are shown.
    assert {line['transaction']['id'], line['twin']['id']} == {book['jane'], again}

    api.delete(f"/api/transactions/{line['transaction']['id']}")
    after = compare(api, book)
    assert after['balance_check']['agrees'] and after['before_start'] is None


def test_an_old_line_deleted_since_the_check_is_named(api, book):
    api.db.delete_transaction(book['jane'])
    [line] = compare(api, book)['before_start']['lines']
    assert (line['side'], line['date'], line['amount'], line['transaction']) == (
        'bank', '2026-04-03', -300.0, None)


def test_several_lines_are_all_listed(api, book):
    expense(api.db, book['account'], -45.0, '2026-03-01', 'Garage')
    expense(api.db, book['account'], -12.0, '2026-04-20', 'Florist')
    before = compare(api, book)['before_start']
    assert [l['name'] for l in before['lines']] == ['Garage', 'Florist']
    assert (before['difference'], before['unexplained']) == (-57.0, 0)


def test_a_difference_older_than_the_statement_is_told_apart(api, book):
    with api.db.db_connection(commit=True) as conn:
        conn.execute("UPDATE accounts SET opening_balance = 900 WHERE id = ?", (book['account'],))
    before = compare(api, book)['before_start']
    assert (before['difference'], before['already'], before['lines'], before['unexplained']) == (
        -100.0, -100.0, [], 0)


def test_a_line_booked_just_after_the_start_is_not_to_blame(api, book):
    statement = revolut(('2026-02-10', 500.0, 'Payment from Work'), ('2026-04-03', -300.0, 'To Jane'),
                        ('2026-06-02', -7.0, 'Kiosk'), ('2026-06-10', -25.0, 'Bakery'))
    expense(api.db, book['account'], -7.0, '2026-05-30', 'Kiosk')
    result = compare(api, book, statement)
    assert result['balance_check']['agrees'] is False   # the bakery, in the days compared
    assert result['before_start'] is None


def test_the_whole_statement_compared_has_nothing_before_it(api, book):
    expense(api.db, book['account'], -300.0, '2026-04-03', 'Other account')
    result = compare(api, book, start='2026-01-01')
    assert len(result['not_in_csv']) == 1 and result['before_start'] is None


def test_the_add_window_knows_the_last_good_check(api, book):
    [account] = [a for a in api.get('/api/accounts/').json()['accounts'] if a['id'] == book['account']]
    assert account['last_verified'] == '2026-05-31'
