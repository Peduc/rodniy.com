import { Chess } from "chess.js";
import { db, one, setting } from "./db.ts";
import { Engine, cachedCoach, defaults, type Search } from "./engine.ts";
import { loss, playUci } from "../shared/chess.ts";

db.exec("CREATE INDEX IF NOT EXISTS moves_fen_uci ON moves(fen,uci)");

// A single lightweight engine handles new moves. Keep the analysis worker independent.

let queue = Promise.resolve();
let engine: Engine | undefined;
let idle: ReturnType<typeof setTimeout> | undefined;
function stop() {
  engine?.close();
  engine = undefined;
}
function compare(fen: string, played?: string, nodes = 20000) {
  const task = queue.then(async () => {
    const best = cachedCoach(fen, nodes, true);
    const actual =
      best?.bestmove === played ? best : cachedCoach(fen, nodes, true, played);
    if (best && actual) return { best, played: actual };
    clearTimeout(idle);
    async function search() {
      if (!engine || engine.dead) {
        engine = new Engine(true);
        await engine.init();
      }
      if (played) return engine.compare(fen, played, nodes);
      const hint = await engine.search(fen, nodes);
      return { best: hint, played: hint };
    }
    try {
      try {
        return await search();
      } catch (e) {
        if (!engine?.dead) throw e;
        stop();
        return await search();
      }
    } catch (e) {
      stop();
      throw e;
    } finally {
      idle = setTimeout(stop, 15000);
      idle.unref();
    }
  });
  queue = task.then(
    () => {},
    () => {},
  );
  return task;
}

export async function assessMove(fen: string, played: string) {
  const saved = one(
    `SELECT a.result FROM moves m JOIN analysis a ON a.game_id=m.game_id AND a.ply=m.ply
    WHERE m.fen=? AND m.uci=? ORDER BY json_extract(a.result,'$.best.budget') DESC LIMIT 1`,
    fen,
    played,
  );
  const pair: { best: Search; played: Search } = saved
    ? JSON.parse(saved.result)
    : await compare(fen, played);
  const result = loss(
    pair.best.score,
    pair.played.score,
    setting("analysis", defaults).thresholds,
  );
  return {
    bestUci: pair.best.bestmove,
    exact: played === pair.best.bestmove,
    severity: result.severity,
    best: playUci(new Chess(fen), pair.best.bestmove).san,
    source: saved ? "saved" : "lite",
  };
}

export async function hintSquare(fen: string) {
  const saved = one(
    `SELECT json_extract(a.result,'$.best.bestmove') AS move FROM moves m JOIN analysis a ON a.game_id=m.game_id AND a.ply=m.ply
    WHERE m.fen=? GROUP BY move ORDER BY count(*) DESC LIMIT 1`,
    fen,
  );
  const move = saved?.move || (await compare(fen)).best.bestmove;
  return move.slice(0, 2);
}

export async function coachSearch(fen: string) {
  return cachedCoach(fen, 200000) ?? (await compare(fen, undefined, 200000)).best;
}

export async function gradeEngineMove(fen:string, played:string) {
  const best = await coachSearch(fen);
  const exact = best.bestmove === played;
  const pair = exact ? null : await compare(fen,played,200000);
  const severity = pair && loss(pair.best.score,pair.played.score,setting("analysis",defaults).thresholds).severity;
  return {
    grade: exact ? "best" as const : severity ? "error" as const : "ok" as const,
    bestUci: best.bestmove, best: playUci(new Chess(fen),best.bestmove).san,
  };
}
