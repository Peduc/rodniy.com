import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { reviewGuide } from "../shared/review-guide";

test("review guidance explains central control and renders both legal lines", () => {
  const guide = reviewGuide(new Chess().fen(), {
    best: { bestmove: "d2d4", pv: ["d2d4", "d7d5", "c2c4"] },
    played: { pv: ["b2b3", "e7e5"] },
  });
  assert.match(guide.ideas.join(" "), /c5 и e5/);
  assert.deepEqual(guide.best, ["1. d4", "1… d5", "2. c4"]);
  assert.deepEqual(guide.played, ["1. b3", "1… e5"]);
});
test("review guidance identifies mate and stops at invalid cached continuations", () => {
  const c = new Chess();
  for (const move of ["f3", "e5", "g4"]) c.move(move);
  const guide = reviewGuide(c.fen(), {
    best: { bestmove: "d8h4", pv: ["d8h4", "e1e2"] }, played: { pv: [] },
  });
  assert.match(guide.ideas.join(" "), /ставит мат/);
  assert.deepEqual(guide.best, ["2… Qh4#"]);
});
test("review guidance detects the concrete pawn fork in the engine line", () => {
  const c = new Chess();
  for (const move of ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6", "Nc3"]) c.move(move);
  const guide = reviewGuide(c.fen(), { best: { bestmove: "f6e4", pv: ["f6e4", "c3e4", "d7d5"] }, played: { pv: [] } });
  assert.match(guide.ideas[0], /пешечная вилка/);
  assert.match(guide.ideas[0], /c4 и e4/);
});
