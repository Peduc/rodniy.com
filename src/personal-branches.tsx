import { useEffect, useState } from "react";
import { api } from "./api";
export function PersonalBranches({ id, name, onTrain }: any) {
  const [data, setData] = useState<any>(null);
  const [depth, setDepth] = useState(3);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setData(null); setError("");
    api(`/repertoires/${id}/personal`, { depth }).then((r) => { if (!cancelled) setData(r); }).catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [id, depth]);
  return <details className="panel personal-branches" open={!window.matchMedia("(max-width: 850px)").matches}>
    <summary>Частые варианты из моих партий · {name}</summary>
    <div className="panel-heading"><p className="subtle">Частота среди ваших партий, дошедших до позиции выбранного дебюта. Это встречаемость, а не качество ходов.</p>
      <label>Глубина развилки<select value={depth} onChange={(e) => setDepth(Number(e.target.value))}><option value={3}>3 полухода</option><option value={5}>5 полуходов</option><option value={7}>7 полуходов</option></select></label></div>
    {error ? <p role="alert">{error}</p> : !data ? <p role="status">Собираем ваши варианты…</p> : <>
      <p>{data.total} партий в исходной позиции дебюта</p>
      <div className="personal-branch-list">{data.branches.slice(0, 20).map((b: any) => <article className="variation-search-hit" key={b.path.join(" ")}>
        <div className="panel-heading"><strong>{b.games} партий · {(100 * b.frequency).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}%</strong><button onClick={() => onTrain(b)}>Тренировать вариант →</button></div>
        <p className="variation-search-sequence">{b.sans.map((san: string, i: number) => <span key={i}>{i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ""}{san} </span>)}</p>
      </article>)}</div>
      {!data.branches.length && <p className="subtle">Пока нет партий с такой последовательностью и глубиной.</p>}
      <small className="subtle">Показаны {Math.min(20, data.branches.length)} самых частых веток. Более короткие партии входят в общее число, но не образуют ветку выбранной длины. В тренировке ответы берутся из вашей истории; если их нет — из Stockfish.</small>
    </>}
  </details>;
}
