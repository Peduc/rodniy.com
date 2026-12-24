import { diverseReviewQueue } from "../shared/review-queue.ts";
import { tacticLabels } from "../shared/tactics.ts";
import { positionMotifs } from "./motifs.ts";
import { openingReferences } from "../shared/openings.ts";
import { all, one } from "./db.ts";
import { positionKey, playUci } from "../shared/chess.ts";
import { Chess } from "chess.js";
export function gameFilter(q: Record<string, any>) {
  const clauses = ["1=1"];
  const args: any[] = [];
  for (const [key, column] of Object.entries({
    color: "g.color",
    time: "g.time_class",
    opening: "g.opening",
  }))
    if (q[key]) {
      clauses.push(column + "=?");
      args.push(q[key]);
    }
  if (q.from) {
    clauses.push("g.date>=?");
    args.push(q.from);
  }
  if (q.to) {
    clauses.push("g.date<=?");
    args.push(q.to + "T23:59:59Z");
  }
  return { sql: clauses.join(" AND "), args };
}
export function statistics(q: Record<string, any>) {
  const f = gameFilter(q);
  let extra = "";
  const args = [...f.args];
  if (q.phase) {
    extra += " AND m.phase=?";
    args.push(q.phase);
  }
  const rows = all(
    `SELECT g.id,g.date,g.color,g.time_class,m.ply,m.fen,m.phase,
       CASE WHEN a.result IS NULL THEN NULL WHEN json_extract(a.result,'$.severity') IS NULL THEN '{}' ELSE a.result END AS result FROM games g JOIN moves m ON m.game_id=g.id LEFT JOIN analysis a ON a.game_id=m.game_id AND a.ply=m.ply WHERE ${f.sql} AND m.color=g.color${extra} ORDER BY g.date`,
    ...args,
  );
  const breakdown: Record<string, Record<string, any>> = { color: {}, phase: {}, tactics: {} };
  const add = (dimension: string, key: string, r: any, mistake: boolean) => {
    const b = breakdown[dimension][key] ||= { key, analyzed: 0, total: 0, count: 0, examples: [], motifs: {} };
    b.total++;
    if (r.result) b.analyzed++;
    if (mistake) {
      b.count++;
      b.examples.unshift({ gameId: r.id, ply: r.ply, date: r.date });
      b.examples = b.examples.slice(0, 3);
    }
    return b;
  };
  const months: Record<string, any> = {};
  const groups: Record<string, any> = {};
  for (const r of rows) {
    const month = r.date.slice(0, 7);
    const bucket = (months[month] ||= {
      month,
      moves: 0,
      analyzed: 0,
      mistakes: 0,
      severe: 0,
      gameIds: new Set<string>(),
    });
    bucket.moves++;
    bucket.gameIds.add(r.id);
    const parsed = r.result ? JSON.parse(r.result) : null;
    r.category = parsed?.severity ? parsed.category : null;
    const isMistake = !!parsed?.severity && (!q.category || parsed.category === q.category);
    const color = add("color", r.color, r, isMistake);
    const phase = add("phase", r.phase, r, isMistake);
    if (isMistake) {
      for (const motif of positionMotifs(r.fen, r.result)) {
        add("tactics", motif, r, true);
        for (const group of [color, phase]) {
          group.motifs[motif] = (group.motifs[motif] || 0) + 1;
        }
      }
    }
    if (!r.result) continue;
    bucket.analyzed++;
    const a = parsed;
    if (a.severity && (!q.category || a.category === q.category)) {
      bucket.mistakes++;
      if (a.severity === "blunder") bucket.severe++;
      const k = a.category;
      groups[k] ||= { category: k, count: 0, examples: [] };
      groups[k].count++;
      if (groups[k].examples.length < 8)
        groups[k].examples.push({ gameId: r.id, ply: r.ply });
    }
  }
  const series = Object.values(months).map((m) => ({
    ...m,
    games: m.gameIds.size,
    gameIds: [...m.gameIds],
    rate: m.analyzed ? (100 * m.mistakes) / m.analyzed : 0,
    coverage: m.moves ? m.analyzed / m.moves : 0,
  }));
  const days = Math.max(7, Math.min(365, Number(q.days) || 90));
  const end = q.to ? Date.parse(q.to + "T23:59:59Z") : Date.now();
  const recent = rows.filter(
    (r) =>
      Date.parse(r.date) > end - days * 86400000 && Date.parse(r.date) <= end,
  );
  const older = rows.filter(
    (r) =>
      Date.parse(r.date) > end - 2 * days * 86400000 &&
      Date.parse(r.date) <= end - days * 86400000,
  );
  const summarize = (rs: any[], cat: string) => {
    const analyzed = rs.filter((r) => r.result);
    const count = analyzed.filter((r) => {
      return r.category === cat;
    }).length;
    return {
      moves: rs.length,
      analyzed: analyzed.length,
      count,
      rate: analyzed.length ? (count / analyzed.length) * 100 : 0,
      coverage: rs.length ? analyzed.length / rs.length : 0,
    };
  };
  const weaknesses = Object.values(groups).map((g) => {
    const a = summarize(older, g.category),
      b = summarize(recent, g.category);
    const enough =
      !!q.time &&
      a.analyzed >= 200 &&
      b.analyzed >= 200 &&
      a.coverage >= 0.9 &&
      b.coverage >= 0.9;
    let trend = "insufficient";
    if (enough) {
      trend =
        b.count === 0
          ? "not-observed"
          : a.count === 0 && b.count >= 3
            ? "emerging"
            : b.rate < a.rate * 0.7
              ? "improving"
              : "persistent";
    }
    return { ...g, older: a, recent: b, trend };
  });
  return {
    games: new Set(rows.map((r) => r.id)).size,
    moves: rows.length,
    analyzed: rows.filter((r) => r.result).length,
    mistakes: series.reduce((s, m) => s + m.mistakes, 0),
    series,
    weaknesses,
    breakdown: Object.fromEntries(Object.entries(breakdown).map(([dimension, groups]) => [dimension,
      Object.values(groups).map((b: any) => ({ ...b, label: tacticLabels[b.key], rate: b.analyzed ? b.count * 100 / b.analyzed : 0 })).sort((a: any, b: any) => b.count - a.count)
    ])),
    days,
  };
}
export function repertoireLinks(gameId: string, linePositions = new Map<string, Map<string,number>>()) {
  const game = one("SELECT * FROM games WHERE id=?", gameId);
  const moves = all("SELECT * FROM moves WHERE game_id=? ORDER BY ply", gameId);
  const keys = moves.map(m => m.fen.split(" ",4).join(" "));
  return all("SELECT * FROM repertoires WHERE color=?", game.color).flatMap(
    (r) => {
      if (!openingReferences.some(o => o.id === r.id && keys.includes(o.position))) return [];
      const paths = all("SELECT * FROM lines WHERE repertoire_id=?", r.id);
      let best: any;
      let matched = 0;
      let firstMatch = 0;
      let deviation: number | null = null;
      let mistakes = 0;
      for (const l of paths) {
        let positions = linePositions.get(l.id);
        if (!positions) {
          const c = new Chess();
          const index = new Map<string,number>();
          JSON.parse(l.moves).forEach((u: string, i: number) => {
            playUci(c, u);
            if (i >= 2) index.set(positionKey(c.fen()), i + 1);
          });
          positions = index;
          linePositions.set(l.id, positions);
        }
        let score = 0;
        let first = 0;
        for (const m of moves) {
          if (positions.has(keys[m.ply-1])) {
            score++;
            if (!first) first = m.ply;
          }
        }
        if (score > matched) {
          matched = score;
          best = l;
          firstMatch = first;
        }
      }
      if (!best) return [];
      for (const m of moves.filter(
        (m) => m.color === game.color && m.ply >= firstMatch,
      )) {
        const choices = all(
          "SELECT uci FROM repertoire_edges WHERE repertoire_id=? AND position=?",
          r.id,
          keys[m.ply-1],
        );
        if (
          choices.length &&
          !choices.some((x) => x.uci === m.uci) &&
          !deviation
        )
          deviation = m.ply;
        const a = one(
          "SELECT result FROM analysis WHERE game_id=? AND ply=?",
          gameId,
          m.ply,
        );
        if (choices.length && a && JSON.parse(a.result).severity) mistakes++;
      }
      return [
        {
          id: r.id,
          name: r.name,
          lineId: best.id,
          followed: matched,
          deviation,
          mistakes,
        },
      ];
    },
  );
}
export function practicePriorities() {
  const index = new Map<string, Map<string,number>>();
  const totals: Record<string, any> = {};
  for (const g of all(
    "SELECT game_id, count(*) AS n FROM review GROUP BY game_id ORDER BY n DESC LIMIT 200",
  )) {
    for (const l of repertoireLinks(g.game_id, index)) {
      if (!l.mistakes) continue;
      const k = l.lineId;
      totals[k] ||= { ...l, games: 0, mistakes: 0 };
      totals[k].games++;
      totals[k].mistakes += l.mistakes;
    }
  }
  return Object.values(totals).sort((a, b) => b.mistakes - a.mistakes);
}

