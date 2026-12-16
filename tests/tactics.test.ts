import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { tacticalMotifs } from "../shared/tactics";
test("tactics detects a pawn fork in a legal continuation", () => {
  const c = new Chess();
  for (const m of ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Nc3"]) c.move(m);
  assert.ok(tacticalMotifs(c.fen(), { best: { pv: ["f6e4", "c3e4", "d7d5"] } }).includes("fork"));
});
test("quiet positions remain unclassified and mate labels are retained", () => {
  assert.deepEqual(tacticalMotifs(new Chess().fen(), { best: { pv: ["e2e4", "e7e5"] } }), ["unclassified"]);
  assert.deepEqual(tacticalMotifs(new Chess().fen(), { category: "missed-mate" }), ["missed-mate"]);
});
