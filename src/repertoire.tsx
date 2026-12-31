import { gradeLabel, isBookMove, type Grade } from "../shared/move-grade";
import type { openingDecisions } from "../shared/decisions";
import { Decisions } from "./decisions";
import { PersonalBranches, PlayButton } from "./personal-branches";
import { VariationSearch } from "./variation-search";
import { reviewGuide } from "../shared/review-guide";
import { lessonOffset, lessonProgress, lessonSeries, preparedStart, openingRoots, openingMapRoot, insideOpening } from "../shared/opening-map";
import { openingCoverage } from "../shared/coverage";
import { trainerNotes } from "../shared/trainer-notes";
import { authorOrder, preferredLesson } from "../shared/lesson-source";
import { courseEntry } from "../shared/curriculum";
import { MoveComposer, CoachTyping, CoachThread, LessonPicker, LessonSource } from "./LessonPanel";
import { drawLesson, repertoireReply, continuationLine } from "../shared/training-choice";
import { useMemo, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Board, GradeKey, MoveSteps, MoveStrip } from "./Board";
import { api, date } from "./api";
import { PageTitle } from "./main";
import { positionKey, playUci } from "../shared/chess";
function compactNumber(n: number) {
  return new Intl.NumberFormat("ru-RU", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(n);
}
function state(t: any) {
  return !t
    ? "untrained"
    : t.due <= Date.now()
      ? "due"
      : t.streak >= 3
        ? "mastered"
        : "learning";
}
const labels: any = {
  untrained: "Не изучено",
  due: "Пора повторить",
  mastered: "Закреплено",
  learning: "Изучается",
};
function at(moves: string[]) {
  const c = new Chess();
  moves.forEach((m) => playUci(c, m));
  return c;
}
function sans(moves: string[]) {
  const c = new Chess();
  return moves.map((m) => playUci(c, m).san);
}
function mixedLesson(rep:any) {
  const lines=rep.lines.filter((l:any)=>courseEntry(l.id));
  if(!lines.length) return rep.lines[0];
  const key="lesson-cycle:"+rep.id;
  let recent:string[]=[];
  try {
    const stored=JSON.parse(localStorage.getItem(key)||"[]");
    if(Array.isArray(stored))recent=stored;
  } catch {}
  const pick=drawLesson(lines.map((l:any)=>l.id),recent,Math.random,preferredLesson);
  try {localStorage.setItem(key,JSON.stringify(pick.recent))} catch {}
  return lines.find((l:any)=>l.id===pick.id);
}

function SeriesLength({ value, videoMoves, onChange }: {
  value:number; videoMoves?:number; onChange:(n:number)=>void;
}) {
  const [draft,setDraft] = useState(String(value));
  useEffect(()=>setDraft(String(value)),[value]);
  const min = videoMoves === undefined ? 2 : 1;
  const max = videoMoves ?? 8;
  const choices = Array.from({length:max-min+1},(_,i)=>min+i);
  if (max <= 1) return <span className="subtle">В этой позиции один ваш ход.</span>;
  const columns = Math.ceil(choices.length / Math.ceil(choices.length / 7));
  function choose(n:number) {
    setDraft(String(n));
    onChange(n);
  }
  function commit() {
    const n = Number(draft);
    if (/^[0-9]+$/.test(draft) && n >= min && n <= max) choose(n);
    else setDraft(String(value));
  }
  return <div>
    <label className="length-label">Ваших ходов в серии
      <span className="length-value">
        <input type="text" inputMode="numeric" value={draft}
          onFocus={e=>e.currentTarget.select()}
          onChange={e=>setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault(); e.currentTarget.blur();}}}
        />
        {videoMoves !== undefined && <span>из {videoMoves}</span>}
      </span>
    </label>
    <div className="length-options" style={{gridTemplateColumns:`repeat(${columns}, minmax(0,1fr))`}}>
      {choices.map(n=><button key={n} type="button" aria-pressed={value===n}
        title={n===videoMoves ? "До конца линии" : undefined}
        onClick={()=>choose(n)}>{n}</button>)}
    </div>
  </div>;
}

function TrainingMode({value,disabled,hasLessons,onChange}:{
  value:string;disabled:boolean;hasLessons:boolean;onChange:(mode:string)=>void;
}) {
  const [compact,setCompact]=useState(()=>matchMedia("(max-width:680px)").matches);
  useEffect(()=>{
    const media=matchMedia("(max-width:680px)");
    const resize=()=>setCompact(media.matches);
    media.addEventListener("change",resize);
    return ()=>media.removeEventListener("change",resize);
  },[]);
  return <select aria-label="Режим тренировки" className="training-mode" value={value}
    disabled={disabled} onChange={e=>onChange(e.target.value)}>
    {!value && <option value="" disabled>Режим</option>}
    <option value="theory" disabled={!hasLessons}>Теория</option>
    <option value="lichess">{compact?"Lichess":"Частые на Lichess"}</option>
    <option value="personal">{compact?"Партии":"Мои партии"}</option>
    <option value="errors">Ошибки</option>
  </select>;
}

function PlaybackIcon({pause=false}:{pause?:boolean}) {
  return <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" style={{verticalAlign:"middle"}} fill="currentColor">
    <path d={pause ? "M3 2h4v12H3zM9 2h4v12H9z" : "M3 1.5v13L14 8z"}/>
  </svg>;
}

type OpeningChoice = { id: string; name: string; color: "w" | "b" };

