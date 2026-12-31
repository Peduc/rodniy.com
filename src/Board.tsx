import { earnsPoint, type Grade } from "../shared/move-grade";
import { createPortal } from "react-dom";
import { useState, useEffect, useLayoutEffect, useRef, useId } from "react";
import { Chess, type Square } from "chess.js";
import { unlockMoveAudio, playMoveSound } from "./move-sound";
import { Piece } from "./Piece";
const names: Record<string, string> = {
  k: "король",
  q: "ферзь",
  r: "ладья",
  b: "слон",
  n: "конь",
  p: "пешка",
};
export function GradeKey({theory=false}={}) {
  return <div className="grade-key">
    <span data-grade="book">Теория</span><span data-grade="best">Лучший ход Stockfish</span>
    <span data-grade="ok">Допустимо</span><span data-grade="error">Ошибка или неточность</span>
    <small>{theory ? "Только синий ход продолжает линию. Очко даётся с первой попытки." : "Очко дают только синий и зелёный с первой попытки."}</small>
  </div>;
}

export function MoveSteps({ limit, results }: { limit: number; results: Grade[] }) {
  const correct = results.filter(earnsPoint).length;
  const label = `Верно с первой попытки — ${correct} из ${limit}. Ошибок — ${results.length - correct}.`;
  return (
    <span className="rush-steps" role="img" aria-label={label} title={label}>
      {Array.from({ length: limit }, (_, i) => (
        <i key={i} data-grade={results[i]} />
      ))}
    </span>
  );
}

type BoardTools = {
  caption: React.ReactNode;
  extraAction?: React.ReactNode;
  onActivity?: (holding: boolean) => void;
  hint: boolean;
  hintDisabled?: boolean;
  onHint: () => void;
  settingsLabel: string;
  onSettings: () => void;
};

function BoardActions({ hint, hintDisabled, onHint, settingsLabel, onSettings, children, extraAction }: React.PropsWithChildren<BoardTools>) {
  return (
    <div className="board-actions" role="group" aria-label="Действия на доске">
      {children}
      <button
        type="button"
        className="practice-light"
        aria-label="Подсветить фигуру"
        title={hint ? "Скрыть подсказку" : "Подсветить фигуру"}
        aria-pressed={hint}
        disabled={hintDisabled}
        onClick={onHint}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M9 16c0-3-3.5-3.5-3.5-8a6.5 6.5 0 0 1 13 0C18.5 12.5 15 13 15 16Z"
            fill={hint ? "currentColor" : "none"} />
          <path d="M9.5 19h5M11 22h2" />
        </svg>
      </button>
      <button
        type="button"
        className="practice-gear"
        title={settingsLabel}
        aria-label={settingsLabel}
        aria-haspopup="dialog"
        onClick={onSettings}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="m10 2-.5 2.4-2 .9-2.1-1.2-2.8 4.8 2 1.6v3l-2 1.6 2.8 4.8 2.1-1.2 2 .9L10 22h4l.5-2.4 2-.9 2.1 1.2 2.8-4.8-2-1.6v-3l2-1.6-2.8-4.8-2.1 1.2-2-.9L14 2Z" />
          <circle cx="12" cy="12" r="3.3" />
        </svg>
      </button>
      {extraAction}
    </div>
  );
}

