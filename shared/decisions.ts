import { insideOpening } from "./opening-map.ts";

type Played = {
  game_id: string;
  uci: string;
  san: string;
  color: string;
  best?: string;
  suggestion?: string;
  severity?: string;
  result?: string;
};

function counter() {
  return { games: 0, wins: 0, finished: 0, analyzed: 0, best: 0, errors: 0 };
}
function count(tally: ReturnType<typeof counter>, row: Played) {
  tally.games++;
  if (row.result === "1-0" || row.result === "0-1" || row.result === "1/2-1/2") {
    tally.finished++;
    if (row.result === (row.color === "w" ? "1-0" : "0-1")) tally.wins++;
  }
  if (!row.best || !row.suggestion || row.best === "(none)") return;
  tally.analyzed++;
  if (row.uci === row.best) tally.best++;
  if (row.severity) tally.errors++;
}

function position(path: string[], sans: string[]) {
  return {
    ...counter(),
    path: [...path],
    sans: [...sans],
    choices: new Map<string, ReturnType<typeof counter> & {uci:string}>(),
    recommendations: new Map<string, number>(),
  };
}

// Rows arrive ordered by game and ply. Only compare decisions after the opening.
export function openingDecisions(
  rows: Played[],
  roots: string[][],
  color: string,
  practice = false,
  limit = practice ? 40 : 12,
) {
  const positions = new Map<string, ReturnType<typeof position>>();
  let id = "",
    path: string[] = [],
    sans: string[] = [];
  for (const row of rows) {
    if (row.game_id !== id) {
      id = row.game_id;
      path = [];
      sans = [];
    }
    if (
      row.color === color &&
      roots.some((root) => insideOpening(root, path))
    ) {
      const key = path.join(" ");
      const item = positions.get(key) ?? position(path, sans);
      positions.set(key, item);
      const choice = item.choices.get(row.san) ?? {...counter(),uci:row.uci};
      item.choices.set(row.san, choice);
      count(item, row);
      count(choice, row);
      if (row.best && row.best !== "(none)" && row.suggestion) {
        item.recommendations.set(
          row.suggestion,
          (item.recommendations.get(row.suggestion) ?? 0) + 1,
        );
      }
    }
    path.push(row.uci);
    sans.push(row.san);
  }
  return [...positions.values()]
    .filter((p) => !practice || p.errors > 0)
    .sort(
      (a, b) =>
        (practice
          ? b.errors - a.errors ||
            b.errors / (b.analyzed + 5) - a.errors / (a.analyzed + 5)
          : 0) ||
        b.games - a.games ||
        b.errors - a.errors ||
        a.path.length - b.path.length,
    )
    .slice(0, limit)
    .map(({ choices, recommendations, ...item }) => ({
      ...item,
      choices: [...choices]
        .map(([san, counts]) => ({ san, ...counts }))
        .sort((a, b) => b.games - a.games),
      recommendations: [...recommendations].sort((a, b) => b[1] - a[1]),
    }));
}

// Each game belongs to one branch. Count the player's next four decisions once,
// including rare continuations that would be cut off in the position ranking.
export function branchOverview(rows: Played[], roots: string[][], color: string) {
  type Decision = ReturnType<typeof openingDecisions>[number];
  const groups = new Map<string,Decision[]>();
  for (const item of openingDecisions(rows,roots,color,false,Infinity)) {
    const root = roots.find(r=>insideOpening(r,item.path));
    if (!root || item.path.length > root.length+7) continue;
    const key=item.path.slice(0,root.length+1).join(" ");
    const group=groups.get(key) ?? [];
    group.push(item);
    groups.set(key,group);
  }
  return [...groups.values()].map(group=>{
    const start=group.reduce((a,b)=>a.path.length<=b.path.length?a:b);
    const analyzed=group.reduce((sum,d)=>sum+d.analyzed,0);
    const errors=group.reduce((sum,d)=>sum+d.errors,0);
    const best=group.reduce((sum,d)=>sum+d.best,0);
    group.sort((a,b)=>b.errors-a.errors || b.games-a.games || a.path.length-b.path.length);
    return {path:start.path, wins:start.wins, finished:start.finished, games:start.games, sans:start.sans, analyzed, errors, best, positions:group.slice(0,4)};
  }).sort((a,b)=>b.games-a.games);
}
