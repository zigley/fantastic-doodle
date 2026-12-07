from market_engine import IMPLEMENTATION_PHASE, PACKAGE_NAME


def test_package_identity() -> None:
    assert PACKAGE_NAME == "market-engine"
    assert IMPLEMENTATION_PHASE == 9
