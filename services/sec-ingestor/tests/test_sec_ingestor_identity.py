from sec_ingestor import IMPLEMENTATION_PHASE, PACKAGE_NAME, SEC_USER_AGENT_ENV


def test_package_identity() -> None:
    assert PACKAGE_NAME == "sec-ingestor"
    assert IMPLEMENTATION_PHASE == 0
    assert SEC_USER_AGENT_ENV == "SEC_USER_AGENT"
