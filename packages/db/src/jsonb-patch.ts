/**
 * Shallow-merge semantics matching PostgreSQL `jsonb || jsonb` for objects:
 * keys in `patch` overwrite matching top-level keys; all other existing keys
 * are preserved.
 *
 * Concurrent analysis agents (catalyst, fundamental, technical, risk) write
 * sibling keys on the same candidate `output_json`. A full-document replace
 * from a stale read drops the other agents' work. SQL-side concatenation
 * serializes those writes without losing sibling keys.
 */
export function applyOutputJsonPatch(
  current: Record<string, unknown>,
  patch: Record<string, unknown>,
): Record<string, unknown> {
  return { ...current, ...patch };
}
