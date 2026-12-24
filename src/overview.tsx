import { useEffect, useRef, useState } from "react";
import { api, date, status } from "./api";
import { Filters, type GameFilters } from "./filters";
import { tacticLabels } from "../shared/tactics";

type Dimension = "phase" | "color" | "tactics";
type Group = {
  key: string;
  count: number;
  analyzed: number;
  rate: number;
  motifs: Record<string, number>;
  examples: { gameId: string; date: string; ply: number }[];
};
type Totals = { games: number; moves: number; analyzed: number; mistakes: number };
type Month = Totals & { month: string; rate: number; coverage: number; severe: number };
type Report = Totals & { breakdown: Record<Dimension, Group[]>; series: Month[] };
type Navigate = (section: string, target?: unknown) => void;
type OpenPractice = (scope?: GameFilters, tactic?: string) => void;

const format = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
const percent = (part: number, total: number) => format((100 * part) / total) + "%";
const rate = (d: Totals) => (100 * d.mistakes) / d.analyzed;
const names: Record<string, string> = {
  ...status,
  ...tacticLabels,
  w: "Белыми",
  b: "Чёрными",
  fork: "Вилка или двойной удар",
  unclassified: "Без явного мотива",
};
const tips: Record<string, string> = {
  loose: "Перед разменом проверьте, какие фигуры останутся без защиты.",
  fork: "Проверьте, может ли один ход создать сразу две угрозы.",
  promotion: "Посчитайте, сколько ходов осталось до превращения пешки и успеет ли король её остановить.",
  "missed-mate": "Переберите все шахи и проверьте возможные ответы соперника.",
  "allowed-mate": "Найдите шахи соперника и проверьте, куда сможет отступить ваш король.",
  unclassified:
    "Сравните свой ход с продолжением движка. Посмотрите, какая угроза появилась после вашего хода.",
};
const findings: Record<string, string> = {
  loose: "есть взятие незащищённой фигуры",
  fork: "встречается двойной удар",
  promotion: "пешка доходит до превращения",
  "missed-mate": "вы упустили мат",
  "allowed-mate": "вы допустили мат",
};
const dimensions = [
  ["phase", "Стадии партии"],
  ["color", "Цвет фигур"],
  ["tactics", "Тактика"],
] as const;

function Summary({ data, navigate }: { data: Report; navigate: Navigate }) {
  const stats = [
    ["Партии", format(data.games), "games"],
    ["Разобрано ходов", format(data.analyzed), "games"],
    ["Ошибок на 100 ходов", data.analyzed ? format(rate(data)) : "—", "review"],
    ["Покрытие анализа", data.moves ? percent(data.analyzed, data.moves) : "—", "games"],
  ];
  return (
    <div className="overview-numbers">
      {stats.map(([label, amount, page]) => (
        <button key={label} onClick={() => navigate(page)}>
          <span>{label}</span>
          <strong>{amount}</strong>
        </button>
      ))}
    </div>
  );
}

