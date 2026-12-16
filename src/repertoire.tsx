import type { openingDecisions } from "../shared/decisions";
import { Decisions } from "./decisions";
import { PersonalBranches } from "./personal-branches";
import { VariationSearch } from "./variation-search";
import { reviewGuide } from "../shared/review-guide";
import { preparedStart, openingRoots, openingMapRoot, insideOpening } from "../shared/opening-map";
import { openingCoverage } from "../shared/coverage";
import { repertoireReply, continuationLine } from "../shared/training-choice";
import { useEffect, useRef, useState } from "react";
import { Chess } from "chess.js";
import { Board, MoveStrip } from "./Board";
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
export function Repertoire({ training, target, fail, navigate }: any) {
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const [fromStart, setFromStart] = useState(false);
  const [prioritizeErrors,setPrioritizeErrors]=useState(true);
  const [problems,setProblems]=useState<ReturnType<typeof openingDecisions>>([]);
  const [problemIndex,setProblemIndex]=useState(0);
  const [finding,setFinding]=useState(false);
  const [feedback,setFeedback]=useState<{id:number;bad:boolean;text:string}|null>(null);
  const feedbackId=useRef(0);
  const [exploring, setExploring] = useState(false);
  const [freeContinuation, setFreeContinuation] = useState(false);
  const [sideTab, setSideTab] = useState("moves");
  const [priorities, setPriorities] = useState<any[]>([]),
    [list, setList] = useState<any[]>([]),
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
    [length, setLength] = useState(40),
    [running, setRunning] = useState(false),
    [assisted, setAssisted] = useState(false),
    [hadHelp, setHadHelp] = useState(false),
    [busy, setBusy] = useState(false),
    [hint, setHint] = useState(false),
    [engineHint,setEngineHint]=useState<string>();
  const hintRequest=useRef(0);
  const mapPanel=useRef<HTMLElement>(null);
  useEffect(() => {
    if (running && sideTab === "coach") { setAssisted(true); setHadHelp(true); }
  }, [running, sideTab, path]);
  function showBoard() {
    document.getElementById("repertoire-board")?.scrollIntoView({block:"start"});
  }
  const explicitSelection = target?.id===selected && (target.startPath || target.lineId);
  const preferProblems=training && prioritizeErrors && !explicitSelection;
  const problem=preferProblems && problems[problemIndex];
  const scopedPractice = !!problem || !!(training && target?.id === selected && target?.explorerPractice && rep && target?.startPath && openingRoots(rep.id).some(root => insideOpening(root, target.startPath)));
  const personalPractice = !!problem || scopedPractice && !!target?.personalPractice;
  const explicitPath = training && target?.id === selected && target?.startPath && rep && (scopedPractice || continuationLine(rep.lines, target.startPath, target.lineId)) ? target.startPath : null;
  function startPosition(branch: any, initial = fromStart) {
    if (!training || !rep) return [];
    if (problem) return problem.path;
    if (!branch) return explicitPath || [];
    if (explicitPath && (scopedPractice || explicitPath.every((m:string,i:number) => branch.moves[i] === m))) return explicitPath;
    return initial ? [] : preparedStart(rep.id, branch.moves, rep.color);
  }
  const entryPath: string[] = startPosition(rep?.lines.find((l:any)=>l.id===lineId));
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
    if (!training) entryApplied.current = null;
  }, [training]);
  function resetFeedback(){
    feedbackId.current++;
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
    if(!preferProblems || rep?.id!==selected) return;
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
    if (preferProblems || !training || !target || !rep || rep.id !== selected || target.id !== selected || entryApplied.current === target) return;
    entryApplied.current = target;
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
    record = rep?.training.find((t: any) => t.position === key),
    accepted = rep?.edges.filter((e: any) => e.position === key) || [];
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
  const weakHint = problem && path.join(" ")===problem.path.join(" ") && problem.recommendations.length
    ? new Chess(fen).move(problem.recommendations[0][0]).lan : undefined;
  const hintMove = weakHint || accepted.find((e: any) => e.uci === branchMove)?.uci || accepted.find((e: any) => e.preferred)?.uci || accepted[0]?.uci;
  async function showHint(){
    if (hint) {setHint(false);return;}
    const id=++hintRequest.current;
    const token=session.current;
    try {
      const from=(scopedPractice ? weakHint : hintMove)?.slice(0,2) || (await api("/hint-square",{fen})).from;
      if (id!==hintRequest.current || token!==session.current) return;
      setEngineHint(from);
      setHint(true);
      if(running){setAssisted(true);setHadHelp(true);}
    } catch(e){if(id===hintRequest.current)fail(e)}
  }
  useEffect(() => {
    setHint(false);
    setAssisted(false);
  }, [key, rep?.id]);
  useEffect(() => {
    let cancelled = false;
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
  }, [fen, rs, ss]);
  useEffect(() => {
    let cancelled = false;
    if (!path.length) {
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
  }, [path.join(" "), rs, ss]);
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
      if ((!freeContinuation && current.length >= length + entryPath.length)) {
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
      if (freeContinuation && !options.length) {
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
        chosen = repertoireReply(moves.map((m: any) => ({ uci: m.uci })), moves, "weighted");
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
      if (
        (!scopedPractice && !freeContinuation && !rep.edges.some((e: any) => e.position === positionKey(c.fen()))) ||
        (!freeContinuation && next.length >= length + entryPath.length)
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
  }, [running, path.join(" "), busy, selected, rep?.id, movement, pendingReply]);
  function explore(nextPath = path) {
    resetFeedback();
    session.current++;
    setRunning(false);
    setBusy(false);
    setPendingReply(null);
    setExploring(true);
    setFreeContinuation(true);
    setHadHelp(true);
    setHint(false);
    setPath(nextPath);
    setMessage("Ручной разбор: можно ходить за обе стороны. Затем включите компьютер с этой позиции.");
  }
  function resumeComputer() {
    session.current++;
    setExploring(false);
    setFreeContinuation(true);
    setMovement("auto");
    setPendingReply(null);
    setBusy(inFlight.current);
    setHadHelp(true);
    setRunning(true);
    setMessage("Продолжаем с текущей позиции. В репертуаре компьютер следует выбранной логике; за его пределами отвечает Stockfish. Это разбор без оценки запоминания.");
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
    if (!scopedPractice && mode === "due") {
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
      const result=await api("/assess",{fen,played:m},"POST",12000);
      if(id!==feedbackId.current || token!==session.current) return;
      const bad=!!result.severity;
      const label=bad ? "Лучше "+result.best : result.exact ? "Лучший ход" : "Хороший ход · первый выбор "+result.best;
      setFeedback({id,bad,text:san+" · "+label});
      return result;
    }catch{
      if(id===feedbackId.current && token===session.current) setMessage("Stockfish не ответил. Ход остался без оценки.");
    }
  }
  async function move(m: string) {
    if (busy) return;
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
      if ((!freeContinuation && next.length >= length + entryPath.length) || (!scopedPractice && !freeContinuation && !rep.edges.some((e: any) => e.position === positionKey(c.fen()))))
        await finish("Подготовленная линия закончилась. Прогресс сохранён.", next);
      return;
    }
    if (problem && !freeContinuation) {
      const token=session.current;
      setBusy(true);
      const result=await checkMove(m,san);
      if(token!==session.current) return;
      setBusy(false);
      if(result && !result.severity && path.join(" ")===problem.path.join(" ")){
        try {
          const storageKey="solved-forks:"+selected;
          const recent=JSON.parse(localStorage.getItem(storageKey) || "{}");
          recent[path.join(" ")]=Date.now();
          localStorage.setItem(storageKey,JSON.stringify(recent));
        } catch {}
      }
      if(!result || result.severity){
        if(result) setMessage("Попробуйте снова или выберите следующую развилку.");
        return;
      }
    } else {
      void checkMove(m,san);
    }
    if (scopedPractice || freeContinuation) {
      const next = [...path, m];
      setPath(next);
      setHint(false);
      setMessage(freeContinuation ? "Компьютер выбирает ответ…" : personalPractice ? "Компьютер выбирает ответ по вашим партиям." : "Компьютер выбирает ответ по Lichess.");
      if (c.isCheckmate() || c.isStalemate() || c.isInsufficientMaterial() || (!freeContinuation && next.length >= length + entryPath.length))
        await finish("Практика завершена.", next);
      return;
    }
    const moveSession = session.current;
    setBusy(true);
    try {
      const r = await api("/training", {
        id: crypto.randomUUID(),
        repertoireId: selected,
        fen,
        played: m,
        assisted,
        lineId,
      });
      if (moveSession !== session.current) return;
      if (r.correct) {
        const next = [...path, m];
        setPath(next);
        setMessage("Ход входит в ваш репертуар.");
        setAssisted(false);
        setHint(false);
        if (
          (!freeContinuation && next.length >= length + entryPath.length) ||
          (!scopedPractice && !freeContinuation && !rep.edges.some((e: any) => e.position === positionKey(c.fen())))
        )
          await finish(
            "Подготовленная линия пройдена. Прогресс сохранён.",
            next,
            hadHelp || assisted,
          );
      } else {
        setAssisted(true);
        setHadHelp(true);
        setMessage(
          "Ход легальный, но не входит в ваш репертуар. Это не оценка его шахматного качества. Попробуйте ещё раз или откройте подсказку.",
        );
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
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
  if (!rep)
    return (
      <div className="repertoire-loading" aria-busy="true">
        Загружаем репертуар…
      </div>
    );
  const resources = <>
      <PersonalBranches key={`personal-${selected}`} id={selected} name={rep.name} onTrain={(branch: any) => navigate("training", { id: selected, startPath: branch.path, explorerPractice: true, personalPractice: true })} />
      <VariationSearch key={selected} id={selected} name={rep.name} onOpen={(result: any) => {
        if (result.lineId) setLineId(result.lineId);
        explore(result.path);
        requestAnimationFrame(() => document.querySelector(training ? ".practice-toolbar" : "#repertoire-board")?.scrollIntoView({ behavior: "smooth", block: "start" }));
      }} onTrain={(result: any) => navigate("training", { id: selected, lineId: result.lineId, startPath: result.path, explorerPractice: !result.lineId })} navigate={navigate} />
  </>;
  const startPly = training && entryPath.every((m,i)=>m===path[i]) ? entryPath.length : 0;
  const branchStatus = (
      <section className="branch-status" aria-label="Текущая ветка">
        <div>
          <small>СЕЙЧАС ИЗУЧАЕМ</small>
          <strong>{problem ? `Ошибок в развилке — ${problem.errors} из ${problem.analyzed}` : scopedPractice ? `${rep.name} · ${personalPractice ? "Мои партии" : "Lichess"}` : line?.name || rep.name}</strong>
          <span>
            {problem && `Развилка ${problemIndex+1} из ${problems.length} · `}{Math.ceil((path.length - startPly) / 2)} из{" "}
            {scopedPractice ? length / 2 : Math.ceil(Math.min(training ? length : Infinity, Math.max(0,(line?.moves.length || 0) - startPly)) / 2)} ходов ·{" "}
            {running
              ? busy
                ? "Компьютер думает…"
                : pendingReply?.path === path.join(" ") ? `Передвиньте за соперника: ${playUci(new Chess(fen), pendingReply.uci).san}` : "Ваш ход"
              : "Разбор ветки"}
          </span>
        </div>
        <div className="branch-frequency">
          <small>ЧАСТОТА ПОСЛЕДНЕГО ХОДА · LICHESS</small>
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
              <span>В выбранной группе рейтинга и контроля</span>
            </>
          )}

        </div>
      </section>
  );
  return (
    <>
      {training ? (
        <div className="practice-toolbar">
          <select aria-label="Дебют" disabled={busy} value={selected} onChange={e => setSelected(e.target.value)}>
            {list.map(r => <option key={r.id} value={r.id}>{r.name} · {r.color === "w" ? "белые" : "чёрные"}</option>)}
          </select>
          {running
            ? <button onClick={() => explore()}>Ⅱ Пауза</button>
            : <button className="primary" disabled={finding || busy || !line || rep.id !== selected} onClick={start} title="Начать тренировку">▶ Старт</button>}
          <button className="practice-light" title="Подсветить фигуру" aria-label="Подсветить фигуру" aria-pressed={hint}
            disabled={busy || finding || rep.id!==selected || at(path).turn()!==rep.color || at(path).isGameOver()} onClick={showHint}>
            <svg viewBox="0 0 24 24" width="22" height="22" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" aria-hidden="true">
              <path d="M9 16c0-3-3.5-3.5-3.5-8a6.5 6.5 0 0 1 13 0C18.5 12.5 15 13 15 16Z" fill={hint?"currentColor":"none"}/>
              <path d="M9.5 19h5M11 22h2"/>
            </svg>
          </button>
          <button className="practice-gear" aria-label="Настройки тренировки" title="Настройки тренировки" aria-haspopup="dialog" onClick={() => settingsDialog.current?.showModal()}>⚙︎</button>
          <dialog ref={settingsDialog} className="panel practice-settings" aria-labelledby="practice-title">
            <div className="panel-heading">
              <h3 id="practice-title">Настройки тренировки</h3>
              <button aria-label="Закрыть настройки" onClick={() => settingsDialog.current?.close()}>×</button>
            </div>
            {running && <button onClick={() => explore()}>Приостановить для изменения настроек</button>}
          <div className="form-row">
            {!explicitSelection && <label>Начальная позиция
              <select disabled={running} value={prioritizeErrors ? "errors" : fromStart ? "initial" : "prepared"} onChange={e=>{
                resetFeedback();
                setPrioritizeErrors(e.target.value==="errors");
                const initial=e.target.value==="initial";
                setFromStart(initial);
                setPath(initial || !line ? [] : preparedStart(rep.id,line.moves,rep.color));
                setExploring(false);
                setMessage("");
              }}>
                <option value="errors">Мои частые ошибки</option>
                <option value="prepared">С позиции выбранного дебюта</option>
                <option value="initial">С первого хода</option>
              </select>
            </label>}
            <label>
              Как выбираем продолжение
              <select
                disabled={running || scopedPractice}
                value={problem ? "weighted" : mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="coach">Разные ветки репертуара</option>
                <option value="line">Выбранный вариант</option>
                <option value="weighted">{scopedPractice ? personalPractice ? "Частоты ваших партий" : "Ответы Lichess из выбранной ветки" : "Частоты Lichess внутри дебюта"}</option>
                <option value="common">Частые ответы внутри дебюта</option>
                <option value="due">Неизученное и к повторению</option>
              </select>
            </label>
            <label>
              Кто двигает фигуры
              <select disabled={running} value={movement} onChange={(e) => setMovement(e.target.value)}>
                <option value="auto">Я за себя, компьютер за соперника</option>
                <option value="manual">Я за обе стороны</option>
              </select>
            </label>
            <label>
              Длина, ходов
              <input
                disabled={running}
                type="number"
                min="2"
                max="50"
                value={length / 2}
                onChange={(e) =>
                  setLength(
                    Math.max(4, Math.min(100, Number(e.target.value) * 2)),
                  )
                }
              />
            </label>
          </div>
          {personalPractice && <p className="subtle">Ответы взяты из ваших партий. Если продолжений нет, отвечает Stockfish.</p>}
          <p className="subtle">
            {movement === "auto"
              ? "Ответы соперника передвигаются автоматически."
              : "Ответ соперника выбирается по заданной логике и показывается подсказкой; фигуру передвигаете вы."}
            {!scopedPractice && (mode === "weighted" || mode === "common") && " Частоты учитываются только среди подготовленных ответов этого дебюта; без статистики используется репертуар."}
            {scopedPractice && " Исследуем продолжение выбранного дебюта: ходы проверяет Stockfish."}
            {" "}Свои ходы за {rep.color === "w" ? "белых" : "чёрных"} вспоминайте самостоятельно.

          </p>
            <div className="row">
              <button onClick={() => navigate("repertoire", { id: selected, lineId })}>Изучить карту ↗</button>
              <button className="primary" onClick={() => settingsDialog.current?.close()}>Готово</button>
            </div>
          </dialog>
        </div>
      ) : <>
      <PageTitle
        eyebrow={"ВАША КАРТА ДЕБЮТОВ"}
        title={"Мой репертуар"}
        action={
          <button
            className="primary"
            onClick={() =>
              navigate("training", { id: selected })
            }
          >
            Тренировать дебют ↗
          </button>
        }
      >
        Восемь дебютов: изучайте варианты, понимайте идеи и закрепляйте ходы.
      </PageTitle>
      <div className="repertoire-tabs">
        {list.map((r) => (
          <button
            key={r.id}
            className={r.id === selected ? "active" : ""}
            disabled={busy}
            onClick={() => setSelected(r.id)}
          >
            <span>
              <i aria-hidden="true" className={"side-token " + r.color} />{" "}
              {r.name}
            </span>
            <small>
              {r.color === "w" ? "За белых" : "За чёрных"} · Веток:{" "}
              {r.lineCount}
            </small>
          </button>
        ))}
      </div>
      <div className="opening-heading">
        <div>
          <span className="eyebrow">
            {rep.color === "w" ? "ЗА БЕЛЫХ" : "ЗА ЧЁРНЫХ"} · {rep.english}
          </span>
          <h2>{rep.name}</h2>
        </div>
        <span className="badge">{rep.lines.length} подготовленных веток</span>
      </div>
      <div className="mobile-board-links"><button className="primary" onClick={showBoard}>К доске ↓</button></div>
        <Decisions key={"decisions-"+selected} id={selected} onTrain={moves=>{
          const branch = continuationLine<any>(rep.lines,moves,lineId);
          navigate("training",{id:selected,lineId:branch?.id,startPath:moves,explorerPractice:!branch,personalPractice:!branch});
        }} />
        {resources}
      </>}
      {!training && <CoverageMap rep={rep} current={path} explorer={explorer} loading={explorerLoading} error={explorerError}
        onSelect={(moves:string[])=>{resetFeedback();setPath(moves);}} onTrain={(moves: string[]) => {
          const branch = continuationLine<any>(rep.lines, moves, lineId);
          if (!branch && !insideOpening(openingMapRoot(rep.id, rep.lines), moves)) return;
          navigate("training", { id: selected, lineId: branch?.id, startPath: moves, explorerPractice: !branch });
        }} ratings={rs} speeds={ss} setRatings={setRs} setSpeeds={setSs} />}
      {!training && <StudyMap rep={rep} selectedLine={lineId}
        onStudy={(id: string) => { resetFeedback();setLineId(id); setPath([]); setMessage(""); }}
        onTrain={(id: string) => navigate("training", { id: selected, lineId: id })} />}
      {!training && branchStatus}
      <div className="chess-layout" id="repertoire-board">
        <section>
          <div className="board-top">
            {feedback ? <span role="status" className={"stockfish-feedback"+(feedback.bad?" bad":"")}>Stockfish · {feedback.text}</span> : <>
            <span>
              {finding ? "Ищем развилки…" : training
                ? running
                  ? freeContinuation ? "Разбор с компьютером" : "Тренировка идёт"
                  : exploring ? "Ручной разбор" : path.length && path.join(" ") === entryPath.join(" ") ? "Стартовая позиция" : "Готовы к практике?"
                : "Исследование позиции"}
            </span>
            <span className={"training-state " + state(record)}>
              {labels[state(record)]}
            </span>
            </>}
          </div>
          <Board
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
          <div className="board-controls">
            <button aria-label="В начало и перейти к ручному разбору" disabled={!path.length} onClick={() => explore([])}>
              ⇤
            </button>
            <button
              aria-label="Отменить последний ход и продолжить вручную"
              disabled={!path.length}
              onClick={() => explore(path.slice(0, -1))}
            >
              ←
            </button>
            {problem && problems.length>1 ? <button className="primary" disabled={busy} aria-label="Следующая развилка" onClick={()=>openProblem(problems,(problemIndex+1)%problems.length)}>Дальше →</button> : <span>{path.length} полуходов</span>}
            <button
              onClick={() => {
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
              {problem ? "Заново ↺" : "Начать заново ↺"}
            </button>
          </div>
          <div className="board-hint-actions">
            {training && !running && (exploring || (path.length > 0 && path.join(" ") !== entryPath.join(" "))) && <>
              <button className="primary" disabled={rep.id !== selected || at(path).isGameOver()} onClick={resumeComputer}>Включить компьютер</button>
              <button disabled={!path.length} onClick={saveLine}>Сохранить ветку</button>
            </>}
            {!training && <button disabled={busy || at(path).turn() !== rep.color || at(path).isGameOver()} onClick={showHint}>Подсветить фигуру</button>}
            {!training && hint && <span className="subtle">Найдите ход выделенной фигурой.</span>}
          </div>
          {message && (
            <p role="status" className="notice">
              {message}
            </p>
          )}
          <section ref={mapPanel} className="panel board-opening-map">
            <h3>Карта дебюта</h3>
            {running && !scopedPractice && <p className="subtle">Просмотр продолжений учитывается как подсказка.</p>}
            <VariationMap rep={rep} current={path} onSelect={(moves:string[])=>{resetFeedback();setPath(moves);}} explorer={explorer} readOnly={running} />
          </section>
          {priorities.filter((p) => p.id === selected).length > 0 && (
            <p className="notice">
              Связано с вашими ошибками:{" "}
              {priorities
                .filter((p) => p.id === selected)
                .map((p) => `${p.mistakes} позиций в ${p.games} партиях`)
                .join("; ")}
              . Режим повторения отдаёт этим веткам приоритет.
            </p>
          )}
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
          <div className="trainer-tabs" role="tablist" aria-label="Помощь в тренировке">
            {[["moves", "Ходы"], ["people", "Как играют люди"], ["coach", "Совет тренера дебюта"]].map(([id, title]) => <button key={id} id={`trainer-tab-${id}`} role="tab" aria-selected={sideTab === id} aria-controls={`trainer-panel-${id}`} onClick={() => {
              setSideTab(id);
              if (id === "coach" && running) { setAssisted(true); setHadHelp(true); }
            }}>{title}</button>)}
          </div>
          <div className="trainer-tab-body">
          <div role="tabpanel" id="trainer-panel-moves" aria-labelledby="trainer-tab-moves" hidden={sideTab !== "moves"}>
            {scopedPractice && <MoveStrip moves={sans(path)} index={path.length} onSelect={() => {}} />}
            <div hidden={scopedPractice}>
            <label>
              Подготовленный вариант
              <select
                disabled={running}
                value={lineId}
                onChange={(e) => {
                  chooseLine(e.target.value);
                }}
              >
                {rep.lines.map((l: any) => (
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
                    if (!running) { resetFeedback();setPath(line.moves.slice(0, n)); }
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
          <div role="tabpanel" id="trainer-panel-coach" aria-labelledby="trainer-tab-coach" hidden={sideTab !== "coach"}>
            <h3>Совет по текущей позиции</h3>
            {sideTab === "coach" && <PositionCoach fen={fen} />}
            <h3>Идеи дебюта</h3>
            <OpeningGuidance rep={rep} line={line} current={path} notes={notes} />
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
        </section>
        {training && resources}
        </div>
      </div>
      {rep.lines.length < rep.totalLines && (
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
  const nextMoves = branch ? sans(branch.moves).slice(current.length, current.length + 4) : [];
  return <div className="opening-guidance">
    {branch && <span className="subtle">{branch.name}</span>}
    {idea && <div><strong>Идея варианта</strong><p>{idea}</p></div>}
    {nextMoves.length > 0 && <div><strong>Ближайший план на доске</strong>
      <p className="guidance-moves">{nextMoves.map((san: string, i: number) => {
        const ply = current.length + i;
        return <span key={ply}>{Math.floor(ply / 2) + 1}{ply % 2 ? "…" : "."} {san}</span>;
      })}</p>
      <small className="subtle">Продолжение подготовленной ветки</small>
    </div>}
    {parts[1]?.trim() && <div className="guidance-caution"><strong>На что обратить внимание</strong><p>{parts[1].trim()}</p></div>}
    {!branch && <p className="subtle">Для этой последовательности пока нет отдельного разбора. Ниже — общий план дебюта.</p>}
    {notes && <details open={!idea}><summary>Общий план дебюта</summary><p>{notes.replace(/^Редакционная заметка\.\s*/, "")}</p></details>}
  </div>;
}

function StudyMap({ rep, selectedLine, onStudy, onTrain }: any) {
  const records = new Map(rep.training.map((r: any) => [r.position, r]));
  return <section className="panel study-map">
    <div className="panel-heading"><h3>Карта изучения вариантов</h3><span className="subtle">{rep.lines.length} веток</span></div>
    <div className="study-map-grid">
      {rep.lines.map((line: any, index: number) => {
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
          <div className="study-map-card-title"><span className="study-step">{index + 1}</span><strong>{line.name}</strong></div>
          <p className="subtle">{Math.ceil(line.moves.length / 2)} ходов · {due ? `${due} позиций пора повторить` : practiced ? "Изучается" : "Ещё не изучено"}</p>
          <progress max={positions.size || 1} value={mastered} aria-label={"Закреплено позиций: " + line.name} />
          <small>Закреплено {mastered} из {positions.size} позиций · полных повторений: {line.attempts || 0}</small>
          <div className="row"><button aria-pressed={line.id === selectedLine} onClick={() => onStudy(line.id)}>Изучить</button><button onClick={() => onTrain(line.id)}>Тренировать →</button></div>
        </article>;
      })}
    </div>
    <p className="subtle">Общие позиции учитываются в каждой ветке, где встречаются. Полное повторение ветки считается отдельно.</p>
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
    <p className="subtle">Карта начинается с позиции выбранного дебюта. Нажмите ход для раскрытия ветки, стрелку → — для практики этой ветки. Для неподготовленных веток ответы выбираются по Lichess без проверки ваших ходов. Зелёные ответы есть в репертуаре, оранжевые — ещё не подготовлены.</p>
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
    <small className="subtle">Покрытие — доля ответов в этой позиции, а не всей дебютной линии. Наличие хода в репертуаре не означает, что он уже выучен.</small>
  </section>;
}

function PositionCoach({ fen }: { fen: string }) {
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
    <p className="coach-best">Компьютер рекомендует <strong>{move.san}</strong></p>
    {ideas.map((idea, i) => <p key={i}>{idea}</p>)}
    {!ideas.length && <p>Посмотрите ответ соперника и продолжение: движок предпочитает этот вариант при текущем поиске. Конкретная позиционная причина пока не определена.</p>}
    <strong>Ожидаемое продолжение</strong>
    <p className="guidance-moves">{guide.best.map((move, i) => <span key={i}>{move}</span>)}</p>
    <small className="subtle">{result.best.engine} · глубина {result.best.depth}. Рекомендация по позиции, а не по популярности. Идеи подготовленного дебюта — ниже.</small>
  </div>;
}
