import { useEffect, useState } from "react";
import { api, date } from "./api";

const number = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
const names: Record<string, string> = { w: "Белыми", b: "Чёрными", opening: "Дебют", middlegame: "Миттельшпиль", endgame: "Эндшпиль" };
const advice: Record<string, string> = {
  fork: "Перед ходом проверяйте, может ли соперник одним ходом атаковать две фигуры. В разборе найдите момент появления двойной угрозы.",
  loose: "Начните с проверки незащищённых фигур обеих сторон. Перед разменом пересчитайте нападающих и защитников.",
  promotion: "Рассчитайте гонку пешек до превращения, включая шахи и возможность остановить проходную королём.",
  "missed-mate": "Сначала рассмотрите все шахи. Проверяйте каждый ответ защиты, прежде чем переходить к выигрышу материала.",
  "allowed-mate": "Проверьте угрозы королю: доступные сопернику шахи, поля отхода и возможность размена атакующей фигуры.",
  unclassified: "Посмотрите оба продолжения: рекомендацию движка и ответ на ваш ход. Для этих позиций надёжный тактический мотив пока не найден.",
  opening: "Сравните свой ход с планом дебюта: развитие, борьба за центр и безопасность короля. Откройте конкретные позиции, чтобы найти отклонение.",
  middlegame: "Проверьте угрозы соперника, незащищённые фигуры и форсирующие ходы перед выбором плана.",
  endgame: "Сравните активность королей, проходные пешки и возможность перехода в пешечное окончание.",
};

export function ErrorStatistics({ filters, setFilters, navigate, onPractice }: any) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [dimension, setDimension] = useState("tactics");
  useEffect(() => {
    let cancelled = false;
    setData(null); setError("");
    api("/stats?" + new URLSearchParams(filters)).then((value) => { if (!cancelled) setData(value); })
      .catch((e) => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [JSON.stringify(filters), refresh]);
  const groups = data?.breakdown?.[dimension] || [];
  const series = data?.series || [];
  const maxRate = Math.max(1, ...series.map((m: any) => m.rate));
  const rate = data?.analyzed ? data.mistakes * 100 / data.analyzed : 0;
  return <div className="error-statistics">
    <div className="problem-toolbar">
      <div className="review-tabs" aria-label="Цвет фигур">
        {[["", "Оба цвета"], ["w", "За белых"], ["b", "За чёрных"]].map(([color, title]) => <button key={color} aria-pressed={(filters.color || "") === color} onClick={() => setFilters({ ...filters, color })}>{title}</button>)}
      </div>
      <button onClick={() => setRefresh(refresh + 1)}>Обновить статистику</button>
    </div>
    {error ? <p role="alert" className="notice">{error}</p> : !data ? <p role="status" className="panel">Собираем статистику проанализированных партий…</p> : <>
      <div className="error-metrics">
        <article className="panel"><span>Проблемных позиций</span><strong>{number(data.mistakes)}</strong><small>В {number(data.games)} партиях выборки</small></article>
        <article className="panel"><span>Ошибок на 100 ходов</span><strong>{data.analyzed ? number(rate) : "—"}</strong><small>Включая неточности, ошибки и зевки</small></article>
        <article className="panel"><span>Покрытие анализа</span><strong>{data.moves ? number(data.analyzed * 100 / data.moves) : 0}%</strong><small>{number(data.analyzed)} из {number(data.moves)} ваших ходов</small></article>
      </div>
      {!data.analyzed ? <section className="panel"><h3>Пока нет проанализированных позиций</h3><p>После обработки партий здесь появятся темы и динамика ошибок.</p><button onClick={() => navigate("games")}>К партиям →</button></section> : <>
        <section className="panel">
          <div className="panel-heading"><h3>Как меняется частота ошибок</h3><span className="subtle">Ошибок на 100 изученных ходов</span></div>
          <p className="subtle">Каждый столбец — месяц. Нажмите, чтобы открыть задачи за этот период. Сравнивайте один контроль времени и учитывайте долю проанализированных ходов.</p>
          <div className="error-chart" aria-label="Частота ошибок по месяцам">
            {series.map((m: any) => <button className="error-chart-month" key={m.month} disabled={!m.mistakes} title={`${m.month}: ${number(m.rate)} на 100 ходов; ${m.mistakes} ошибок; изучено ${number(m.coverage * 100)}%`} onClick={() => {
              const [year, month] = m.month.split("-").map(Number);
              onPractice({ from: m.month + "-01", to: `${m.month}-${new Date(Date.UTC(year, month, 0)).getUTCDate()}` });
            }}>
              <strong>{m.analyzed ? number(m.rate) : "—"}</strong>
              <span className="error-chart-track"><i style={{ height: `${100 * m.rate / maxRate}%` }} /></span>
              <span>{m.month}</span><small>{number(m.coverage * 100)}% изучено</small>
            </button>)}
          </div>
        </section>
        <section className="panel">
          <div className="panel-heading"><h3>Что стоит отработать</h3><button disabled={!data.mistakes} onClick={() => onPractice({})}>Тренировать все ошибки →</button></div>
          <div className="review-tabs" aria-label="Группировка проблем">
            {[["tactics", "Тактические темы"], ["phase", "Стадии партии"], ["color", "Цвет фигур"]].map(([key, label]) => <button key={key} aria-pressed={dimension === key} onClick={() => setDimension(key)}>{label}</button>)}
          </div>
          <p className="subtle">{dimension === "tactics" ? "Темы определены по первым шести полуходам вариантов Stockfish. Это признаки позиции, а не доказанная причина ошибки. Одна позиция может входить в несколько тем; проценты не складываются в 100%." : "Частота рассчитана на 100 проанализированных ходов каждой группы. Стадия партии определяется автоматически."}</p>
          <div className="error-topic-grid">
            {groups.map((group: any) => {
              const percent = dimension === "tactics" ? group.count * 100 / Math.max(1, data.mistakes) : group.rate;
              const title = names[group.key] || group.label || group.key;
              return <article className="error-topic" key={group.key}>
                <div className="panel-heading"><h3>{title}</h3><strong>{number(group.count)}</strong></div>
                <progress max={100} value={percent} aria-label={title} />
                <small>{number(percent)}{dimension === "tactics" ? "% проблемных позиций" : ` на 100 ходов · изучено ${number(group.analyzed)} из ${number(group.total)}`}</small>
                <p>{advice[group.key] || "Откройте позиции этой группы и сравните своё решение с продолжением движка."}</p>
                <button className="primary" disabled={!group.count} onClick={() => onPractice({ [dimension === "tactics" ? "tactic" : dimension]: group.key })}>Отработать тему →</button>
                {!!group.examples.length && <details><summary>Разборы из ваших партий</summary><div className="problem-examples">{group.examples.map((example: any) => <button key={`${example.gameId}:${example.ply}`} onClick={() => navigate("games", { gameId: example.gameId, ply: example.ply })}>{date(example.date)} · ход {Math.ceil(example.ply / 2)} ↗</button>)}</div></details>}
              </article>;
            })}
          </div>
          {!groups.some((g: any) => g.count) && <p>В этой выборке ошибок выбранного типа пока не обнаружено.</p>}
        </section>
      </>}
    </>}
  </div>;
}
