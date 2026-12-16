import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const file = join(tmpdir(), randomUUID() + ".sqlite");
process.env.DATABASE_PATH = file;
const { db, setSetting, run, one } = await import("../server/db.ts");
const { queueImport, recentArchives, syncInterval } = await import("../server/sync.ts");
after(() => { db.close(); rmSync(file, {force:true}); });

test("monthly catch-up includes late UTC games and skips older history", () => {
  const months = ["2025/11","2025/12","2026/01","2026/02"];
  assert.deepEqual(recentArchives(months,Date.UTC(2026,0,1,2)),months.slice(1));
  assert.deepEqual(recentArchives(months,Date.UTC(2026,0,3)),months.slice(2));
  assert.deepEqual(recentArchives(months),months);
});

test("only connected profiles sync, with a persistent cooldown and one active import", () => {
  const now = Date.now();
  setSetting("owner","tester");
  assert.equal(queueImport(),undefined);
  const id = queueImport("tester");
  assert.equal(queueImport(),id);
  run("UPDATE jobs SET status='complete', created=? WHERE id=?",now,id);
  setSetting("lastSync",now);
  assert.equal(queueImport(undefined,now+syncInterval-1),undefined);
  const due = now+syncInterval;
  setSetting("autoSync",false);
  assert.equal(queueImport(undefined,due),undefined);
  setSetting("autoSync",true);
  const job = queueImport(undefined,due);
  assert.deepEqual(JSON.parse(one("SELECT payload FROM jobs WHERE id=?",job).payload),{owner:"tester",since:now});
  assert.equal(queueImport("tester"),job);
  run("UPDATE jobs SET status='failed' WHERE id=?",job);
  assert.equal(queueImport(undefined,due+10000),undefined);
  setSetting("owner","other");
  assert.equal(queueImport(undefined,due+syncInterval),undefined);
});

test("provider throttling pauses subsequent requests even for different paths", async () => {
  const { cachedFetch } = await import("../server/providers.ts");
  const original = globalThis.fetch;
  let calls = 0;
  try {
    globalThis.fetch = async () => {
      calls++;
      return new Response(null, {status:429, headers:{"Retry-After":"7200"}});
    };
    const before = Date.now();
    await assert.rejects(cachedFetch("https://example.invalid/1", 1000));
    await assert.rejects(cachedFetch("https://example.invalid/2", 1000));
    assert.equal(calls, 1);
    assert.ok(Number(one("SELECT value FROM settings WHERE key=?", "cooldown:example.invalid").value) >= before + 7200000);
  } finally {
    globalThis.fetch = original;
  }
});
