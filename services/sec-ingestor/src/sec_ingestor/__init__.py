"""SEC EDGAR ingestion placeholder.

Phase 3 will fetch from data.sec.gov with a compliant User-Agent, cache raw
responses, and dedupe by accession number and content hash. Do not invent filings.
"""

PACKAGE_NAME = "sec-ingestor"
IMPLEMENTATION_PHASE = 0
SEC_USER_AGENT_ENV = "SEC_USER_AGENT"
