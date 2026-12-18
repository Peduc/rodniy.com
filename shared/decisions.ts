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
    .slice(0, practice ? 40 : 12)
    .map(({ choices, recommendations, ...item }) => ({
      ...item,
      choices: [...choices]
        .map(([san, counts]) => ({ san, ...counts }))
        .sort((a, b) => b.games - a.games),
      recommendations: [...recommendations].sort((a, b) => b[1] - a[1]),
    }));
}

export type Branch = ReturnType<typeof counter> & {
  path:string[];
  sans:string[];
  total:number;
  children:Branch[];
  positions:{path:string[]}[];
};

// Sibling frequencies share a denominator. Count each game once per prefix,
// but accumulate the player's analyzed decisions from this prefix onwards.
export function branchOverview(rows: Played[], roots:string[][], color:string) {
  const groups=new Map<string,Branch[]>();
  const errors=new Map<string,number>();
  for(let from=0;from<rows.length;){
    let end=from+1;
    while(end<rows.length && rows[end].game_id===rows[from].game_id) end++;
    const game=rows.slice(from,end);
    from=end;
    const moves=game.map(m=>m.uci);
    const root=roots.find(r=>insideOpening(r,moves));
    if(!root || game.length<=root.length+1)continue;
    const key=root.join(" ");
    let siblings=groups.get(key)??[];
    groups.set(key,siblings);
    const ancestors:Branch[]=[];
    for(let i=root.length;i<Math.min(game.length,root.length+8);i++){
      const row=game[i];
      if(row.color!==color && i+1===game.length)break;
      let node:Branch|undefined=siblings.find(n=>n.path[i]===row.uci);
      if(!node){
        node={...counter(),path:moves.slice(0,i+1),sans:game.slice(0,i+1).map(m=>m.san),
          total:0,children:[],positions:[]};
        siblings.push(node);
      }
      ancestors.push(node);
      siblings=node.children;
      const tally=counter();
      count(tally,{...row,color});
      node.games++;
      node.wins+=tally.wins;
      node.finished+=tally.finished;
      if(row.color!==color)continue;
      const path=moves.slice(0,i);
      const position=path.join(" ");
      errors.set(position,(errors.get(position)??0)+tally.errors);
      for(const parent of ancestors){
        parent.analyzed+=tally.analyzed;
        parent.best+=tally.best;
        parent.errors+=tally.errors;
        const prior=parent.positions[0];
        if(!prior || errors.get(position)!>(errors.get(prior.path.join(" "))??0))parent.positions=[{path}];
      }
    }
  }
  function rank(nodes:Branch[]):Branch[]{
    const total=nodes.reduce((sum,n)=>sum+n.games,0);
    return nodes.sort((a,b)=>b.games-a.games).map(b=>({...b,total,children:rank(b.children).slice(0,5)}));
  }
  return [...groups.values()].flatMap(rank).sort((a,b)=>b.games-a.games);
}
