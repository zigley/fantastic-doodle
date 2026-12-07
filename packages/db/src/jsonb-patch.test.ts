import { describe, expect, it } from "vitest";
import { applyOutputJsonPatch } from "./jsonb-patch.js";

describe("applyOutputJsonPatch", () => {
  it("preserves sibling analysis keys when concurrent stale writes are merged", () => {
    const scoutPacket: Record<string, unknown> = {
      ticker: "AAPL",
      catalyst: { summary: "earnings beat" },
    };
    const fundamentalPatch = {
      fundamental_analysis: { financial_quality_score_0_100: 80 },
    };
    const technicalFromStaleRead: Record<string, unknown> = {
      ...scoutPacket,
      technical_analysis: { setup_status: "eligible" },
    };

    // Last-write-wins replace (the bug): technical overwrites the whole document.
    expect(technicalFromStaleRead.fundamental_analysis).toBeUndefined();

    // SQL `output_json || patch` applied in commit order (the fix).
    const afterFundamental = applyOutputJsonPatch(scoutPacket, fundamentalPatch);
    const afterBoth = applyOutputJsonPatch(afterFundamental, technicalFromStaleRead);

    expect(afterBoth.ticker).toBe("AAPL");
    expect(afterBoth.fundamental_analysis).toEqual({
      financial_quality_score_0_100: 80,
    });
    expect(afterBoth.technical_analysis).toEqual({ setup_status: "eligible" });
  });

  it("lets a later patch overwrite only the keys it sends", () => {
    const stored = applyOutputJsonPatch(
      { ticker: "MSFT", catalyst_verification: { verification_status: "verified" } },
      { fundamental_analysis: { financial_quality_score_0_100: 40 } },
    );
    const retriedFundamental = applyOutputJsonPatch(stored, {
      fundamental_analysis: { financial_quality_score_0_100: 70 },
    });

    expect(retriedFundamental.catalyst_verification).toEqual({
      verification_status: "verified",
    });
    expect(retriedFundamental.fundamental_analysis).toEqual({
      financial_quality_score_0_100: 70,
    });
  });

  it("merges single-key worker patches without requiring a stale full document", () => {
    const afterCatalyst = applyOutputJsonPatch(
      { ticker: "NVDA", catalyst: { summary: "product launch" } },
      { catalyst_verification: { verification_status: "verified" } },
    );
    const afterFundamental = applyOutputJsonPatch(afterCatalyst, {
      fundamental_analysis: { financial_quality_score_0_100: 61 },
    });
    const afterTechnical = applyOutputJsonPatch(afterFundamental, {
      technical_analysis: { setup_status: "watch" },
    });
    const afterRisk = applyOutputJsonPatch(afterTechnical, {
      risk_analysis: { thesis_invalidated: false },
    });

    expect(afterRisk).toEqual({
      ticker: "NVDA",
      catalyst: { summary: "product launch" },
      catalyst_verification: { verification_status: "verified" },
      fundamental_analysis: { financial_quality_score_0_100: 61 },
      technical_analysis: { setup_status: "watch" },
      risk_analysis: { thesis_invalidated: false },
    });
  });
});
