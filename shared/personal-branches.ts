export function personalBranches(games: { id: string; moves: string[]; sans: string[] }[], prefix: string[], depth: number) {
  const matching = games.filter((g) => prefix.every((m, i) => g.moves[i] === m));
  const groups = new Map<string, any>();
  for (const game of matching) {
    if (game.moves.length < prefix.length + depth) continue;
    const path = game.moves.slice(0, prefix.length + depth), key = path.join(" ");
    if (!groups.has(key)) groups.set(key, { path, sans: game.sans.slice(0, path.length), games: 0, uci: path.at(-1) });
    groups.get(key).games++;
  }
  return { total: matching.length, branches: [...groups.values()].sort((a, b) => b.games - a.games).map((b) => ({ ...b, count: b.games, frequency: matching.length ? b.games / matching.length : 0 })) };
}
