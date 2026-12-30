import { courseEntry } from "./curriculum.ts";
import { Chess } from "chess.js";
import { openingReferences } from "./openings";
import { positionKey, playUci, uci } from "./chess";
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

export function lessonOffset(id: string, color: string, lesson: { id: string; moves: string[] }) {
  return courseEntry(lesson.id)?.video?.start ?? preparedStart(id, lesson.moves, color).length;
}

// Count only the player's turns from the actual entry point. "Play on" can
// start one ply before the player's turn, when the opponent still has to reply.
export function lessonSeries(
  line: { id: string; moves: string[] }, color: string, start: number,
  regularLength: number | null, videoLength: number | null,
) {
  const first = start % 2 === (color === "w" ? 0 : 1) ? start : start + 1;
  const available = Math.max(0, Math.ceil((line.moves.length - first) / 2));
  const video = !!courseEntry(line.id)?.video;
  const limit = video || regularLength === null ? Math.min(available, videoLength ?? available) : regularLength;
  return { video, available, limit };
}

export function lessonProgress(id:string, color:string, lesson:{id:string;moves:string[]},
  recalled:{line_id:string;position:string;played:string}[]) {
  const start=lessonOffset(id,color,lesson);
  const seen=new Set(recalled.filter(r=>r.line_id===lesson.id).map(r=>r.position+" "+r.played));
  const board=new Chess();
  let done=0, total=0;
  for(const [i,move] of lesson.moves.entries()){
    if(i>=start && board.turn()===color){
      total++;
      if(seen.has(positionKey(board.fen())+" "+move)) done++;
    }
    playUci(board,move);
  }
  return {done,total,percent:total?Math.round(100*done/total):0};
}
