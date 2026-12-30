import test from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { notationMove } from "../shared/notation.ts";
import { curriculum } from "../shared/curriculum.ts";

test("the chat handles every course move in English and Russian notation", () => {
  const pieces: Record<string, string> = {
    N: "К",
    K: "Кр",
    Q: "Ф",
    R: "Л",
    B: "С",
  };
  const seen = new Set<string>();
  for (const l of curriculum) {
    const board = new Chess();
    for (const san of l.san.split(" ")) {
      const fen = board.fen();
      const m = board.move(san);
      if (seen.has(fen + san)) continue;
      seen.add(fen + san);
      assert.equal(notationMove(fen, san), m.lan, san);
      const russian = san
        .replace(/[NKQRB]/g, (s) => pieces[s])
        .replace(/x/g, "х")
        .replace(/O/g, "0");
      assert.equal(notationMove(fen, russian), m.lan, russian);
    }
  }
});

test("chat accepts coordinates and move numbers but rejects illegal or ambiguous replies", () => {
  const fen = new Chess().fen();
  for (const m of ["1. Nf3", "Кf3", "g1-f3", "♘f3"])
    assert.equal(notationMove(fen, m), "g1f3");
  for (const m of ["e5", "Nf3 d5", "O-O", "Кz9", "e9", ""])
    assert.equal(notationMove(fen, m), undefined);
  const both = "4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1";
  assert.equal(notationMove(both, "Nd2"), undefined);
  assert.equal(notationMove(both, "Кbd2"), "b1d2");
});
