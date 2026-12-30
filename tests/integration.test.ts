import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { Chess } from "chess.js";
process.env.DATABASE_PATH =
  "/tmp/rodniy-validation/integration-" + randomUUID() + ".sqlite";
process.env.OWNER_PASSWORD = "integration-test-only-password";
const { app } = await import("../server/index.ts");
const { one, all, run, db, claimJob } = await import("../server/db.ts");
const { processJob } = await import("../server/worker.ts");
const { Engine } = await import("../server/engine.ts");
const { positionKey, playUci } = await import("../shared/chess.ts");
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const base =
  "http://127.0.0.1:" + (server.address() as any).port + "/chess/api";
let cookie = "";
async function request(path: string, body?: any, method?: string) {
  const r = await fetch(base + path, {
    method: method || (body ? "POST" : "GET"),
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.headers.get("set-cookie"))
    cookie = r.headers.get("set-cookie")!.split(";")[0];
  return { status: r.status, data: await r.json() };
}
test("root and legacy chess URL serve the same trainer", async () => {
  const origin = base.replace("/chess/api", "");
  const root = await fetch(origin + "/", { redirect: "manual" });
  assert.equal(root.status, 200);
  const bare = await fetch(origin + "/chess", { redirect: "manual" });
  assert.equal(bare.status, 302);
  const page = await fetch(origin + "/chess/");
  assert.equal(page.status, 200);
  const html = await page.text();
  assert.equal(await root.text(), html);
  assert.match(html, /Rodniy \/ Chess/);
  const tracker = await fetch(origin + "/tricount/");
  assert.equal(tracker.status, 200);
  const finance = await tracker.text();
  assert.ok(finance.includes('href="/">') || finance.includes('href="/" '));
  assert.ok(finance.includes('href="/tricount/sverka-32.png"'));
  const icon = await fetch(origin + "/tricount/sverka-32.png");
  assert.match(icon.headers.get("content-type") || "", /image\/png/);
  assert.equal(Buffer.from(await icon.arrayBuffer()).readUInt32BE(16), 32);
  assert.doesNotMatch(finance, /rodniy-switch/);
  const mark = await (await fetch(origin + "/tricount/sverka.svg")).text();
  assert.match(mark, /#FF806F/);
  assert.match(mark, /#64CDFF/);
  assert.match(finance, /tricount\/start\.js/);
  assert.equal((await fetch(base + "/ledger/ui")).status, 401);
});
test("private API, authenticated PGN import, real Stockfish worker, review, export and deduplication", async () => {
  assert.equal((await request("/games")).status, 401);
  assert.equal((await request("/opening-names")).status, 401);
  assert.equal((await request("/sync-status")).status, 401);
  assert.equal((await request("/login", { password: "wrong" })).status, 401);
  assert.equal(
    (await request("/login", { password: process.env.OWNER_PASSWORD })).status,
    200,
  );
  const pgn =
    '[Event "Integration"]\n[White "owner"]\n[Black "opponent"]\n[Date "2026.01.01"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
  const imported = await request("/import/pgn", { owner: "owner", pgn });
  assert.equal(imported.status, 200);
  const id = imported.data.results[0].id;
  assert.ok(id);
  const job = claimJob();
  assert.equal(job.kind, "analysis");
  const result = await processJob(job);
  assert.equal(result.positions, 2);
  assert.match(result.engine, /Stockfish/);
  const game = (await request("/games/" + id)).data;
  assert.equal(game.analysis_status, "complete");
  const sync = (await request("/sync-status")).data;
  assert.equal(sync.games.total, 1);
  assert.equal(sync.games.done, 1);
  assert.ok(game.moves[2].analysis);
  assert.equal(game.moves[2].analysis.category, "allowed-mate");
  assert.equal(game.moves[2].analysis.played.score.type, "mate");
  assert.ok(game.moves[2].analysis.played.score.value < 0);
  assert.equal(game.moves[2].analysis.cpLoss, null);
  const check = await request("/assess",{fen:game.moves[2].fen,played:game.moves[2].uci});
  const hint = await request("/hint-square",{fen:game.moves[2].fen});
  assert.equal(hint.data.from,game.moves[2].analysis.best.bestmove.slice(0,2));
  assert.equal(check.data.source,"saved");
  assert.equal(check.data.severity,"blunder");
  assert.equal(check.data.best,game.moves[2].analysis.recommendation);
  assert.equal((await request("/assess",{fen:game.moves[2].fen,played:"a1a8"})).status,400);
  const attempt = {
    repertoireId:"ponziani", assisted:false, id: randomUUID(), practice: "engine",
    fen: game.moves[2].fen, played: game.moves[2].uci,
  };
  const miss = await request("/training", attempt);
  assert.equal(miss.data.correct, false);
  assert.equal(miss.data.assessment.grade,"error");
  await request("/training", attempt);
  const correction = await request("/training", {
    ...attempt, played: miss.data.assessment.bestUci, assisted: true,
  });
  assert.equal(correction.status, 200);
  assert.equal(correction.data.assessment.grade,"best");
  const stats = one("SELECT * FROM training WHERE repertoire_id=? AND position=?",
    attempt.repertoireId, positionKey(attempt.fen));
  assert.deepEqual([stats.attempts, stats.mistakes, stats.unaided], [1, 1, 0]);
  const review = (await request("/review")).data;
  assert.ok(review.some((x: any) => x.gameId === id && x.ply === 3));
  assert.equal(review.find((x: any) => x.gameId === id && x.ply === 3).lastMove, "e7e5");
  assert.equal(
    (await request("/import/pgn", { owner: "owner", pgn })).data.results[0]
      .duplicate,
    true,
  );
  const exp = await request("/export");
  assert.equal(exp.data.tables.games.length, 1);
  assert.equal(exp.data.tables.analysis.length, 2);
  assert.equal(exp.data.tables.sessions, undefined);
  assert.equal(
    (await request("/review/" + id + "/3", { correct: true, assisted: false }))
      .data.interval,
    1,
  );
});
test("review prioritizes recent games and keeps failed puzzles available", async () => {
  const pgn = '[Event "Recent review"]\n[White "owner"]\n[Black "recent-opponent"]\n[Date "2026.10.30"]\n[Result "0-1"]\n\n1. f3 e5 2. g4 Qh4# 0-1';
  const imported = await request("/import/pgn", { owner: "owner", pgn });
  const id = imported.data.results[0].id;
  await processJob(claimJob());
  const before = (await request("/review")).data;
  assert.equal(before[0].gameId, id);
  assert.equal(new Set(before.slice(0, 2).map((x: any) => x.gameId)).size, 2);
  const puzzle = before.find((x: any) => x.gameId === id && x.ply === 3);
  assert.ok(puzzle);
  await request(`/review/${id}/3`, { correct: false, assisted: false });
  const after = (await request("/review")).data;
  assert.equal(after.length, before.length);
  const retry = after.find((x: any) => x.gameId === id && x.ply === 3);
  assert.equal(retry.fen, puzzle.fen);
  assert.equal(retry.attempts, puzzle.attempts + 1);
});
test("problem breakdown uses analyzed owner moves and preserves examples", async () => {
  const stats = (await request("/stats")).data;
  const openings = (await request("/opening-names")).data;
  assert.ok(openings.includes(one("SELECT opening FROM games LIMIT 1").opening));
  const filtered = (await request("/stats?category=allowed-mate")).data;
  for (const dimension of ["color", "phase"]) {
    assert.equal(filtered.breakdown[dimension].reduce((n:number, b:any)=>n+(b.motifs["allowed-mate"] || 0),0),filtered.mistakes);
    for (const topic of stats.breakdown.tactics) {
      assert.equal(stats.breakdown[dimension].reduce((n:number,b:any)=>n+(b.motifs[topic.key] || 0),0),topic.count);
    }
    assert.equal(stats.breakdown[dimension].reduce((n: number, b: any) => n + b.analyzed, 0), stats.analyzed);
    assert.equal(stats.breakdown[dimension].reduce((n: number, b: any) => n + b.count, 0), stats.mistakes);
    for (const b of stats.breakdown[dimension]) assert.equal(b.rate, b.analyzed ? b.count * 100 / b.analyzed : 0);
  }
  assert.ok(stats.breakdown.tactics.some((b: any) => b.key === "allowed-mate" && b.examples.length));
});
test("opening editor, alternatives, transpositions, durable training and PGN export", async () => {
  const rep = (await request("/repertoires/ponziani")).data;
  assert.ok(rep.lines.length >= 2);
  const c = new Chess();
  const train = {
    id: randomUUID(),
    repertoireId: "ponziani",
    fen: c.fen(),
    played: "e2e4",
    assisted: false,
    lineId: rep.lines[0].id,
  };
  assert.equal((await request("/training", train)).data.correct, true);
  await request("/training", train);
  assert.equal(
    one(
      "SELECT attempts FROM training WHERE repertoire_id=? AND position=?",
      "ponziani",
      positionKey(c.fen()),
    ).attempts,
    1,
  );
  const theory = { ...train, practice:"theory", lineId:"course-v2-0", id:randomUUID() };
  assert.equal((await request("/training", {...theory, played:"f2f3"})).data.correct, false);
  assert.equal((await request("/training", theory)).data.assessment.grade, "book");
  assert.equal(one("SELECT correct FROM training_events WHERE id=?", theory.id).correct, 0);
  const wrong = await request("/training", {
    ...train,
    id: randomUUID(),
    played: "d2d4",
  });
  assert.equal(wrong.data.correct, false);
  await request("/repertoires/ponziani/lines", {
    name: "Test alternative",
    pgn: "1. d4 d5 2. Nf3 Nf6 *",
  });
  assert.equal(
    (await request("/training", { ...train, id: randomUUID(), played: "d2d4" }))
      .data.correct,
    true,
  );
  await request("/repertoires/ponziani/lines", {
    name: "Transpose A",
    pgn: "1. Nf3 Nf6 2. g3 g6 3. Bg2 *",
  });
  await request("/repertoires/ponziani/lines", {
    name: "Transpose B",
    pgn: "1. g3 g6 2. Nf3 Nf6 3. Bg2 *",
  });
  const a = new Chess(),
    b = new Chess();
  ["Nf3", "Nf6", "g3", "g6"].forEach((m) => a.move(m));
  ["g3", "g6", "Nf3", "Nf6"].forEach((m) => b.move(m));
  await request("/training", {
    ...train,
    id: randomUUID(),
    fen: a.fen(),
    played: "f1g2",
  });
  await request("/training", {
    ...train,
    id: randomUUID(),
    fen: b.fen(),
    played: "f1g2",
    assisted: true,
  });
  const record = one(
    "SELECT * FROM training WHERE repertoire_id=? AND position=?",
    "ponziani",
    positionKey(a.fen()),
  );
  assert.equal(record.attempts, 2);
  assert.equal(record.unaided, 1);
  assert.equal(record.assisted, 1);
  assert.equal(record.streak, 0);
  const pgn = await fetch(base + "/repertoires/ponziani/pgn", {
    headers: { Cookie: cookie },
  });
  assert.equal(pgn.status, 200);
  assert.match(await pgn.text(), /Test alternative/);
});
test("video and Scotch Gambit theory challenges store recall on the correct line", async () => {
  const { curriculum } = await import("../shared/curriculum.ts");
  for (const [i, lesson] of curriculum.entries()) {
    if (!lesson.video && lesson.id !== "scotch-gambit") continue;
    const lineId = "course-v2-" + i;
    const moves = lesson.san.split(" ");
    const board = new Chess();
    for (const san of moves.slice(0, lesson.challenge.ply)) board.move(san);
    const fen = board.fen();
    const played = board.move(moves[lesson.challenge.ply]).lan;
    const result = await request("/training", {
      id: randomUUID(), repertoireId:lesson.id, practice:"theory", assisted:false, lineId, fen, played,
    });
    assert.equal(result.status, 200, lesson.name);
    assert.equal(result.data.assessment.grade, "book", lesson.name);
    const {data} = await request("/repertoires/" + lesson.id);
    assert.ok(data.recalled.some((r:any)=>r.line_id===lineId && r.position===positionKey(fen) && r.played===played));
  }
});

test("engine legal principal variation, terminal positions, black perspective and repeatable cache", async () => {
  const engine = new Engine();
  try {
    await engine.init();
    const c = new Chess();
    ["f3", "e5", "g4"].forEach((m) => c.move(m));
    const before = c.fen();
    const result = await engine.search(before, 20000);
    assert.equal(result.score.type, "mate");
    assert.ok(result.score.value > 0);
    assert.equal(result.bestmove, "d8h4");
    for (const m of result.pv) playUci(c, m);
    assert.ok(c.isCheckmate());
    const cached = await engine.search(before, 20000);
    assert.deepEqual(cached, result);
    const terminal = await engine.search(c.fen(), 20000);
    assert.equal(terminal.score.type, "mate");
    assert.equal(terminal.bestmove, "(none)");
  } finally {
    engine.close();
  }
});
after(async () => {
  server.close();
  db.close();
});

test("position coach returns a legal engine recommendation without changing games", async () => {
  await request("/login", { password: process.env.OWNER_PASSWORD });
  const before = one("SELECT count(*) AS n FROM games").n;
  const probe = new Chess();
  probe.move("b4");
  const fen = probe.fen();
  const search = Engine.prototype.search;
  let interrupted = false;
  Engine.prototype.search = function (...args) {
    if (!interrupted) {
      interrupted = true;
      this.child.kill();
    }
    return search.apply(this, args);
  };
  const response = await request("/coach", { fen }).finally(() => {
    Engine.prototype.search = search;
  });
  assert.ok(interrupted);
  assert.equal(response.status, 200);
  assert.equal(response.data.fen, fen);
  assert.ok(playUci(new Chess(fen), response.data.best.bestmove));
  assert.ok(response.data.best.depth > 0);
  assert.equal(one("SELECT count(*) AS n FROM games").n, before);
  assert.equal((await request("/coach", { fen: "invalid" })).status, 400);
});

test("problem topics link to matching review positions and respect color and phase", async () => {
  const { tacticalMotifs } = await import("../shared/tactics.ts");
  const stats = (await request("/stats?color=w&phase=opening")).data;
  assert.ok(stats.breakdown.tactics.length);
  for (const topic of stats.breakdown.tactics) {
    const rows = (await request(`/review?color=w&phase=opening&tactic=${topic.key}`)).data;
    assert.ok(rows.length > 0);
    assert.equal(rows.length, topic.count);
    assert.ok(rows.every((row: any) => row.color === "w" && row.phase === "opening" && tacticalMotifs(row.fen, row.analysis).includes(topic.key)));
  }
  assert.deepEqual((await request("/review?color=b&tactic=allowed-mate")).data, []);
  const black = (await request("/stats?color=b")).data;
  assert.equal(black.mistakes, 0);
});

test("opening search discovers missing personal lines without mixing other openings", async () => {
  await request("/import/pgn", { owner: "owner", pgn: '[Event "Search Ponziani"]\n[White "owner"]\n[Black "search-opponent"]\n[Result "1-0"]\n\n1. e4 e5 2. Nf3 Nc6 3. c3 Nf6 4. d4 exd4 5. e5 1-0' });
  const result = await request("/repertoires/ponziani/search?q=exd4");
  assert.equal(result.status, 200);
  assert.ok(result.data.personal.length);
  const hit = result.data.personal.find((r: any) => r.sans.join(" ") === "e4 e5 Nf3 Nc6 c3 Nf6 d4 exd4");
  assert.ok(hit);
  assert.equal(hit.ply, 8);
  assert.equal(hit.path.at(-1), "e5d4");
  const unrelated = await request("/repertoires/london/search?q=exd4");
  assert.equal(unrelated.data.personal.length, 0);
});

test("personal opening practice provides frequencies only inside the selected opening", async () => {
 const root = ["e2e4", "e7e5", "g1f3", "b8c6", "c2c3"];
 const result = await request("/repertoires/ponziani/personal", { depth: 3 });
 assert.equal(result.status, 200);
 const hit = result.data.branches.find((b: any) => b.sans.join(" ") === "e4 e5 Nf3 Nc6 c3 Nf6 d4 exd4");
 assert.ok(hit);
 const replies = await request("/repertoires/ponziani/personal", { path: [...root, "g8f6", "d2d4"], depth: 1 });
 assert.ok(replies.data.branches.some((b: any) => b.uci === "e5d4"));
 assert.equal((await request("/repertoires/ponziani/personal", { path: ["d2d4"], depth: 1 })).status, 400);
});

test("rush serves only the repertoire's legal player positions", async () => {
  await request("/login", { password: process.env.OWNER_PASSWORD });
  const result = await request("/rush/positions");
  assert.equal(result.status, 200);
  assert.ok(result.data.length >= 8);
  for (const group of result.data) {
    assert.ok(group.variants.length > 0);
    for (const p of group.variants.flatMap((v:any)=>v.positions)) {
      const c = new Chess(p.fen);
      assert.equal(c.turn(), group.color);
      assert.equal(c.isGameOver(), false);
      assert.ok(p.ply <= 30);
    }
  }
});


test("rush counts real positions and persists idempotent learning results", async () => {
  const result=await request("/rush/positions");
  const group=result.data.find((g:any)=>g.name === "Дебют Понциани" && g.color === "w");
  const variant=group.variants.find((v:any)=>!v.prepared);
  assert.ok(variant);
  const p=variant.positions[0];assert.ok(p.count>=1);assert.ok(p.weight>0);
  const body={id:randomUUID(),repertoireId:group.id,variant:variant.id,fen:p.fen,correct:false,assisted:false};
  assert.equal((await request("/rush/attempt",body)).status,200);
  await request("/rush/attempt",body);
  assert.equal(one("SELECT count(*) n FROM rush_attempts WHERE id=?",body.id).n,1);
  const updated=(await request("/rush/positions")).data.find((g:any)=>g.id===group.id).variants.find((v:any)=>v.id===variant.id);
  assert.equal(updated.progress.state,"repeat");
  assert.ok(updated.positions.find((x:any)=>x.fen===p.fen).weight>p.weight);
  assert.equal((await request("/rush/attempt",{...body,id:randomUUID(),variant:"missing"})).status,400);
});

test("favicon and iPhone icon work at root without a session", async () => {
  for (const [file,type] of [["favicon.ico","image/"],["apple-touch-icon.png","image/png"],["chess/favicon-32.png","image/png"],["chess/favicon.svg","image/svg+xml"]]) {
    const r = await fetch(new URL("/" + file,base));
    assert.equal(r.status,200);
    assert.ok(r.headers.get("content-type")?.startsWith(type));
    assert.ok((await r.arrayBuffer()).byteLength > 100);
  }
});

test("parallel rush requests share one computation without blocking health checks", async () => {
  const { report } = await import("../server/reports.ts");
  const pending = report("rush");
  assert.equal(report("rush"), pending);
  const [catalog, health] = await Promise.all([pending, fetch(new URL("/health",base))]);
  assert.ok(catalog.length);
  assert.equal(health.status, 200);
});

test("tactical cache is reusable and separates engine results", async () => {
  const { positionMotifs } = await import("../server/motifs.ts");
  const fen = new Chess().fen();
  const count = () => one("SELECT count(*) n FROM motif_cache").n;
  const baseline = count();
  const result = JSON.stringify({category:"missed-mate",test:randomUUID()});
  assert.ok(positionMotifs(fen,result).includes("missed-mate"));
  positionMotifs(fen,result);
  assert.equal(count(),baseline+1);
  assert.ok(positionMotifs(fen,result.replace("missed","allowed")).includes("allowed-mate"));
  assert.equal(count(),baseline+2);
});

test("theory rejects green, accepts only the scripted retry and preserves the first result", async () => {
  await request("/login", { password: process.env.OWNER_PASSWORD });
  const fen = new Chess().fen();
  const played = (await request("/coach", {fen})).data.best.bestmove;
  const [repertoireId,lineId,blue] = played==="e2e4" ?
    ["london","course-v2-4","d2d4"] : ["ponziani","course-v2-0","e2e4"];
  const attempt = {fen,played,repertoireId,lineId,id:randomUUID(),practice:"theory",assisted:false};
  const green = await request("/training",attempt);
  assert.equal(green.data.assessment.grade,"best");
  assert.equal(green.data.correct,false);
  const retry = await request("/training",{...attempt,played:blue,assisted:true});
  assert.equal(retry.data.correct,true);
  assert.equal(retry.data.assessment.grade,"book");
  assert.equal(one("SELECT correct FROM training_events WHERE id=?",attempt.id).correct,0);
  assert.equal((await request("/repertoires/ponziani/played-lines")).status,200);
});

test("practice marker needs a full game prefix for the learner's color", async () => {
  const line="course-v2-0";
  const moves=JSON.parse(one("SELECT moves FROM lines WHERE id=?",line).moves);
  const id=randomUUID();
  const played=async()=> (await request("/repertoires/ponziani/played-lines")).data.includes(line);
  run("INSERT INTO games(id,source,pgn,date,owner,color,opponent,plies,player_moves) VALUES(?,?,?,?,?,?,?,?,?)",id,"test","","","owner","w","other",moves.length,0);
  const board=new Chess();
  for (const [i,move] of moves.entries()) {
    if(i===moves.length-1) assert.equal(await played(),false);
    const fen=board.fen();
    const m=playUci(board,move);
    run("INSERT INTO moves VALUES(?,?,?,?,?,?,?)",id,i+1,fen,move,m.san,m.color,"opening");
  }
  assert.equal(await played(),true);
  run("UPDATE games SET color='b' WHERE id=?",id);
  assert.equal(await played(),false);
});

test("the coach delay persists independently of analysis settings",async()=>{
  await request("/login",{password:process.env.OWNER_PASSWORD});
  const original=(await request("/settings")).data;
  assert.equal(original.coachDelay,60);
  assert.equal((await request("/settings/coach-delay",{seconds:7},"PUT")).status,200);
  assert.ok((await request("/settings/coach-delay",{seconds:-1},"PUT")).status>=400);
  const saved=(await request("/settings")).data;
  assert.equal(saved.coachDelay,7);
  assert.deepEqual(saved.analysis,original.analysis);
});
