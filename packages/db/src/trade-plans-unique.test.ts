import { describe, expect, it } from "vitest";
import { getTableConfig } from "drizzle-orm/pg-core";
import { candidateReports, tradePlans } from "./schema.js";

describe("persist uniqueness", () => {
  it("enforces one trade plan per research run and ticker", () => {
    const { uniqueConstraints } = getTableConfig(tradePlans);
    const columns = uniqueConstraints.map((constraint) =>
      constraint.columns.map((column) => column.name),
    );

    expect(columns).toContainEqual(["research_run_id", "ticker"]);
  });

  it("keeps candidate reports unique per run, ticker, and agent", () => {
    const { uniqueConstraints } = getTableConfig(candidateReports);
    const columns = uniqueConstraints.map((constraint) =>
      constraint.columns.map((column) => column.name),
    );

    expect(columns).toContainEqual([
      "research_run_id",
      "ticker",
      "agent_name",
    ]);
  });
});
