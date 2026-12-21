"""
2.75.2: adverts and card notices are not collected; Samsung Wallet's echo of a
card payment is merged into Trade Republic's.

Run:
  cd app && JWT_SECRET_KEY=test PYTHONPATH=$PWD \
    $VENV/bin/python -m pytest tests/test_release_2_75_2.py -v
"""
import pytest

from phone_reader import SAMSUNG_WALLET as SPAY, is_noise
from tests.test_release_2_44_0 import TR, proposals, send, waiting

NOISE = [
    (TR, "2.75 % interest for you", "From December 23, you will earn more interest on your cash. Capital at risk."),
    (TR, "Gifts that last", "Gift stocks and ETFs, just in time for Christmas. Investments involve risks."),
    (TR, "Card ready to use", "Card added to Samsung Pay. Wasn't you? Freeze your card and contact us."),
    (TR, "Card verification", "Example Council verified that your card exists."),
    (SPAY, "Samsung Wallet", "You earned 40 points. Tap here to check your Samsung Rewards points."),
    (SPAY, "Samsung Wallet", None),
    (SPAY, "Payment", "Card activated. Use your Trade Republic with Samsung Wallet."),
]


@pytest.mark.parametrize("package,title,text", NOISE)
def test_noise_is_recognised(package, title, text):
    assert is_noise(package, title, text)


def test_real_notifications_are_not_noise():
    assert not is_noise(TR, "Spent", "Spent NOK98.00 (€8.40) at Example Kiosk.")
    assert not is_noise(TR, "Norwegian", "Received NOK353.00 (€32.68) from Norwegian.")
    assert not is_noise(SPAY, "Trade Republic", "EXAMPLE KIOSK NOK 98.00")


def test_noise_is_not_stored(api):
    for package, title, text in NOISE:
        send(api, title, text or "", package=package)
    assert proposals(api) == []


def test_echo_is_merged_into_the_card_payment(api):
    send(api, "Trade Republic", "EXAMPLE KIOSK NOK 98.00", at="2026-12-11 12:00:00", package=SPAY)
    send(api, "Spent", "Spent NOK98.00 (€8.40) at Example Kiosk.", at="2026-12-11 12:00:05", big=True)
    [kept] = waiting(api)
    assert (kept["app"], kept["payee"], kept["amount"]) == ("Trade Republic", "Example Kiosk", 8.40)
    assert [m["payee"] for m in kept["merged"]] == ["EXAMPLE KIOSK"]


def test_echo_after_the_card_payment_and_a_wallet_one(api):
    send(api, "Spent", "Spent NOK98.00 (€8.40) at Example Kiosk.", at="2026-12-11 12:00:00", big=True)
    send(api, "Trade Republic", "EXAMPLE KIOSK NOK 98.00", at="2026-12-11 12:00:03", package=SPAY)
    [kept] = waiting(api)
    assert len(kept["merged"]) == 1


def test_echo_without_a_card_payment_stays_for_review(api):
    send(api, "Trade Republic", "EXAMPLE KIOSK NOK 98.00", at="2026-12-11 12:00:00", package=SPAY)
    [left] = waiting(api)
    assert left["kind"] == "unknown"