export function reviewPositions(query: Record<string, any>) {
  const f = gameFilter(query);
  let extra = "";
  const args = [...f.args];
  if (query.phase) {
    extra += " AND m.phase=?";
    args.push(query.phase);
  }
  if (query.category) {
    extra += " AND json_extract(a.result,'$.category')=?";
    args.push(query.category);
  }
  const candidates = all(
      `SELECT g.id AS gameId,g.date,g.opponent,g.rating,g.opponent_rating,g.color,g.opening,g.url,m.*,(SELECT previous.uci FROM moves previous WHERE previous.game_id=m.game_id AND previous.ply=m.ply-1 AND previous.color<>m.color) AS lastMove,a.result,r.due,r.attempts FROM review r JOIN games g ON g.id=r.game_id JOIN moves m ON m.game_id=r.game_id AND m.ply=r.ply JOIN analysis a ON a.game_id=r.game_id AND a.ply=r.ply WHERE ${f.sql}${extra} ORDER BY g.date DESC,g.id,m.ply`,
      ...args,
    );
  const matching = query.tactic
    ? candidates.filter((m) => positionMotifs(m.fen, m.result).includes(String(query.tactic)))
    : candidates;
  return diverseReviewQueue(matching).map((m) => ({ ...m, analysis: JSON.parse(m.result) }));
}
