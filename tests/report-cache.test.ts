import { gunzipSync } from "node:zlib";
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

test("reports isolate filters, expire and refresh after external writes", async () => {
  const dir = mkdtempSync(join(tmpdir(), "reports-"));
  process.env.DATABASE_PATH = join(dir, "test.sqlite");
  const { cachedReport } = await import("../server/report-cache.ts");
  const { db, run } = await import("../server/db.ts");
  const worker = new DatabaseSync(process.env.DATABASE_PATH);
  try {
    let calls = 0;
    const read = (params: object) =>
      JSON.parse(
        gunzipSync(cachedReport("search", params, () => ++calls)!).toString(),
      );
    assert.equal(read({ color: "w", query: "e4" }), 1);
    assert.equal(read({ query: "e4", color: "w" }), 1);
    assert.equal(read({ query: "e4", color: "b" }), 2);
    run("UPDATE report_cache SET expires=0");
    assert.equal(read({ query: "e4", color: "b" }), 3);
    worker.exec("UPDATE lines SET name=name || ' test'");
    assert.equal(read({ query: "e4", color: "b" }), 4);
    assert.equal(read({ query: "e4", color: "b" }), 4);
    cachedReport("search", {}, () => {
      worker.exec("UPDATE lines SET name=name || ' more'");
      return 42;
    });
    assert.equal(read({}), 5);
  } finally {
    worker.close();
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
