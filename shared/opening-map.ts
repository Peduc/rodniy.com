import { Chess } from "chess.js";
import { openingReferences } from "./openings";
import { uci } from "./chess";
const sequences = openingReferences.map((r) => {
  const c = new Chess();
  c.loadPgn(r.pgn);
  return { id: r.id, moves: c.history({ verbose: true }).map(uci) };
});
export function openingRoots(id: string) {
  return sequences.filter((r) => r.id === id).map((r) => [...r.moves]);
}
export function openingMapRoot(id: string, lines: { moves: string[] }[]) {
  const roots = openingRoots(id);
  return (
    roots.find((root) =>
      lines.some((line) => root.every((move, i) => line.moves[i] === move)),
    ) ||
    roots[0] ||
    []
  );
}
export function insideOpening(root: string[], path: string[]) {
  return (
    path.length >= root.length && root.every((move, i) => path[i] === move)
  );
}

// Leave at least one move for the trainee, even in a short custom line.
export function preparedStart(id: string, moves: string[], color: string) {
  const root = openingRoots(id).find((prefix) => insideOpening(prefix, moves));
  const last = moves.length - 1;
  const lastOwn = last - (last % 2 === (color === "w" ? 0 : 1) ? 0 : 1);
  return moves.slice(
    0,
    Math.max(0, Math.min(root?.length ?? lastOwn, lastOwn)),
  );
}
