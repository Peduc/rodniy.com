import { createHash } from "node:crypto";
import { Chess } from "chess.js";
import { all, one, setting } from "./db.ts";
import { openingReferences } from "../shared/openings.ts";
import { uci } from "../shared/chess.ts";
import { insideOpening } from "../shared/opening-map.ts";
import { rushLearning, rushPositions, rushWeight } from "../shared/rush.ts";
const positionKey = (fen:string) => fen.split(" ",4).join(" ");
const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0,20);
const roots = openingReferences.map(r => { const c=new Chess(); c.loadPgn(r.pgn); return {...r, path:c.history({verbose:true}).map(uci)}; }).sort((a,b)=>b.path.length-a.path.length);
function buildCatalog() {
  const games = all("SELECT id,color,opening,source FROM games WHERE owner=? ORDER BY date DESC",setting("owner",""));
  const rows = all("SELECT m.game_id,m.uci,m.san,m.fen,m.color FROM moves m JOIN games g ON g.id=m.game_id WHERE g.owner=? AND m.ply<=25 ORDER BY m.game_id,m.ply",setting("owner",""));
  const paths = new Map<string,Array<{uci:string;san:string;fen:string;color:string}>>();
  for(const m of rows) { const p=paths.get(m.game_id)||[];p.push(m);paths.set(m.game_id,p); }
  const analysis = all("SELECT a.game_id,a.ply,a.result FROM analysis a JOIN games g ON g.id=a.game_id WHERE g.owner=? AND a.ply<=25",setting("owner",""));
  const losses = new Map(analysis.map(a => { const r=JSON.parse(a.result); return [a.game_id+":"+a.ply, r.category === "allowed-mate" || r.category === "missed-mate" ? 1000 : r.cpLoss || 0]; }));
  const frequency=new Map<string,{count:number;analyzed:number;errors:number;loss:number;gameId:string}>();
  for(const game of games) {
    const visited=new Set<string>();
    // The next recorded move already contains the FEN after the previous move.
    for(const [i,m] of (paths.get(game.id)||[]).slice(1).entries()) {
      if(m.color!==game.color) continue;
      const key=m.fen.split(" ",4).join(" "); if(visited.has(key)) continue;visited.add(key);
      const f=frequency.get(key)||{count:0,analyzed:0,errors:0,loss:0,gameId:game.id};
      const loss=Number(losses.get(game.id+":"+(i+2))||0);
      f.count++;if(losses.has(game.id+":"+(i+2))) f.analyzed++;if(loss>=50) f.errors++;if(loss>f.loss){f.loss=loss;f.gameId=game.id;}frequency.set(key,f);
    }
  }

  const groups=new Map<string,any>();
  for(const game of games) {
    const moves=paths.get(game.id)||[];
    const path=moves.slice(0,24).map(m=>m.uci);
    if(path.length<5) continue;
    const reference=roots.find(r=>insideOpening(r.path,path));
    const root=reference?.path||path.slice(0,4);
    const id=hash((reference?.id||root.join(" "))+game.color);
    const group=groups.get(id)||{id,name:reference?.name||game.opening||"Другой дебют",color:game.color,count:0,totalGames:games.length,variants:new Map()};
    group.count++;
    const prefix=path.slice(0,root.length+1), variantId=hash(prefix.join(" "));
    const sans=moves.slice(0,prefix.length).map(m=>m.san);
    const variant=group.variants.get(variantId)||{id:variantId,name:sans.join(" "),count:0,prepared:false,positions:new Map()};
    variant.count++;
    for(let i=prefix.length-1;i<path.length;i++) {
      const next=moves[i+1];
      if(!next || next.color!==game.color) continue;
      const key=next.fen.split(" ",4).join(" ");
      const p=variant.positions.get(key)||{fen:next.fen,last:path[i],ply:i+1,count:0,loss:0,gameId:game.id};
      p.count++;
      const loss=Number(losses.get(game.id+":"+(i+2))||0);
      if(loss>p.loss) {p.loss=loss;p.gameId=game.id;}
      variant.positions.set(key,p);
    }
    group.variants.set(variantId,variant);groups.set(id,group);
  }
  for(const r of all("SELECT * FROM repertoires")) {
    const ref=roots.find(x=>x.id===r.id);
    if(!ref) continue;
    const id=hash(r.id+r.color);
    const group=groups.get(id)||{id,name:r.name,color:r.color,count:0,totalGames:games.length,variants:new Map()};
    for(const line of all("SELECT * FROM lines WHERE repertoire_id=?",r.id)) {
      const path=JSON.parse(line.moves);
      const positions=rushPositions(ref.path,[path],r.color).map(p=>({...p,count:0,loss:0}));
      if(positions.length) group.variants.set(line.id,{id:line.id,name:line.name,count:0,prepared:true,positions:new Map(positions.map(p=>[positionKey(p.fen),p]))});
    }
    groups.set(id,group);
  }
  return [...groups.values()].map(g=>({...g,variants:[...g.variants.values()].map((v:any)=> ({...v,positions:[...v.positions.values()].map((p:any)=>({...p,...(frequency.get(positionKey(p.fen))||{count:0,analyzed:0,errors:0,loss:0})}))})).filter(v=>v.positions.length).sort((a,b)=>b.count-a.count)})).filter(g=>g.variants.length).sort((a,b)=>b.count-a.count);
}
let cached:any[]=[];
let cacheKey="";
let cachedAt=0;
export function rushCatalog() {
  const key=JSON.stringify([setting("owner",""),one("SELECT count(*) n,max(date) latest FROM games"),one("SELECT count(*) n FROM analysis"),all("SELECT id,moves FROM lines")]);
  if(key!==cacheKey && Date.now()-cachedAt>30000 || !cached.length) {cached=buildCatalog();cacheKey=key;cachedAt=Date.now();}
  const attempts=all("SELECT * FROM rush_attempts ORDER BY created");
  const history=new Map<string,any[]>();
  for(const a of attempts){const key=a.repertoire_id+":"+a.variant;const list=history.get(key)||[];list.push(a);history.set(key,list);}
  return cached.map(g=>({...g,variants:g.variants.map((v:any)=> {
    const rows=history.get(g.id+":"+v.id)||[];
    return {...v,progress:rushLearning(v.positions,rows),positions:v.positions.map((p:any)=>{
      const recent=rows.filter(a=>positionKey(a.fen)===positionKey(p.fen)).slice(-8);
      return {...p,rushMistakes:recent.filter(a=>!a.correct||a.assisted).length,rushSuccesses:recent.filter(a=>a.correct&&!a.assisted).length,weight:rushWeight(p.count,p.loss,recent,p.ply)};
    })};
  })}));
}
