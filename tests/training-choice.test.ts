import { test } from "node:test";
import assert from "node:assert/strict";
import { repertoireReply } from "../shared/training-choice";
test("Lichess frequencies cannot take Ponziani into the Sicilian", () => {
  const options = [{ uci: "e7e5" }];
  const moves = [{ uci: "c7c5", count: 1000 }, { uci: "e7e5", count: 100 }];
  for (const mode of ["weighted", "common"]) {
    for (const value of [0, .5, .999]) assert.equal(repertoireReply(options, moves, mode, () => value), "e7e5");
  }
});
test("prepared replies retain relative frequencies and have an offline fallback", () => {
  const options = [{ uci: "g8f6" }, { uci: "d7d5", preferred: true }];
  const moves = [{ uci: "g8f6", count: 75 }, { uci: "d7d5", count: 25 }];
  assert.equal(repertoireReply(options, moves, "weighted", () => .74), "g8f6");
  assert.equal(repertoireReply(options, moves, "weighted", () => .75), "d7d5");
  assert.equal(repertoireReply(options, [], "weighted"), "d7d5");
  assert.equal(repertoireReply(options, [{ uci: "c7c5", count: 100 }], "common"), "d7d5");
});
import { Chess } from "chess.js";
import { curriculum } from "../shared/curriculum";
import { uci, playUci } from "../shared/chess";
test("frequency selection follows the complete 13-move Ponziani lesson", () => {
  const reference = new Chess();
  const moves = curriculum[0].san.split(" ").map((san) => uci(reference.move(san)));
  const board = new Chess();
  for (const [ply, move] of moves.entries()) {
    const answer = ply % 2 ? repertoireReply([{ uci: move }], [
      { uci: "outside-repertoire", count: 100000 }, { uci: move, count: 1 },
    ], "weighted", () => 0) : move;
    assert.equal(answer, move);
    playUci(board, answer!);
  }
  assert.equal(board.fen(), reference.fen());
  assert.equal(board.history().length, 25);
});
import { continuationLine } from "../shared/training-choice";
test("training entry rejects unrelated openings and preserves the requested branch", () => {
  const lines = [
    { id: "ponziani-a", moves: ["e2e4", "e7e5", "g1f3", "b8c6", "c2c3", "g8f6"] },
    { id: "ponziani-b", moves: ["e2e4", "e7e5", "g1f3", "b8c6", "c2c3", "d7d5"] },
  ];
  assert.equal(continuationLine(lines, ["d2d4", "e7e6"]), undefined);
  assert.equal(continuationLine(lines, ["e2e4", "c7c5"]), undefined);
  assert.equal(continuationLine(lines, ["e2e4", "e7e5"], "ponziani-b")?.id, "ponziani-b");
  assert.equal(continuationLine(lines, lines[0].moves)?.id, undefined);
});