export function Repertoire({ training, target, fail, navigate, coachDelay, coachControl }: any) {
  const lastByColor = useRef<Partial<Record<OpeningChoice["color"], string>>>({});
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const keepTheory = useRef(training && !target?.startPath && !target?.lineId && !target?.errors);
  const [theoryStart,setTheoryStart] = useState<number|null>(null);
  const theory = training && theoryStart !== null;
  const [fromStart, setFromStart] = useState(false);
  const [prioritizeErrors,setPrioritizeErrors]=useState(!keepTheory.current);
  const [problems,setProblems]=useState<ReturnType<typeof openingDecisions>>([]);
  const [problemIndex,setProblemIndex]=useState(0);
  const [finding,setFinding]=useState(false);
  const [feedback,setFeedback]=useState<{id:number;grade:Grade;text:string}|null>(null);
  const [section,setSection] = useState("Обзор");
  const [results,setResults] = useState<Grade[]>([]);
  const [paused,setPaused]=useState<{path:string[];running:boolean;free:boolean;assisted:boolean;feedback:typeof feedback}|null>(null);
  const retry = useRef<{id:string} | null>(null);
  const feedbackId=useRef(0);
  const returningWithHelp=useRef(false);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [edit,setEdit]=useState<{ply:number;session:number;holding:boolean}>();
  const [reactions,setReactions]=useState<Record<number,string>>({});
  const [typing,setTyping]=useState(false);
  const [ideas,setIdeas]=useState<number[]>([]);
  const [pendingSan,setPendingSan]=useState<string>();
  const [tries,setTries]=useState<{ply:number;san:string;optimal:boolean}[]>([]);
  const [replay,setReplay]=useState<string[]>([]);
  const [autoPlay,setAutoPlay]=useState(false);
  const [exploring, setExploring] = useState(false);
  const [freeContinuation, setFreeContinuation] = useState(false);
  const [hideCoach, setHideCoach] = useState(false);
  const inkLabel = hideCoach ? "Показать сообщения тренера" : "Скрыть сообщения тренера";
  const [sideTab, setSideTab] = useState("moves");
  const [priorities, setPriorities] = useState<any[]>([]),
    [list, setList] = useState<OpeningChoice[]>([]),
    [selected, setSelected] = useState(target?.id || "ponziani"),
    [rep, setRep] = useState<any>(null),
    [lineId, setLineId] = useState(target?.lineId || ""),
    [path, setPath] = useState<string[]>([]),
    [notes, setNotes] = useState(""),
    [message, setMessage] = useState(""),
    [explorer, setExplorer] = useState<any>(null),
    [explorerError, setExplorerError] = useState(""),
    [explorerLoading, setExplorerLoading] = useState(false),
    [branchStats, setBranchStats] = useState<any>(null),
    [rs, setRs] = useState("1600,1800,2000"),
    [ss, setSs] = useState("blitz,rapid"),
    [mode, setMode] = useState("coach"),
    [movement, setMovement] = useState("auto"),
    [pendingReply, setPendingReply] = useState<{ path: string; uci: string } | null>(null),
    [regularLength, setRegularLength] = useState(8),
    [videoLength, setVideoLength] = useState<number | null>(null),
    [running, setRunning] = useState(false),
    [assisted, setAssisted] = useState(false),
    [hadHelp, setHadHelp] = useState(false),
    [busy, setBusy] = useState(false),
    [hint, setHint] = useState(false),
    [engineHint,setEngineHint]=useState<string>();
  const [replySource,setReplySource] = useState("");
  const hintRequest=useRef(0);
  const mapPanel=useRef<HTMLElement>(null);
  useEffect(() => {
    if (running && sideTab === "engine") { setAssisted(true); setHadHelp(true); }
  }, [running, sideTab, path]);

  const explicitSelection = target?.id===selected && (target.startPath || target.lineId);
  const preferProblems=training && !theory && prioritizeErrors && !explicitSelection;
  const problem=preferProblems && problems[problemIndex];
  const scopedPractice = !!problem || !theory && !!(training && target?.id === selected && target?.explorerPractice && rep && target?.startPath && openingRoots(rep.id).some(root => insideOpening(root, target.startPath)));
  const source = replySource || (problem || target?.personalPractice ? "personal" : "lichess");
  const personalPractice = scopedPractice && source === "personal";
  const explicitPath = training && target?.id === selected && target?.startPath && rep && (scopedPractice || continuationLine(rep.lines, target.startPath, target.lineId)) ? target.startPath : null;
  function startPosition(branch: any, initial = fromStart) {
    if (!training || !rep) return [];
    if (theory && branch) return branch.moves.slice(0,theoryStart);
    if (problem) return problem.path;
    if (!branch) return explicitPath || [];
    if (explicitPath && (scopedPractice || explicitPath.every((m:string,i:number) => branch.moves[i] === m))) return explicitPath;
    return initial ? [] : preparedStart(rep.id, branch.moves, rep.color);
  }
  const entryPath: string[] = startPosition(rep?.lines.find((l:any)=>l.id===lineId));
  function playTheory(branch:any, offset = lessonOffset(rep.id,rep.color,branch)) {
    session.current++;
    resetFeedback();
    setTheoryStart(offset);
    setVideoLength(null);
    setLineId(branch.id);
    setPath(branch.moves.slice(0,offset));
    setSideTab("coach");
    document.querySelector(".trainer-tab-body")?.scrollTo(0,0);
    setPendingReply(null);
    setHint(false);
    setHadHelp(false);
    setAssisted(false);
    setExploring(false);
    setFreeContinuation(false);
    setBusy(inFlight.current);
    setRunning(true);
    setMessage("Воспроизведите ход из выбранного варианта.");
    if ((document.querySelector(".practice-toolbar")?.getBoundingClientRect().top ?? 0)<0) window.scrollTo(0,0);
  }
  function chooseLine(id:string) {
    resetFeedback();
    const branch = rep.lines.find((l:any)=>l.id===id);
    setLineId(id);
    setPath(startPosition(branch));
    setExploring(false);
    setFreeContinuation(false);
    setMessage("");
  }
  const entryApplied = useRef<any>(null);
  const loadVersion = useRef(0);
  const session = useRef(0),
    inFlight = useRef(false);
  const load = async () => {
    const version = ++loadVersion.current;
    const r = await api("/repertoires/" + selected);
    if (version !== loadVersion.current) return null;
    setRep(r);
    return r;
  };
  useEffect(() => {
    api("/repertoires").then(setList).catch(fail);
    api("/practice-priorities").then(setPriorities).catch(fail);
  }, []);
  useEffect(() => {
    session.current++;
    entryApplied.current = null;
    setTheoryStart(null);
    setReplySource("");
    setExploring(false);
    setBusy(false);
    setHint(false);
    setFreeContinuation(false);
    setRunning(false);
    setPendingReply(null);
    setMessage("");
    load()
      .then((r) => {
        if (!r) return;
        setNotes(r.notes);
        const first = r.lines.find((l:any)=>l.id===target?.lineId) ||
          r.lines.find((l:any)=>l.id.startsWith("course-v2-")) || r.lines[0];
        if (training && keepTheory.current && first) {
          keepTheory.current=false;
          const next=mixedLesson(r);
          playTheory(next,lessonOffset(r.id,r.color,next));
          return;
        }
        setLineId(first?.id || "");
        setPath(training && first && !fromStart ? preparedStart(r.id,first.moves,r.color) : []);
      })
      .catch(fail);
    return () => {
      loadVersion.current++;
    };
  }, [selected]);
  useEffect(() => {
    setRunning(false);
    session.current++;
    setPendingReply(null);
    setPath(entryPath);
    if (!training) {entryApplied.current = null; setTheoryStart(null);}
  }, [training]);
  function resetFeedback(){
    setPendingSan(undefined);
    setIdeas([]);
    setTyping(false);
    setTries([]);
    setEdit(undefined);
    setReactions({});
    setReplay([]);
    setAutoPlay(false);
    setPaused(null);
    feedbackId.current++;
    retry.current=null;
    setResults([]);
    setFeedback(null);
  }
  function openProblem(items:ReturnType<typeof openingDecisions>,index:number) {
    session.current++;
    resetFeedback();
    setProblemIndex(index);
    setPath(items[index].path);
    setHint(false);
    setHadHelp(false);
    setAssisted(false);
    setPendingReply(null);
    setExploring(false);
    setFreeContinuation(false);
    setRunning(true);
    setMessage("");
  }
  useEffect(()=>{
    resetFeedback();
    setProblems([]);
    setProblemIndex(0);
    setFinding(false);
    if(!preferProblems || rep?.id!==selected || keepTheory.current) return;
    let active=true;
    setFinding(true);
    api("/repertoires/"+selected+"/decisions?practice=1").then(items=>{
      if(!active) return;
      // Defer solved forks for one day without changing the game statistics.
      try {
        const recent=JSON.parse(localStorage.getItem("solved-forks:"+selected) || "{}");
        const cutoff=Date.now()-86400000;
        items.sort((a:any,b:any)=>Number(recent[a.path.join(" ")]>cutoff)-Number(recent[b.path.join(" ")]>cutoff));
      } catch {}
      setProblems(items);
      if(items.length) openProblem(items,0);
      else setMessage("Ошибок в разобранных развилках пока нет. Можно пройти подготовленный вариант.");
    }).catch(e=>{if(active) fail(e)}).finally(()=>{if(active)setFinding(false)});
    return ()=>{active=false};
  },[preferProblems,selected,rep?.id,training,target]);
  useEffect(() => {
    if (theory || preferProblems || !training || !target || !rep || rep.id !== selected || target.id !== selected || entryApplied.current === target) return;
    entryApplied.current = target;
    // A named lesson must use its scripted replies, even when launched from search or the map.
    const lesson = courseEntry(target.lineId);
    const requested = lesson && rep.lines.find((l:any)=>l.id===target.lineId);
    if (lesson && requested && !target.explorerPractice) {
      const path = target.startPath;
      if (path && path.every((m:string,i:number)=>requested.moves[i]===m)) {
        playTheory(requested, path.length < requested.moves.length ? path.length : lesson.challenge.ply);
      } else {
        playTheory(requested);
      }
      return;
    }
    session.current++;
    setPendingReply(null);
    const branch = continuationLine(rep.lines, target.startPath || [], target.lineId);
    if (target.startPath && !branch && !scopedPractice) {
      setRunning(false);
      setPath([]);
      setMessage("Эта позиция не входит в выбранный дебют. Начните его подготовленную ветку.");
      return;
    }
    if (branch) setLineId(branch.id);
    setHint(false);
    setExploring(false);
    setFreeContinuation(false);
    setPath(target.startPath || startPosition(branch));
    setMode(scopedPractice ? "weighted" : "line");
    setMovement("auto");
    setAssisted(false);
    setHadHelp(false);
    setMessage(scopedPractice ? target?.personalPractice ? "Изучаем частый вариант из ваших партий. Ответы компьютера выбираются по вашей истории; если продолжений нет, отвечает Stockfish." : "Изучаем продолжение выбранного дебюта по Lichess. Ходы проверяет Stockfish." : target.startPath ? "Продолжаем выбранную дебютную ветку с этой позиции." : "");
    setRunning(!!target.startPath);
  }, [training, target, rep, selected, scopedPractice]);
  const fen = at(path).fen(),
    key = positionKey(fen),
    line = rep?.lines.find((l: any) => l.id === lineId),
    record = rep?.training.find((t: any) => t.position === key);
  const lessonPlan = theory && !freeContinuation && line
    ? lessonSeries(line,rep.color,theoryStart,null,videoLength)
    : null;
  const length = lessonPlan?.limit ?? regularLength;
  // The opponent and move checks can still be waiting when settings change.
  const limit = useRef(length);
  useLayoutEffect(() => { limit.current = length; }, [length]);
  useEffect(() => {
    setHint(false);
    setEngineHint(undefined);
    hintRequest.current++;
  }, [fen,selected,training]);
  useEffect(()=>{
    const element=mapPanel.current?.querySelector(".compact-map-option");
    if (!running || scopedPractice || !element || at(path).turn()!==rep?.color) return;
    const observer = new IntersectionObserver(([entry])=>{
      if(entry.intersectionRatio >= .5) {
        setAssisted(true);
        setHadHelp(true);
        observer.disconnect();
      }
    }, {threshold:.5});
    observer.observe(element);
    return ()=>observer.disconnect();
  },[fen,running,scopedPractice,rep?.color]);
  const branchMove = line?.moves.slice(0, path.length).join(" ") === path.join(" ") ? line?.moves[path.length] : undefined;
  const hintMove = branchMove && ((theory && !freeContinuation) || isBookMove(fen,branchMove,selected)) ? branchMove : undefined;
  const ply=path.length;
  const edited = edit?.ply === ply && edit.session === session.current;
  function recordActivity(holding = false) {
    if (running && theory) setEdit({ply, session: session.current, holding});
  }
  const waitingForAnswer = theory && !freeContinuation && running && !settingsOpen &&
    rep?.id===selected && !!branchMove && at(path).turn()===rep.color && !ideas.includes(ply) &&
    !busy && !(edited && edit.holding);
  const turnSession=session.current;
  const thinkingStarted = useRef(0);
  useLayoutEffect(() => {
    thinkingStarted.current = performance.now();
  }, [turnSession, lineId, fen, running, settingsOpen]);

  useLayoutEffect(()=>{
    setTyping(false);
    if(!waitingForAnswer) return;
    // Activity may extend the thinking window, but must never shorten it.
    const remaining = coachDelay * 1000 - (performance.now() - thinkingStarted.current);
    const wait = Math.max(remaining, edited ? 10000 : 0);
    let send:number | undefined;
    const start=window.setTimeout(()=>{
      setTyping(true);
      send=window.setTimeout(()=>{
        setTyping(false);
        setIdeas(old=>[...old,ply]);
      },4000);
    },wait);
    return ()=>{window.clearTimeout(start);window.clearTimeout(send)};
  },[waitingForAnswer,turnSession,ply,coachDelay,lineId,fen,edit,edited]);
  async function showHint(){
    if (hint) {setHint(false);return;}
    const id=++hintRequest.current;
    const token=session.current;
    try {
      const from=(hintMove || (await api("/coach",{fen})).best.bestmove).slice(0,2);
      if (id!==hintRequest.current || token!==session.current) return;
      setEngineHint(from);
      setHint(true);
      if(running){setAssisted(true);setHadHelp(true);}
    } catch(e){if(id===hintRequest.current)fail(e)}
  }
  useEffect(() => {
    setHint(false);
    setAssisted(returningWithHelp.current);
    returningWithHelp.current=false;
  }, [key, rep?.id]);
  useEffect(() => {
    let cancelled = false;
    if (!training || (theory && (running || exploring) && sideTab!=="people")) return;
    setExplorerLoading(true);
    setExplorerError("");
    const timer = setTimeout(
      () =>
        api(
          "/explorer?" + new URLSearchParams({ fen, ratings: rs, speeds: ss }),
        )
          .then((r) => {
            if (!cancelled) {
              setExplorer({ ...r, fen });
              setExplorerLoading(false);
            }
          })
          .catch((e) => {
            if (!cancelled) {
              setExplorerError(e.message);
              setExplorerLoading(false);
            }
          }),
      350,
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [fen, rs, ss, training,theory,running,exploring,sideTab]);
  useEffect(() => {
    let cancelled = false;
    if (!training || theory || !path.length) {
      setBranchStats(null);
      return;
    }
    const previousFen = at(path.slice(0, -1)).fen();
    const move = path.at(-1);
    const timer = setTimeout(() => {
      api(
        "/explorer?" +
          new URLSearchParams({ fen: previousFen, ratings: rs, speeds: ss }),
      )
        .then((r) => {
          if (cancelled) return;
          const played = r.data.moves.find((m: any) => m.uci === move);
          setBranchStats({
            path: path.join(" "),
            move: played,
            total: r.data.total,
          });
        })
        .catch(() => {
          if (!cancelled)
            setBranchStats({ path: path.join(" "), unavailable: true });
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [path.join(" "), rs, ss, training,theory]);
  async function finish(text: string, nextPath = path, help = hadHelp) {
    setRunning(false);
    setMessage(text);
    const completedLine = rep.lines.find(
      (l: any) => nextPath.join(" ") === l.moves.join(" "),
    );
    if (completedLine && !entryPath.length && !scopedPractice && !freeContinuation) {
      try {
        await api("/training/line", {
          lineId: completedLine.id,
          unaided: !help,
        });
      } catch (e) {
        fail(e);
      }
    }
    await load();
  }
  function changeLength(n:number) {
    limit.current = n;
    if (lessonPlan) setVideoLength(n);
    else setRegularLength(n);
    if (running && results.length >= n && !retry.current) {
      session.current++;
      setPendingReply(null);
      setBusy(false);
      void finish("Серия завершена. Прогресс сохранён.");
    }
  }
  function changeReply() {
    if (!running || at(path).turn() === rep.color) return;
    session.current++;
    setPendingReply(null);
    setBusy(inFlight.current);
  }
  async function opponent(current: string[], sessionId: number) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 450));
      if (sessionId !== session.current) return;
      const c = at(current);
      if (c.isCheckmate() || c.isStalemate() || c.isInsufficientMaterial()) {
        await finish("Позиция завершена.", current);
        return;
      }
      if (results.length >= limit.current && !(theory && !freeContinuation && current.length+1===line.moves.length)) {
        await finish("Достигнута выбранная длина тренировки.", current);
        return;
      }
      const pos = positionKey(c.fen());
      const options = rep.edges.filter((e: any) => e.position === pos);
      if (!options.length && !scopedPractice && !freeContinuation) {
        await finish(
          "Подготовленная линия закончилась. Сохраните ветку, если хотите продолжить её изучение.",
          current,
        );
        return;
      }
      let chosen: string | undefined;
      if (theory && !freeContinuation) {
        chosen = line.moves[current.length];
      } else if ((freeContinuation && !options.length) || (scopedPractice && source === "engine")) {
        const response = await api("/coach", { fen: c.fen() });
        chosen = response.best.bestmove === "(none)" ? undefined : response.best.bestmove;
      } else if (personalPractice) {
        const response = await api(`/repertoires/${selected}/personal`, { path: current, depth: 1 });
        chosen = repertoireReply(response.branches, response.branches, "weighted");
        if (!chosen) {
          const advice = await api("/coach", { fen: c.fen() });
          chosen = advice.best.bestmove === "(none)" ? undefined : advice.best.bestmove;
        }
      } else if (scopedPractice) {
        const response = await api("/explorer?" + new URLSearchParams({ fen: c.fen(), ratings: rs, speeds: ss }));
        const legal = new Set(c.moves({ verbose: true }).map((m) => m.from + m.to + (m.promotion || "")));
        const moves = response.data.moves.filter((m: any) => legal.has(m.uci));
        chosen = repertoireReply(moves.map((m: any) => ({ uci: m.uci })), moves, source === "common" ? "common" : "weighted");
      } else if (mode === "coach") {
        const candidates = rep.lines.filter(
          (l: any) =>
            l.moves.length > current.length &&
            l.moves.slice(0, current.length).join(" ") === current.join(" "),
        );
        const deepCandidates = candidates.filter(
          (l: any) => l.moves.length >= 20,
        );
        const pool = deepCandidates.length ? deepCandidates : candidates;
        const continuations = [
          ...new Set<string>(pool.map((l: any) => l.moves[current.length])),
        ];
        chosen =
          continuations[Math.floor(Math.random() * continuations.length)] ||
          options[0]?.uci;
        const branch = [...candidates]
          .sort((a: any, b: any) => b.moves.length - a.moves.length)
          .find((l: any) => l.moves[current.length] === chosen);
        if (branch) setLineId(branch.id);
      } else if (mode === "line") {
        chosen = line?.moves[current.length];
        if (
          !chosen ||
          line.moves.slice(0, current.length).join(" ") !== current.join(" ")
        )
          chosen = options.find((e: any) => e.preferred)?.uci || options[0].uci;
      } else if (mode === "due") {
        chosen = [...options].sort((a: any, b: any) => {
          const ca = at([...current, a.uci]),
            cb = at([...current, b.uci]);
          const ta = rep.training.find(
              (t: any) => t.position === positionKey(ca.fen()),
            ),
            tb = rep.training.find(
              (t: any) => t.position === positionKey(cb.fen()),
            );
          return (ta?.due || 0) - (tb?.due || 0);
        })[0]?.uci;
      } else {
        let moves: { uci: string; count: number }[] = [];
        try {
          const data = await api("/explorer?" + new URLSearchParams({ fen: c.fen(), ratings: rs, speeds: ss }));
          moves = data.data.moves;
        } catch {
          // A statistics outage must not end a prepared opening exercise.
        }
        chosen = repertoireReply(options, moves, mode);
        const branch = [...rep.lines]
          .filter((l: any) => l.moves.slice(0, current.length).join(" ") === current.join(" ") && l.moves[current.length] === chosen)
          .sort((a: any, b: any) => b.moves.length - a.moves.length)[0];
        if (branch && sessionId === session.current) setLineId(branch.id);
      }
      if (sessionId !== session.current) return;
      if (!chosen && freeContinuation) {
        const response = await api("/coach", { fen: c.fen() });
        if (sessionId !== session.current) return;
        chosen = response.best.bestmove === "(none)" ? undefined : response.best.bestmove;
      }
      if (!chosen) {
        await finish("В выбранной выборке нет продолжений.", current);
        return;
      }
      if (movement === "manual") {
        const san = playUci(new Chess(c.fen()), chosen).san;
        setPendingReply({ path: current.join(" "), uci: chosen });
        setMessage(`Ответ по выбранной логике: ${san}. Передвиньте фигуру соперника самостоятельно.`);
        return;
      }
      playUci(c, chosen);
      const next = [...current, chosen];
      setPath(next);
      setMessage("Ваш ход. Вспомните идею позиции.");
      if (theory && !freeContinuation && next.length===line.moves.length) {
        await finish("Линия завершена. Прогресс сохранён.",next);
        return;
      }
      if (
        (!scopedPractice && !freeContinuation && !rep.edges.some((e: any) => e.position === positionKey(c.fen())))
      )
        await finish(
          "Подготовленная линия закончилась. Можно сохранить встретившуюся ветку.",
          next,
        );
    } catch (e: any) {
      if (sessionId === session.current) {
        setRunning(false);
        setMessage(
          e.message +
            " Выберите режим «Выбранный вариант» для практики без статистики.",
        );
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  useEffect(() => {
    if (
      !running ||
      !rep ||
      busy ||
      pendingReply?.path === path.join(" ") ||
      at(path).turn() === rep.color ||
      rep.id !== selected
    )
      return;
    const timer = setTimeout(() => {
      void opponent(path, session.current);
    }, 100);
    return () => clearTimeout(timer);
  }, [running, path.join(" "), busy, selected, rep?.id, movement, pendingReply, source, mode]);
  // Prefer the moves actually played when stepping back through a side line.
  const future: string[] = [replay, paused?.path, theory && !freeContinuation ? line?.moves : undefined]
    .find(moves=>moves && moves.length>path.length && path.every((m,i)=>moves[i]===m)) ?? [];
  const canStep = !!future.length && !busy && rep?.id===selected;
  useEffect(()=>{
    if (!autoPlay) return;
    if (!canStep || running || !exploring) {setAutoPlay(false);return;}
    const timer = window.setTimeout(()=>setPath(future.slice(0,path.length+1)),1100);
    return ()=>window.clearTimeout(timer);
  },[autoPlay,canStep,running,exploring,path,future]);

  function explore(nextPath = path, play=false) {
    setAutoPlay(play);
    setReplay(future.length ? future : path);
    if (!paused && (running || results.length)) {
      setPaused({path,running,free:freeContinuation,assisted,feedback});
    }
    feedbackId.current++;
    setFeedback(null);
    session.current++;
    setRunning(false);
    setBusy(false);
    setPendingReply(null);
    setExploring(true);
    setFreeContinuation(!theory || freeContinuation);
    setHadHelp(true);
    setHint(false);
    setPath(nextPath);
    setMessage("Ручной разбор. Ходы здесь не меняют счёт серии.");
  }
  // Looking ahead is allowed in review, but can't earn unaided recall.
  useEffect(()=>{
    if (paused?.running && !paused.assisted && theory && path.length>paused.path.length &&
        paused.path.every((m,i)=>path[i]===m) && line?.moves[paused.path.length]===path[paused.path.length]) {
      setPaused({...paused,assisted:true});
    }
  },[paused,theory,path,line]);

  function returnToSeries() {
    if (!paused) return;
    setAutoPlay(false);
    setReplay([]);
    session.current++;
    feedbackId.current++;
    returningWithHelp.current = (paused.assisted || !!retry.current) && positionKey(at(paused.path).fen())!==key;
    setPath(paused.path);
    setRunning(paused.running);
    setFreeContinuation(paused.free);
    setAssisted(paused.assisted || !!retry.current);
    setFeedback(paused.feedback);
    setPendingReply(null);
    setExploring(false);
    setHint(false);
    setBusy(inFlight.current);
    setPaused(null);
    setMessage(paused.running ? retry.current ? "Ошибка уже учтена. Повторите ход." : "Продолжаем серию." : "Серия завершена.");

  }
  function resumeComputer() {
    session.current++;
    resetFeedback();
    setExploring(false);
    setFreeContinuation(true);
    setMovement("auto");
    setPendingReply(null);
    setBusy(inFlight.current);
    setHadHelp(true);
    setRunning(true);
    setMessage("Продолжаем с текущей позиции. В репертуаре компьютер следует выбранной логике; за его пределами отвечает Stockfish. Ваши ходы проверяет Stockfish.");
  }
  async function start() {
    resetFeedback();
    session.current++;
    setExploring(false);
    setFreeContinuation(false);
    setPendingReply(null);
    setPath(entryPath);
    setAssisted(false);
    setHadHelp(false);
    setHint(false);
    setMessage("Подсказки учитываются отдельно.");
    setRunning(true);
    if (!theory && !scopedPractice && mode === "due") {
      const sorted = [...rep.lines].sort((a: any, b: any) => {
        const ap = priorities.find((p) => p.lineId === a.id)?.mistakes || 0,
          bp = priorities.find((p) => p.lineId === b.id)?.mistakes || 0;
        return bp - ap || (a.last || 0) - (b.last || 0);
      });
      if (sorted[0]) { setLineId(sorted[0].id); setPath(startPosition(sorted[0])); }
    }
  }
  async function checkMove(m:string,san:string){
    const id=++feedbackId.current;
    const token=session.current;
    setFeedback(null);
    try {
      const result=isBookMove(fen,m,selected) ? {grade:"book"} : await api("/assess",{fen,played:m,interactive:true},"POST",12000);
      if(id!==feedbackId.current || token!==session.current) return;
      const grade:Grade=result.grade;
      setFeedback({id,grade,text:san+" · "+gradeLabel[grade]});
      return result;
    }catch{
      if(id===feedbackId.current && token===session.current) setMessage("Stockfish не ответил. Ход остался без оценки.");
    }
  }
  async function move(m: string) {
    if (busy) return;
    setAutoPlay(false);
    const c = at(path);
    try {
      playUci(c, m);
    } catch {
      setMessage(
        "Недопустимый ход: фигура так не ходит или король остаётся под шахом.",
      );
      return;
    }
    const san = c.history().at(-1)!;
    if (!training || !running) {
      if (paused && theory && line && !paused.free) {
        const expected=branchMove;
        feedbackId.current++;
        setPath([...path,m]);
        setFeedback(null);
        setMessage(!expected ? "Ручной разбор вне линии." : m===expected
          ? "По теории. Счёт серии сохранён."
          : "В учебной линии здесь "+playUci(new Chess(fen),expected).san+". Счёт серии сохранён.");
        return;
      }
      void checkMove(m,san);
      setPath([...path, m]);
      setMessage(
        "Позиция изменена. Сохраните её как вариант, чтобы добавить в репертуар.",
      );
      return;
    }
    if (at(path).turn() !== rep.color) {
      if (movement !== "manual" || pendingReply?.path !== path.join(" ")) return;
      if (m !== pendingReply.uci) {
        setMessage(`Сейчас передвиньте фигуру соперника: ${playUci(new Chess(fen), pendingReply.uci).san}.`);
        return;
      }
      const next = [...path, m];
      setPendingReply(null);
      setPath(next);
      setMessage("Ваш ход. Вспомните идею позиции.");
      if (theory && !freeContinuation && next.length===line.moves.length) return finish("Линия завершена. Прогресс сохранён.",next);
      if ((!scopedPractice && !freeContinuation && !rep.edges.some((e: any) => e.position === positionKey(c.fen()))))
        await finish("Подготовленная линия закончилась. Прогресс сохранён.", next);
      return;
    }
    const moveSession = session.current;
    const previous = retry.current;
    const id = previous?.id ?? crypto.randomUUID();
    const engineOnly = scopedPractice || freeContinuation;
    const followLine = theory && !freeContinuation;
    if (followLine) {
      setPendingSan(san);
      recordActivity();
    }
    setBusy(true);
    try {
      // Reuse the first event id so corrections never change the saved result.
      const r = await api("/training", {
        id, repertoireId: selected, fen, played: m, assisted, lineId,
        practice: followLine ? "theory" : engineOnly ? "engine" : "line",
      });
      if (moveSession !== session.current) return;
      const grade: Grade = r.assessment.grade;
      if (followLine && m===branchMove && !previous && !assisted && r.correct) {
        setRep((old:any)=>({...old,recalled:[...old.recalled,{line_id:lineId,position:key,played:m}]}));
      }
      if (followLine) {
        if (r.correct) {
          setResults([...results,previous ? "error" : "book"]);
          if (Math.random() < 0.15) {
            const icons = ["❤️", "🔥", "👍", "👏", "⭐"];
            const icon = icons[Math.floor(Math.random() * icons.length)];
            setReactions(old => ({...old, [ply]: icon}));
          }
        }
      } else if (!previous) setResults([...results,grade]);
      const suggestion = r.assessment.best;
      const label = r.correct ? (previous ? "Исправлено · без очка" : gradeLabel[grade])
        : followLine ? (grade==="best" ? "Выбор Stockfish. Найдите ход линии." : "В этой линии нужен другой ход.")
        : (grade==="error" ? "Ошибка" : "Без очка")+" · лучше "+suggestion;
      setFeedback({id:++feedbackId.current,grade,text:san+" · "+label});
      if (!r.correct) {
        if (followLine) {
          setTries(old => [...old, {ply, san, optimal: grade === "best"}]);
        }
        retry.current = previous ?? {id};
        setAssisted(true);
        setHadHelp(true);
        setMessage(followLine ? "" : "Ошибка засчитана. Попробуйте ещё раз.");
        return;
      }
      retry.current = null;
      if (!previous && !assisted && problem && path.join(" ") === problem.path.join(" ")) {
        try {
          const storageKey="solved-forks:"+selected;
          const recent=JSON.parse(localStorage.getItem(storageKey) || "{}");
          recent[path.join(" ")]=Date.now();
          localStorage.setItem(storageKey,JSON.stringify(recent));
        } catch {}
      }
      const next = [...path, m];
      setPath(next);
      setAssisted(false);
      setHint(false);
      setMessage("Компьютер выбирает ответ…");
      const finalReply = followLine && next.length+1===line.moves.length;
      if ((!finalReply && results.length + (previous && !followLine ? 0 : 1) >= limit.current) || c.isGameOver() ||
          (followLine && next.length >= line.moves.length) ||
          (!engineOnly && !rep.edges.some((e:any) => e.position === positionKey(c.fen()))))
        await finish("Серия завершена. Прогресс сохранён.", next, hadHelp || assisted);
    } catch (e) {
      if (moveSession === session.current) fail(e);
    } finally {
      if (moveSession === session.current) {setPendingSan(undefined);setBusy(false);}
    }
  }
  async function saveLine() {
    try {
      const pgn = at(path).pgn();
      await api("/repertoires/" + selected + "/lines", {
        name: "Встретившаяся ветка",
        pgn,
      });
      await load();
      setMessage("Ветка сохранена. Дополните её ходами и заметками.");
    } catch (e) {
      fail(e);
    }
  }
  const mastery=useMemo(()=>{
    const result=new Map<string,ReturnType<typeof lessonProgress>>();
    for(const l of rep?.lines??[]) if(l.id.startsWith("course-v2-"))
      result.set(l.id,lessonProgress(rep.id,rep.color,l,rep.recalled??[]));
    return result;
  },[rep]);

  if (!rep)
    return (
      <div className="repertoire-loading" aria-busy="true">
        Загружаем репертуар…
      </div>
    );
  function launchPractice(data: { id: string; startPath?: string[]; lineId?: string; explorerPractice?: boolean; personalPractice?: boolean }) {
    // In-page launches keep this component mounted, including the previous lesson and reply source.
    keepTheory.current=false;
    session.current++;
    resetFeedback();
    setTheoryStart(null);
    setPendingReply(null);
    setBusy(inFlight.current);
    setRunning(false);
    setExploring(false);
    setFreeContinuation(false);
    setSideTab("moves");
    setPrioritizeErrors(true);
    setReplySource(data.personalPractice ? "personal" : data.explorerPractice ? "lichess" : "");
    document.querySelector(".trainer-tab-body")?.scrollTo(0,0);
    navigate("training",data);
  }
  const resources = <>
      {(training || section==="Мои партии") && <PersonalBranches key={`personal-${selected}`} id={selected} name={rep.name} onTrain={(branch: any) => launchPractice({ id: selected, startPath: branch.path, explorerPractice: true, personalPractice: true })} />}
      {(training || section==="Поиск") && <VariationSearch key={selected} id={selected} name={rep.name} onOpen={!training ? undefined : (result: any) => {
        if (result.lineId) setLineId(result.lineId);
        explore(result.path);
        requestAnimationFrame(() => document.querySelector(training ? ".practice-toolbar" : "#repertoire-board")?.scrollIntoView({ behavior: "smooth", block: "start" }));
      }} onTrain={(result: any) => launchPractice({ id: selected, lineId: result.lineId, startPath: result.path, explorerPractice: !result.lineId })} navigate={navigate} />}
  </>;
  const visibleLength = Math.max(length,results.length);
  const lessons = rep.lines.filter((l:any)=>courseEntry(l.id)).sort(authorOrder);
  const lessonInfo=theory && !freeContinuation && line ? courseEntry(lineId) : undefined;
  const currentNote=lessonInfo && running && sideTab==="coach" && at(path).turn()===rep.color
    ? ideas.includes(ply) ? trainerNotes[lessonInfo.san.split(" ").slice(0,ply+1).join(" ")]
      : typing ? <CoachTyping /> : undefined
    : undefined;
  const showNextLesson=theory && !running && !exploring && !freeContinuation && results.length>0 && lessons.length>1;
  const canContinue = theory && !running && !exploring && line && path.length > theoryStart &&
    line.moves.length > path.length + Number(at(path).turn()!==rep.color) && path.every((m,i)=>m===line.moves[i]);
  const currentMode = theory ? "theory" : preferProblems ? "errors" : scopedPractice ? personalPractice ? "personal" : source==="engine" ? "" : "lichess" : "";
  function switchMode(next:string) {
    if(next==="theory") {
      if (!theory || freeContinuation) playTheory(mixedLesson(rep));
      setSideTab("coach");
      return;
    }
    const root=openingMapRoot(selected,rep.lines);
    setPath(root);
    launchPractice(next==="errors" ? {id:selected} : {
      id:selected,startPath:root,explorerPractice:true,personalPractice:next==="personal"
    });
  }
  const choices: OpeningChoice[] = list.length ? list : [rep];
  const current: OpeningChoice = choices.find(r => r.id === selected) ?? rep;
  const byColor = {
    w: choices.filter(r => r.color === "w"),
    b: choices.filter(r => r.color === "b"),
  };
  function selectOpening(id: string) {
    if (id === selected) return;
    lastByColor.current[current.color] = current.id;
    setSelected(id);
    if (!training) return;
    keepTheory.current = theory || keepTheory.current;
    if (currentMode === "personal" || currentMode === "lichess") {
      navigate("training", {
        id, explorerPractice: true, personalPractice: currentMode === "personal", startPath: openingRoots(id)[0],
      });
    } else if (target) navigate("training", { id });
  }
  const openingSelectors = (
    <>
      <select
        className="opening-color"
        aria-label="Цвет"
        value={current.color}
        disabled={training && busy}
        onChange={e => {
          const color = e.target.value as OpeningChoice["color"];
          const options = byColor[color];
          const next = options.find(r => r.id === lastByColor.current[color]) ?? options[0];
          if (next) selectOpening(next.id);
        }}
      >
        <option value="w" disabled={!byColor.w.length}>Белые</option>
        <option value="b" disabled={!byColor.b.length}>Чёрные</option>
      </select>
      <select
        aria-label="Дебют"
        value={selected}
        disabled={training && busy}
        onChange={e => selectOpening(e.target.value)}
      >
        {byColor[current.color].map(r => (
          <option key={r.id} value={r.id}>{r.name.replace(/^Дебют /, "")}</option>
        ))}
      </select>
    </>
  );
  const turnText = pendingReply?.path === path.join(" ")
    ? "За соперника: "+playUci(new Chess(fen),pendingReply.uci).san
    : at(path).turn()!==rep.color ? "Ход соперника" : busy ? "Проверяем ход…" : "Ваш ход";
  const branchStatus = (
      <section className="branch-status" aria-label="Текущая ветка">
        <div>
          <small>{problem ? `Развилка ${problemIndex+1} из ${problems.length}` : theory ? "Теория" : "Вариант"}</small>
          <strong>{problem ? `Ошибок в партиях · ${problem.errors}/${problem.analyzed}` : scopedPractice ? `${rep.name} · ${personalPractice ? "Мои партии" : source === "engine" ? "Stockfish" : "Lichess"}` : line?.name.replace(/^Разбор: /,"") || rep.name}</strong>
        </div>
        {!theory && <div className="branch-frequency">
          <small>Последний ход · Lichess</small>
          {branchStats?.path === path.join(" ") && branchStats.move ? (
            <>
              <strong>
                {branchStats.move.san} ·{" "}
                {(100 * branchStats.move.frequency).toLocaleString("ru-RU", {
                  maximumFractionDigits: 1,
                })}
                %
              </strong>
              <span>
                {compactNumber(branchStats.move.count)} из{" "}
                {compactNumber(branchStats.total)} партий
              </span>
            </>
          ) : (
            <>
              <strong>
                {path.length
                  ? branchStats?.path === path.join(" ")
                    ? "Нет данных"
                    : "Уточняем частоту…"
                  : "Сделайте первый ход"}
              </strong>

            </>
          )}

        </div>}
      </section>
  );
  return (
    <>
      {training ? (<>
        <div className="practice-toolbar">
          {openingSelectors}
          <TrainingMode value={theory && freeContinuation ? "" : currentMode} disabled={rep.id!==selected}
            hasLessons={lessons.length>0} onChange={switchMode}/>
          {running ? (
            <button disabled={busy && at(path).turn() === rep.color} onClick={() => explore()} aria-label="Пауза">
              <PlaybackIcon pause/><span> Пауза</span>
            </button>
          ) : paused ? (
            <button className="primary" onClick={returnToSeries} aria-label="К серии">
              <PlaybackIcon/><span> К серии</span>
            </button>
          ) : (
            <button className="primary" disabled={finding || busy || !line || rep.id !== selected}
              onClick={start} title="Начать тренировку" aria-label="Старт">
              <PlaybackIcon/><span> Старт</span>
            </button>
          )}
          <dialog onClose={()=>setSettingsOpen(false)} ref={settingsDialog} className="panel practice-settings" aria-labelledby="practice-title">
            <div className="panel-heading">
              <h3 id="practice-title">Настройки тренировки</h3>
              <button aria-label="Закрыть настройки" onClick={() => settingsDialog.current?.close()}>×</button>
            </div>
          <div className="form-row">
            {!explicitSelection && <label>Начальная позиция
              <select value={theory ? "theory" : prioritizeErrors ? "errors" : fromStart ? "initial" : "prepared"} onChange={e=>{
                if (e.target.value==="theory") { playTheory(mixedLesson(rep)); return; }
                session.current++;
                setBusy(false);
                setPendingReply(null);
                setFreeContinuation(false);
                setHadHelp(false);
                setAssisted(false);
                setTheoryStart(null);
                setReplySource("");
                resetFeedback();
                setPrioritizeErrors(e.target.value==="errors");
                const initial=e.target.value==="initial";
                setFromStart(initial);
                setPath(initial || !line ? [] : preparedStart(rep.id,line.moves,rep.color));
                setExploring(false);
                setMessage("");
              }}>
                {lessons.length>0 && <option value="theory">Теория дебюта</option>}
                <option value="errors">Мои частые ошибки</option>
                <option value="prepared">С позиции выбранного дебюта</option>
                <option value="initial">С первого хода</option>
              </select>
            </label>}
            {(!theory || freeContinuation) && <label>
              Как выбираем продолжение
              {scopedPractice ?
                <select value={source} onChange={e=>{changeReply(); setReplySource(e.target.value);}}>
                  <option value="personal">Частоты ваших партий</option>
                  <option value="lichess">Частоты Lichess</option>
                  <option value="common">Самый частый ответ Lichess</option>
                  <option value="engine">Лучший ход Stockfish</option>
                </select> :
                <select value={mode} onChange={e=>{changeReply(); setMode(e.target.value);}}>
                  <option value="coach">Разные ветки репертуара</option>
                  <option value="line">Выбранный вариант</option>
                  <option value="weighted">Частоты Lichess внутри дебюта</option>
                  <option value="common">Частые ответы внутри дебюта</option>
                  <option value="due">Неизученное и к повторению</option>
                </select>}
            </label>}
            <label>
              За соперника играет
              <select value={movement} onChange={e=>{changeReply(); setMovement(e.target.value);}}>
                <option value="auto">Компьютер</option>
                <option value="manual">Я сам</option>
              </select>
            </label>
            {coachControl}
            <SeriesLength value={length} onChange={changeLength}
              videoMoves={lessonPlan?.available} />
            <GradeKey theory={theory && !freeContinuation} />
          </div>
          {movement==="manual" && <p className="subtle">За соперника ходите по подсказке.</p>}
          {personalPractice && source==="personal" && <p className="subtle">Если в ваших партиях нет ответа, его выберет Stockfish.</p>}
            <div className="row">
              <button onClick={() => navigate("repertoire", { id: selected, lineId })}>Изучить карту ↗</button>
              <button className="primary" onClick={() => settingsDialog.current?.close()}>Готово</button>
            </div>
          </dialog>
        </div>
      </>) : <>
      <PageTitle title="Мой репертуар" eyebrow="ДЕБЮТЫ" />
      <div className="library-controls">
        {openingSelectors}
        <button className="primary" aria-label="Тренировать дебют" disabled={rep.id!==selected} onClick={()=>navigate("training",{id:selected})}><span>Тренировать </span>▷</button>
      </div>
      <div className="library-sections" role="group" aria-label="Раздел репертуара">
        {["Обзор","Мои партии","Варианты","Lichess","Поиск"].map(name =>
          <button key={name} aria-pressed={section===name} onClick={()=>setSection(name)}>{name}</button>)}
      </div>
      <div className="library-content">
      {rep.id!==selected ? <p>Загружаем дебют…</p> : section==="Обзор" ?
        <Decisions key={"decisions-"+selected} id={selected} onTrain={moves=>{
          navigate("training",{id:selected,startPath:moves,explorerPractice:true,personalPractice:true});
        }} />
      : section==="Мои партии" || section==="Поиск" ? resources
      : section==="Lichess" ? <CoverageMap rep={rep} current={path}
        onSelect={(moves:string[])=>{resetFeedback();setPath(moves);}} onTrain={(moves: string[]) => {
          const branch = continuationLine<any>(rep.lines, moves, lineId);
          if (!branch && !insideOpening(openingMapRoot(rep.id, rep.lines), moves)) return;
          navigate("training", { id: selected, lineId: branch?.id, startPath: moves, explorerPractice: !branch });
        }} ratings={rs} speeds={ss} setRatings={setRs} setSpeeds={setSs} />
      : <StudyMap rep={rep} selectedLine={lineId}
        onStudy={(id: string) => { resetFeedback();setLineId(id===lineId?"":id); }}
        onTrain={(id: string) => {
          const branch = rep.lines.find((l:any)=>l.id===id);
          navigate("training", { id:selected, lineId:id, startPath:branch.moves.slice(0,lessonOffset(selected,rep.color,branch)) });
        }} />}
      </div></>}
      {training && <div className="chess-layout" id="repertoire-board">
        <section>
          <Board
            tools={{
              onActivity: recordActivity,
              extraAction: lessonInfo && (
                <button type="button" className="coach-visibility" title={inkLabel}
                  aria-label={inkLabel} aria-pressed={hideCoach} onClick={() => setHideCoach(!hideCoach)}>
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M3 3l18 18M9 5.6A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 4M6 6.8A17 17 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 5-1.3" />
                    <path fill="currentColor" stroke="none" d="M9 10a3.6 3.6 0 0 0 5 5Z" />
                  </svg>
                </button>
              ),
              caption: (
                <div className="board-top">
                  {feedback ? <span role="status" className="stockfish-feedback" data-grade={feedback.grade}>{feedback.text}</span> : <>
                  {!running && <span>
                    {finding ? "Ищем развилки…" : training
                      ? exploring ? "Ручной разбор" : path.length && path.join(" ") === entryPath.join(" ") ? "Стартовая позиция" : "Готовы к практике?"
                      : "Исследование позиции"}
                  </span>}
                  <span className={"training-state " + state(record)}>
                    {labels[state(record)]}
                  </span>
                  </>}
                  {running && <span className="turn-text">{turnText}</span>}
                </div>
              ),
              hint,
              hintDisabled: busy || finding || rep.id !== selected || at(path).turn() !== rep.color || at(path).isGameOver(),
              onHint: showHint,
              settingsLabel: "Настройки тренировки",
              onSettings: () => {setSettingsOpen(true);settingsDialog.current?.showModal()},
            }}
            feedback={feedback}
            fen={fen}
            orientation={rep.color}
            onMove={move}
            last={path.at(-1)}
            hintFrom={hint && at(path).turn() === rep.color ? engineHint : undefined}
            disabled={
              finding || busy ||
              rep.id !== selected ||
              (running && at(path).turn() !== rep.color && (movement === "auto" || pendingReply?.path !== path.join(" ")))
            }
          />
          <div className="lesson-tracker">
            <div className="practice-progress"><MoveSteps limit={visibleLength} results={results} />
              <b>{results.length} / {visibleLength}<span> ходов</span></b>
            </div>
            {lessons.length>0 && <LessonPicker key={rep.id} lines={lessons} opening={rep.id} mastery={mastery}
              current={lessonInfo?lineId:""} onPick={l=>playTheory(l)} onRandom={()=>playTheory(mixedLesson(rep))}
              disabled={busy || rep.id!==selected}/>}
          </div>
          <div className="board-controls" role="group" aria-label="Просмотр ходов">
            <button aria-label="В начало" title="В начало" disabled={!path.length || busy} onClick={()=>explore([])}>⇤</button>
            <button aria-label="Ход назад" title="Ход назад" disabled={!path.length || busy} onClick={()=>explore(path.slice(0,-1))}>←</button>
            <button className="play-moves" aria-label={autoPlay?"Остановить просмотр":"Проиграть ходы"} title={autoPlay?"Остановить просмотр":"Проиграть ходы"}
              disabled={!autoPlay && !canStep} onClick={()=>autoPlay ? setAutoPlay(false) : explore(future.slice(0,path.length+1),true)}>
              <PlaybackIcon pause={autoPlay}/>
            </button>
            <button aria-label="Ход вперёд" title="Ход вперёд" disabled={!canStep} onClick={()=>explore(future.slice(0,path.length+1))}>→</button>
            <button aria-label="В конец" title="В конец" disabled={!canStep} onClick={()=>explore(future)}>⇥</button>
            <button aria-label="Начать заново" title="Начать заново"
              onClick={() => {
                if(lessonInfo && theoryStart!==null) return playTheory(line,theoryStart);
                session.current++;
                resetFeedback();
                setBusy(false);
                setRunning(false);
                setExploring(false);
                setFreeContinuation(false);
                setPendingReply(null);
                setPath(entryPath);
                setMessage("");
              }}
            >
              ↺
            </button>
          </div>
          {currentNote && <div className="compact-thought" aria-hidden={hideCoach && !typing}>
            {typeof currentNote === "string" ? <><strong>Тренер</strong> {currentNote.replace(/\.+$/, "")}</> : currentNote}
          </div>}
          {showNextLesson && <button className="primary next-lesson" disabled={busy}
            onClick={()=>playTheory(lessons[(lessons.findIndex((l:any)=>l.id===lineId)+1)%lessons.length])}>
            Следующая ветка →
          </button>}
          {!paused && canContinue && <button className="primary" onClick={()=>playTheory(line,path.length)}>Играть дальше →</button>}
          {!paused && problem && problems.length>1 && <button className="primary" disabled={busy} aria-label="Следующая развилка" onClick={()=>openProblem(problems,(problemIndex+1)%problems.length)}>Дальше →</button>}
          <div className="board-hint-actions">
            {training && !running && (exploring || (path.length > 0 && path.join(" ") !== entryPath.join(" "))) && <>
              <button disabled={rep.id !== selected || at(path).isGameOver()} onClick={resumeComputer}>{paused?"Новая серия с компьютером":"Включить компьютер"}</button>
              <button disabled={!path.length} onClick={saveLine}>Сохранить ветку</button>
            </>}
          </div>
          {message && !currentNote && (
            <p role="status" className="notice">
              {message}
            </p>
          )}
          {!(running && lessonInfo) && <section ref={mapPanel} className="panel board-opening-map">
            <h3>Карта дебюта</h3>
            {running && !scopedPractice && <p className="subtle">Просмотр продолжений учитывается как подсказка.</p>}
            <VariationMap rep={rep} current={path} onSelect={(moves:string[])=>explore(moves)} explorer={explorer} readOnly={running} />
          </section>}
          <section className="panel">
            <h3>Знание позиции</h3>
            <p>
              {record
                ? `${record.attempts} попыток · ${record.mistakes} ошибок · ${record.unaided} самостоятельных · ${record.assisted} с помощью`
                : "Эта позиция ещё не тренировалась."}
            </p>
            <p className="subtle">
              Последняя практика: {date(record?.last)}. Следующее повторение:{" "}
              {record ? date(record.due) : "после первой попытки"}.
            </p>
            <p className="subtle">
              Знание объединяется при перестановке ходов по позиции, очереди
              хода, рокировкам и взятию на проходе. Полное воспроизведение ветки
              учитывается отдельно.
            </p>
          </section>
        </section>
        <div className="trainer-column">
        <section className="panel trainer-sidebar">
          {training && branchStatus}
          {lessonInfo && <LessonSource lesson={lessonInfo}/>}
          <div className="trainer-tabs" role="tablist" aria-label="Помощь в тренировке">
            {[["coach","Тренер"], ["moves", "Ходы"], ["people", "Lichess"], ["engine", "Движок"]].map(([id, title]) => <button key={id} id={`trainer-tab-${id}`} role="tab" aria-selected={sideTab === id} aria-controls={`trainer-panel-${id}`} onClick={() => {
              setSideTab(id);
              if (id === "engine" && running) { setAssisted(true); setHadHelp(true); }
            }}>{title}</button>)}
          </div>
          <div className="trainer-tab-body">
          <div role="tabpanel" id="trainer-panel-coach" aria-labelledby="trainer-tab-coach" hidden={sideTab !== "coach"}>
            {lessonInfo && path.every((m,i)=>line.moves[i]===m) ? <>
              <details className="lesson-details"><summary>Разбор линии</summary>
              <div className="lesson-focus">
              <div><strong>Долгосрочная цель</strong><p>{lessonInfo.goal}</p></div>
              <div><strong>План</strong><p>{lessonInfo.idea}</p></div>
              <div><strong>{lessonInfo.kind || "Тактический момент"}</strong><p>{lessonInfo.challenge.question}</p>
                <button disabled={busy} onClick={()=>playTheory(line,lessonInfo.challenge.ply)}>Разыграть позицию →</button>
              </div>
              <div><strong>Что проверить</strong><p>{lessonInfo.trap}</p></div>
              </div></details>
              {sideTab==="coach" && <CoachThread concealed={hideCoach} reactions={reactions} ideas={ideas} typing={typing} pending={running && busy ? pendingSan : undefined} tries={tries} lesson={lessonInfo} ply={path.length} start={exploring ? 0 : theoryStart??0} color={rep.color} active={running}/>}
            </> : <OpeningGuidance rep={rep} line={line} current={path} notes={notes} />}
          </div>
          <div role="tabpanel" id="trainer-panel-moves" aria-labelledby="trainer-tab-moves" hidden={sideTab !== "moves"}>
            {(scopedPractice || theory) && <MoveStrip moves={sans(exploring && future.length ? future : path)}
              index={path.length}
              onSelect={n=>{if(!busy) explore((exploring && future.length ? future : path).slice(0,n))}} />}
            <div hidden={scopedPractice || theory}>
            <label>
              Подготовленный вариант
              <select
                disabled={running}
                value={lineId}
                onChange={(e) => {
                  chooseLine(e.target.value);
                }}
              >
                {[...rep.lines].sort(authorOrder).map((l: any) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            {line && (
              <>
                <MoveStrip
                  moves={sans(running ? path : line.moves)}
                  index={
                    line.moves.slice(0, path.length).join(" ") ===
                    path.join(" ")
                      ? path.length
                      : -1
                  }
                  onSelect={(n) => {
                    if (!running) explore(line.moves.slice(0,n));
                  }}
                />
                <p className="subtle">
                  Полных повторений: {line.attempts || 0} · самостоятельно:{" "}
                  {line.unaided || 0}
                </p>
              </>
            )}
            {!running && (
              <details className="branch-explorer" open={!training}>
                <summary>Ветки, идеи и ловушки</summary>
                <p className="subtle">
                  Выберите продолжение, чтобы посмотреть ходы и объяснение.
                  Можно пройти его по одному ходу или начать тренировку.
                </p>
                {rep.lines
                  .filter((l: any) => l.id.startsWith("course-v2-"))
                  .map((l: any) => (
                    <button
                      key={l.id}
                      disabled={running}
                      className={
                        l.id === lineId ? "branch-card active" : "branch-card"
                      }
                      onClick={() => {
                        chooseLine(l.id);
                      }}
                    >
                      <strong>{l.name}</strong>
                      <small>
                        {Math.ceil(l.moves.length / 2)} ходов · идея и опасности
                      </small>
                    </button>
                  ))}
              </details>
            )}
          </div>
          </div>
          <div role="tabpanel" id="trainer-panel-engine" aria-labelledby="trainer-tab-engine" hidden={sideTab !== "engine"}>
            {sideTab === "engine" && <PositionCoach fen={fen} book={hintMove} />}
          </div>
          <div role="tabpanel" id="trainer-panel-people" aria-labelledby="trainer-tab-people" hidden={sideTab !== "people"} className="explorer-panel">
            <div className="panel-heading">
              <h3>Как играют люди</h3>
              <span className="badge">Lichess</span>
            </div>
            <div className="form-row">
              <label>
                Рейтинг
                <select value={rs} onChange={(e) => setRs(e.target.value)}>
                  <option value="0,1000,1200,1400,1600,1800,2000,2200,2500">
                    Все группы
                  </option>
                  <option value="0,1000,1200,1400">До 1600</option>
                  <option value="1600,1800,2000">1600–2199</option>
                  <option value="2200,2500">2200+</option>
                </select>
              </label>
              <label>
                Контроль
                <select value={ss} onChange={(e) => setSs(e.target.value)}>
                  <option value="blitz,rapid">Блиц и рапид</option>
                  <option value="rapid">Рапид</option>
                  <option value="blitz">Блиц</option>
                  <option value="bullet">Пуля</option>
                  <option value="ultraBullet">Ультрапуля</option>
                  <option value="classical">Классика</option>
                  <option value="correspondence">Заочные</option>
                </select>
              </label>
            </div>
            {explorer ? (
              <>
                <p className="subtle">
                  {compactNumber(explorer.data.total)} партий · получено{" "}
                  {date(explorer.fetched)}
                  {explorerLoading
                    ? " · обновляем для текущей позиции…"
                    : explorer.fen !== fen
                      ? " · предыдущая позиция"
                      : explorer.cached
                        ? " · из кеша"
                        : ""}
                </p>
                {!explorer.data.moves.length && <p className="notice">Для этой позиции с выбранными фильтрами партий не найдено. Попробуйте другие рейтинг и контроль или откройте совет компьютера.</p>}
                <div
                  className={
                    "explorer-moves compact-explorer" +
                    (explorerLoading ? " refreshing" : "")
                  }
                  aria-busy={explorerLoading}
                >
                  {explorer.data.moves.map((m: any) => (
                    <button
                      key={m.uci}
                      disabled={
                        running || explorerLoading || explorer.fen !== fen
                      }
                      onClick={() => setPath([...path, m.uci])}
                    >
                      <strong>{m.san}</strong>
                      <div className="frequency-bar">
                        <i style={{ width: 100 * m.frequency + "%" }} />
                      </div>
                      <span>
                        {(100 * m.frequency).toLocaleString("ru-RU", {
                          maximumFractionDigits: 1,
                        })}
                        %<small>{compactNumber(m.count)} партий</small>
                      </span>
                      <span
                        className="result-bar"
                        aria-label={`Белые ${Math.round((100 * m.white) / m.count)}%, ничья ${Math.round((100 * m.draws) / m.count)}%, чёрные ${Math.round((100 * m.black) / m.count)}%`}
                        title={`Белые: ${m.white.toLocaleString("ru-RU")} · ничьи: ${m.draws.toLocaleString("ru-RU")} · чёрные: ${m.black.toLocaleString("ru-RU")}`}
                      >
                        <i className="white-result" style={{ flex: m.white }} />
                        <i className="draw-result" style={{ flex: m.draws }} />
                        <i className="black-result" style={{ flex: m.black }} />
                      </span>
                    </button>
                  ))}
                </div>
                <p className="subtle">
                  Другие ходы: {compactNumber(explorer.data.other)} (
                  {explorer.data.total
                    ? (
                        (100 * explorer.data.other) /
                        explorer.data.total
                      ).toFixed(1)
                    : 0}
                  %). Полоса результатов: белые / ничья / чёрные. Точные числа —
                  при наведении.
                </p>
              </>
            ) : (
              <p className="notice">
                {explorerError || "Загружаем статистику…"}
              </p>
            )}
            <p className="subtle">
              Популярность не означает качество. Эти частоты не предсказывают
              ход конкретного соперника.
            </p>
          </div>
          </div>
          {sideTab==="coach" && lessonInfo && running && <MoveComposer onEdit={recordActivity} key={lineId} fen={fen}
            waiting={at(path).turn()!==rep.color} busy={busy || rep.id!==selected} onMove={move}/>}
        </section>
        {training && resources}
        </div>
      </div>}
      {(training || section==="Варианты") && rep.lines.length < rep.totalLines && (
        <button
          onClick={async () => {
            try {
              const page = await api(
                "/repertoires/" + selected + "?offset=" + rep.lines.length,
              );
              setRep({ ...page, lines: [...rep.lines, ...page.lines] });
            } catch (e) {
              fail(e);
            }
          }}
        >
          Загрузить ещё варианты ({rep.lines.length}/{rep.totalLines})
        </button>
      )}

    </>
  );
}
function VariationMap({ rep, current, onSelect, explorer, readOnly = false }: any) {
  const chess = at(current);
  const key = positionKey(chess.fen());
  const options = rep.edges.filter((e: any) => e.position === key);
  const history = chess.history();
  const matching = rep.lines.filter((l: any) =>
    l.moves.slice(0, current.length).join(" ") === current.join(" "),
  );
  const currentStats = explorer?.fen === chess.fen() ? explorer.data : null;
  return (
    <div className="compact-map">
      {current.length > 0 && <div className="compact-map-path" aria-label="Последние ходы">
        <button disabled={readOnly || !current.length} onClick={() => onSelect([])}>К началу</button>
        {current.length > 6 && <span className="subtle">…</span>}
        {history.slice(-6).map((san: string, i: number) => {
          const ply = Math.max(0, history.length - 6) + i;
          return <button disabled={readOnly} key={ply} aria-current={ply === current.length - 1 ? "step" : undefined}
            onClick={() => onSelect(current.slice(0, ply + 1))}>
            <span>{Math.floor(ply / 2) + 1}{ply % 2 ? "…" : "."}</span> {san}
          </button>;
        })}
      </div>}
      <div className="compact-map-options">
        {options.map((edge: any) => {
          const next = at([...current, edge.uci]);
          const san = next.history().at(-1);
          const progress = rep.training.find((t: any) => t.position === positionKey(next.fen()));
          const frequency = currentStats?.moves.find((m: any) => m.uci === edge.uci);
          const lines = matching.filter((l: any) => l.moves[current.length] === edge.uci).sort((a: any, b: any) => b.moves.length - a.moves.length);
          const replies = rep.edges.filter((e: any) => e.position === positionKey(next.fen())).map((e: any) => {
            const c = new Chess(next.fen());
            return playUci(c, e.uci).san;
          });
          return <button disabled={readOnly} className="compact-map-option" key={edge.uci} onClick={() => onSelect([...current, edge.uci])}>
            <span className="compact-map-option-top"><strong>{san}</strong><span>{frequency ? `${(frequency.frequency * 100).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}%` : ""}<span aria-hidden="true"> →</span></span></span>
            <span className="compact-map-name">{lines[0]?.name || "Продолжение из этой позиции"}</span>
            <span className="subtle">{replies.length ? `Далее: ${replies.slice(0, 4).join(" · ")}${replies.length > 4 ? " …" : ""}` : "Конец подготовленной ветки"}</span>
            <span className="compact-map-progress"><i className={state(progress)} />{labels[state(progress)]}</span>
          </button>;
        })}
        {!options.length && <p className="subtle">Для этой позиции в репертуаре нет продолжений.</p>}
      </div>
    </div>
  );
}

function OpeningGuidance({ rep, line, current, notes }: any) {
  const matches = (l: any) => l.moves.slice(0, current.length).join(" ") === current.join(" ");
  const branch = line && matches(line) && line.notes ? line : [...rep.lines]
    .filter((l: any) => matches(l) && l.notes)
    .sort((a: any, b: any) => b.moves.length - a.moves.length)[0];
  const parts = (branch?.notes || "").split("На что обратить внимание:");
  const idea = parts[0].replace(/^Идея:\s*/, "").trim();
  return <div className="opening-guidance">

    {courseEntry(branch?.id) && <div><strong>Долгосрочная цель</strong><p>{courseEntry(branch.id)?.goal}</p></div>}
    {idea && <div><strong>Идея варианта</strong><p>{idea}</p></div>}
    {parts[1]?.trim() && <div className="guidance-caution"><strong>На что обратить внимание</strong><p>{parts[1].trim()}</p></div>}
    {!idea && notes && <div><strong>План дебюта</strong><p>{notes.replace(/^Редакционная заметка\.\s*/, "")}</p></div>}
  </div>;
}

function StudyMap({ rep, selectedLine, onStudy, onTrain }: any) {
  const records = new Map(rep.training.map((r: any) => [r.position, r]));
  return <section className="panel study-map">
    <div className="panel-heading"><h3>Карта изучения вариантов</h3><span className="subtle">{rep.lines.length} веток</span></div>
    <div className="study-map-grid">
      {[...rep.lines].sort(authorOrder).map((line: any) => {
        const c = new Chess();
        const positions = new Set<string>();
        for (const move of line.moves) {
          if (c.turn() === rep.color) positions.add(positionKey(c.fen()));
          playUci(c, move);
        }
        const progress = [...positions].map((p) => records.get(p) as any);
        const mastered = progress.filter((r) => state(r) === "mastered").length;
        const due = progress.filter((r) => state(r) === "due").length;
        const practiced = progress.filter((r) => r?.attempts > 0).length;
        return <article className={"study-map-card" + (line.id === selectedLine ? " active" : "")} key={line.id}>
          <div className="study-label"><button aria-expanded={line.id===selectedLine} onClick={() => onStudy(line.id)}>
            {line.id===selectedLine?"⌄":"›"} {line.name.replace(/^Разбор: /,"")}</button>
            {courseEntry(line.id) ? <LessonSource lesson={courseEntry(line.id)!}/> : <small>Источник · Мой репертуар</small>}
            <small>{Math.ceil(line.moves.length / 2)} ходов · {due ? "Повторить "+due : practiced ? "Изучается" : "Новая линия"}</small></div>
          <div><small>Закреплено {mastered} из {positions.size}</small>
            <progress max={positions.size || 1} value={mastered} aria-label={"Закреплено позиций: " + line.name} /></div>
          <PlayButton label={"Тренировать "+line.name} onClick={()=>onTrain(line.id)}/>
          {line.id===selectedLine && <div className="study-sequence">
            {sans(line.moves).map((m,i,arr)=>i%2?null:<span key={i}><small>{i/2+1}.</small> {m} {arr[i+1]}</span>)}
            <small>Полных повторений · {line.attempts || 0}</small></div>}
        </article>;
      })}
    </div>

  </section>;
}

function CoverageMap({ rep, current: boardPath, onSelect: selectBoard, onTrain, ratings, speeds, setRatings, setSpeeds }: any) {
  const root = openingMapRoot(rep.id, rep.lines);
  const current = insideOpening(root, boardPath) ? boardPath : root;
  const onSelect = (moves: string[]) => { if (insideOpening(root, moves)) selectBoard(moves); };
  const [explorer, setExplorer] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const fen = at(current).fen();
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError(""); setShowAll(false);
    api("/explorer?" + new URLSearchParams({ fen, ratings, speeds }))
      .then((r) => { if (!cancelled) { setExplorer({ ...r, fen }); setLoading(false); } })
      .catch((e) => { if (!cancelled) { setError(e.message); setLoading(false); } });
    return () => { cancelled = true; };
  }, [fen, ratings, speeds]);
  const key = positionKey(fen);
  const prepared = rep.edges.filter((e: any) => e.position === key).map((e: any) => e.uci);
  const data = explorer?.fen === fen ? explorer.data : null;
  const coverage = data ? openingCoverage(data.moves, data.total, prepared) : null;
  const percent = (n: number) => coverage?.total ? n * 100 / coverage.total : 0;
  const fmt = (n: number) => n.toLocaleString("ru-RU", { maximumFractionDigits: 1 });
  const history = sans(current);
  return <section className="panel coverage-map">
    <div className="panel-heading"><h3>Основные варианты · {rep.name}</h3><span className="badge">{at(current).turn() === "w" ? "Ответы белых" : "Ответы чёрных"}</span></div>
    <div className="form-row">
      <label>Рейтинг<select value={ratings} onChange={(e) => setRatings(e.target.value)}>
        <option value="0,1000,1200,1400,1600,1800,2000,2200,2500">Все группы</option>
        <option value="0,1000,1200,1400">До 1600</option><option value="1600,1800,2000">1600–2199</option><option value="2200,2500">2200+</option>
      </select></label>
      <label>Контроль<select value={speeds} onChange={(e) => setSpeeds(e.target.value)}>
        <option value="blitz,rapid">Блиц и рапид</option><option value="rapid">Рапид</option><option value="blitz">Блиц</option><option value="bullet">Пуля</option><option value="ultraBullet">Ультрапуля</option><option value="classical">Классика</option><option value="correspondence">Заочные</option>
      </select></label>
    </div>
    <div className="compact-map-nav"><button disabled={current.length === root.length} onClick={() => onSelect(root)}>К позиции дебюта</button><button disabled={current.length === root.length} onClick={() => onSelect(current.slice(0, -1))}>← Назад</button><strong>{history.length ? history.join(" · ") : "Начальная позиция"}</strong></div>
    <p className="subtle">Нажмите ход для просмотра продолжений или → для тренировки.</p>
    {coverage && coverage.total > 0 ? <>
      <div className="coverage-summary"><strong>{fmt(percent(coverage.covered))}% покрыто</strong><span>{compactNumber(coverage.total)} партий в позиции</span><span>{loading ? "Обновляем…" : explorer.cached ? "Из кеша Lichess" : "Lichess"}</span></div>
      <div className="coverage-bar" aria-label={`Покрыто ${fmt(percent(coverage.covered))}%, не подготовлено ${fmt(percent(coverage.missing))}%, неизвестно ${fmt(percent(coverage.unknown))}%`}>
        <span className="covered" style={{width: percent(coverage.covered) + "%"}} /><span className="missing" style={{width: percent(coverage.missing) + "%"}} /><span className="unknown" style={{width: percent(coverage.unknown) + "%"}} />
      </div>
      <div className="coverage-legend"><span>В репертуаре: {fmt(percent(coverage.covered))}%</span><span>Не подготовлено: {fmt(percent(coverage.missing))}%</span>{coverage.unknown > 0 && <span>Другие ответы: {fmt(percent(coverage.unknown))}% — покрытие неизвестно</span>}</div>
      <div className="coverage-branches">{[...data.moves].sort((a: any, b: any) => b.count - a.count).slice(0, showAll ? undefined : 6).map((m: any) => {
        const covered = prepared.includes(m.uci);
        const trainable = insideOpening(root, [...current, m.uci]);
        return <div key={m.uci} className={"coverage-branch-row " + (covered ? "covered" : "missing")}>
          <button className="coverage-explore" onClick={() => onSelect([...current, m.uci])}>
          <strong>{m.san}</strong><span>{fmt(percent(m.count))}%<small>{compactNumber(m.count)} партий</small></span><span>{covered ? "✓ В репертуаре" : "+ Не подготовлено"}</span></button><button className="coverage-train" disabled={!trainable} aria-label={`Тренироваться после ${m.san}`} title={trainable ? `Тренироваться после ${m.san}` : "Для этого ответа нет подготовленной ветки выбранного дебюта"} onClick={() => onTrain([...current, m.uci])}>→</button></div>;
      })}</div>
      {data.moves.length > 6 && <button onClick={() => setShowAll(!showAll)}>{showAll ? "Только основные продолжения" : `Ещё ${data.moves.length - 6} редких ответов этого дебюта`}</button>}
    </> : <p className="notice">{error || (loading || !data ? "Загружаем развилку Lichess…" : "В этой выборке нет партий для позиции.")}</p>}

  </section>;
}

function PositionCoach({ fen, book }: { fen: string; book?:string }) {
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setResult(null); setError("");
    const timer = setTimeout(() => {
      api("/coach", { fen }).then((value) => { if (!cancelled) setResult(value); })
        .catch((e) => { if (!cancelled) setError(e.message); });
    }, 350);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [fen, retry]);
  if (error) return <div className="notice">{error} <button onClick={() => setRetry(retry + 1)}>Повторить</button></div>;
  if (!result || result.fen !== fen) return <p role="status">Компьютер обдумывает позицию…</p>;
  if (!result.best.bestmove || result.best.bestmove === "(none)") return <p>Позиция завершена. Продолжения нет.</p>;
  const board = new Chess(fen);
  const move = playUci(board, result.best.bestmove);
  const guide = reviewGuide(fen, { best: result.best, played: { pv: [] } });
  const ideas = guide.ideas.filter((idea) => !idea.startsWith("Сравните ответ соперника"))
    .map((idea) => idea.replace("Это конкретный ориентир: сравните борьбу за центр с ходом из партии.", ""));
  return <div className="position-coach">
    {book && book!==result.best.bestmove && <div className="book-answer">По теории <b>{playUci(new Chess(fen),book).san}</b></div>}
    <div className="coach-recommendation">
      <strong>{move.san}</strong><span>{book===result.best.bestmove ? "Теория и " : ""}Stockfish · глубина {result.best.depth}</span>
    </div>
    {ideas.slice(0,2).map((idea,i)=><p key={i}>{idea}</p>)}
    {guide.best.length>0 && <div className="coach-sequence" aria-label="Вариант Stockfish">
      {guide.best.map((san,i)=> {
        const ply=(board.moveNumber()-1)*2+Number(board.turn()==="b")-1+i;
        const notation=san.replace(/^\d+[. …]+/,"");
        if (i && ply%2) return null;
        return <span key={i}><small>{Math.floor(ply/2)+1}{ply%2?"…":"."}</small> {notation} {ply%2===0 && guide.best[i+1]?.replace(/^\d+[. …]+/,"")}</span>;
      })}
    </div>}
  </div>;
}
