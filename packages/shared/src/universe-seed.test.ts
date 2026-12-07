import { describe, expect, it } from "vitest";
import { gicsSectorSchema } from "../../schemas/src/enums.js";
import {
  ENERGY_UNIVERSE,
  HEALTH_CARE_UNIVERSE,
  INFORMATION_TECHNOLOGY_UNIVERSE,
  STATIC_SEED_SECTORS,
  STATIC_UNIVERSE_TYPES,
  getEnergySectorUniverse,
  getHealthCareSectorUniverse,
  getStaticSeedUniverse,
  getTechnologySectorUniverse,
  isStaticSeedSector,
  UNIVERSE_CONFIGS,
  isStaticUniverseType,
} from "./index.js";

describe("static seed universes Health Care / Energy", () => {
  it("uses GICS canonical sector strings", () => {
    expect([...STATIC_SEED_SECTORS]).toEqual([...STATIC_UNIVERSE_TYPES]);
    for (const sector of STATIC_SEED_SECTORS) {
      expect(gicsSectorSchema.safeParse(sector).success).toBe(true);
      expect(isStaticSeedSector(sector)).toBe(true);
      expect(isStaticUniverseType(sector)).toBe(true);
    }
    expect(STATIC_SEED_SECTORS).toEqual(
      expect.arrayContaining(["Information Technology", "Health Care", "Energy"]),
    );
    expect(isStaticSeedSector("Health Care")).toBe(true);
    expect(isStaticSeedSector("Energy")).toBe(true);
    expect(isStaticSeedSector("Healthcare")).toBe(false);
    expect(isStaticSeedSector("Small Cap")).toBe(false);
    expect(isStaticUniverseType("Health Care")).toBe(true);
    expect(isStaticUniverseType("OTC")).toBe(false);
  });

  it("has curated liquid-sized membership for each static sector", () => {
    expect(INFORMATION_TECHNOLOGY_UNIVERSE.length).toBeGreaterThan(50);
    expect(HEALTH_CARE_UNIVERSE.length).toBeGreaterThan(140);
    expect(ENERGY_UNIVERSE.length).toBeGreaterThan(140);
    expect(HEALTH_CARE_UNIVERSE.length).toBeLessThanOrEqual(300);
    expect(ENERGY_UNIVERSE.length).toBeLessThanOrEqual(300);
  });

  it("tags seed members with canonical sector and unique tickers", () => {
    const hc = getHealthCareSectorUniverse();
    const energy = getEnergySectorUniverse();
    const it = getTechnologySectorUniverse();

    expect(hc.every((m) => m.sector === "Health Care" && m.eligible)).toBe(true);
    expect(energy.every((m) => m.sector === "Energy" && m.eligible)).toBe(true);
    expect(it.every((m) => m.sector === "Information Technology" && m.eligible)).toBe(true);

    const hcTickers = new Set(hc.map((m) => m.ticker));
    const energyTickers = new Set(energy.map((m) => m.ticker));
    expect(hcTickers.size).toBe(hc.length);
    expect(energyTickers.size).toBe(energy.length);

    expect(hcTickers.has("LLY")).toBe(true);
    expect(hcTickers.has("VRTX")).toBe(true);
    expect(energyTickers.has("XOM")).toBe(true);
    expect(energyTickers.has("CCJ")).toBe(true);
    expect(energyTickers.has("FSLR")).toBe(true);
  });

  it("resolves getStaticSeedUniverse for all static sectors", () => {
    expect(getStaticSeedUniverse("Health Care")[0]?.sector).toBe("Health Care");
    expect(getStaticSeedUniverse("Energy")[0]?.sector).toBe("Energy");
    expect(getStaticSeedUniverse("Information Technology")[0]?.sector).toBe(
      "Information Technology",
    );
  });

  it("exposes Health Care and Energy universe configs excluding OTC", () => {
    expect(UNIVERSE_CONFIGS["Health Care"].excludeOtc).toBe(true);
    expect(UNIVERSE_CONFIGS.Energy.excludeOtc).toBe(true);
    expect(UNIVERSE_CONFIGS["Health Care"].maxNames).toBe(300);
    expect(UNIVERSE_CONFIGS.Energy.maxNames).toBe(300);
  });
});