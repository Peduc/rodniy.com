import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Board } from "./Board";
import { Piece } from "./Piece";
import { api } from "./api";
import { playUci, positionKey } from "../shared/chess";
import { chooseRush } from "../shared/rush";

const labels:Record<string,string>={new:"Не начато",learning:"Изучаю",repeat:"Повторить",learned:"Закреплено"};
// Serialize coach requests so rapid card changes cannot start competing engine searches.
let engineQueue:Promise<any>=Promise.resolve();
const cache=new Map<string,any>();
function coach(fen:string, valid:()=>boolean) {
  const job=engineQueue.catch(()=>{}).then(async()=>{
    if(!valid()) return null;
    if(cache.has(fen)) return cache.get(fen);
    const result=await api("/coach",{fen},undefined,120000);
    if(cache.size>250) cache.clear();cache.set(fen,result.best);return result.best;
  });engineQueue=job;return job;
}
export function OpeningRush() {
  const [groups,setGroups]=useState<any[]>([]), [card,setCard]=useState<any>(null);
  const [fen,setFen]=useState(""),[last,setLast]=useState<string>();
  const [phase,setPhase]=useState("loading"),[error,setError]=useState(""),[saveError,setSaveError]=useState("");
  const [message,setMessage]=useState(""),[correction,setCorrection]=useState<string>();
  const [done,setDone]=useState(0),[limit,setLimit]=useState(3),[score,setScore]=useState(0);
  const [filter,setFilter]=useState(""),[mapId,setMapId]=useState(""),[hint,setHint]=useState(false);
  const [serial,setSerial]=useState(0),[loading,setLoading]=useState(true);
  const generation=useRef(0),catalog=useRef<any[]>([]),current=useRef<any>(null),best=useRef<any>(null);
  const lock=useRef(true),assisted=useRef(false),recorded=useRef(false),steps=useRef(0),roundLimit=useRef(3);
  const pending=useRef<any[]>([]),swipe=useRef(0),seen=useRef(new Set<string>()),draw=useRef(0);
  const refresh=async()=>{const data=await api("/rush/positions");catalog.current=data;setGroups(data);return data;};
  useEffect(()=>{
    let alive=true;
    refresh().then(data=>{if(alive){setLoading(false);if(data.length) void next(data);else setPhase("empty");}}).catch(e=>{if(alive){setError(e.message);setLoading(false);}});
    return()=>{alive=false;generation.current++;};
  },[]);
  async function prepare(position:string,token:number){
    const result=await coach(position,()=>token===generation.current);
    if(token!==generation.current||!result)return;
    best.current=result;lock.current=false;setPhase("playing");
  }
  async function next(data=catalog.current, forcedGroup=filter, forcedVariant=""){
    if(!data.length)return;
    const token=++generation.current;
    const picked=chooseRush(data,current.current?.key,forcedGroup,forcedVariant,seen.current,draw.current++);
    const key=positionKey(picked.position.fen);
    if(seen.current.has(key))seen.current.clear();
    seen.current.add(key);
    current.current=picked;setCard(picked);setMapId(picked.group.id);setSerial(n=>n+1);
    roundLimit.current=limit;steps.current=0;setDone(0);assisted.current=false;recorded.current=false;
    setHint(false);setCorrection(undefined);setError("");best.current=null;lock.current=true;
    setFen(picked.position.fen);setLast(picked.position.last);setPhase("thinking");setMessage("Найдите лучший ход");
    try{await prepare(picked.position.fen,token);}catch(e:any){if(token===generation.current){setError(e.message);setPhase("error");}}
  }
  async function flush(){
    while(pending.current.length){
      const item=pending.current[0];
      try{await api("/rush/attempt",item);pending.current=pending.current.filter(x=>x.id!==item.id);}
      catch{setSaveError("Прогресс пока не сохранён. Повторите сохранение перед уходом со страницы.");return;}
    }
    setSaveError("");try{await refresh();}catch{setSaveError("Результат сохранён; карту обновить не удалось.");}
  }
  function record(correct:boolean){
    if(recorded.current)return;recorded.current=true;
    const c=current.current;
    pending.current.push({id:crypto.randomUUID(),repertoireId:c.group.id,variant:c.variant.id,fen:c.position.fen,correct,assisted:assisted.current});
    void flush();
  }
  async function move(uci:string){
    if(lock.current||!best.current)return;
    lock.current=true;setHint(false);setError("");
    const token=generation.current;
    if(uci!==best.current.bestmove){
      const san=playUci(new Chess(fen),best.current.bestmove).san;
      setCorrection(best.current.bestmove);setMessage(`Нужно было ${san}. Посмотрите на красную стрелку.`);setPhase("wrong");record(false);return;
    }
    const c=new Chess(fen);playUci(c,uci);setFen(c.fen());setLast(uci);
    steps.current++;setDone(steps.current);setScore(n=>n+1);
    if(steps.current>=roundLimit.current||c.isGameOver()){
      setPhase("complete");setMessage("Карточка пройдена. Отличная работа!");record(true);return;
    }
    setPhase("reply");setMessage("Верно! Ответ соперника…");
    try{
      await new Promise(r=>setTimeout(r,280));
      const reply=await coach(c.fen(),()=>token===generation.current);
      if(token!==generation.current||!reply)return;
      playUci(c,reply.bestmove);setFen(c.fen());setLast(reply.bestmove);
      if(c.isGameOver()){setPhase("complete");setMessage("Позиция завершена");record(true);return;}
      setPhase("thinking");setMessage("Верно! Найдите следующий лучший ход");
      await prepare(c.fen(),token);
    }catch(e:any){if(token===generation.current){setError(e.message);setPhase("error");}}
  }
  async function retry(){
    const token=++generation.current;setError("");setPhase("thinking");
    try{
      const c=new Chess(fen);
      if(c.turn()!==card.group.color){
        const reply=await coach(c.fen(),()=>token===generation.current);
        if(token!==generation.current||!reply)return;
        playUci(c,reply.bestmove);setFen(c.fen());setLast(reply.bestmove);
      }
      if(c.isGameOver()){setPhase("complete");setMessage("Позиция завершена");record(true);return;}
      await prepare(c.fen(),token);
    }catch(e:any){if(token===generation.current){setError(e.message);setPhase("error");}}
  }
  const active=groups.find(g=>g.id===mapId)||groups[0];
  const finished=phase==="wrong"||phase==="complete";
  return <section className="opening-rush">
    <div className="rush-title"><div><span className="eyebrow">ЗНАКОМЫЕ ПОЗИЦИИ · КОРОТКИЕ СЕРИИ</span><h1>Дебютный раш</h1><p className="subtle">Чаще то, что встречается в ваших партиях. Ещё чаще — то, где вы ошибаетесь.</p></div><div className="rush-score"><strong>{score}</strong><span>верных ходов<br/>за этот заход</span></div></div>
    <div className="rush-controls">
      <label>Подбор<select value={filter} onChange={e=>{setFilter(e.target.value);void next(catalog.current,e.target.value);}}><option value="">Все дебюты · по частоте и ошибкам</option>{groups.map(g=><option key={g.id} value={g.id}>{g.name} · {g.color==="w"?"белые":"чёрные"}</option>)}</select></label>
      <label>Ваших ходов в карточке<select value={limit} onChange={e=>setLimit(Number(e.target.value))}><option value={3}>3 хода</option><option value={4}>4 хода</option></select></label>
      <small>Длина применяется к следующей карточке.</small>
    </div>
    {loading&&<div className="panel" role="status">Собираем ваши дебюты и частые позиции…</div>}
    {error&&<div className="error" role="alert">{error} <button onClick={()=>card?retry():refresh().then(data=>{setError("");setLoading(false);if(data.length)void next(data);})}>Повторить</button></div>}
    {saveError&&<div className="error" role="alert">{saveError} <button onClick={flush}>Сохранить ещё раз</button></div>}
    {!loading&&!groups.length&&!error&&<div className="panel">Пока нет позиций. Добавьте партии или варианты в репертуар.</div>}
    {card&&<div className="rush-layout rush-enter" key={serial}>
      <div className="rush-board-wrap"><div className="rush-board-caption"><span>{card.group.color==="w"?"За белых":"За чёрных"} · ход {new Chess(fen).moveNumber()}</span><span className="rush-steps" aria-label={`Пройдено ${done} из ${roundLimit.current} ходов`}>{Array.from({length:roundLimit.current},(_,i)=><i key={i} className={i<done?"filled":""}/>)}</span></div>
        <Board fen={fen} orientation={card.group.color} last={last} onMove={move} disabled={phase!=="playing"} hintFrom={hint?best.current?.bestmove.slice(0,2):undefined} correction={correction}/>
      </div>
      <section className="panel rush-card" onTouchStart={e=>{swipe.current=e.touches[0].clientX;}} onTouchEnd={e=>{if(Math.abs(e.changedTouches[0].clientX-swipe.current)>90&&!finished)void next();}}>
        <span className="eyebrow">{card.variant.prepared?"ПОДГОТОВЛЕННЫЙ ВАРИАНТ":"ИЗ ВАШИХ ПАРТИЙ"}</span>
        <h2>{card.group.name}</h2><p className="rush-line">{card.variant.name}</p>
        <div className="rush-frequency"><strong>{card.position.count}</strong><div>раз встречалась стартовая позиция<small>в ваших загруженных партиях</small></div></div>
        <p className="subtle">Ошибок: {card.position.errors||0} из {card.position.analyzed||0} проверенных случаев (потеря от ½ пешки или упущен / допущен мат).{card.position.count===0?" Это учебная позиция из репертуара.":""}</p>
        <div className={`rush-feedback ${phase==="wrong"?"wrong":phase==="complete"||phase==="reply"?"correct":""}`} role="status">{message}</div>
        <div className="rush-engine-status">{phase==="thinking"||phase==="reply"?"● Stockfish думает…":finished?`${done} из ${roundLimit.current} ходов` :"Ваш ход"}</div>
        <div className="rush-card-actions"><button className="primary" onClick={()=>next()}>{finished?"Следующая позиция":"Пропустить"}</button>{!finished&&<button disabled={phase!=="playing"||hint} onClick={()=>{setHint(true);assisted.current=true;}}>Подсветить фигуру</button>}</div>
        <details><summary>Как выбираем и проверяем</summary><p>Начинаем с позиций, где у вас больше всего ошибок. Среди них раньше идут более частые и ранние позиции. Чередуем 24 приоритетные позиции без повторов; каждая пятая карточка — подготовленная линия, когда доступны оба источника. Неверные ответы повышают приоритет, успешные снижают.</p><p>Счётчик относится к стартовой позиции, включая перестановки ходов. Ответы проверяются по первому выбору Stockfish (200 000 узлов). Другой хороший ход может с ним не совпасть. Компьютер отвечает по движку.</p></details>
      </section>
    </div>}
    {!!groups.length&&<section className="panel rush-map"><div className="panel-heading"><div><h3>Карта практики</h3><p className="subtle">Выберите дебют и вариант, чтобы сразу открыть карточку.</p></div><span>{groups.reduce((n,g)=>n+g.variants.length,0)} вариантов</span></div>
      <div className="rush-opening-list">{groups.map(g=><button key={g.id} className={active?.id===g.id?"selected":""} onClick={()=>setMapId(g.id)}><span className="rush-piece-icon"><Piece type="n" color={g.color}/></span><span><b>{g.name}</b><small>{g.color==="w"?"Белыми":"Чёрными"} · {g.count} партий</small></span><span className="rush-mini-track">{g.variants.slice(0,14).map((v:any)=><i key={v.id} className={v.progress.state}/>)}</span></button>)}</div>
      <div className="rush-legend">{Object.entries(labels).map(([key,label])=><span key={key}><i className={key}/>{label}</span>)}</div>
      {active&&<div className="rush-variants">{active.variants.map((v:any)=><button key={v.id} className={`rush-variant ${v.progress.state}`} onClick={()=>next(catalog.current,active.id,v.id)}><span className="rush-variant-name">{v.name}</span><small>{v.prepared?"Подготовленная линия":`${v.count} партий · ${Math.round(100*v.count/Math.max(1,active.count))}% этого дебюта`}</small><span className="rush-variant-status">{labels[v.progress.state]} · {v.progress.learned}/{v.progress.total} позиций закреплено</span><progress max={v.progress.total} value={v.progress.learned} aria-label="Закреплённые позиции"/></button>)}</div>}
      <p className="subtle">Закреплено — карточка из позиции пройдена без подсказки минимум дважды и последняя попытка успешна. Ошибка или подсказка отмечает позицию для повторения. Пропуск ничего не засчитывает. Прогресс сохраняется на этом сервере.</p>
    </section>}
  </section>;
}
