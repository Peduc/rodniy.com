import { useEffect, useState } from "react";
import { Chess } from "chess.js";
import { playUci } from "../shared/chess";
import type { branchOverview, openingDecisions } from "../shared/decisions";
import { api } from "./api";
import { PlayButton } from "./personal-branches";

type Decision = ReturnType<typeof openingDecisions>[number];
type GlobalMove = {uci:string; san:string; count:number; white:number; black:number};
type Sample = {total:number; white:number; black:number; moves:GlobalMove[]};
const explorer=(fen:string)=>api("/explorer?"+new URLSearchParams({fen,ratings:"0,1000,1200,1400,1600,1800,2000,2200,2500",speeds:"ultraBullet,bullet,blitz,rapid,classical,correspondence"}));
const percent = (n:number,d:number) => {
  if (!d) return "—";
  const p=100*n/d;
  return p>0 && p<0.1 ? "<0,1%" : p.toLocaleString("ru-RU",{maximumFractionDigits:1})+"%";
};
function Labels({title}:{title:string}) {
  return <div className="branch-grid branch-labels">
    <span>{title}</span>
    {["Частота","Победы"].map(label=><div key={label}>{label}<div className="branch-pair"><b>Вы</b><span>Lichess</span></div></div>)}
    <span>Точность</span>
  </div>;
}
function sequence(item:Decision) {
  return item.sans.map((san,i)=>(i%2?"":(i/2+1)+". ")+san).join(" ");
}

function Comparison({item,onTrain}:{item:Decision;onTrain:(path:string[])=>void}) {
  const [global,setGlobal]=useState<Sample>();
  const [error,setError]=useState(false);

  const [attempt,setAttempt]=useState(0);
  const board=new Chess();
  for(const m of item.path) playUci(board,m);
  const fen=board.fen(), side=board.turn()==="w"?"white":"black";
  useEffect(()=>{
    let active=true;
    setError(false);
    const timer=setTimeout(()=>explorer(fen)
      .then(r=>{if(active)setGlobal(r.data);}).catch(()=>{if(active)setError(true);}),250);
    return ()=>{active=false;clearTimeout(timer)};
  },[fen,attempt]);
  const pool=new Map(global?.moves.map(m=>[m.uci,m]));
  const rows=item.choices.map(local=>({local,other:pool.get(local.uci),san:local.san}));
  const shown=rows.slice(0,5);
  const recommendation=item.recommendations[0]?.[0];
  return <>
    <div className="compare-title"><h3>{sequence(item)}</h3>
      <PlayButton label={"Тренироваться после "+sequence(item)} onClick={()=>onTrain(item.path)}/>
    </div>
    <p>Stockfish рекомендует <b>{recommendation || "—"}</b></p>
    <Labels title="Ваш ход"/>
    {shown.map(({san,local,other})=><div key={san} className="branch-grid">
      <strong>{san}</strong>
      <div className="branch-pair"><b>{percent(local.games,item.games)}</b><span>{percent(other?.count??0,other?global!.total:0)}</span></div>
      <div className="branch-pair"><b>{percent(local.wins,local.finished)}</b><span>{percent(other?.[side]??0,other?.count??0)}</span></div>
      <b>{percent(local.best,local.analyzed)}</b>
    </div>)}
    <p className="subtle">Ваши самые частые ходы. Точность — доля совпадений с первым выбором Stockfish.</p>
    {error && <button onClick={()=>setAttempt(n=>n+1)}>Повторить запрос Lichess</button>}
  </>;
}

