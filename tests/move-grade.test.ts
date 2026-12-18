import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { earnsPoint, isBookMove } from "../shared/move-grade.ts";

test("only book and engine first choices score", () => {
  assert.ok(earnsPoint("book") && earnsPoint("best"));
  assert.ok(!earnsPoint("ok") && !earnsPoint("error"));
});

test("early theory follows the selected opening and stops after move four", () => {
  const c = new Chess();
  c.loadPgn("1. e4 e5 2. Nf3 Nc6");
  assert.ok(isBookMove(c.fen(),"c2c3","ponziani"));
  assert.ok(!isBookMove(c.fen(),"d2d4","ponziani"));
  assert.ok(isBookMove(c.fen(),"d2d4","scotch"));
  for (const m of ["c3","Nf6","d4","exd4"]) c.move(m);
  assert.ok(!isBookMove(c.fen(),"e4e5","ponziani"));
});
