"use client";

import { useState } from "react";
import { starTicker, unstarTicker } from "@/app/dashboard/watchlist/actions";

type TickerStarProps = {
  symbol: string;
  initialStarred: boolean;
  disabled?: boolean;
  disabledReason?: string;
};

/** Single-symbol star for the ticker page. */
export function TickerStar({
  symbol,
  initialStarred,
  disabled = false,
  disabledReason,
}: TickerStarProps) {
  const [starred, setStarred] = useState(initialStarred);
  return (
    <StarButton
      symbol={symbol}
      starred={starred}
      disabled={disabled}
      disabledReason={disabledReason}
      onPreview={setStarred}
      onCommit={setStarred}
    />
  );
}

type StarButtonProps = {
  symbol: string;
  starred: boolean;
  disabled?: boolean;
  disabledReason?: string;
  /** Fired immediately so sibling rows can flip together. */
  onPreview?: (starred: boolean) => void;
  /** Fired after the API accepts the change. */
  onCommit?: (starred: boolean) => void;
  onError?: (message: string | null) => void;
};

export function StarButton({
  symbol,
  starred,
  disabled = false,
  disabledReason,
  onPreview,
  onCommit,
  onError,
}: StarButtonProps) {
  const [pending, setPending] = useState(false);
  const [localOverride, setLocalOverride] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const shown = onPreview ? starred : (localOverride ?? starred);
  const label = shown
    ? `Remove ${symbol} from watchlist`
    : `Add ${symbol} to watchlist`;

  async function toggle() {
    if (disabled || pending) {
      return;
    }
    const next = !shown;
    if (onPreview) {
      onPreview(next);
    } else {
      setLocalOverride(next);
    }
    setPending(true);
    setError(null);
    onError?.(null);
    const result = next ? await starTicker(symbol) : await unstarTicker(symbol);
    setPending(false);
    if (!result.success) {
      if (onPreview) {
        onPreview(!next);
      } else {
        setLocalOverride(null);
      }
      setError(result.message);
      onError?.(result.message);
      return;
    }
    setLocalOverride(null);
    onCommit?.(result.starred);
  }

  return (
    <span className="star-control">
      <button
        type="button"
        className={`star-button${shown ? " is-starred" : ""}`}
        aria-pressed={shown}
        aria-busy={pending}
        aria-label={disabled ? (disabledReason ?? label) : label}
        title={error ?? (disabled ? disabledReason : label)}
        disabled={disabled || pending}
        onClick={() => {
          void toggle();
        }}
      >
        {shown ? "★" : "☆"}
      </button>
      {error ? <span className="star-error">{error}</span> : null}
    </span>
  );
}
