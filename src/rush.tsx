import { earnsPoint, gradeLabel, isBookMove, type Grade } from "../shared/move-grade";
import { useEffect, useMemo, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Board, GradeKey, MoveSteps } from "./Board";
import { Piece } from "./Piece";
import { api } from "./api";
import { playUci, positionKey } from "../shared/chess";
import { chooseRush } from "../shared/rush";

// Serialize coach requests so rapid card changes cannot start competing engine searches.
let engineQueue: Promise<any> = Promise.resolve();
const cache = new Map<string, any>();
function coach(fen: string, valid: () => boolean) {
  const job = engineQueue
    .catch(() => {})
    .then(async () => {
      if (!valid()) return null;
      if (cache.has(fen)) return cache.get(fen);
      const result = await api("/coach", { fen }, undefined, 120000);
      if (cache.size > 250) cache.clear();
      cache.set(fen, result.best);
      return result.best;
    });
  engineQueue = job;
  return job;
}
function openingId(group: { name: string; color: string }) {
  return group.color + ":" + group.name;
}
export function OpeningRush() {
  const [groups, setGroups] = useState<any[]>([]),
    [card, setCard] = useState<any>(null);
  const [fen, setFen] = useState(""),
    [last, setLast] = useState<string>();
  const [phase, setPhase] = useState("loading"),
    [error, setError] = useState(""),
    [saveError, setSaveError] = useState("");
  const [message, setMessage] = useState(""),
    [correction, setCorrection] = useState<string>();
  const [results,setResults] = useState<Grade[]>([]);
  const [total, setTotal] = useState(0);
  const [done, setDone] = useState(0),
    [limit, setLimit] = useState(3),
    [score, setScore] = useState(0);
  const [filter, setFilter] = useState(""),
    [hint, setHint] = useState(false);
  const settings = useRef<HTMLDialogElement>(null);
  const [glow, setGlow] = useState<{ id: number; grade: Grade }>();
  const [serial, setSerial] = useState(0),
    [loading, setLoading] = useState(true);
  const generation = useRef(0),
    catalog = useRef<any[]>([]),
    current = useRef<any>(null),
    best = useRef<any>(null);
  const lock = useRef(true),
    assisted = useRef(false),
    recorded = useRef(false),
    steps = useRef(0),
    roundLimit = useRef(3);
  const pending = useRef<any[]>([]),
    swipe = useRef(0),
    seen = useRef(new Set<string>()),
    draw = useRef(0);
  const refresh = async () => {
    const data = await api("/rush/positions");
    catalog.current = data;
    setGroups(data);
    return data;
  };
  useEffect(() => {
    let alive = true;
    refresh()
      .then((data) => {
        if (alive) {
          setLoading(false);
          if (data.length) void next(data);
          else setPhase("empty");
        }
      })
      .catch((e) => {
        if (alive) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => {
      alive = false;
      generation.current++;
    };
  }, []);
  async function prepare(position: string, token: number) {
    const result = await coach(position, () => token === generation.current);
    if (token !== generation.current || !result) return;
    best.current = result;
    lock.current = false;
    setPhase("playing");
  }
  async function next(
    data = catalog.current,
    forcedGroup = filter,
    depth = limit,
  ) {
    if (!data.length) return;
    const token = ++generation.current;
    const picked = chooseRush(
      forcedGroup ? data.filter((g) => openingId(g) === forcedGroup) : data,
      current.current?.key,
      "",
      "",
      seen.current,
      draw.current++,
    );
    const key = positionKey(picked.position.fen);
    if (seen.current.has(key)) seen.current.clear();
    seen.current.add(key);
    current.current = picked;
    setCard(picked);
    setGlow(undefined);
    setSerial((n) => n + 1);
    roundLimit.current = depth;
    steps.current = 0;
    setDone(0);
    setResults([]);
    assisted.current = false;
    recorded.current = false;
    setHint(false);
    setCorrection(undefined);
    setError("");
    best.current = null;
    lock.current = true;
    setFen(picked.position.fen);
    setLast(picked.position.last);
    setPhase("thinking");
    setMessage("Найдите лучший ход");
    try {
      await prepare(picked.position.fen, token);
    } catch (e: any) {
      if (token === generation.current) {
        setError(e.message);
        setPhase("error");
      }
    }
  }
  async function flush() {
    while (pending.current.length) {
      const item = pending.current[0];
      try {
        await api("/rush/attempt", item);
        pending.current = pending.current.filter((x) => x.id !== item.id);
      } catch {
        setSaveError(
          "Прогресс пока не сохранён. Повторите сохранение перед уходом со страницы.",
        );
        return;
      }
    }
    setSaveError("");
    try {
      await refresh();
    } catch {
      setSaveError("Результат сохранён; карту обновить не удалось.");
    }
  }
  function record(correct: boolean) {
    if (recorded.current) return;
    recorded.current = true;
    const c = current.current;
    pending.current.push({
      id: crypto.randomUUID(),
      repertoireId: c.group.id,
      variant: c.variant.id,
      fen: c.position.fen,
      correct,
      assisted: assisted.current,
    });
    void flush();
  }
  async function move(uci: string) {
    if (lock.current || !best.current) return;
    lock.current = true;
    setHint(false);
    setError("");
    const token = generation.current;
    const retrying = phase === "wrong";
    let grade:Grade;
    try {
      grade = isBookMove(fen,uci) ? "book" : uci === best.current.bestmove ? "best" :
        (await api("/assess",{fen,played:uci,interactive:true})).grade;
    } catch {
      if (token===generation.current) {
        lock.current=false;
        setMessage("Не удалось проверить ход. Попробуйте ещё раз.");
      }
      return;
    }
    if (token!==generation.current) return;
    if (!retrying) {
      setTotal(n => n + 1);
      setResults([...results,grade]);
    }
    setGlow(prev => ({id:(prev?.id || 0)+1, grade}));
    if (!earnsPoint(grade)) {
      const san = playUci(new Chess(fen), best.current.bestmove).san;
      setCorrection(best.current.bestmove);
      lock.current = false;
      setMessage(`${gradeLabel[grade]}. Не засчитано. Попробуйте ${san}.`);
      setPhase("wrong");
      record(false);
      return;
    }
    const c = new Chess(fen);
    playUci(c, uci);
    setFen(c.fen());
    setLast(uci);
    steps.current++;
    setDone(steps.current);
    setCorrection(undefined);
    if (!retrying) setScore((n) => n + 1);
    if (steps.current >= roundLimit.current || c.isGameOver()) {
      setPhase("complete");
      setMessage(results.some(g=>!earnsPoint(g)) ? "Позиция пройдена с ошибками." : "Все ходы верны!");
      record(true);
      return;
    }
    setPhase("reply");
    setMessage(retrying ? "Исправлено. Ответ соперника…" : gradeLabel[grade]+" · ответ соперника…");
    try {
      await new Promise((r) => setTimeout(r, 280));
      const reply = await coach(c.fen(), () => token === generation.current);
      if (token !== generation.current || !reply) return;
      playUci(c, reply.bestmove);
      setFen(c.fen());
      setLast(reply.bestmove);
      if (c.isGameOver()) {
        setPhase("complete");
        setMessage("Позиция завершена");
        record(true);
        return;
      }
      setPhase("thinking");
      setMessage("Найдите следующий лучший ход");
      await prepare(c.fen(), token);
    } catch (e: any) {
      if (token === generation.current) {
        setError(e.message);
        setPhase("error");
      }
    }
  }
  async function retry() {
    const token = ++generation.current;
    setError("");
    setPhase("thinking");
    try {
      const c = new Chess(fen);
      if (c.turn() !== card.group.color) {
        const reply = await coach(c.fen(), () => token === generation.current);
        if (token !== generation.current || !reply) return;
        playUci(c, reply.bestmove);
        setFen(c.fen());
        setLast(reply.bestmove);
      }
      if (c.isGameOver()) {
        setPhase("complete");
        setMessage("Позиция завершена");
        record(true);
        return;
      }
      await prepare(c.fen(), token);
    } catch (e: any) {
      if (token === generation.current) {
        setError(e.message);
        setPhase("error");
      }
    }
  }
  const finished = phase === "wrong" || phase === "complete";
  const openings = useMemo(() => {
    const combined = new Map<
      string,
      {
        id: string;
        name: string;
        color: string;
        learned: number;
        total: number;
        repeat: number;
      }
    >();
    for (const g of groups) {
      const id = openingId(g);
      const entry = combined.get(id) ?? {
        id,
        name: g.name,
        color: g.color,
        learned: 0,
        total: 0,
        repeat: 0,
      };
      for (const v of g.variants) {
        entry.learned += v.progress.learned;
        entry.total += v.progress.total;
        entry.repeat += v.progress.repeat;
      }
      combined.set(id, entry);
    }
    return [...combined.values()];
  }, [groups]);
  return (
    <section className="opening-rush">
      <div className="rush-title">
        <h1>Дебютный раш</h1>
        <span className="rush-score">
          Сессия <strong>{score}/{total}</strong>
        </span>
        <button
          className="practice-light"
          title="Подсветить фигуру"
          aria-label="Подсветить фигуру"
          aria-pressed={hint}
          disabled={phase !== "playing" && phase !== "wrong"}
          onClick={() => {
            setHint(!hint);
            assisted.current = true;
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width="21"
            height="21"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M9 16c0-3-3.5-3.5-3.5-8a6.5 6.5 0 0 1 13 0C18.5 12.5 15 13 15 16Z"
              fill={hint ? "currentColor" : "none"}
            />
            <path d="M9.5 19h5M11 22h2" />
          </svg>
        </button>
        <button
          className="practice-gear"
          title="Настройки раша"
          aria-label="Настройки раша"
          aria-haspopup="dialog"
          onClick={() => {
            settings.current?.querySelector("form")?.reset();
            settings.current?.showModal();
          }}
        >
          ⚙︎
        </button>
      </div>
      <dialog
        className="panel practice-settings"
        ref={settings}
        aria-labelledby="rush-settings"
      >
        <div className="panel-heading">
          <h3 id="rush-settings">Настройки раша</h3>
          <button
            aria-label="Закрыть настройки"
            onClick={() => settings.current?.close()}
          >
            ×
          </button>
        </div>
        <form
          key={filter + ":" + limit}
          className="form-row"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const id = String(data.get("opening") || "");
            const depth = Number(data.get("depth"));
            setFilter(id);
            setLimit(depth);
            settings.current?.close();
            if (id !== filter) void next(catalog.current, id, depth);
          }}
        >
          <label>
            Дебют
            <select name="opening" defaultValue={filter}>
              <option value="">Все дебюты</option>
              {openings.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name} · {g.color === "w" ? "белые" : "чёрные"}
                </option>
              ))}
            </select>
          </label>
          <label>
            Глубина
            <select name="depth" defaultValue={limit}>
              <option value={3}>3 моих хода</option>
              <option value={4}>4 моих хода</option>
            </select>
          </label>
          <small className="subtle">
            Глубина изменится со следующей позиции.
          </small>
          <GradeKey />
          <button className="primary" type="submit">
            Применить
          </button>
        </form>
      </dialog>
      {loading && (
        <div className="panel" role="status">
          Собираем ваши дебюты и частые позиции…
        </div>
      )}
      {!loading && !groups.length && !error && (
        <div className="panel">
          Пока нет позиций. Добавьте партии или варианты в репертуар.
        </div>
      )}
      {card && (
        <div className="rush-layout">
          <div className="rush-board-wrap">
            <div className="rush-board-caption">
              <span>
                {card.group.color === "w" ? "За белых" : "За чёрных"} · ход{" "}
                {new Chess(fen).moveNumber()}
              </span>
              <span>Верно {results.filter(earnsPoint).length}/{roundLimit.current}</span>
              <MoveSteps
                limit={roundLimit.current}
                results={results}
              />
            </div>
            <Board
              key={serial}
              fen={fen}
              orientation={card.group.color}
              last={last}
              onMove={move}
              disabled={phase !== "playing" && phase !== "wrong"}
              hintFrom={hint ? best.current?.bestmove.slice(0, 2) : undefined}
              correction={correction}
              feedback={glow}
            />
          </div>
          <div className="rush-side">
            <section
              key={serial}
              className="panel rush-card rush-enter"
              onTouchStart={(e) => {
                swipe.current = e.touches[0].clientX;
              }}
              onTouchEnd={(e) => {
                if (
                  Math.abs(e.changedTouches[0].clientX - swipe.current) > 90 &&
                  !finished
                )
                  void next();
              }}
            >
              <div className="rush-card-actions">
                <div
                  className={`rush-feedback ${phase === "wrong" ? glow?.grade==="ok" ? "" : "wrong" : phase === "complete" || phase === "reply" ? "correct" : ""}`}
                  role="status"
                >
                  {message}
                </div>
                <button className="primary" onClick={() => next()}>
                  {finished ? "Следующая позиция" : "Пропустить"}
                </button>
              </div>
              <div className="rush-engine-status">
                {phase === "thinking" || phase === "reply"
                  ? "Stockfish думает…"
                  : finished
                    ? `${done} из ${roundLimit.current} ходов`
                    : "Ваш ход"}
              </div>
              <h2>{card.group.name}</h2>
              <p className="rush-line">{card.variant.name}</p>
              <div className="rush-frequency">
                <span>
                  {card.variant.prepared ? "Из репертуара" : "Из ваших партий"}{" "}
                  · встречалось {card.position.count} раз
                </span>
                {card.position.analyzed > 0 && (
                  <span>
                    Ошибок — {card.position.errors || 0} из{" "}
                    {card.position.analyzed}
                  </span>
                )}
              </div>
            </section>
            <section className="panel rush-map">
              <div className="panel-heading">
                <h3>Дебюты</h3>
                <small>Закреплено в вариантах</small>
              </div>
              <div className="rush-opening-list">
                {openings.map((g) => (
                  <div
                    key={g.id}
                    className={openingId(card.group) === g.id ? "selected" : ""}
                  >
                    <span className="rush-piece-icon">
                      <Piece type="n" color={g.color} />
                    </span>
                    <span>
                      {g.name}
                      {g.repeat > 0 && <small>Повторить · {g.repeat}</small>}
                    </span>
                    <progress
                      aria-label={g.name}
                      value={g.learned}
                      max={g.total || 1}
                    />
                    <small>
                      {g.learned} / {g.total}
                    </small>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
      {error && (
        <div className="error" role="alert">
          {error}{" "}
          <button
            onClick={() =>
              card
                ? retry()
                : refresh().then((data) => {
                    setError("");
                    setLoading(false);
                    if (data.length) void next(data);
                  })
            }
          >
            Повторить
          </button>
        </div>
      )}
      {saveError && (
        <div className="error" role="alert">
          {saveError} <button onClick={flush}>Сохранить ещё раз</button>
        </div>
      )}
    </section>
  );
}
