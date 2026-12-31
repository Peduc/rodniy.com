import { useEffect, useState } from "react";

export function CoachDelay({value,save}:{value:number;save:(n:number)=>void}) {
  const [draft,setDraft]=useState(String(value));
  useEffect(()=>setDraft(String(value)),[value]);
  function commit(){
    const seconds=Number(draft);
    if(!draft.trim()||!Number.isInteger(seconds)||seconds<0||seconds>600){
      setDraft(String(value));
    }else if(seconds!==value) save(seconds);
  }
  return <label className="coach-delay">
    Время на размышление, сек.
    <input type="number" min={0} max={600} inputMode="numeric" value={draft}
      onChange={e=>setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={e=>{if(e.key==="Enter")e.currentTarget.blur()}}/>
    <small>Тренер ждёт всё время на размышление и минимум 10 секунд после последнего действия. Затем печатает 4 секунды.</small>
  </label>;
}

export function lastMoveText(moves:string[],ply:number) {
  if(!ply)return "Первый ход за белыми.";
  const san=moves[ply-1];
  const color=ply%2?"Белые":"Чёрные";
  const number=Math.ceil(ply/2)+(ply%2?".":"…");
  const move=san.startsWith("O-O-O")?"сделали длинную рокировку":san.startsWith("O-O")?"сделали короткую рокировку":san.endsWith("+")?"дали шах":san.includes("x")?"взяли на "+san.split("x")[1].slice(0,2):"сыграли";
  return color+" "+move+" · "+number+" "+san;
}
