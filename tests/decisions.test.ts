import test from "node:test";
import assert from "node:assert/strict";
import { openingDecisions } from "../shared/decisions.ts";
import { openingRoots, preparedStart } from "../shared/opening-map.ts";
import { repertoires } from "../shared/repertoires.ts";
import { Chess } from "chess.js";
import { uci } from "../shared/chess.ts";

test("prepared openings start in the selected line and leave the user a move", () => {
  for (const rep of repertoires) {
    for (const san of rep.lines) {
      const game = new Chess();
      const moves = san.split(" ").map((m) => uci(game.move(m)));
      const start = preparedStart(rep.id, moves, rep.color);
      assert.ok(start.length > 0 && start.length < moves.length);
      assert.deepEqual(start, moves.slice(0, start.length));
      assert.ok(
        moves
          .slice(start.length)
          .some(
            (_, i) => (start.length + i) % 2 === (rep.color === "w" ? 0 : 1),
          ),
      );
    }
  }
  for (const root of openingRoots("london")) {
    assert.deepEqual(
      preparedStart("london", [...root, "e7e6", "e2e3"], "w"),
      root,
    );
  }
  assert.equal(
    preparedStart(
      "ponziani",
      [...openingRoots("ponziani")[0], "g8f6", "d2d4"],
      "w",
    ).length,
    5,
  );
});

test("decisions separate engine matches, good alternatives, mistakes and missing analysis", () => {
  const rows = ["d4", "d3", "a3", "d4"].flatMap((san, i) => {
    const game_id = String(i);
    return [
      { game_id, color: "w", san: "e4", uci: "e2e4" },
      { game_id, color: "b", san: "e5", uci: "e7e5" },
      {
        game_id,
        color: "w",
        san,
        uci: san[0] + "2" + san,
        best: i === 3 ? undefined : "d2d4",
        suggestion: i === 3 ? undefined : "d4",
        severity: i === 2 ? "mistake" : undefined,
      },
    ];
  });
  const results = openingDecisions(rows, [["e2e4"]], "w");
  assert.equal(results.length, 1);
  const [r] = results;
  assert.deepEqual(r.path, ["e2e4", "e7e5"]);
  assert.deepEqual([r.games, r.analyzed, r.best, r.errors], [4, 3, 1, 1]);
  assert.deepEqual(r.recommendations, [["d4", 3]]);
  assert.deepEqual(r.choices[0], {
    san: "d4",
    games: 2,
    best: 1,
    analyzed: 1,
    errors: 0,
  });
  assert.deepEqual(openingDecisions(rows, [["d2d4"]], "w"), []);
  assert.equal(openingDecisions(rows, [["e2e4"]], "b")[0].analyzed, 0);
});
