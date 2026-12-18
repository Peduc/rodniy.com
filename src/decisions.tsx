import { useEffect, useState } from "react";
import { Chess } from "chess.js";
import { playUci } from "../shared/chess";
import type { Branch } from "../shared/decisions";
import { api } from "./api";
import { PlayButton } from "./personal-branches";


type GlobalMove = {uci:string; san:string; count:number; white:number; black:number};
type Sample = {total:number; white:number; black:number; moves:GlobalMove[]};
const explorer=(fen:string)=>api("/explorer?"+new URLSearchParams({fen,ratings:"0,1000,1200,1400,1600,1800,2000,2200,2500",speeds:"ultraBullet,bullet,blitz,rapid,classical,correspondence"}));
const percent = (n:number,d:number) => {
  if (!d) return "—";
  const p=100*n/d;
  return p>0 && p<0.1 ? "<0,1%" : p.toLocaleString("ru-RU",{maximumFractionDigits:1})+"%";
};

type Train = (path:string[])=>void;
const rootKey=(b:Branch)=>b.path.slice(0,-1).join(" ");
function nameOf(b:Branch, london:boolean) {
  const n=b.sans.length;
  return (london ? b.sans.slice(-3,-1).join(" ")+" ":"")+Math.ceil(n/2)+(n%2?".":"…")+b.sans[n-1];
}

function Breakdown({items,side,onTrain,depth=0,london=false}:{
  items:Branch[];side:"white"|"black";onTrain:Train;depth?:number;london?:boolean;
}) {
  const [expanded,expand]=useState("");
  const [samples,setSamples]=useState<Record<string,Sample|null>>({});
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let active=true;
    const roots=new Set(items.map(rootKey));
    const timer=setTimeout(async()=>{
      for(const key of roots){
        if(!active) return;
        const board=new Chess();
        for(const move of key.split(" ")) playUci(board,move);
        const data=await explorer(board.fen()).then(r=>r.data).catch(()=>null);
        if(active)setSamples(old=>({...old,[key]:data}));
      }
    },200);
    return ()=>{active=false;clearTimeout(timer)};
  },[items,retry]);
  const rows=items.map(b=>{
    const sample=samples[rootKey(b)];
    const move=sample?.moves.find(m=>m.uci===b.path.at(-1));
    const missing=sample===undefined?"…":"—";
    const gap=move?.count && b.finished ? Math.round(1000*(b.wins/b.finished-move[side]/move.count))/10:null;
    const delta=gap===null?missing:(gap<0?"−":gap>0?"+":"")+Math.abs(gap).toLocaleString("ru-RU");
    return {b,name:nameOf(b,london),gap,delta,frequency:move?percent(move.count,sample!.total):missing,
      victories:move?percent(move[side],move.count):missing};
  });
  const weak=rows.filter(r=>r.b.finished>=10 && r.gap!==null && r.gap<0).sort((a,b)=>a.gap!-b.gap!)[0];
  return <>
    {depth===0 && <div className="branch-heading">
      <h3>Ключевые ветки</h3>
      {weak && <span>Отставание по победам · <b>{weak.name}</b> · {weak.delta} п. п.</span>}
    </div>}
    {depth===0 && <div className="branch-grid branch-labels">
      <span>Ветка</span>
      {["Частота","Победы"].map(label=><div key={label}>{label}<div className="branch-pair"><b>Вы</b><span>Lichess</span></div></div>)}
      <span>Разница<small>п. п.</small></span><span>Точность</span><span/>
    </div>}
    {rows.map(({b,name,frequency,victories,delta,gap})=>{
      const key=b.path.join(" ");
      const open=expanded===key;
      return <div key={key}>
        <div className="branch-grid" data-open={open}>
          <div style={{paddingLeft:Math.min(depth,3)*6}}>
            {b.children.length?<button className="branch-name" aria-expanded={open} onClick={()=>expand(open?"":key)}>
              <span aria-hidden="true">{open?"⌄":"›"}</span> {name}
            </button>:<span>{name}</span>}
          </div>
          <div className="branch-pair"><b>{percent(b.games,b.total)}</b><span>{frequency}</span></div>
          <div className="branch-pair"><b>{percent(b.wins,b.finished)}</b><span>{victories}</span></div>
          <span data-low={gap!==null && gap<0}>{delta}</span>
          <span>{percent(b.best,b.analyzed)}</span>
          <PlayButton label={"Тренировать "+name} onClick={()=>onTrain(b.positions[0].path)}/>
        </div>
        {open && <div className="branch-children">
          <Breakdown items={b.children} side={side} onTrain={onTrain} depth={depth+1}/>
        </div>}
      </div>;
    })}
    {Object.values(samples).includes(null)&&<button onClick={()=>{setSamples({});setRetry(retry+1)}}>Загрузить Lichess повторно</button>}
  </>;
}

export function Decisions({id,onTrain}:{id:string;onTrain:Train}) {
  const [items,setItems]=useState<Branch[]>();
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    api("/repertoires/"+id+"/decisions?overview=1").then(data=>{if(active)setItems(data.slice(0,5))}).catch(e=>{if(active)setError(e.message)});
    return ()=>{active=false};
  },[id]);
  return <section className="panel decisions">
    {error ? <p role="alert">{error}</p> : !items ? <p>Собираем позиции…</p> : !items.length ?
      <p>В ваших партиях пока нет ответов в этом дебюте.</p> : <div className="branch-overview">
      <Breakdown items={items} side={items[0].path.length%2?"black":"white"} london={id==="london"} onTrain={onTrain}/>
      <p className="subtle">Разница — ваш процент побед минус Lichess за тот же цвет. Точность — доля совпадений со Stockfish в ветке. Нажмите на ход, чтобы раскрыть продолжения.</p>
    </div>}
  </section>;
}
