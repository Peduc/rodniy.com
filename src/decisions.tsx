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
function Metric({n,d,kind}:{n:number;d:number;kind:string}) {
  return <div className={"stat-value "+kind}>
    <b>{percent(n,d)}</b>
    {d>0 && <><span><i style={{width:100*n/d+"%"}}/></span></>}
  </div>;
}
function sequence(item:Decision) {
  return item.sans.map((san,i)=>(i%2?"":(i/2+1)+". ")+san).join(" ");
}

function Comparison({item,onTrain}:{item:Decision;onTrain:(path:string[])=>void}) {
  const [global,setGlobal]=useState<Sample>();
  const [error,setError]=useState(false);
  const [all,setAll]=useState(false);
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
  const extras=(global?.moves||[]).filter(m=>!item.choices.some(c=>c.uci===m.uci)).sort((a,b)=>b.count-a.count);
  const combined=[...rows,...extras.map(other=>({other,local:undefined,san:other.san}))];
  const shown=all ? combined : combined.slice(0,Math.max(5,rows.length));
  const recommendation=item.recommendations[0]?.[0];
  return <>
    <div className="compare-title"><h3>{sequence(item)}</h3>
      <PlayButton label={"Тренироваться после "+sequence(item)} onClick={()=>onTrain(item.path)}/>
    </div>
    <div className="compare-summary">
      <div><small>Ваши победы</small><strong>{percent(item.wins,item.finished)}</strong></div>
      <div><small>Победы на Lichess</small><strong>{global ? percent(global[side],global.total) : "—"}</strong></div>
      <div><small>Оптимальность</small><strong>{percent(item.best,item.analyzed)}</strong></div>
      <div><small>Лучший ход</small><strong>{recommendation || "—"}</strong></div>
    </div>
    <p className="subtle">За {side==="white"?"белых":"чёрных"} · {global ? "Lichess · все рейтинги и контроли" : error ? "Lichess недоступен" : "Загружаем Lichess…"}
      {error && <button onClick={()=>setAttempt(n=>n+1)}>Повторить</button>}</p>
    <div className="compare-head"><span>Ход</span><span>Частота</span><span>Победы</span><span>Оптимальность</span></div>
    {shown.map(({san,local,other})=><div key={san} className="compare-row">
      <div className="compare-san"><strong>{san}</strong>
        {local?.errors ? <small>Ошибки · {percent(local.errors,local.analyzed)}</small> : null}</div>
      <div className="compare-pair"><small>Частота</small>
        <Metric n={local?.games||0} d={item.games} kind="mine"/>
        <Metric n={other?.count||0} d={other ? global!.total : 0} kind="world"/>
      </div>
      <div className="compare-pair"><small>Победы</small>
        <Metric n={local?.wins||0} d={local?.finished||0} kind="mine"/>
        <Metric n={other?.[side]||0} d={other?.count||0} kind="world"/>
      </div>
      <div className="compare-opt"><small>Оптимальность</small>
        <Metric n={local?.best||0} d={local?.analyzed||0} kind="optimal"/>
      </div>
    </div>)}
    {(all || shown.length<combined.length) && <button onClick={()=>setAll(!all)}>{all?"Свернуть":"Все ходы · "+combined.length}</button>}
    <details className="compare-info"><summary>Как читать показатели</summary>
      <p>Частота показывает долю партий с этим ходом в выбранной позиции. Победы считаются после хода за ваш цвет. Ничьи входят в число завершённых партий.</p>
      <p>Оптимальность показывает, как часто ваш ход совпал с первым выбором Stockfish в разобранных партиях. Вверху указан самый частый совет движка. Ошибки включают неточности.</p>
      <p>Ваши партии отобраны по порядку ходов. Lichess объединяет партии, пришедшие к той же позиции. Прочерк означает, что данных нет.</p>
      {item.recommendations.length>1 && <p>Выбор Stockfish · {item.recommendations.map(([m,n])=>m+" ("+percent(n,item.analyzed)+")").join(", ")}</p>}
    </details>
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
      <div className="branch-heading"><h3>Ключевые ветки</h3><div className="branch-pair"><b>Вы</b><span>Lichess</span></div></div>
      <div className="branch-grid branch-labels"><span>Ветка</span><span>Частота</span><span>Победы</span><span>Точность</span></div>
      {rows.map(({b,name,total,lowWins,lowAccuracy,frequency,victories},i)=>
        <div className="branch-grid" key={i} data-weak={!!(lowWins||lowAccuracy)}>
          <button className="branch-name" onClick={()=>{select(i);setIndex(0)}}>{name} ›</button>
          <div className="branch-pair"><b>{percent(b.games,total)}</b><span>{frequency}</span></div>
          <div className="branch-pair"><b data-low={!!lowWins}>{percent(b.wins,b.finished)}</b><span>{victories}</span></div>
          <b data-low={lowAccuracy}>{percent(b.best,b.analyzed)}</b>
          <PlayButton label={"Тренировать "+name} onClick={()=>onTrain(b.positions[0].path)}/>
        </div>)}
      {weak && <p className="branch-priority"><b>{weak.name}</b> · {weak.lowWins?"победы реже, чем на Lichess":""}{weak.lowWins&&weak.lowAccuracy?", ":""}{weak.lowAccuracy?"точность ниже вашей средней по дебюту":""}</p>}
      <p className="subtle">Точность — совпадение с первым выбором Stockfish за первые четыре ваших хода в ветке. Красным отмечено отставание от ориентира на 5 п. п. и больше при достаточной выборке.</p>
      {Object.values(samples).includes(null)&&<button onClick={()=>{setSamples({});setRetry(retry+1)}}>Загрузить Lichess повторно</button>}
    </div>}
  </section>;
}
