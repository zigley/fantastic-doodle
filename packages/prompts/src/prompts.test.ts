import { describe, expect, it } from "vitest";
import {
  AGENT_PROMPT_VERSION,
  CATALYST_VERIFIER_PROMPT,
  OPENING_REACTION_PROMPT,
  ORCHESTRATOR_PROMPT,
  PROMPT_REGISTRY_VERSION,
  SHARED_OPERATING_RULES,
  SHARED_RULES_VERSION,
  UNIVERSE_MANAGER_PROMPT,
  buildSectorScoutPrompt,
  buildSpecialSituationsScoutPrompt,
  buildTechnicalPrompt,
  TECHNICAL_PROMPT,
} from "./index.js";

describe("prompt registry", () => {
  it("pins contract versions at 1.0.0", () => {
    expect(PROMPT_REGISTRY_VERSION).toBe("1.0.0");
    expect(SHARED_RULES_VERSION).toBe("1.0.0");
    expect(AGENT_PROMPT_VERSION).toBe("1.0.0");
  });

  it("requires evidence, JSON-only output, and no invented market math", () => {
    expect(SHARED_OPERATING_RULES).toContain("Never invent facts");
    expect(SHARED_OPERATING_RULES).toContain("Output valid JSON only");
    expect(SHARED_OPERATING_RULES).toContain("Do not calculate VWAP");
    expect(SHARED_OPERATING_RULES).toContain("INSUFFICIENT_EVIDENCE");
  });

  it("builds a GICS sector scout with a five-plus-five cap", () => {
    const prompt = buildSectorScoutPrompt({
      sectorName: "Information Technology",
      sectorEtf: "XLK",
      horizon: "swing_1_10d",
      sectorMacroDrivers: "rates, USD, AI capex",
      sectorDrivers: "semiconductors, software",
    });
    expect(prompt).toContain("Information Technology");
    expect(prompt).toContain("XLK");
    expect(prompt).toContain("maximum of 5 upside");
    expect(prompt).toContain(SHARED_OPERATING_RULES.slice(0, 40));
  });


  it("adds Health Care / Biotech focus hints without changing JSON contract keys", () => {
    const prompt = buildSectorScoutPrompt({
      sectorName: "Health Care",
      sectorEtf: "XLV",
      horizon: "swing_1_10d",
      sectorMacroDrivers: "PDUFA, FDA, dilution/ATM, binary trials",
      sectorDrivers: "clinical readouts",
    });
    expect(prompt).toContain("Health Care");
    expect(prompt).toContain("PDUFA");
    expect(prompt).toContain("Dilution / ATM risk");
    expect(prompt).toContain("top_upside_candidates");
    expect(prompt).toContain("top_downside_candidates");
  });

  it("adds Energy focus hints for inventory, geopolitics, and commodity beta", () => {
    const prompt = buildSectorScoutPrompt({
      sectorName: "Energy",
      sectorEtf: "XLE",
      horizon: "swing_1_10d",
      sectorMacroDrivers: "inventory, geopolitics, commodity beta",
      sectorDrivers: "oil gas uranium",
    });
    expect(prompt).toContain("Energy");
    expect(prompt).toContain("Inventory / supply data");
    expect(prompt).toContain("Commodity beta");
    expect(prompt).toContain("Geopolitics");
  });

  it("builds special-situation scouts for event-driven and macro names", () => {
    const eventDriven = buildSpecialSituationsScoutPrompt("small_cap_event_driven");
    const macro = buildSpecialSituationsScoutPrompt("macro_rates_commodities");
    expect(eventDriven).toContain("Small-Cap / Event-Driven");
    expect(eventDriven).toContain("IWM");
    expect(macro).toContain("Macro / Rates / Commodities");
    expect(macro).toContain("TLT");
  });

  it("keeps opening-reaction, verification, universe, and orchestrator gates", () => {
    expect(OPENING_REACTION_PROMPT).toContain("follow-through or reversal");
    expect(CATALYST_VERIFIER_PROMPT).toContain("verification_status");
    expect(UNIVERSE_MANAGER_PROMPT).toContain("Information Technology");
    expect(ORCHESTRATOR_PROMPT).toContain("ELIGIBLE_LONG");
    expect(ORCHESTRATOR_PROMPT).toContain("intraday_candidates");
    expect(ORCHESTRATOR_PROMPT).toContain("swing_candidates");
    expect(ORCHESTRATOR_PROMPT).toContain("Zero eligible candidates");
  });

  it("tells the technical agent to use supplied VWAP/ATR/relative volume only", () => {
    const prompt = buildTechnicalPrompt({
      asOfUtc: "2026-09-15T21:00:00.000Z",
      candidatePacket: "{}",
      verificationReport: "{}",
      fundamentalReport: "{}",
      computedIndicators: '{"vwap":1.25,"atr_14":0.4,"relative_volume":2.1}',
      intradayOhlcv: "[]",
      dailyOhlcv: "[]",
      liquidityData: "{}",
      benchmarkData: "[]",
      optionsData: "{}",
      marketRegime: "{}",
    });
    expect(prompt).toContain("computed_indicators");
    expect(prompt).toContain('"vwap":1.25');
    expect(TECHNICAL_PROMPT).toContain("USE ONLY SUPPLIED COMPUTED VALUES");
    expect(SHARED_OPERATING_RULES).toContain("Do not calculate VWAP");
  });
});
