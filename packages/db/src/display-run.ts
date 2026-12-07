export function pickDisplayResearchRun<T extends { id: string }>(
  recentNewestFirst: readonly T[],
  runIdsWithRealCandidates: ReadonlySet<string>,
): T | null {
  const withRealCandidates = recentNewestFirst.find((run) =>
    runIdsWithRealCandidates.has(run.id),
  );
  if (withRealCandidates) {
    return withRealCandidates;
  }
  return recentNewestFirst[0] ?? null;
}
