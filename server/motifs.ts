import { createHash } from "node:crypto";
import { db } from "./db.ts";
import { tacticalMotifs } from "../shared/tactics.ts";

// A new engine line, position or classifier version must never reuse stale tags.
db.exec("CREATE TABLE IF NOT EXISTS motif_cache(key TEXT PRIMARY KEY, tags TEXT NOT NULL)");
const lookup = db.prepare("SELECT tags FROM motif_cache WHERE key=?");
const save = db.prepare("INSERT OR IGNORE INTO motif_cache VALUES(?,?)");
export function positionMotifs(fen: string, result: string): string[] {
  const key = createHash("sha256").update("v1:" + fen + ":" + result).digest("hex");
  const hit = lookup.get(key);
  if (hit) return JSON.parse(String(hit.tags));
  const tags = tacticalMotifs(fen, JSON.parse(result));
  save.run(key, JSON.stringify(tags));
  return tags;
}
