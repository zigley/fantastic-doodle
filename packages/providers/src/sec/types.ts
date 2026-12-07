export const PHASE2_SEC_FORMS = [
  "8-K",
  "10-Q",
  "10-K",
  "S-3",
  "424B",
  "13D",
  "13G",
  "4",
  "144",
] as const;

export type SecCompanySubmissions = {
  cik: string;
  entityType: string;
  sic: string;
  sicDescription: string;
  name: string;
  tickers?: string[];
  exchanges?: string[];
  filings: {
    recent: {
      accessionNumber: string[];
      filingDate: string[];
      reportDate: string[];
      acceptanceDateTime: string[];
      act: string[];
      form: string[];
      fileNumber: string[];
      filmNumber: string[];
      items: string[];
      size: number[];
      isXBRL: number[];
      isInlineXBRL: number[];
      primaryDocument: string[];
      primaryDocDescription: string[];
    };
    files?: Array<{
      name: string;
      filingCount: number;
      filingFrom: string;
      filingTo: string;
    }>;
  };
};

export type SecCompanyFacts = {
  cik: number;
  entityName: string;
  facts: Record<
    string,
    Record<
      string,
      {
        label: string;
        description: string;
        units: Record<
          string,
          Array<{
            end: string;
            val: number;
            accn: string;
            fy: number;
            fp: string;
            form: string;
            filed: string;
            frame?: string;
          }>
        >;
      }
    >
  >;
};

export type SecEdgarProvider = {
  isUserAgentConfigured(): boolean;
  isUserAgentPlaceholder(): boolean;
  getUserAgent(): string;
  getTickerToCikMap(): Promise<Record<string, string>>;
  getCompanySubmissions(cik: string): Promise<SecCompanySubmissions>;
  getCompanySubmissionsWithRaw(
    cik: string,
  ): Promise<{ data: SecCompanySubmissions; raw: string }>;
  getCompanyFacts(cik: string): Promise<SecCompanyFacts>;
};
