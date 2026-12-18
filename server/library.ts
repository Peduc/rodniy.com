import { Chess } from "chess.js";
import { all, one } from "./db.ts";
import { gameFilter, repertoireLinks } from "./analytics.ts";
import { personalBranches } from "../shared/personal-branches.ts";
import { matchingPlies } from "../shared/variation-search.ts";
import { branchOverview, openingDecisions } from "../shared/decisions.ts";
import {
  openingRoots,
  openingMapRoot,
  insideOpening,
} from "../shared/opening-map.ts";
import { playUci } from "../shared/chess.ts";

export function gameList(query: any) {
  const f = gameFilter(query);
  if (query.phase) {
    f.sql +=
      " AND EXISTS (SELECT 1 FROM moves m WHERE m.game_id=g.id AND m.color=g.color AND m.phase=?)";
    f.args.push(query.phase);
  }
  if (query.category) {
    f.sql +=
      " AND EXISTS (SELECT 1 FROM analysis a WHERE a.game_id=g.id AND json_extract(a.result,'$.category')=?)";
    f.args.push(query.category);
  }

  return {
    items: all(
      `SELECT g.*, (SELECT count(*) FROM analysis a WHERE a.game_id=g.id) AS analyzed FROM games g WHERE ${f.sql} ORDER BY g.date DESC LIMIT 100 OFFSET ?`,
      ...f.args,
      Math.max(0, Number(query.offset) || 0),
    ),
    total: one(`SELECT count(*) AS n FROM games g WHERE ${f.sql}`, ...f.args).n,
  };
}
export function gameDetail(id: string) {
  const g = one("SELECT * FROM games WHERE id=?", id);
  if (!g) return null;
  return {
    ...g,
    moves: all(
      "SELECT m.*,a.result FROM moves m LEFT JOIN analysis a ON a.game_id=m.game_id AND a.ply=m.ply WHERE m.game_id=? ORDER BY m.ply",
      g.id,
    ).map((m) => ({ ...m, analysis: m.result ? JSON.parse(m.result) : null })),
    links: repertoireLinks(g.id),
  };
}
export function personal({
  color,
  prefix,
  depth,
}: {
  color: string;
  prefix: string[];
  depth: number;
}) {
  const games = new Map<string, any>();
  for (const r of all(
    "SELECT g.id,m.uci,m.san FROM games g JOIN moves m ON m.game_id=g.id WHERE g.color=? AND m.ply<=? ORDER BY g.id,m.ply",
    color,
    prefix.length + depth,
  )) {
    if (!games.has(r.id)) games.set(r.id, { id: r.id, moves: [], sans: [] });
    games.get(r.id).moves.push(r.uci);
    games.get(r.id).sans.push(r.san);
  }
  return personalBranches([...games.values()], prefix, depth);
}
export function search({
  id,
  color,
  query,
}: {
  id: string;
  color: string;
  query: string;
}) {
  const lines = all("SELECT * FROM lines WHERE repertoire_id=?", id).map(
    (l) => ({ ...l, moves: JSON.parse(l.moves) }),
  );
  const root = openingMapRoot(id, lines);
  const prepared: any[] = [];
  for (const line of lines) {
    const c = new Chess();
    const sans = line.moves.map((m: string) => playUci(c, m).san);
    const matches = matchingPlies(sans, query);
    if (
      !matches.length &&
      line.name.toLowerCase().includes(query.toLowerCase())
    )
      matches.push(Math.min(root.length, line.moves.length));
    for (const ply of matches)
      prepared.push({
        lineId: line.id,
        name: line.name,
        path: line.moves.slice(0, ply),
        sans: sans.slice(0, ply),
        ply,
      });
  }
  const games = new Map<string, any[]>();
  for (const row of all(
    "SELECT g.id,g.date,m.uci,m.san,m.ply FROM games g JOIN moves m ON m.game_id=g.id WHERE g.color=? AND m.ply<=40 ORDER BY g.date DESC,g.id,m.ply",
    color,
  )) {
    if (!games.has(row.id)) games.set(row.id, []);
    games.get(row.id)!.push(row);
  }
  const found = new Map<string, any>();
  for (const rows of games.values()) {
    const moves = rows.map((r) => r.uci);
    if (!insideOpening(root, moves)) continue;
    const sans = rows.map((r) => r.san);
    for (const ply of matchingPlies(sans, query).filter(
      (p) => p >= root.length,
    )) {
      const path = moves.slice(0, ply),
        key = path.join(" ");
      if (!found.has(key))
        found.set(key, {
          path,
          sans: sans.slice(0, ply),
          ply,
          games: 0,
          date: rows[0].date,
          gameId: rows[0].id,
          lineId: lines.find((l) => path.every((m, i) => l.moves[i] === m))?.id,
        });
      found.get(key).games++;
    }
  }
  const personal = [...found.values()].sort((a, b) => b.games - a.games);
  return {
    prepared: prepared.slice(0, 30),
    personal: personal.slice(0, 30),
    preparedTotal: prepared.length,
    personalTotal: personal.length,
    games: personal.reduce((n, row) => n + row.games, 0),
  };
}

export function decisions({
  id,
  color,
  practice,
  overview,
}: {
  id: string;
  color: string;
  practice?: boolean;
  overview?: boolean;
}) {
  const roots = openingRoots(id);
  if (!roots.length) return [];
  const rows = all(
    `SELECT m.game_id,m.color,m.uci,m.san,g.result,
      json_extract(a.result,'$.best.bestmove') AS best,
      json_extract(a.result,'$.recommendation') AS suggestion,
      json_extract(a.result,'$.severity') AS severity
    FROM moves m JOIN games g ON g.id=m.game_id
    LEFT JOIN analysis a ON a.game_id=m.game_id AND a.ply=m.ply AND m.color=g.color
    WHERE g.color=? AND m.ply<=? ORDER BY m.game_id,m.ply`,
    color,
    Math.max(...roots.map((root) => root.length)) + 8,
  );
  return overview ? branchOverview(rows, roots, color) : openingDecisions(rows, roots, color, practice);
}
