import { registerLedger } from "./ledger.ts";
import { earnsPoint, isBookMove } from "../shared/move-grade.ts";
import { assessMove, coachSearch, gradeEngineMove, hintSquare } from "./assess.ts";
import { gunzip } from "node:zlib";
import { promisify } from "node:util";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { queueImport, syncPlan } from "./sync.ts";
import { report } from "./reports.ts";
import { openingRoots, openingMapRoot, insideOpening } from "../shared/opening-map.ts";
import express from "express";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { resolve } from "node:path";
import { Chess } from "chess.js";
import { z } from "zod";
import {
  all,
  one,
  run,
  setting,
  setSetting,
  enqueue,
  addLine,
  rebuildEdges,
  transaction,
} from "./db.ts";
import { defaults } from "./engine.ts";
import { username, explorer, ratings, speeds } from "./providers.ts";
import { importGame, queueAnalysis } from "./importer.ts";
import {
  splitPgn,
  replay,
  uci,
  positionKey,
  schedule,
  playUci,
  repertoirePgn,
} from "../shared/chess.ts";
export const app = express();
app.disable("x-powered-by");
app.enable("strict routing");
app.use(express.json({ limit: "12mb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'",
  );
  next();
});
const api = express.Router();
const sessionHash = (s: string) => createHash("sha256").update(s).digest("hex");
api.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin) {
    const allowed = process.env.APP_ORIGIN || "http://127.0.0.1:5173";
    if (req.headers.origin !== allowed)
      return res.status(403).json({ error: "Недопустимый источник запроса." });
  }
  next();
});
const attempts = new Map<string, { count: number; until: number }>();
api.get("/session", (req, res) => {
  const token = req.headers.cookie?.match(/(?:^|; )chess_session=([^;]+)/)?.[1];
  res.json({
    authenticated:
      !!token &&
      !!one(
        "SELECT token FROM sessions WHERE token=? AND expires>?",
        sessionHash(token),
        Date.now(),
      ),
    configured: !!process.env.OWNER_PASSWORD,
  });
});
api.post("/login", (req, res) => {
  const ip = req.ip || "local";
  const a = attempts.get(ip);
  if (a && a.until > Date.now() && a.count >= 10)
    return res
      .status(429)
      .json({ error: "Слишком много попыток. Повторите через 15 минут." });
  const password = process.env.OWNER_PASSWORD;
  if (!password)
    return res
      .status(503)
      .json({ error: "Владелец ещё не настроил пароль на сервере." });
  const candidate =
    typeof req.body.password === "string" ? req.body.password : "";
  if (
    !timingSafeEqual(
      Buffer.from(sessionHash(candidate)),
      Buffer.from(sessionHash(password)),
    )
  ) {
    attempts.set(ip, {
      count: a && a.until > Date.now() ? a.count + 1 : 1,
      until: Date.now() + 900000,
    });
    return res.status(401).json({ error: "Неверный пароль." });
  }
  attempts.delete(ip);
  const token = randomBytes(32).toString("hex");
  run("DELETE FROM sessions WHERE expires<?", Date.now());
  run(
    "INSERT INTO sessions VALUES(?,?)",
    sessionHash(token),
    Date.now() + 7 * 86400000,
  );
  res.cookie("chess_session", token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/chess",
    maxAge: 7 * 86400000,
  });
  res.json({ ok: true });
});
api.use((req, res, next) => {
  const token = req.headers.cookie?.match(/(?:^|; )chess_session=([^;]+)/)?.[1];
  if (
    !token ||
    !one(
      "SELECT token FROM sessions WHERE token=? AND expires>?",
      sessionHash(token),
      Date.now(),
    )
  )
    return res.status(401).json({ error: "Войдите в личную мастерскую." });
  next();
});
api.post("/logout", (req, res) => {
  const token = req.headers.cookie?.match(/(?:^|; )chess_session=([^;]+)/)?.[1];
  if (token) run("DELETE FROM sessions WHERE token=?", sessionHash(token));
  res.clearCookie("chess_session", { path: "/chess" });
  res.json({ ok: true });
});
const settingsSchema = z
  .object({
    screenNodes: z.number().int().min(1000).max(1000000),
    deepNodes: z.number().int().min(1000).max(5000000),
    mode: z.enum(["screen", "deep"]),
    thresholds: z.object({
      inaccuracy: z.number().min(10).max(1000),
      mistake: z.number().min(20).max(2000),
      blunder: z.number().min(30).max(5000),
    }),
  })
  .refine(
    (x) =>
      x.deepNodes >= x.screenNodes &&
      x.thresholds.inaccuracy < x.thresholds.mistake &&
      x.thresholds.mistake < x.thresholds.blunder,
  );
