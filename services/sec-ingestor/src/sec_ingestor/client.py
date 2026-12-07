"""SEC EDGAR HTTP client wrapper for Python service."""

import os
from typing import Any, Dict, Optional
from urllib.request import Request, urlopen
import json


class SecEdgarClient:
    """
    Python wrapper for SEC EDGAR data fetching.
    
    Implements the same interface as the TypeScript SecEdgarClient but in Python.
    This allows the SEC ingestor service to fetch and process EDGAR data.
    
    Never fabricates data - all responses come from data.sec.gov endpoints.
    """
    
    BASE_URL = "https://data.sec.gov"
    
    def __init__(self, user_agent: Optional[str] = None):
        """
        Initialize SEC EDGAR client.
        
        Args:
            user_agent: User-Agent header value. Defaults to SEC_USER_AGENT env var.
                       Must be in format: "AppName/Version (contact@example.com)"
        
        Raises:
            ValueError: If user_agent is not configured or contains placeholder values.
        """
        self.user_agent = user_agent or os.environ.get("SEC_USER_AGENT", "")
        
        if not self.user_agent.strip():
            raise ValueError(
                "SEC_USER_AGENT is required. Format: AppName/Version (contact@example.com)"
            )
        
        # Check for placeholder values
        placeholder_markers = ["contact@example.com", "example.com"]
        if any(marker in self.user_agent.lower() for marker in placeholder_markers):
            raise ValueError(
                "SEC_USER_AGENT contains placeholder value. "
                "Must use real app name and contact email."
            )
    
    def _fetch_json(self, url: str) -> Any:
        """
        Fetch JSON from SEC EDGAR API.
        
        Args:
            url: Full URL to fetch
            
        Returns:
            Parsed JSON response
            
        Raises:
            RuntimeError: On HTTP errors
        """
        request = Request(url)
        request.add_header("User-Agent", self.user_agent)
        request.add_header("Accept", "application/json")
        
        try:
            with urlopen(request, timeout=30) as response:
                data = response.read()
                return json.loads(data.decode("utf-8"))
        except Exception as e:
            raise RuntimeError(f"Failed to fetch from SEC EDGAR: {e}") from e
    
    def get_ticker_to_cik_map(self) -> Dict[str, str]:
        """
        Fetch ticker-to-CIK mapping from SEC.
        
        Returns:
            Dictionary mapping uppercase ticker symbols to 10-digit CIK strings
        """
        url = f"{self.BASE_URL}/files/company_tickers.json"
        response = self._fetch_json(url)
        
        ticker_map: Dict[str, str] = {}
        for entry in response.values():
            cik = str(entry["cik_str"]).zfill(10)  # Pad to 10 digits
            ticker = entry["ticker"].upper()
            ticker_map[ticker] = cik
        
        return ticker_map
    
    def get_company_submissions(self, cik: str) -> Dict[str, Any]:
        """
        Fetch company submission history from SEC.
        
        Args:
            cik: Company CIK (will be padded to 10 digits)
            
        Returns:
            Company submissions data including recent filings
        """
        padded_cik = cik.zfill(10)
        url = f"{self.BASE_URL}/submissions/CIK{padded_cik}.json"
        return self._fetch_json(url)
    
    def get_company_facts(self, cik: str) -> Dict[str, Any]:
        """
        Fetch company facts (XBRL data) from SEC.
        
        Args:
            cik: Company CIK (will be padded to 10 digits)
            
        Returns:
            Company facts including financial statement data
        """
        padded_cik = cik.zfill(10)
        url = f"{self.BASE_URL}/api/xbrl/companyfacts/CIK{padded_cik}.json"
        return self._fetch_json(url)


def create_sec_client() -> SecEdgarClient:
    """
    Factory function to create SEC EDGAR client from environment.
    
    Returns:
        Configured SecEdgarClient instance
        
    Raises:
        ValueError: If SEC_USER_AGENT is not configured properly
    """
    return SecEdgarClient()
