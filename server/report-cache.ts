import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { db, one, run, setting } from "./db.ts";

const games = ["games", "moves"];
const analyzed = [...games, "analysis"];
const opening = [...games, "lines", "repertoires"];
const dependencies = {
  stats: analyzed,
  games: analyzed,
  detail: [...opening, "analysis", "repertoire_edges"],
  review: [...analyzed, "review"],
  priorities: [...opening, "analysis", "review", "repertoire_edges"],
  personal: opening,
  decisions: [...opening, "analysis"],
  search: opening,
  rush: [...opening, "analysis", "rush_attempts"],
  validate: [...opening, "analysis"],
};
export type ReportKind = keyof typeof dependencies;

// Triggers commit together with edits, including writes by the Stockfish worker.
db.exec(`
  CREATE TABLE IF NOT EXISTS report_versions (name TEXT PRIMARY KEY, version INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS report_cache (
    key TEXT PRIMARY KEY, revision TEXT NOT NULL, expires INTEGER NOT NULL,
    body BLOB NOT NULL, created INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS review_due ON review(due);
`);
for (const table of new Set(Object.values(dependencies).flat())) {
  for (const event of ["INSERT", "UPDATE", "DELETE"]) {
    db.exec(`CREATE TRIGGER IF NOT EXISTS report_${table}_${event}
      AFTER ${event} ON ${table} BEGIN
        INSERT INTO report_versions(name,version) VALUES('${table}',1)
        ON CONFLICT(name) DO UPDATE SET version=version+1;
      END;`);
  }
}

const versions = db.prepare("SELECT name,version FROM report_versions");
export function revision(kind: ReportKind) {
  const values = new Map(versions.all().map((r) => [r.name, r.version]));
  return JSON.stringify([
    setting("owner", ""),
    ...dependencies[kind].map((k) => values.get(k) ?? 0),
  ]);
}

export function reportKey(kind: ReportKind, input: Record<string, unknown>) {
  const params = Object.keys(input)
    .sort()
    .map((key) => [key, input[key]]);
  return (
    kind +
    ":" +
    createHash("sha256")
      .update(JSON.stringify([kind === "decisions" || kind === "stats" ? 2 : 1, params]))
      .digest("hex")
  );
}

// Limit disk usage on a personal server. Evict oldest entries first.
const limit = 24 * 1024 * 1024;
export function cachedReport(
  kind: ReportKind,
  input: any,
  compute: () => unknown,
): Buffer | null {
  const now = Date.now(),
    stamp = revision(kind),
    key = reportKey(kind, input);
  const hit = one(
    "SELECT body FROM report_cache WHERE key=? AND revision=? AND expires>?",
    key,
    stamp,
    now,
  );
  if (hit) return Buffer.from(hit.body);
  let expires = now + 86400000;
  if (kind === "stats" && !input.to) expires = now + 60000;
  if (kind === "review") {
    const next = one(
      "SELECT MIN(due) AS due FROM review WHERE due>? AND attempts>0",
      now,
    );
    if (next?.due) expires = Math.min(expires, next.due);
  }
  const data = compute();
  if (data == null) return null;
  const body = gzipSync(JSON.stringify(data), { level: 1 });
  if (stamp !== revision(kind) || expires <= Date.now()) return body;
  try {
    if (body.length > limit / 4) return body;
    run("DELETE FROM report_cache WHERE expires<=?", now);
    run(
      "INSERT OR REPLACE INTO report_cache VALUES(?,?,?,?,?)",
      key,
      stamp,
      expires,
      body,
      now,
    );
    run(
      `DELETE FROM report_cache WHERE key IN (
      SELECT key FROM (SELECT key, SUM(length(body)) OVER (ORDER BY created DESC,rowid DESC) bytes,
        ROW_NUMBER() OVER (ORDER BY created DESC,rowid DESC) n FROM report_cache)
      WHERE bytes>? OR n>128)`,
      limit,
    );
  } catch (e) {
    console.warn("Report cache write skipped", (e as Error).message);
  }
  return body;
}
