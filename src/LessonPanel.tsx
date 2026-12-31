import { lastMoveText } from "./CoachDelay";
import { useLayoutEffect, useRef, useState } from "react";
import { courseEntry, type Lesson } from "../shared/curriculum";
import { lessonSource, lessonBranch } from "../shared/lesson-source";
import { trainerNotes } from "../shared/trainer-notes";
import { notationMove } from "../shared/notation";
import { api } from "./api";

type Line = { id: string; moves: string[]; name: string };
type Progress = { done: number; total: number; percent: number };
function numbered(san: string, ply: number) {
  return Math.floor(1 + ply / 2) + (ply % 2 ? "… " : ". ") + san;
}

export function LessonSource({ lesson }: { lesson: Lesson }) {
  const video = lesson.video;
  const text = lessonSource(lesson);
  return (
    <div className="lesson-credit">
      Источник ·{" "}
      {video ? (
        <a
          target="_blank"
          rel="noopener noreferrer"
          href={`https://youtu.be/${video.id}?t=${video.seconds}`}
        >
          {text} · {Math.floor(video.seconds / 60)}:
          {String(video.seconds % 60).padStart(2, "0")} ↗
        </a>
      ) : (
        text
      )}
    </div>
  );
}

export function LessonPicker({
  lines,
  current,
  opening,
  mastery,
  onPick,
  onRandom,
  disabled,
}: {
  lines: Line[];
  current: string;
  opening: string;
  mastery: Map<string, Progress>;
  onPick: (line: Line) => void;
  onRandom: () => void;
  disabled: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [played, setPlayed] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [source, setSource] = useState("");
  const index = lines.findIndex((l) => l.id === current);
  const info = (line: Line) => courseEntry(line.id)!;
  const sources = Array.from(new Set(lines.map((l) => lessonSource(info(l)))));
  const shown = lines.filter(
    (l) => !source || lessonSource(info(l)) === source,
  );
  function studied(line: Line) {
    return mastery.get(line.id)?.percent === 100;
  }
  function align() {
    const box = trigger.current!.getBoundingClientRect(),
      d = dialog.current!;
    const width = Math.min(480, window.innerWidth - 24);
    d.style.width = width + "px";
    d.style.left =
      Math.max(
        12,
        Math.min(box.right - width, window.innerWidth - width - 12),
      ) + "px";
    const above = box.top > window.innerHeight - box.bottom;
    const room = above ? box.top : window.innerHeight - box.bottom;
    d.style.maxHeight = Math.min(590, room - 18) + "px";
    d.style.top = above ? "auto" : box.bottom + 6 + "px";
    d.style.bottom = above ? window.innerHeight - box.top + 6 + "px" : "auto";
  }
  function open() {
    setSource("");
    dialog.current!.showModal();
    align();
    requestAnimationFrame(() =>
      dialog.current
        ?.querySelector('[aria-current="true"]')
        ?.scrollIntoView({ block: "center" }),
    );
    if (!played) {
      setFailed(false);
      api("/repertoires/" + opening + "/played-lines")
        .then(setPlayed)
        .catch(() => setFailed(true));
    }
  }
  useLayoutEffect(() => {
    function resize() {
      if (dialog.current?.open) align();
    }
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  return (
    <>
      <button
        className="line-trigger"
        disabled={disabled}
        ref={trigger}
        aria-haspopup="dialog"
        onClick={open}
      >
        {index < 0 ? (
          "Линии дебюта"
        ) : (
          <>
            Линия {index + 1} <span>из {lines.length}</span>
          </>
        )}
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M3 6l5 5 5-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <dialog
        ref={dialog}
        aria-label="Линии дебюта"
        className="line-picker"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <div className="line-picker-head">
          <div>
            <strong>Линии дебюта ({shown.length})</strong>
            <button
              aria-label="Случайная линия"
              title="Случайная линия"
              disabled={disabled}
              onClick={() => {
                dialog.current?.close();
                if (source)
                  onPick(shown[Math.floor(Math.random() * shown.length)]);
                else onRandom();
              }}
            >
              ↻
            </button>
            <button
              aria-label="Закрыть линии"
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </div>
          <div className="line-counts">
            <span title="Все свои ходы вспомнили без подсказок">
              <i className="learned" />
              Изучено: {shown.filter(studied).length}
            </span>
            <span title="Линия целиком встретилась в вашей партии за этот цвет">
              <i className="played" />
              Сыграно в практике:{" "}
              {played
                ? shown.filter((l) => played.includes(l.id)).length
                : failed
                  ? "нет данных"
                  : "…"}
            </span>
          </div>
          {sources.length > 1 && (
            <div className="source-filter">
              {["", ...sources].map((s) => (
                <button
                  key={s}
                  aria-pressed={s === source}
                  onClick={() => {
                    setSource(s);
                    dialog.current?.querySelector(".line-list")?.scrollTo(0, 0);
                  }}
                >
                  {s || "Все"}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="line-list">
          {shown.map((l) => {
            const branch = lessonBranch(l.id);
            const parent =
              branch && lines.findIndex((line) => line.id === branch.parentId);
            const nested = branch && parent !== undefined && parent >= 0;
            const lesson = info(l),
              done = studied(l),
              real = played?.includes(l.id);
            return (
              <button
                key={l.id}
                data-depth={nested ? branch.depth : 0}
                aria-current={l.id === current}
                disabled={disabled}
                onClick={() => {
                  dialog.current?.close();
                  onPick(l);
                }}
              >
                <b>{lines.indexOf(l) + 1}</b>
                <span>
                  <strong>{lesson.name}</strong>
                  <small>
                    {lessonSource(lesson)} · {mastery.get(l.id)?.percent}%
                  </small>
                  {nested && (
                    <span className="branch-from">
                      Из линии {parent + 1} ·{" "}
                      {numbered(
                        lesson.san.split(" ")[branch.split],
                        branch.split,
                      )}
                    </span>
                  )}
                </span>
                <i
                  className={done ? "learned" : ""}
                  aria-label={done ? "Изучено" : "Не изучено"}
                />
                <i
                  className={real ? "played" : ""}
                  aria-label={
                    !played
                      ? "Нет данных"
                      : real
                        ? "Сыграно в партии"
                        : "Не встречалось"
                  }
                />
              </button>
            );
          })}
        </div>
      </dialog>
    </>
  );
}

export function CoachTyping() {
  return (
    <span className="coach-typing" role="status" aria-label="Тренер печатает">
      <i/><i/><i/>
    </span>
  );
}

function DelayedCoachMessage({ text, concealed, historical = false }: {
  text: string;
  concealed: boolean;
  historical?: boolean;
}) {
  const [visible, setVisible] = useState(historical);
  const message = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    if (visible) return;
    const timer = window.setTimeout(() => setVisible(true), 1500);
    return () => window.clearTimeout(timer);
  }, [visible]);
  useLayoutEffect(() => {
    const thread = message.current?.closest(".trainer-tab-body");
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [visible]);
  return visible
    ? <p className="thought" aria-hidden={concealed} ref={message}>{text.trimEnd().replace(/\.+$/, "")}</p>
    : <CoachTyping />;
}

export function CoachThread({
  concealed,
  lesson,
  ply,
  start,
  color,
  active,
  tries,
  typing,
  ideas,
  reactions,
  pending,
}: {
  lesson: Lesson;
  ply: number;
  start: number;
  color: string;
  active: boolean;
  pending?: string;
  concealed: boolean;
  typing:boolean;
  ideas:number[];
  reactions:Record<number,string>;
  tries: { ply: number; san: string; optimal:boolean }[];
}) {
  const box = useRef<HTMLDivElement>(null);
  const moves = lesson.san.split(" ");
  const own = (i: number) => i % 2 === (color === "w" ? 0 : 1);
  const first = Math.min(start, ply);
  useLayoutEffect(() => {
    const el = box.current?.closest(".trainer-tab-body");
    if (!el) return;
    const latest = () => {
      el.scrollTop = el.scrollHeight;
    };
    latest();
    const resize = new ResizeObserver(latest);
    resize.observe(el);
    return () => resize.disconnect();
  }, [ply, lesson, active, tries, pending, typing, ideas]);
  return (
    <div
      className="coach-thread"
      ref={box}
      role="log"
      aria-label="Диалог с тренером"
    >
      {moves.slice(0, ply + 1).map((san, i) => {
        if (!own(i) || i < first) return null;
        const note = trainerNotes[moves.slice(0, i + 1).join(" ")];
        return (
          <div key={lesson.id + ":" + i}>
            <DelayedCoachMessage historical={i < ply} concealed={concealed} text={lastMoveText(moves, i)} />
            {tries
              .filter((t) => t.ply === i)
              .map((t, index) => (
                <div key={index}>
                  <div className="graded-reply" data-optimal={t.optimal}>
                    <p className="my-move">{numbered(t.san, i)}</p>
                    <span>{t.optimal?"Оптимальный":"Неоптимальный ход"}</span>
                  </div>
                  {t.optimal && <DelayedCoachMessage historical={i < ply} concealed={concealed} text="Stockfish тоже выбрал этот ход. Сейчас мы учим другую линию" />}
                </div>
              ))}
            {i===ply && active && typing && <CoachTyping />}
            {ideas.includes(i) && note && <p className="thought" aria-hidden={concealed}>{note.trimEnd().replace(/\.+$/, "")}</p>}
            {ply > i && <p className="my-move">{numbered(san, i)}{reactions[i] && <span className="coach-reaction">{reactions[i]}</span>}</p>}
          </div>
        );
      })}
      {pending && <p className="my-move">{numbered(pending, ply)}</p>}
      {ply < moves.length && !own(ply) && active && (
        <small>Ход соперника…</small>
      )}
      {ply >= moves.length && (
        <>
          {!own(moves.length - 1) && (
            <small>
              Соперник · {numbered(moves[moves.length - 1], moves.length - 1)}
            </small>
          )}
          {lesson.trap && <DelayedCoachMessage concealed={concealed} key={lesson.id} text={lesson.trap} />}
        </>
      )}
    </div>
  );
}

export function MoveComposer({
  fen,
  waiting,
  busy,
  onMove,
  onEdit,
}: {
  fen: string;
  waiting: boolean;
  busy: boolean;
  onEdit:()=>void;
  onMove: (move: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState(false);
  useLayoutEffect(() => {
    setDraft("");
    setInvalid(false);
  }, [fen]);
  return (
    <form
      className="move-composer"
      onSubmit={(e) => {
        e.preventDefault();
        if (waiting || busy || !draft.trim()) return;
        const move = notationMove(fen, draft);
        if (!move) {
          onEdit();
          setInvalid(true);
          return;
        }
        setDraft("");
        setInvalid(false);
        void onMove(move);
      }}
    >
      {invalid && (
        <div role="alert">
          Проверь запись
        </div>
      )}
      <div className="move-entry">
        <input
          aria-label="Ответ тренеру в шахматной нотации"
          aria-invalid={invalid}
          value={draft}
          onChange={(e) => {
            onEdit();
            setDraft(e.target.value);
            setInvalid(false);
          }}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="send"
          maxLength={24}
          placeholder={
            waiting
              ? "Ход соперника…"
              : busy
                ? "Проверяю…"
                : "Твой ход · Nf3, Кf3, e4"
          }
          readOnly={waiting || busy}
        />
        <button
          type="submit"
          aria-label="Отправить ход"
          title="Отправить ход"
          disabled={waiting || busy || !draft.trim()}
          onMouseDown={(e) => e.preventDefault()}
        >
          <svg
            viewBox="0 0 20 20"
            width="20"
            height="20"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M10 16V4m-6 6 6-6 6 6" />
          </svg>
        </button>
      </div>
    </form>
  );
}
