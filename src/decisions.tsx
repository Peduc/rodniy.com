import { useEffect, useState } from "react";
import { Chess } from "chess.js";
import { playUci } from "../shared/chess";
import type { openingDecisions } from "../shared/decisions";
import { api } from "./api";
import { PlayButton } from "./personal-branches";

type Decision = ReturnType<typeof openingDecisions>[number];
type GlobalMove = {uci:string; san:string; count:number; white:number; black:number};
type Sample = {total:number; white:number; black:number; moves:GlobalMove[]};
const compact = new Intl.NumberFormat("ru-RU",{notation:"compact",maximumFractionDigits:1});
const percent = (n:number,d:number) => {
  if (!d) return "—";
  const p=100*n/d;
  return p>0 && p<0.1 ? "<0,1%" : p.toLocaleString("ru-RU",{maximumFractionDigits:1})+"%";
};
function Metric({n,d,kind}:{n:number;d:number;kind:string}) {
  return <div className={"stat-value "+kind} title={d ? n.toLocaleString("ru-RU")+" из "+d.toLocaleString("ru-RU") : "Нет данных"}>
    <b>{percent(n,d)}</b>
    {d>0 && <><span><i style={{width:100*n/d+"%"}}/></span><small>{compact.format(n)} из {compact.format(d)}</small></>}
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
    const timer=setTimeout(()=>api("/explorer?"+new URLSearchParams({fen,ratings:"0,1000,1200,1400,1600,1800,2000,2200,2500",speeds:"ultraBullet,bullet,blitz,rapid,classical,correspondence"}))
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
    <p className="subtle">За {side==="white"?"белых":"чёрных"} · Ваших партий {item.games} · {global ? "Lichess "+compact.format(global.total)+" партий, все рейтинги и контроли" : error ? "Lichess недоступен" : "Загружаем Lichess…"}
      {error && <button onClick={()=>setAttempt(n=>n+1)}>Повторить</button>}</p>
    <div className="compare-head"><span>Ход</span><span>Частота</span><span>Победы</span><span>Оптимальность</span></div>
    {shown.map(({san,local,other})=><div key={san} className="compare-row">
      <div className="compare-san"><strong>{san}</strong>
        {local?.errors ? <small>Ошибок {local.errors}</small> : null}</div>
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
      {item.recommendations.length>1 && <p>Выбор Stockfish · {item.recommendations.map(([m,n])=>m+" ("+n+")").join(", ")}</p>}
    </details>
  </>;
}

export function Decisions({id,onTrain}:{id:string;onTrain:(path:string[])=>void}) {
  const [items,setItems]=useState<Decision[]>();
  const [index,setIndex]=useState(0);
  const [error,setError]=useState("");
  useEffect(()=>{
    let active=true;
    api("/repertoires/"+id+"/decisions").then(data=>{if(active)setItems(data)}).catch(e=>{if(active)setError(e.message)});
    return ()=>{active=false};
  },[id]);
  return <section className="panel decisions">
    {error ? <p role="alert">{error}</p> : !items ? <p>Собираем позиции…</p> : !items.length ?
      <p>В ваших партиях пока нет ответов в этом дебюте.</p> : <>
      <div className="compare-picker">
        <select aria-label="Развилка" value={index} onChange={e=>setIndex(Number(e.target.value))}>
          {items.map((item,i)=><option key={i} value={i}>№ {i+1} · {item.sans.slice(-3).join(" ")} · партий {item.games} · ошибок {item.errors}</option>)}
        </select>
        <button aria-label="Предыдущая развилка" disabled={!index} onClick={()=>setIndex(index-1)}>←</button>
        <button aria-label="Следующая развилка" disabled={index===items.length-1} onClick={()=>setIndex(index+1)}>→</button>
      </div>
      <Comparison key={index} item={items[index]} onTrain={onTrain}/>
    </>}
  </section>;
}
