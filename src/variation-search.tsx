import { useEffect, useState } from "react";
import { api, date } from "./api";
export function VariationSearch({ id, name, onOpen, onTrain, navigate }: any) {
  const [query, setQuery] = useState("");
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setData(null); setError("");
    if (query.trim().length < 2) return;
    const timer = setTimeout(() => api(`/repertoires/${id}/search?` + new URLSearchParams({ q: query.trim() }))
      .then((r) => { if (!cancelled) setData(r); }).catch((e) => { if (!cancelled) setError(e.message); }), 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [id, query]);
  return <section className="panel variation-search">
    <label>Найти ход или вариант · {name}
      <div className="variation-search-input"><input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Например: exd4, d4 exd4 или название ветки" />{query && <button onClick={() => setQuery("")}>Очистить</button>}</div>
    </label>
    {query.trim().length >= 2 && <div className="variation-search-results" aria-live="polite">
      {error ? <p role="alert">{error}</p> : !data ? <p>Ищем в репертуаре и ваших партиях…</p> : <>
        <p className="subtle">Поиск только внутри выбранного дебюта: все подготовленные ветки и первые 20 ходов ваших партий за соответствующий цвет. Один ход может встречаться в разных позициях.</p>
        {[["prepared", "В репертуаре", data.preparedTotal], ["personal", "В ваших партиях", data.personalTotal]].map(([kind, title, total]) => <section key={kind}>
          <h3>{title} · {total}</h3>
          {!data[kind].length && <p className="subtle">{kind === "prepared" ? "Совпадений в подготовленных ветках нет. Проверьте ниже варианты из ваших партий." : "В загруженных партиях этот ход или порядок ходов не найден."}</p>}
          {data[kind].map((r: any, index: number) => <article className="variation-search-hit" key={index}>
            <strong>{r.name || `${r.games} партий · ${r.lineId ? "Есть в репертуаре" : "Нет подготовленной ветки"}`}</strong>
            <p className="variation-search-sequence">{r.sans.map((san: string, i: number) => <span key={i} className={i === r.ply - 1 ? "search-match" : ""}>{i % 2 === 0 ? `${Math.floor(i / 2) + 1}. ` : ""}{san} </span>)}</p>
            <div className="row">{onOpen && <button onClick={() => onOpen(r)}>На доску →</button>}<button onClick={() => onTrain(r)}>Тренировать отсюда →</button>{r.gameId && <button onClick={() => navigate("games", { gameId: r.gameId, ply: r.ply })}>Партия от {date(r.date)} ↗</button>}</div>
          </article>)}
          {total > 30 && <p className="subtle">Показаны первые 30 совпадений. Уточните последовательность ходов.</p>}
        </section>)}
      </>}
    </div>}
  </section>;
}
