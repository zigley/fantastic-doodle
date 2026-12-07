"""Tests for SEC EDGAR client using fixtures."""

import json
from pathlib import Path
from unittest.mock import MagicMock, patch
import pytest

from sec_ingestor.client import SecEdgarClient, create_sec_client


@pytest.fixture
def mock_urlopen():
    """Mock urlopen to avoid real HTTP calls."""
    with patch("sec_ingestor.client.urlopen") as mock:
        yield mock


def test_client_requires_user_agent():
    """Client construction fails when SEC_USER_AGENT is missing."""
    with patch.dict("os.environ", {}, clear=True):
        with pytest.raises(ValueError, match="SEC_USER_AGENT is required"):
            SecEdgarClient()


def test_client_rejects_placeholder_user_agent():
    """Client construction fails when SEC_USER_AGENT contains placeholder."""
    with pytest.raises(ValueError, match="placeholder value"):
        SecEdgarClient("MyApp/1.0 (contact@example.com)")
    
    with pytest.raises(ValueError, match="placeholder value"):
        SecEdgarClient("MyApp/1.0 (user@example.com)")


def test_client_accepts_valid_user_agent():
    """Client construction succeeds with valid user agent."""
    client = SecEdgarClient("MyApp/1.0 (real@company.com)")
    assert client.user_agent == "MyApp/1.0 (real@company.com)"


def test_get_ticker_to_cik_map(mock_urlopen):
    """Ticker-to-CIK map returns properly formatted CIKs."""
    # Mock response from data.sec.gov/files/company_tickers.json
    fixture_data = {
        "0": {"cik_str": 320193, "ticker": "AAPL", "title": "Apple Inc."},
        "1": {"cik_str": 789019, "ticker": "MSFT", "title": "Microsoft Corp"},
    }
    
    mock_response = MagicMock()
    mock_response.read.return_value = json.dumps(fixture_data).encode("utf-8")
    mock_response.__enter__.return_value = mock_response
    mock_urlopen.return_value = mock_response
    
    client = SecEdgarClient("TestApp/1.0 (test@real.com)")
    ticker_map = client.get_ticker_to_cik_map()
    
    # CIKs should be padded to 10 digits
    assert ticker_map["AAPL"] == "0000320193"
    assert ticker_map["MSFT"] == "0000789019"
    assert len(ticker_map) == 2


def test_get_company_submissions(mock_urlopen):
    """Company submissions returns filing data."""
    fixture_data = {
        "cik": "0000320193",
        "entityType": "operating",
        "name": "Apple Inc.",
        "filings": {
            "recent": {
                "accessionNumber": ["0001193125-23-123456"],
                "filingDate": ["2023-11-02"],
                "form": ["10-K"],
            }
        },
    }
    
    mock_response = MagicMock()
    mock_response.read.return_value = json.dumps(fixture_data).encode("utf-8")
    mock_response.__enter__.return_value = mock_response
    mock_urlopen.return_value = mock_response
    
    client = SecEdgarClient("TestApp/1.0 (test@real.com)")
    submissions = client.get_company_submissions("320193")
    
    assert submissions["cik"] == "0000320193"
    assert submissions["name"] == "Apple Inc."
    assert len(submissions["filings"]["recent"]["accessionNumber"]) == 1


def test_get_company_facts(mock_urlopen):
    """Company facts returns XBRL data."""
    fixture_data = {
        "cik": 320193,
        "entityName": "Apple Inc.",
        "facts": {
            "us-gaap": {
                "Revenue": {
                    "label": "Revenue",
                    "units": {
                        "USD": [
                            {
                                "end": "2023-09-30",
                                "val": 383285000000,
                                "accn": "0001193125-23-123456",
                                "form": "10-K",
                            }
                        ]
                    },
                }
            }
        },
    }
    
    mock_response = MagicMock()
    mock_response.read.return_value = json.dumps(fixture_data).encode("utf-8")
    mock_response.__enter__.return_value = mock_response
    mock_urlopen.return_value = mock_response
    
    client = SecEdgarClient("TestApp/1.0 (test@real.com)")
    facts = client.get_company_facts("320193")
    
    assert facts["cik"] == 320193
    assert facts["entityName"] == "Apple Inc."
    assert "us-gaap" in facts["facts"]


def test_create_sec_client_from_env():
    """Factory function creates client from environment."""
    with patch.dict("os.environ", {"SEC_USER_AGENT": "TestApp/1.0 (test@real.com)"}):
        client = create_sec_client()
        assert client.user_agent == "TestApp/1.0 (test@real.com)"


def test_fetch_json_handles_errors(mock_urlopen):
    """Client handles HTTP errors properly."""
    mock_urlopen.side_effect = RuntimeError("Network error")
    
    client = SecEdgarClient("TestApp/1.0 (test@real.com)")
    
    with pytest.raises(RuntimeError, match="Failed to fetch from SEC EDGAR"):
        client.get_ticker_to_cik_map()
