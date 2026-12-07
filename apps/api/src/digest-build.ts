import { loadMorningDigestParts } from "@mrd/db";
import { assembleMorningDigest, type MorningDigestBody } from "@mrd/scoring";

export async function buildMorningDigest(asOf: Date = new Date()): Promise<MorningDigestBody> {
  return assembleMorningDigest(await loadMorningDigestParts(asOf));
}
