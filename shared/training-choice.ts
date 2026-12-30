export function repertoireReply(
  options: { uci: string; preferred?: boolean | number }[],
  moves: { uci: string; count: number }[],
  mode: string,
  random = Math.random,
): string | undefined {
  const allowed = new Set(options.map((e) => e.uci));
  const candidates = moves.filter((m) => allowed.has(m.uci) && Number.isFinite(m.count) && m.count > 0);
  if (!candidates.length) return options.find((e) => e.preferred)?.uci || options[0]?.uci;
  if (mode === "common") return [...candidates].sort((a, b) => b.count - a.count)[0].uci;
  let remaining = random() * candidates.reduce((sum, m) => sum + m.count, 0);
  for (const m of candidates) {
    remaining -= m.count;
    if (remaining < 0) return m.uci;
  }
  return candidates.at(-1)?.uci;
}

export function continuationLine<T extends { id: string; moves: string[] }>(lines: T[], path: string[], preferredId?: string): T | undefined {
  const candidates = lines.filter((line) => line.moves.length > path.length && path.every((move, i) => line.moves[i] === move));
  return candidates.find((line) => line.id === preferredId) || candidates.sort((a, b) => b.moves.length - a.moves.length)[0];
}

// Draw without replacement, avoiding a repeat across two cycles.
export function drawLesson(ids:string[], recent:string[], random=Math.random, preferred?:(id:string)=>boolean) {
  const unused=ids.filter(id=>!recent.includes(id));
  const history=unused.length ? recent : [];
  const candidates=unused.length ? unused : ids.filter(id=>id!==recent.at(-1));
  const priority=preferred ? candidates.filter(preferred) : [];
  const pool=priority.length ? priority : candidates;
  const id=pool[Math.floor(random()*pool.length)] ?? ids[0];
  return {id,recent:[...history,id]};
}
