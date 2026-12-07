import { describe, expect, it } from "vitest";
import {
  listSetupTypes,
  matchesDirectionFilter,
  matchesPickSearch,
  matchesSetupFilter,
  resolvePickCompanyName,
  todayFilterEmptyMessage,
} from "./today-filters";

describe("Today pick filters", () => {
  it("matches ticker or company name, and ignores a name that is only the ticker", () => {
    expect(matchesPickSearch("AAPL", "Apple Inc", "aap")).toBe(true);
    expect(matchesPickSearch("AAPL", "Apple Inc", "APPLE")).toBe(true);
    expect(matchesPickSearch("AAPL", "AAPL", "apple")).toBe(false);
    expect(matchesPickSearch("MSFT", "Microsoft", "  ")).toBe(true);
    expect(matchesPickSearch("NVDA", null, "micro")).toBe(false);
  });

  it("falls back to the stored universe name when the pick has none", () => {
    const names = new Map<string, string | null>([
      ["NVDA", "NVIDIA Corp"],
      ["IBM", "IBM"],
    ]);
    expect(resolvePickCompanyName({ ticker: "nvda", company_name: null }, names)).toBe(
      "NVIDIA Corp",
    );
    expect(resolvePickCompanyName({ ticker: "NVDA", company_name: "Nvidia" }, names)).toBe(
      "Nvidia",
    );
    expect(resolvePickCompanyName({ ticker: "IBM", company_name: null }, names)).toBeNull();
  });

  it("maps long and short onto the stored directions", () => {
    expect(matchesDirectionFilter("long", "long")).toBe(true);
    expect(matchesDirectionFilter("upside_watch", "long")).toBe(false);
    expect(matchesDirectionFilter("downside_watch", "short")).toBe(true);
    expect(matchesDirectionFilter("avoid", "short")).toBe(false);
    expect(matchesDirectionFilter(null, "all")).toBe(true);
    expect(matchesDirectionFilter(undefined, "long")).toBe(false);
  });

  it("filters by the stored setup string and lists the distinct types", () => {
    expect(matchesSetupFilter("gap_and_go", "all")).toBe(true);
    expect(matchesSetupFilter(" gap_and_go ", "gap_and_go")).toBe(true);
    expect(matchesSetupFilter(null, "gap_and_go")).toBe(false);
    expect(
      listSetupTypes([
        { setup_type: "earnings_gap" },
        { setup_type: "  " },
        { setup_type: "breakout" },
        { setup_type: "earnings_gap" },
        { setup_type: null },
      ]),
    ).toEqual(["breakout", "earnings_gap"]);
  });

  it("names the active filters in the empty state", () => {
    expect(
      todayFilterEmptyMessage({
        sectorId: "all",
        sessionId: null,
        directionId: "all",
        setupId: "all",
        query: "",
      }),
    ).toBe("No research picks for today yet.");
    expect(
      todayFilterEmptyMessage({
        sectorId: "it",
        sessionId: "rth",
        directionId: "short",
        setupId: "gap_down",
        query: "nvda",
      }),
    ).toBe('No picks for "nvda" · IT · RTH · Short · gap down.');
  });
});
