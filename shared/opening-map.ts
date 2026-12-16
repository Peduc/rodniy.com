import { Chess } from "chess.js";
import { openingReferences } from "./openings";
import { uci } from "./chess";
export function openingMapRoot(id: string, lines: { moves: string[] }[]) {
  const roots = openingReferences.filter((r) => r.id === id).map((r) => {
    const c = new Chess(); c.loadPgn(r.pgn);
    return c.history({ verbose: true }).map(uci);
  });
  return roots.find((root) => lines.some((line) => root.every((move, i) => line.moves[i] === move))) || roots[0] || [];
}
export function insideOpening(root: string[], path: string[]) {
  return path.length >= root.length && root.every((move, i) => path[i] === move);
}
