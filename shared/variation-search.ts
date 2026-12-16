export function moveTokens(value: string) {
  return value.replace(/\d+\.(?:\.\.)?/g, " ").replace(/[!?+#]/g, "").replace(/×/g, "x").replace(/0/g, "O").toLowerCase().trim().split(/\s+/).filter(Boolean);
}
export function matchingPlies(sans: string[], query: string): number[] {
  const wanted = moveTokens(query);
  if (!wanted.length) return [];
  const moves = sans.map((san) => moveTokens(san)[0]);
  return moves.flatMap((_, i) => wanted.every((token, j) => moves[i + j] === token) ? [i + wanted.length] : []);
}
