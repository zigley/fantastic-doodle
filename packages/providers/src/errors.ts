export class ProviderError extends Error {
  readonly code: string;
  readonly retryable: boolean;

  constructor(
    message: string,
    options: { code: string; retryable?: boolean; cause?: unknown },
  ) {
    if (options.cause === undefined) {
      super(message);
    } else {
      super(message, { cause: options.cause });
    }
    this.name = "ProviderError";
    this.code = options.code;
    this.retryable = options.retryable ?? false;
  }
}

export class ProviderCapabilityError extends ProviderError {
  constructor(message: string, code = "PROVIDER_NOT_IMPLEMENTED") {
    super(message, { code, retryable: false });
    this.name = "ProviderCapabilityError";
  }
}

export class ProviderNotConfiguredError extends ProviderError {
  constructor(message: string) {
    super(message, { code: "PROVIDER_NOT_CONFIGURED", retryable: false });
    this.name = "ProviderNotConfiguredError";
  }
}

export class StructuredOutputError extends ProviderError {
  readonly rawResponse: string | null;

  constructor(message: string, rawResponse: string | null) {
    super(message, { code: "STRUCTURED_OUTPUT_INVALID", retryable: false });
    this.rawResponse = rawResponse;
    this.name = "StructuredOutputError";
  }
}
