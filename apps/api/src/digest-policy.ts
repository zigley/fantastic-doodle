export type DigestCacheStatus = "hit" | "miss" | "bypass";

export type DigestDelivery = {
  cache_status: DigestCacheStatus;
  stale: boolean;
  cache_error: string | null;
};

export type DigestChoice<T extends { session_date_et: string }> =
  | { kind: "serve"; body: T; delivery: DigestDelivery }
  | { kind: "fail"; message: string };

/** A cached digest is fresh only when it was built for the current session. */
export function freshCachedDigest<T extends { session_date_et: string }>(
  cached: T | null,
  sessionDateEt: string,
): T | null {
  if (cached === null || cached.session_date_et !== sessionDateEt) {
    return null;
  }
  return cached;
}

export function chooseDigestDelivery<T extends { session_date_et: string }>(input: {
  built: T | null;
  cached: T | null;
  sessionDateEt: string;
  readFailed: boolean;
  writeError: string | null;
  buildError: string | null;
}): DigestChoice<T> {
  if (input.built !== null) {
    if (input.readFailed) {
      return {
        kind: "serve",
        body: input.built,
        delivery: {
          cache_status: "bypass",
          stale: false,
          cache_error: input.writeError,
        },
      };
    }
    return {
      kind: "serve",
      body: input.built,
      delivery: {
        cache_status: "miss",
        stale: false,
        cache_error: input.writeError,
      },
    };
  }

  if (input.cached !== null) {
    return {
      kind: "serve",
      body: input.cached,
      delivery: {
        cache_status: "hit",
        stale: input.cached.session_date_et !== input.sessionDateEt,
        cache_error: input.buildError,
      },
    };
  }

  return {
    kind: "fail",
    message: input.buildError ?? "Morning digest could not be built",
  };
}
