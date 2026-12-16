import { test } from "node:test";
import assert from "node:assert/strict";
import { openingCoverage } from "../shared/coverage";
test("coverage counts prepared responses once and keeps unseen moves unknown", () => {
  assert.deepEqual(openingCoverage([{ uci: "e7e5", count: 30 }, { uci: "c7c5", count: 50 }], 100, ["e7e5", "e7e5", "e7e6"]), { covered: 30, missing: 50, unknown: 20, total: 100 });
});
test("empty and unprepared positions have honest coverage", () => {
  assert.deepEqual(openingCoverage([], 0, []), { covered: 0, missing: 0, unknown: 0, total: 0 });
  assert.equal(openingCoverage([{ uci: "d7d5", count: 10 }], 10, []).missing, 10);
});