export function Board({
  fen,
  orientation = "w",
  onMove,
  last,
  hintFrom,
  tools,
  correction,
  feedback,
  disabled = false,
}: {
  fen: string;
  orientation?: string;
  onMove?: (m: string) => void;
  last?: string;
  hintFrom?: string;
  tools?: BoardTools;
  correction?: string;
  feedback?: {id:number;grade:Grade} | null;
  disabled?: boolean;
}) {
  const arrowId = useId().replace(/:/g, "");
  const point = (s: string) => { const f=s.charCodeAt(0)-97, r=Number(s[1])-1; return orientation === "w" ? [(f+.5)*100,(7-r+.5)*100] : [(7-f+.5)*100,(r+.5)*100]; };
  const arrow = correction ? [point(correction.slice(0,2)),point(correction.slice(2,4))] : null;
  const drag = useRef<{ from: string; x: number; y: number; moved: boolean } | null>(null);
  const suppressClick = useRef(false);
  const [dragVisual, setDragVisual] = useState<{ from: string; x: number; y: number } | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const previous = useRef({ fen, orientation });
  const [sound, setSound] = useState(() => {
    try {
      return localStorage.getItem("chess-sound") !== "off";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    const unlock = () => unlockMoveAudio();
    document.addEventListener("pointerdown", unlock, { once: true });
    document.addEventListener("keydown", unlock, { once: true });
    return () => {
      document.removeEventListener("pointerdown", unlock);
      document.removeEventListener("keydown", unlock);
    };
  }, []);
  useLayoutEffect(() => {
    const old = previous.current;
    previous.current = { fen, orientation };
    if (old.fen === fen || old.orientation !== orientation) return;
    const c = new Chess(old.fen);
    const move = c.moves({ verbose: true }).find((m) => {
      const next = new Chess(old.fen);
      next.move(m);
      return next.fen() === fen;
    });
    if (!move) return;
    if (sound) playMoveSound(!!move.captured);
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const pairs: string[][] = [[move.from, move.to]];
    if (move.flags.includes("k"))
      pairs.push(["h" + move.from[1], "f" + move.from[1]]);
    if (move.flags.includes("q"))
      pairs.push(["a" + move.from[1], "d" + move.from[1]]);
    const animations: Animation[] = [];
    for (const [from, to] of pairs) {
      const source = boardRef.current?.querySelector(`[data-square="${from}"]`);
      const target = boardRef.current?.querySelector(
        `[data-square="${to}"] .piece`,
      ) as HTMLElement | null;
      if (!source || !target) continue;
      const square = target.parentElement!;
      const a = source.getBoundingClientRect(),
        b = square.getBoundingClientRect();
      square.style.zIndex = "4";
      const animation = target.animate(
        [
          { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)` },
          { transform: "translate(0,0)" },
        ],
        { duration: 240, easing: "cubic-bezier(.2,.7,.3,1)" },
      );
      animation.onfinish = animation.oncancel = () => {
        square.style.zIndex = "";
      };
      animations.push(animation);
    }
    return () => animations.forEach((a) => a.cancel());
  }, [fen, orientation]);
  const [selected, setSelected] = useState<string | null>(null),
    [promotion, setPromotion] = useState<string | null>(null);
  useEffect(() => {
    setSelected(null);
    setPromotion(null);
    drag.current = null;
    setDragVisual(null);
  }, [fen]);
  const c = new Chess(fen);
  const files = orientation === "w" ? "abcdefgh" : "hgfedcba";
  const ranks =
    orientation === "w" ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8];
  const legal = selected
    ? c.moves({ square: selected as Square, verbose: true }).map((m) => m.to)
    : [];
  function move(from: string, to: string) {
    if (disabled || !onMove) return;
    const options = c
      .moves({ square: from as Square, verbose: true })
      .filter((m) => m.to === to);
    if (!options.length) return;
    if (options.some((m) => m.promotion)) {
      setPromotion(from + to);
      return;
    }
    onMove(from + to);
    setSelected(null);
  }
  function click(square: string) {
    if (disabled || !onMove) return;
    if (selected && selected !== square) {
      if (c.get(square as Square)?.color === c.turn()) {
        setSelected(square);
        return;
      }
      move(selected, square);
    } else setSelected(selected === square ? null : square);
  }
  const soundButton = (
    <button
      type="button"
      className="sound-toggle"
      aria-label="Звук ходов"
      title={sound ? "Выключить звук" : "Включить звук"}
      aria-pressed={sound}
      onClick={() => {
        unlockMoveAudio();
        setSound(!sound);
        try {
          localStorage.setItem("chess-sound", sound ? "off" : "on");
        } catch {}
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M3 9h4l5-4v14l-5-4H3Z" />
        <path d={sound ? "M16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" : "m16 10 5 5m0-5-5 5"} />
      </svg>
    </button>
  );
  return (
    <div className="board-shell">
      {onMove && (
        <div className="board-head">
          {tools?.caption}
          {tools ? <BoardActions {...tools}>{soundButton}</BoardActions> : soundButton}
        </div>
      )}
      <div
        ref={boardRef}
        onPointerDownCapture={() => tools?.onActivity?.(false)}
        onLostPointerCapture={() => tools?.onActivity?.(false)}
        onKeyDownCapture={() => tools?.onActivity?.(false)}
        className="board"
        role="group"
        aria-label="Шахматная доска"
      >
        {ranks.flatMap((rank, row) =>
          [...files].map((file, col) => {
            const square = file + rank;
            const p = c.get(square as Square);
            return (
              <button
                key={square}
                data-square={square}
                className={`square ${hintFrom === square ? "hint-piece" : ""} ${(row + col) % 2 ? "dark" : "light"} ${selected === square ? "selected" : ""} ${last && (last.slice(0, 2) === square || last.slice(2, 4) === square) ? "last" : ""}`}
                aria-label={`${square}${hintFrom === square ? " — подсказка: ходите этой фигурой" : ""}${p ? " " + (p.color === "w" ? "белые " : "чёрные ") + names[p.type] : ""}`}
                onClick={() => {
                  if (suppressClick.current) { suppressClick.current = false; return; }
                  click(square);
                }}
                onPointerDown={(e) => {
                  suppressClick.current = false;
                  if (disabled || !onMove || e.button !== 0 || p?.color !== c.turn()) return;
                  drag.current = { from: square, x: e.clientX, y: e.clientY, moved: false };
                  e.currentTarget.setPointerCapture(e.pointerId);
                  tools?.onActivity?.(true);
                }}
                onPointerMove={(e) => {
                  const start = drag.current;
                  if (!start) return;
                  const x = e.clientX - start.x, y = e.clientY - start.y;
                  if (Math.hypot(x, y) > 5) start.moved = true;
                  if (start.moved) { setSelected(start.from); setDragVisual({ from: start.from, x, y }); }
                }}
                onPointerUp={(e) => {
                  const start = drag.current;
                  drag.current = null;
                  setDragVisual(null);
                  if (!start?.moved) return;
                  suppressClick.current = true;
                  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-square]");
                  if (target && boardRef.current?.contains(target)) move(start.from, target.dataset.square!);
                  else setSelected(null);
                }}
                onPointerCancel={() => { drag.current = null; setDragVisual(null); setSelected(null); suppressClick.current = true; }}
                style={dragVisual?.from === square ? { zIndex: 5 } : undefined}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  move(e.dataTransfer.getData("text/plain"), square);
                }}
              >
                {col === 0 && <small className="rank">{rank}</small>}
                {row === 7 && <small className="file">{file}</small>}
                {p && (
                  <span
                    draggable={false}
                    onDragStart={(e) => e.preventDefault()}
                    style={dragVisual?.from === square ? { transform: `translate(${dragVisual.x}px, ${dragVisual.y}px)`, pointerEvents: "none" } : undefined}
                    className={"piece " + p.color}
                  >
                    <Piece type={p.type} color={p.color} />
                  </span>
                )}
                {legal.includes(square as Square) && (
                  <i className={p ? "capture" : "dot"} />
                )}
              </button>
            );
          }),
        )}
        {feedback && (earnsPoint(feedback.grade)
          ? <span key={feedback.id} aria-hidden="true" className="board-flash" data-grade={feedback.grade} />
          : createPortal(<span key={feedback.id} aria-hidden="true" className="board-flash screen-glow" data-grade={feedback.grade} />, document.body))}
        {arrow && <svg className="board-correction" viewBox="0 0 800 800" role="img" aria-label="Правильный ход" style={{position:"absolute",inset:0,width:"100%",height:"100%",pointerEvents:"none",zIndex:8}}>
          <defs><marker id={arrowId} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3" markerHeight="3" orient="auto-start-reverse"><path d="M0 0L10 5L0 10Z" fill="#ed5555"/></marker></defs>
          <g opacity=".68"><line x1={arrow[0][0]} y1={arrow[0][1]} x2={arrow[1][0]} y2={arrow[1][1]} stroke="#ed5555" strokeWidth="18" strokeLinecap="round" markerEnd={`url(#${arrowId})`} /></g>
        </svg>}
      </div>
      {promotion && (
        <div className="promotion">
          <strong>Превращение пешки</strong>
          {["q", "r", "b", "n"].map((p) => (
            <button
              key={p}
              onClick={() => {
                onMove?.(promotion + p);
                setPromotion(null);
              }}
            >
              <Piece type={p} color={c.turn()} /> {names[p]}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
export function MoveStrip({
  moves,
  index,
  onSelect,
}: {
  moves: string[];
  index: number;
  onSelect: (n: number) => void;
}) {
  return (
    <div className="move-list" aria-label="Запись ходов">
      <button
        className={index === 0 ? "active move-start" : "move-start"}
        aria-current={index === 0 ? "step" : undefined}
        onClick={() => onSelect(0)}
      >
        Начальная позиция
      </button>
      <div className="move-columns">
        <span>№</span>
        <span>Белые</span>
        <span>Чёрные</span>
      </div>
      <div className="move-rows">
        {Array.from({ length: Math.ceil(moves.length / 2) }, (_, row) => (
          <div className="move-row" key={row}>
            <span>{row + 1}.</span>
            {[row * 2, row * 2 + 1].map((i) =>
              moves[i] ? (
                <button
                  key={i}
                  className={index === i + 1 ? "active" : ""}
                  aria-current={index === i + 1 ? "step" : undefined}
                  onClick={() => onSelect(i + 1)}
                >
                  {moves[i]}
                </button>
              ) : (
                <span key={i} />
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
