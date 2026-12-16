import { test } from "node:test";
import assert from "node:assert/strict";
import { personalBranches } from "../shared/personal-branches";
test("personal frequencies count games, preserve opening prefix and include short games in denominator", () => {
 const games = [
  { id: "1", moves: ["e2e4", "e7e5", "g1f3"], sans: ["e4", "e5", "Nf3"] },
  { id: "2", moves: ["e2e4", "e7e5", "g1f3"], sans: ["e4", "e5", "Nf3"] },
  { id: "3", moves: ["e2e4", "c7c5"], sans: ["e4", "c5"] },
  { id: "4", moves: ["e2e4"], sans: ["e4"] },
  { id: "5", moves: ["d2d4", "d7d5"], sans: ["d4", "d5"] },
 ];
 const result = personalBranches(games, ["e2e4"], 1);
 assert.equal(result.total, 4);
 assert.equal(result.branches[0].uci, "e7e5");
 assert.equal(result.branches[0].frequency, .5);
 assert.equal(result.branches[1].frequency, .25);
 assert.equal(personalBranches(games, ["d2d4"], 1).total, 1);
 assert.deepEqual(personalBranches(games, ["e2e4", "c7c5"], 1).branches, []);
});