function Focus({
  group,
  dimension,
  data,
  practice,
  navigate,
}: {
  group: Group;
  dimension: Dimension;
  data: Report;
  practice: OpenPractice;
  navigate: Navigate;
}) {
  const tactical = dimension === "tactics";
  const average = rate(data);
  const difference = Math.round((group.rate / average - 1) * 100);
  const [motif, count] =
    Object.entries(group.motifs ?? {})
      .filter(([key]) => key !== "unclassified")
      .sort((a, b) => b[1] - a[1])[0] ?? [];
  const message = tactical
    ? tips[group.key]
    : !group.analyzed
      ? "В этой группе пока нет разобранных ходов."
      : !group.count
        ? "Ошибок по выбранным фильтрам здесь нет."
        : group.analyzed < 100
          ? "Разобрано меньше 100 ходов. Пока рано сравнивать частоту ошибок."
          : data.analyzed === group.analyzed
            ? "Все разобранные ходы в выборке относятся к этой группе."
            : !difference
              ? "Частота ошибок близка к средней по выборке."
              : "Частота ошибок на " +
                Math.abs(difference) +
                "% " +
                (difference > 0 ? "выше" : "ниже") +
                " средней по выборке.";
  const train = () => (tactical ? practice({}, group.key) : practice({ [dimension]: group.key }));
  return (
    <div className="overview-focus">
      <div className="focus-copy" aria-live="polite">
        <h2>{names[group.key] || group.key}</h2>
        <p>{message}</p>
        {!tactical && motif && (
          <p className="focus-motif">
            В {percent(count, group.count)} разборов ошибок {findings[motif]}.
          </p>
        )}
      </div>
      {group.count > 0 && (
        <div className="focus-actions">
          <button className="primary" onClick={train} aria-label={"Отработать ошибки · " + names[group.key]}>
            Отработать <span aria-hidden="true">→</span>
          </button>
          {group.examples.length > 0 && (
            <details>
              <summary>Примеры из партий</summary>
              <div className="focus-examples">
                {group.examples.map((e) => (
                  <button
                    key={e.gameId + ":" + e.ply}
                    onClick={() => navigate("games", { gameId: e.gameId, ply: e.ply })}
                  >
                    {date(e.date)} · ход {Math.ceil(e.ply / 2)} ↗
                  </button>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

function Problems({
  data,
  practice,
  navigate,
  filteredPhase,
}: {
  data: Report;
  practice: OpenPractice;
  navigate: Navigate;
  filteredPhase: boolean;
}) {
  const [dimension, setDimension] = useState<Dimension>(filteredPhase ? "tactics" : "phase");
  const [choice, choose] = useState("");
  const tactical = dimension === "tactics";
  const score = (g: Group) => (tactical ? (100 * g.count) / data.mistakes : g.rate);
  const groups = [...data.breakdown[dimension]].sort(
    (a, b) =>
      Number(a.key === "unclassified") - Number(b.key === "unclassified") ||
      score(b) - score(a) ||
      b.count - a.count,
  );
  const current =
    groups.find((g) => g.key === choice) ??
    groups.find((g) => g.count && (tactical || g.analyzed >= 100)) ??
    groups[0];
  const scale = Math.max(...groups.map(score), 1);
  return (
    <section aria-labelledby="problems-title" className="overview-problems">
      <div className="overview-heading">
        <h1 id="problems-title">Где возникают проблемы</h1>
        <button className="overview-link" onClick={() => navigate("review")}>
          Вся статистика <span aria-hidden="true">→</span>
        </button>
      </div>
      {!data.analyzed ? (
        <p className="panel">
          После анализа ходов здесь появится сравнение по стадиям, цвету и тактическим темам.
        </p>
      ) : !data.mistakes ? (
        <p className="panel">Среди разобранных ходов нет ошибок по выбранным фильтрам.</p>
      ) : (
        <div className="panel overview-split">
          <div className="overview-ranking">
            <div className="dimension-nav" role="group" aria-label="Сравнить ошибки">
              {dimensions.map(([key, label]) => (
                <button
                  key={key}
                  aria-pressed={key === dimension}
                  onClick={() => {
                    setDimension(key);
                    choose("");
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="ranking-caption">
              {tactical ? (
                "Доля ошибочных позиций с этим мотивом"
              ) : (
                <>
                  Ошибок на 100 ходов{" "}
                  <span>
                    В среднем · <b>{format(rate(data))}</b>
                  </span>
                </>
              )}
            </div>
            <div className="ranking-rows">
              {groups.map((g) => (
                <button
                  key={g.key}
                  aria-pressed={current === g}
                  onClick={() => choose(g.key)}
                  title={
                    tactical
                      ? "Позиций с мотивом — " + format(g.count)
                      : "Ошибок — " + format(g.count) + " из " + format(g.analyzed) + " разобранных ходов"
                  }
                >
                  <span>{names[g.key] || g.key}</span>
                  <span aria-hidden="true" className="rank-track">
                    <i style={{ width: (100 * score(g)) / scale + "%" }} />
                  </span>
                  <strong>{g.analyzed ? format(score(g)) + (tactical ? "%" : "") : "—"}</strong>
                  <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
                    <path
                      d="m6 3 5 5-5 5"
                      stroke="currentColor"
                      fill="none"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>
              ))}
            </div>
            {tactical && (
              <p className="motif-caption">
                В одном варианте Stockfish могут встречаться несколько мотивов. Они не всегда объясняют саму
                ошибку.
              </p>
            )}
          </div>
          {current && (
            <Focus
              key={dimension + current.key}
              {...{ group: current, dimension, data, practice, navigate }}
            />
          )}
        </div>
      )}
    </section>
  );
}

function monthName(month: string) {
  return new Date(month + "-01T12:00:00Z")
    .toLocaleDateString("ru-RU", { month: "short", year: "2-digit", timeZone: "UTC" })
    .replace(/\.| г$/g, "");
}

function History({
  data,
  filters,
  practice,
}: {
  data: Report;
  filters: GameFilters;
  practice: OpenPractice;
}) {
  const [table, setTable] = useState(false);
  const chart = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (chart.current) chart.current.scrollLeft = chart.current.scrollWidth;
  }, [table, data]);
  const max = Math.max(1, ...data.series.map((m) => m.rate));
  function select(month: string) {
    const [y, m] = month.split("-").map(Number);
    const start = month + "-01",
      end = month + "-" + new Date(Date.UTC(y, m, 0)).getUTCDate();
    practice({
      from: filters.from && filters.from > start ? filters.from : start,
      to: filters.to && filters.to < end ? filters.to : end,
    });
  }
  return (
    <section className="panel overview-history" aria-label="Динамика ошибок">
      <div className="overview-heading">
        <h2>Ошибки по месяцам</h2>
        <button className="overview-link" onClick={() => setTable(!table)}>
          {table ? "График" : "Таблица"}
        </button>
      </div>
      {table ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Месяц</th>
                <th>Партий</th>
                <th>Ошибок</th>
                <th>Зевков</th>
                <th>Разобрано ходов</th>
                <th>Покрытие</th>
                <th>На 100 ходов</th>
              </tr>
            </thead>
            <tbody>
              {data.series.map((m) => (
                <tr key={m.month}>
                  <td>
                    <button className="overview-link" disabled={!m.mistakes} onClick={() => select(m.month)}>
                      {m.month}
                    </button>
                  </td>
                  <td>{format(m.games)}</td>
                  <td>{format(m.mistakes)}</td>
                  <td>{format(m.severe)}</td>
                  <td>
                    {format(m.analyzed)} из {format(m.moves)}
                  </td>
                  <td>{format(100 * m.coverage)}%</td>
                  <td>{m.analyzed ? format(m.rate) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <p>На 100 разобранных ходов</p>
          <div className="month-bars" ref={chart}>
            {data.series.map((m) => (
              <button
                key={m.month}
                disabled={!m.mistakes}
                onClick={() => select(m.month)}
                title={
                  m.month + " · Ошибок — " + format(m.mistakes) + " · Разобрано ходов — " + format(m.analyzed)
                }
              >
                <strong>{m.analyzed ? format(m.rate) : "—"}</strong>
                <i style={{ height: (110 * m.rate) / max + "px" }} />
                <span>{monthName(m.month)}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}

export function Overview({
  navigate,
  filters,
  setFilters,
}: {
  navigate: Navigate;
  filters: GameFilters;
  setFilters: (f: GameFilters) => void;
}) {
  const [result, setResult] = useState<{ query: string; data?: Report; error?: string }>();
  const [reload, retry] = useState(0);
  const query = new URLSearchParams(filters).toString();
  useEffect(() => {
    let stale = false;
    api("/stats?" + query)
      .then((data) => {
        if (!stale) setResult({ query, data });
      })
      .catch((e) => {
        if (!stale) setResult({ query, error: e.message });
      });
    return () => {
      stale = true;
    };
  }, [query, reload]);
  const data = result?.query === query ? result.data : undefined;
  const practice: OpenPractice = (scope = {}, tactic) =>
    navigate("review", { practice: { filters: { ...filters, ...scope }, tactic } });
  const filtered = Object.values(filters).some(Boolean);
  return (
    <div className="overview">
      <Filters value={filters} setValue={setFilters} />
      {result?.query === query && result.error ? (
        <div className="panel" role="alert">
          <p>{result.error}</p>
          <button
            onClick={() => {
              setResult(undefined);
              retry(reload + 1);
            }}
          >
            Повторить
          </button>
        </div>
      ) : !data ? (
        <div className="panel overview-loading" role="status">
          Собираем статистику…
        </div>
      ) : !data.games ? (
        <div className="panel overview-empty">
          <h2>{filtered ? "Нет партий по выбранным фильтрам" : "Подключите свои партии"}</h2>
          <button className="primary" onClick={() => (filtered ? setFilters({}) : navigate("settings"))}>
            {filtered ? "Показать все партии" : "Подключить Chess.com"}
          </button>
        </div>
      ) : (
        <>
          <Summary data={data} navigate={navigate} />
          <Problems key={query} {...{ data, practice, navigate }} filteredPhase={!!filters.phase} />
          {!!data.analyzed && <History {...{ data, filters, practice }} />}
        </>
      )}
    </div>
  );
}