export function Decisions({id,onTrain}:{id:string;onTrain:(path:string[])=>void}) {
  const [items,setItems]=useState<ReturnType<typeof branchOverview>>();
  const [selected,select]=useState<number>();
  const [index,setIndex]=useState(0);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    api("/repertoires/"+id+"/decisions?overview=1").then(data=>{if(active)setItems(data)}).catch(e=>{if(active)setError(e.message)});
    return ()=>{active=false};
  },[id]);
  const [samples,setSamples]=useState<Record<string,Sample|null>>({});
  const [retry,setRetry]=useState(0);
  const rootKey=(path:string[])=>path.slice(0,-1).join(" ");
  useEffect(()=>{
    if(!items) return;
    let active=true;
    const roots=new Set(items.slice(0,5).map(b=>rootKey(b.path)));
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
  const branch=selected===undefined ? undefined : items?.[selected];
  if(branch) return <section className="panel decisions">
    <div className="compare-picker">
      <button onClick={()=>select(undefined)}>← Все ветки</button>
      {branch.positions.map((p,i)=><button key={i} aria-pressed={index===i}
        onClick={()=>setIndex(i)}>{p.sans.at(-1)}</button>)}
    </div>
    <Comparison key={index} item={branch.positions[index]} onTrain={onTrain}/>
  </section>;
  const top=items?.slice(0,5) ?? [];
  const analyzed=items?.reduce((sum,b)=>sum+b.analyzed,0)??0;
  const average=(items?.reduce((sum,b)=>sum+b.best,0)??0)/analyzed;
  const rows=top.map(b=>{
    const key=rootKey(b.path);
    const total=items!.reduce((n,x)=>n+(rootKey(x.path)===key?x.games:0),0);
    const sample=samples[key];
    const move=sample?.moves.find(m=>m.uci===b.path.at(-1));
    const n=b.sans.length;
    const name=(id==="london"?b.sans.slice(-3,-1).join(" ")+" ":"")+Math.ceil(n/2)+(n%2?". ":"…")+b.sans[n-1];
    const wins=move?.[n%2?"black":"white"]??0;
    const lowWins=b.finished>=10 && move && move.count>=10 && wins/move.count-b.wins/b.finished>=.05;
    const lowAccuracy=b.games>=10 && b.analyzed>=10 && average-b.best/b.analyzed>=.05;
    const missing=sample===undefined?"…":"—";
    return {b,name,total,lowWins,lowAccuracy,frequency:move?percent(move.count,sample!.total):missing,
      victories:move?percent(wins,move.count):missing};
  });
  const weak=rows.find(r=>r.lowAccuracy||r.lowWins);
  return <section className="panel decisions">
    {error ? <p role="alert">{error}</p> : !items ? <p>Собираем позиции…</p> : !items.length ?
      <p>В ваших партиях пока нет ответов в этом дебюте.</p> : <div className="branch-overview">
      <h3>Ключевые ветки</h3>
      <Labels title="Ветка"/>
      {rows.map(({b,name,total,lowWins,lowAccuracy,frequency,victories},i)=>
        <div className="branch-grid" key={i}>
          <button className="branch-name" onClick={()=>{select(i);setIndex(0)}}>{name} ›</button>
          <div className="branch-pair"><b>{percent(b.games,total)}</b><span>{frequency}</span></div>
          <div className="branch-pair"><b data-low={!!lowWins}>{percent(b.wins,b.finished)}</b><span>{victories}</span></div>
          <b data-low={lowAccuracy}>{percent(b.best,b.analyzed)}</b>
          <PlayButton label={"Тренировать "+name} onClick={()=>onTrain(b.positions[0].path)}/>
        </div>)}
      {weak && <p className="branch-priority"><b>{weak.name}</b> · {weak.lowWins?"победы реже, чем на Lichess":""}{weak.lowWins&&weak.lowAccuracy?", ":""}{weak.lowAccuracy?"точность ниже вашей средней по дебюту":""}</p>}
      <p className="subtle">Точность — совпадение с первым выбором Stockfish за первые четыре ваших хода в ветке. Стрелка отмечает отставание на 5 п. п. от Lichess по победам или от вашей средней точности по дебюту (минимум 10 партий).</p>
      {Object.values(samples).includes(null)&&<button onClick={()=>{setSamples({});setRetry(retry+1)}}>Загрузить Lichess повторно</button>}
    </div>}
  </section>;
}
