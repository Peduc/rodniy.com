export function openingCoverage(moves: { uci: string; count: number }[], total: number, prepared: string[]) {
  const allowed = new Set(prepared);
  const covered = moves.filter((m) => allowed.has(m.uci)).reduce((n, m) => n + m.count, 0);
  const missing = moves.filter((m) => !allowed.has(m.uci)).reduce((n, m) => n + m.count, 0);
  return { covered, missing, unknown: Math.max(0, total - covered - missing), total };
}