api.get("/settings", (req, res) =>
  res.json({
    analysis: setting("analysis", defaults),
    coachDelay: setting("coachDelay", 60),
    owner: setting("owner", ""),
    lichessConfigured: !!process.env.LICHESS_TOKEN,
    sync: syncPlan(),
    lastSync: setting("lastSync", null),
    worker: one("SELECT MAX(heartbeat) AS last FROM jobs")?.last,
  }),
);
api.put("/settings/coach-delay", (req,res) => {
  const seconds=z.number().int().min(0).max(600).parse(req.body.seconds);
  setSetting("coachDelay",seconds);
  res.json({seconds});
});
api.put("/settings", (req, res) => {
  const settings = settingsSchema.parse(req.body.analysis);
  setSetting("analysis", settings);
  if (req.body.owner) setSetting("owner", username(req.body.owner));
  res.json({ ok: true });
});
api.post("/import", (req, res) => {
  const owner = username(z.string().parse(req.body.owner));
  res.status(202).json({ id: queueImport(owner) });
});
api.put("/auto-sync", (req, res) => {
  setSetting("autoSync", z.boolean().parse(req.body.enabled));
  res.json(syncPlan());
});
api.post("/import/pgn", (req, res) => {
  const input = z
    .object({ owner: z.string(), pgn: z.string().min(1).max(10000000) })
    .parse(req.body);
  const owner = username(input.owner);
  const results = splitPgn(input.pgn).map((pgn) => {
    try {
      return importGame(pgn, owner);
    } catch {
      return { error: "Некорректный PGN: проверьте заголовки и ходы." };
    }
  });
  setSetting("owner", owner);
  for (const g of all(
    "SELECT id FROM games WHERE analysis_status='pending' ORDER BY date,id",
  ))
    queueAnalysis(g.id, setting("analysis", defaults));
  res.json({ results });
});
api.get("/sync-status", (req, res) => {
  const latest = one(
    "SELECT status,progress,total,error FROM jobs WHERE kind='import' ORDER BY created DESC,rowid DESC LIMIT 1",
  );
  const counts = one(`SELECT COUNT(*) AS total,
    COALESCE(SUM(analysis_status='complete'),0) AS done,
    COALESCE(SUM(analysis_status='running'),0) AS running,
    COALESCE(SUM(analysis_status='failed'),0) AS failed
    FROM games`);
  const active = one(
    "SELECT COUNT(*) AS count FROM jobs WHERE kind='analysis' AND status IN ('queued','running')",
  );
  res.json({ import: latest || null, games: counts, active: active.count });
});
api.get("/jobs", (req, res) =>
  res.json(
    all("SELECT * FROM jobs ORDER BY created DESC LIMIT 100").map((j) => ({
      ...j,
      payload: JSON.parse(j.payload),
      checkpoint: JSON.parse(j.checkpoint),
      result: j.result ? JSON.parse(j.result) : null,
    })),
  ),
);
api.post("/jobs/:id/cancel", (req, res) => {
  run(
    "UPDATE jobs SET cancel=1,status=CASE WHEN status='queued' THEN 'cancelled' ELSE status END WHERE id=? AND status IN ('queued','running')",
    req.params.id,
  );
  res.json({ ok: true });
});
api.post("/jobs/:id/retry", (req, res) => {
  run(
    "UPDATE jobs SET cancel=0,status='queued',attempts=0,error=NULL,available=0 WHERE id=? AND status IN ('failed','cancelled')",
    req.params.id,
  );
  res.json({ ok: true });
});
// Reuse the compressed report directly, including across the process boundary.
const decompress = promisify(gunzip);
async function sendReport(res: express.Response, body: Buffer) {
  res.type("application/json").vary("Accept-Encoding");
  if (res.req.acceptsEncodings("gzip")) {
    return res.set("Content-Encoding", "gzip").send(body);
  }
  return res.send(await decompress(body));
}
api.get("/practice-priorities", async (req, res) => sendReport(res, await report("priorities")));
api.get("/opening-names", (_req, res) => {
  res.json(all("SELECT opening FROM games WHERE opening <> '' GROUP BY opening ORDER BY count(*) DESC, opening")
    .map(row => row.opening));
});
api.get("/stats", async (req, res) => sendReport(res, await report("stats", req.query)));
api.get("/games", async (req, res) => sendReport(res, await report("games",req.query)));
api.get("/games/:id", async (req, res) => {
  const game = await report("detail", {id:req.params.id});
  if (!game) return res.status(404).json({ error: "Партия не найдена." });
  return sendReport(res, game);
});
api.post("/games/:id/analyze", (req, res) => {
  if (!one("SELECT id FROM games WHERE id=?", req.params.id))
    return res.status(404).json({ error: "Партия не найдена." });
  res.json({ id: queueAnalysis(req.params.id, setting("analysis", defaults)) });
});
api.post("/position", (req, res) => {
  const b = z
    .object({
      fen: z.string(),
      nodes: z.number().int().min(1000).max(5000000),
      gameId: z.string().optional(),
      ply: z.number().int().optional(),
    })
    .parse(req.body);
  new Chess(b.fen);
  let history = {};
  if (b.gameId && b.ply) {
    const moves = all(
      "SELECT * FROM moves WHERE game_id=? AND ply<=? ORDER BY ply",
      b.gameId,
      b.ply,
    );
    if (moves.at(-1)?.fen !== b.fen)
      throw new Error("Позиция не соответствует партии.");
    history = {
      start: moves[0].fen,
      moves: moves.slice(0, -1).map((m) => m.uci),
    };
  }
  res.json({ id: enqueue("position", { ...b, ...history }) });
});
api.get("/review", async (req, res) => sendReport(res, await report("review", req.query)));
api.post("/review/:id/:ply", (req, res) => {
  const r = one(
    "SELECT * FROM review WHERE game_id=? AND ply=?",
    req.params.id,
    Number(req.params.ply),
  );
  if (!r) return res.status(404).json({ error: "Позиция не найдена." });
  const b = z
    .object({ correct: z.boolean(), assisted: z.boolean() })
    .parse(req.body);
  const s = schedule(r, b.correct, b.assisted);
  run(
    "UPDATE review SET due=?,streak=?,interval=?,attempts=attempts+1 WHERE game_id=? AND ply=?",
    s.due,
    s.streak,
    s.interval,
    req.params.id,
    Number(req.params.ply),
  );
  res.json(s);
});
api.get("/repertoires", (req, res) =>
  res.json(
    all("SELECT * FROM repertoires").map((r) => ({
      ...r,
      lineCount: one(
        "SELECT count(*) AS n FROM lines WHERE repertoire_id=?",
        r.id,
      ).n,
      trained: one(
        "SELECT count(*) AS n FROM training WHERE repertoire_id=?",
        r.id,
      ).n,
      due: one(
        "SELECT count(*) AS n FROM training WHERE repertoire_id=? AND due<=?",
        r.id,
        Date.now(),
      ).n,
    })),
  ),
);
api.get("/repertoires/:id", (req, res) => {
  const r = one("SELECT * FROM repertoires WHERE id=?", req.params.id);
  if (!r) return res.status(404).json({ error: "Дебют не найден." });
  res.json({
    ...r,
    totalLines: one(
      "SELECT count(*) AS n FROM lines WHERE repertoire_id=?",
      r.id,
    ).n,
    lines: all(
      "SELECT l.*,t.attempts,t.unaided,t.last FROM lines l LEFT JOIN line_training t ON t.line_id=l.id WHERE repertoire_id=? ORDER BY l.rowid LIMIT 100 OFFSET ?",
      r.id,
      Math.max(0, Number(req.query.offset) || 0),
    ).map((l) => ({ ...l, moves: JSON.parse(l.moves) })),
    edges: all("SELECT * FROM repertoire_edges WHERE repertoire_id=?", r.id),
    training: all("SELECT * FROM training WHERE repertoire_id=?", r.id),
    recalled: all(`SELECT DISTINCT line_id,position,played FROM training_events
      WHERE repertoire_id=? AND line_id LIKE 'course-v2-%' AND correct=1 AND assisted=0`,r.id),
    positionNotes: all(
      "SELECT * FROM position_notes WHERE repertoire_id=?",
      r.id,
    ),
  });
});
api.get("/repertoires/:id/played-lines", (req,res) => {
  const rep=one("SELECT color FROM repertoires WHERE id=?",req.params.id);
  if(!rep) return res.status(404).json({error:"Дебют не найден."});
  const lines=all("SELECT id,moves FROM lines WHERE repertoire_id=? AND id LIKE 'course-v2-%'",req.params.id)
    .map(l=>({id:l.id,moves:JSON.parse(l.moves) as string[]}));
  const depth=Math.max(0,...lines.map(l=>l.moves.length));
  const games=all(`SELECT group_concat(m.uci,' ' ORDER BY m.ply) AS path
    FROM games g JOIN moves m ON m.game_id=g.id WHERE g.color=? AND m.ply<=? GROUP BY g.id`,rep.color,depth);
  res.json(lines.filter(l=>{
    const path=l.moves.join(" ");
    return games.some(g=>g.path===path || g.path.startsWith(path+" "));
  }).map(l=>l.id));
});
api.get("/repertoires/:id/decisions", async (req, res) => {
  const rep = one("SELECT id,color FROM repertoires WHERE id=?", req.params.id);
  if (!rep) return res.status(404).json({ error: "Дебют не найден." });
  return sendReport(res, await report("decisions", {id:rep.id,color:rep.color,practice:req.query.practice==="1",overview:req.query.overview==="1",format:3}));
});
api.post("/repertoires/:id/personal", async (req, res) => {
  const rep = one("SELECT * FROM repertoires WHERE id=?", req.params.id);
  if (!rep) return res.status(404).json({ error: "Дебют не найден." });
  const b = z.object({ path: z.array(z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)).max(100).optional(), depth: z.number().int().min(1).max(7).default(3) }).parse(req.body);
  const lines = all("SELECT moves FROM lines WHERE repertoire_id=?", rep.id).map((l) => ({ moves: JSON.parse(l.moves) }));
  const root = openingMapRoot(rep.id, lines), prefix = b.path || root;
  if (!openingRoots(rep.id).some(r=>insideOpening(r,prefix))) return res.status(400).json({ error: "Позиция находится вне выбранного дебюта." });
  return sendReport(res, await report("personal", {color:rep.color,prefix,depth:b.depth}));
});
api.get("/repertoires/:id/search", async (req, res) => {
  const rep = one("SELECT * FROM repertoires WHERE id=?", req.params.id);
  if (!rep) return res.status(404).json({ error: "Дебют не найден." });
  const query = z.string().trim().min(2).max(100).parse(req.query.q);
  return sendReport(res, await report("search",{id:rep.id,color:rep.color,query}));
});
api.put("/repertoires/:id", (req, res) => {
  run(
    "UPDATE repertoires SET notes=? WHERE id=?",
    z.string().max(20000).parse(req.body.notes),
    req.params.id,
  );
  res.json({ ok: true });
});
api.post("/repertoires/:id/lines", (req, res) => {
  const b = z
    .object({
      name: z.string().min(1).max(200),
      pgn: z.string().max(100000),
      notes: z.string().max(20000).default(""),
    })
    .parse(req.body);
  const ids = transaction(() =>
    repertoirePgn(b.pgn).map((line, i) =>
      addLine(
        req.params.id,
        b.name + (i ? " " + (i + 1) : ""),
        line.moves,
        [b.notes, line.notes].filter(Boolean).join("\n"),
      ),
    ),
  );
  res.json({ ids });
});
api.delete("/lines/:id", (req, res) => {
  const line = one("SELECT * FROM lines WHERE id=?", req.params.id);
  if (!line) return res.status(404).json({ error: "Вариант не найден." });
  transaction(() => {
    run("DELETE FROM lines WHERE id=?", line.id);
    rebuildEdges(line.repertoire_id);
  });
  res.json({ ok: true });
});
api.put("/lines/:id", (req, res) => {
  run(
    "UPDATE lines SET notes=? WHERE id=?",
    z.string().max(20000).parse(req.body.notes),
    req.params.id,
  );
  res.json({ ok: true });
});
api.put("/repertoires/:id/position", (req, res) => {
  const b = z
    .object({ fen: z.string(), notes: z.string().max(20000) })
    .parse(req.body);
  run(
    "INSERT OR REPLACE INTO position_notes VALUES(?,?,?)",
    req.params.id,
    positionKey(b.fen),
    b.notes,
  );
  res.json({ ok: true });
});
api.put("/repertoires/:id/preferred", (req, res) => {
  const b = z.object({ fen: z.string(), uci: z.string() }).parse(req.body);
  const key = positionKey(b.fen);
  if (
    !one(
      "SELECT * FROM repertoire_edges WHERE repertoire_id=? AND position=? AND uci=?",
      req.params.id,
      key,
      b.uci,
    )
  )
    throw new Error("Сначала добавьте ход в вариант.");
  transaction(() => {
    run(
      "UPDATE repertoire_edges SET preferred=0 WHERE repertoire_id=? AND position=?",
      req.params.id,
      key,
    );
    run(
      "UPDATE repertoire_edges SET preferred=1 WHERE repertoire_id=? AND position=? AND uci=?",
      req.params.id,
      key,
      b.uci,
    );
  });
  res.json({ ok: true });
});
api.get("/repertoires/:id/pgn", (req, res) => {
  res
    .type("application/x-chess-pgn")
    .attachment(req.params.id + ".pgn")
    .send(
      all("SELECT * FROM lines WHERE repertoire_id=?", req.params.id)
        .map((l) => {
          const c = new Chess();
          c.setHeader("Event", l.name);
          for (const m of JSON.parse(l.moves)) playUci(c, m);
          if (l.notes) c.setComment(l.notes);
          return c.pgn();
        })
        .join("\n\n"),
    );
});
api.get("/rush/positions", async (_req, res) => sendReport(res, await report("rush")));
api.post("/rush/attempt", async (req, res) => {
  const b = z.object({ id:z.string().uuid(), repertoireId:z.string().max(100), variant:z.string().max(100), fen:z.string().max(150), correct:z.boolean(), assisted:z.boolean() }).parse(req.body);
  new Chess(b.fen);
  if (!await report("validate", b)) return res.status(400).json({error:"Позиция не найдена в ваших партиях."});
  run("INSERT OR IGNORE INTO rush_attempts VALUES(?,?,?,?,?,?,?)",b.id,b.repertoireId,b.variant,b.fen,+b.correct,+b.assisted,Date.now());
  res.json({saved:true});
});
api.post("/hint-square", async(req,res)=>{
  const fen=z.string().max(150).parse(req.body.fen);
  let board:Chess;
  try { board=new Chess(fen); } catch { return res.status(400).json({error:"Некорректная позиция."}); }
  if(board.isGameOver()) return res.status(400).json({error:"Позиция завершена."});
  res.json({from:await hintSquare(board.fen())});
});
api.post("/assess", async(req,res)=>{
  const {fen,played}=z.object({fen:z.string().max(150),played:z.string().regex(/^[a-h][1-8][a-h][1-8][qrbn]?$/)}).parse(req.body);
  let board:Chess;
  try {
    board=new Chess(fen);
    if(uci(playUci(new Chess(board.fen()),played))!==played) throw Error();
  } catch {
    return res.status(400).json({error:"Проверьте позицию и ход."});
  }
  if (req.body.interactive === true) return res.json(await gradeEngineMove(board.fen(),played));
  res.json(await assessMove(board.fen(),played));
});
api.post("/coach", async (req, res) => {
  const fen = z.string().max(150).parse(req.body.fen);
  try { new Chess(fen); } catch { return res.status(400).json({ error: "Некорректная позиция." }); }
  res.json({ fen, best: await coachSearch(fen) });
});
api.get("/explorer", async (req, res) => {
  const fen = z.string().parse(req.query.fen);
  new Chess(fen);
  const rs = String(req.query.ratings || "1600,1800,2000")
    .split(",")
    .map(Number);
  const ss = String(req.query.speeds || "blitz,rapid,classical").split(",");
  if (
    !rs.length ||
    rs.some((r) => !ratings.includes(r)) ||
    ss.some((s) => !speeds.includes(s))
  )
    throw new Error("Неверный фильтр Lichess.");
  res.json(await explorer(fen, rs, ss));
});
api.post("/training", async (req, res) => {
  const b = z
    .object({
      id: z.string().uuid(),
      repertoireId: z.string(),
      fen: z.string(),
      played: z.string(),
      practice: z.enum(["engine","line","theory"]).optional(),
      assisted: z.boolean(),
      lineId: z.string().optional(),
    })
    .parse(req.body);
  const key = positionKey(b.fen);
  const c = new Chess(b.fen);
  const repertoire = one(
    "SELECT color FROM repertoires WHERE id=?",
    b.repertoireId,
  );
  if (!repertoire || c.turn() !== repertoire.color)
    throw new Error("Сейчас ход соперника.");
  const fen = c.fen();
  playUci(c, b.played);
  const inBook = !!one(
    "SELECT 1 FROM repertoire_edges WHERE repertoire_id=? AND position=? AND uci=?",
    b.repertoireId,
    key,
    b.played,
  );
  let expected: string | undefined;
  if (b.practice === "theory") {
    const line = one("SELECT moves FROM lines WHERE id=? AND repertoire_id=?", b.lineId || "", b.repertoireId);
    const board = new Chess();
    for (const move of line ? JSON.parse(line.moves) : []) {
      if (board.fen() === fen) { expected = move; break; }
      playUci(board, move);
    }
    if (!expected) throw new Error("Позиция не найдена в выбранной линии.");
  }
  const book = expected ? expected === b.played : isBookMove(fen,b.played,b.repertoireId);
  const assessment = b.practice
    ? book ? {grade:"book" as const} : await gradeEngineMove(fen,b.played)
    : undefined;
  const correct = expected ? book : assessment ? earnsPoint(assessment.grade) : inBook;
  const prior = one(
    "SELECT * FROM training WHERE repertoire_id=? AND position=?",
    b.repertoireId,
    key,
  );
  const s = schedule(prior, correct, b.assisted);
  transaction(() => {
    if (one("SELECT id FROM training_events WHERE id=?", b.id)) return;
    run(
      "INSERT INTO training_events VALUES(?,?,?,?,?,?,?,?)",
      b.id,
      b.repertoireId,
      key,
      b.lineId || null,
      b.played,
      Number(correct),
      Number(b.assisted),
      Date.now(),
    );
    run(
      "INSERT INTO training VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(repertoire_id,position) DO UPDATE SET attempts=attempts+1,mistakes=mistakes+excluded.mistakes,unaided=unaided+excluded.unaided,assisted=assisted+excluded.assisted,streak=excluded.streak,interval=excluded.interval,due=excluded.due,last=excluded.last",
      b.repertoireId,
      key,
      1,
      Number(!correct),
      Number(correct && !b.assisted),
      Number(b.assisted),
      s.streak,
      s.interval,
      s.due,
      Date.now(),
    );
  });
  res.json({ correct, assessment, ...s });
});
api.post("/training/line", (req, res) => {
  const b = z
    .object({ lineId: z.string(), unaided: z.boolean() })
    .parse(req.body);
  if (!one("SELECT id FROM lines WHERE id=?", b.lineId))
    throw new Error("Вариант не найден.");
  run(
    "INSERT INTO line_training VALUES(?,1,?,?) ON CONFLICT(line_id) DO UPDATE SET attempts=attempts+1,unaided=unaided+excluded.unaided,last=excluded.last",
    b.lineId,
    Number(b.unaided),
    Date.now(),
  );
  res.json({ ok: true });
});
api.get("/export", async (req, res) => {
  const tables = [
    "settings",
    "games",
    "moves",
    "analysis",
    "repertoires",
    "lines",
    "repertoire_edges",
    "position_notes",
    "training",
    "training_events",
    "rush_attempts",
    "line_training",
    "review",
  ];
  async function* exportRows() {
    const snapshot = new DatabaseSync(resolve(process.env.DATABASE_PATH || "data/chess.sqlite"), { readOnly: true });
    try {
      snapshot.exec("BEGIN");
      yield '{"version":1,"exported":' + JSON.stringify(new Date()) + ',"tables":{';
      for (const [index, table] of tables.entries()) {
        yield (index ? "," : "") + JSON.stringify(table) + ":[";
        let chunk = "", separator = "";
        for (const row of snapshot.prepare("SELECT * FROM " + table).iterate()) {
          chunk += separator + JSON.stringify(row);
          separator = ",";
          if (chunk.length >= 65536) {
            yield chunk;
            chunk = "";
            await new Promise<void>(resolve => setImmediate(resolve));
          }
        }
        yield chunk + "]";
      }
      yield "}}";
    } finally {
      snapshot.close();
    }
  }
  res.attachment("rodniy-chess-export.json").type("application/json");
  await pipeline(exportRows(), res);
});
registerLedger(app, api);
app.use("/chess/api", api);
for (const icon of ["favicon.ico", "apple-touch-icon.png"]) {
  app.get("/" + icon, (_req, res) => res.sendFile(resolve("dist/chess", icon)));
}
app.get(["/", "/index.html"], (_req, res) => res.sendFile(resolve("dist/chess/index.html")));
app.get("/chess", (req, res) => res.redirect(302, "/chess/"));
app.use("/chess", express.static(resolve("dist/chess")));
app.get("/health", (req, res) => res.json({ ok: true }));
app.use(
  (
    err: any,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) return next(err);
    console.error(err.message);
    res
      .status(
        err instanceof z.ZodError
          ? 400
          : err.message?.includes("Lichess")
            ? 503
            : 400,
      )
      .json({
        error:
          err instanceof z.ZodError
            ? "Проверьте введённые значения."
            : err.message?.match(/[а-яА-Я]/)
              ? err.message
              : "Не удалось выполнить запрос. Проверьте данные и повторите.",
      });
  },
);
if (process.argv[1]?.endsWith("index.ts")) {
  if (
    process.env.NODE_ENV === "production" &&
    (!process.env.OWNER_PASSWORD ||
      process.env.OWNER_PASSWORD.length < 16 ||
      !process.env.APP_ORIGIN?.startsWith("https://"))
  )
    throw new Error(
      "Production requires a strong OWNER_PASSWORD and HTTPS APP_ORIGIN.",
    );
  app.listen(
    Number(process.env.PORT) || 3000,
    process.env.HOST || "127.0.0.1",
    () =>
      console.log(
        "Chess server: http://127.0.0.1:" +
          (process.env.PORT || 3000) +
          "/chess/",
      ),
  );
}
