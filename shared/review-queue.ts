// One position per game per round, keeping recent games first within each round.
export function diverseReviewQueue<T extends { gameId: string; date: string; ply: number; due: number; attempts: number }>(rows: T[], now = Date.now(), limit = 200): T[] {
  const result: T[] = [];
  const recent = [...rows].sort((a, b) => b.date.localeCompare(a.date) || a.gameId.localeCompare(b.gameId) || a.ply - b.ply);
  for (const ready of [true, false]) {
    const games = new Map<string, T[]>();
    for (const row of recent) {
      if ((row.attempts === 0 || row.due <= now) !== ready) continue;
      if (!games.has(row.gameId)) games.set(row.gameId, []);
      games.get(row.gameId)!.push(row);
    }
    for (let round = 0; result.length < limit; round++) {
      let added = false;
      for (const positions of games.values()) {
        if (!positions[round]) continue;
        result.push(positions[round]); added = true;
        if (result.length === limit) return result;
      }
      if (!added) break;
    }
  }
  return result;
}
