import { Chess } from "chess.js";
import { playUci } from "./chess.ts";
import { insideOpening } from "./opening-map.ts";

// All FENs in the catalogue are already canonical chess.js output.
const positionKey = (fen: string) => fen.split(" ", 4).join(" ");

export function rushPositions(root: string[], paths: string[][], color: string) {
  const positions = new Map<string, { fen: string; last?: string; ply: number }>();
  for (const path of paths) {
    if (!insideOpening(root, path)) continue;
    const c = new Chess();
    for (let i = 0; i < Math.min(path.length, 30); i++) {
      try { playUci(c, path[i]); } catch { break; }
      if (i + 1 >= root.length && c.turn() === color && !c.isGameOver())
        positions.set(positionKey(c.fen()), { fen: c.fen(), last: path[i], ply: i + 1 });
    }
  }
  return [...positions.values()];
}

export type RushAttempt = { correct: number; assisted: number; fen: string; variant: string; created: number };
export function rushLearning(positions: { fen: string }[], attempts: RushAttempt[]) {
  const keys = new Set(positions.map(p => positionKey(p.fen)));
  const byPosition = new Map<string, RushAttempt[]>();
  for (const a of attempts) {
    const key = positionKey(a.fen);
    if (!keys.has(key)) continue;
    const list = byPosition.get(key) || []; list.push(a); byPosition.set(key, list);
  }
  let learned = 0, repeat = 0;
  for (const rows of byPosition.values()) {
    rows.sort((a,b) => a.created-b.created);
    const last = rows.at(-1)!;
    if (!last.correct || last.assisted) repeat++;
    else if (rows.filter(a => a.correct && !a.assisted).length >= 2) learned++;
  }
  return { total: keys.size, seen: byPosition.size, learned, repeat,
    state: repeat ? "repeat" : learned === keys.size && keys.size ? "learned" : byPosition.size ? "learning" : "new" };
}

// Frequency anchors selection; recent failures and severe real-game losses increase priority.
export function rushWeight(count: number, cpLoss: number, attempts: Pick<RushAttempt,"correct"|"assisted">[], ply=6) {
  const failures = attempts.filter(a=>!a.correct || a.assisted).length;
  const success = attempts.filter(a=>a.correct && !a.assisted).length;
  return Math.max(1,count) * (1 + Math.min(5,Math.max(0,cpLoss)/100) + failures*2) / (1+success*.4) / Math.pow(1+Math.max(0,ply-6)/4,2);
}
export function weightedRush<T>(items:T[], weight:(item:T)=>number, random=Math.random):T {
  if(!items.length) throw new Error("Нет позиций для тренировки.");
  let target=random()*items.reduce((sum,item)=>sum+weight(item),0);
  return items.find(item=>(target-=weight(item))<0)||items[items.length-1];
}
export function chooseRush(groups:any[], previous?:string, groupId="", variantId="", seen=new Set<string>(), draw=0) {
  const entries=groups.filter(g=>!groupId||g.id===groupId).flatMap(g=>g.variants.filter((v:any)=>!variantId||v.id===variantId).flatMap((v:any)=>v.positions.map((p:any)=>({group:g,variant:v,position:p,key:g.id+":"+v.id+":"+positionKey(p.fen)}))));
  const priority=(p:any)=>((p.errors||0)+2*(p.rushMistakes||0))/(1+.25*(p.rushSuccesses||0));
  const ranked=entries.sort((a,b)=>priority(b.position)-priority(a.position)||(b.position.count||0)-(a.position.count||0)||a.position.ply-b.position.ply||b.position.weight-a.position.weight||a.key.localeCompare(b.key));
  // A transposed or duplicated line must not multiply a position's chance of selection.
  const unique=(items:typeof entries)=>{const keys=new Set<string>();return items.filter(x=>{const key=positionKey(x.position.fen);if(keys.has(key))return false;keys.add(key);return true;});};
  const personal=unique(ranked.filter(x=>!x.variant.prepared)).slice(0,24);
  const prepared=unique(ranked.filter(x=>x.variant.prepared)).slice(0,24);
  const pool=personal.length && prepared.length ? (draw%5===4?prepared:personal) : personal.length?personal:prepared;
  if(!pool.length) throw new Error("Нет позиций для тренировки.");
  const distinct=pool.filter(x=>!previous?.endsWith(":"+positionKey(x.position.fen)));
  const candidates=distinct.length?distinct:pool;
  return candidates.find(x=>!seen.has(positionKey(x.position.fen)))||candidates[0];
}
