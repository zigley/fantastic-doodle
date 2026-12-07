import { z } from "zod";
import {
  agentMetadataSchema,
  nullableFiniteNumberSchema,
  tickerSchema,
} from "./common.js";
import { gicsSectorSchema } from "./enums.js";

export const universeMemberSchema = z.object({
  ticker: tickerSchema,
  security_name: z.string().min(1),
  sector: gicsSectorSchema,
  industry_group: z.string().nullable(),
  eligible: z.boolean(),
  exclusion_reason: z.string().nullable(),
  last_price: nullableFiniteNumberSchema,
  avg_dollar_volume_20d: nullableFiniteNumberSchema,
  market_cap: nullableFiniteNumberSchema,
  flags: z.array(z.string()),
});
export type UniverseMember = z.infer<typeof universeMemberSchema>;

export const universeManagerReportSchema = agentMetadataSchema.extend({
  universe_status: z.enum(["complete", "partial", "failed"]),
  eligibility_rules: z.object({
    min_price_usd: z.number().finite(),
    min_avg_dollar_volume_20d_usd: z.number().finite(),
    earnings_window_days: z.number().int().nonnegative(),
  }),
  eligible_by_sector: z.record(z.array(universeMemberSchema)),
  special_situations_watchlist: z.array(universeMemberSchema),
  excluded: z.array(
    z.object({
      ticker: tickerSchema,
      security_name: z.string(),
      reason: z.string().min(1),
      relevant_metrics: z.record(z.unknown()),
    }),
  ),
  sector_counts: z.record(z.number().int().nonnegative()),
  next_actions: z.array(z.string()),
});
export type UniverseManagerReport = z.infer<typeof universeManagerReportSchema>;
