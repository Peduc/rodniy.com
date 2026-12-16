import { test } from "node:test";
import assert from "node:assert/strict";
import { openingMapRoot, insideOpening } from "../shared/opening-map";
test("Ponziani coverage starts after c3 and excludes unrelated openings", () => {
  const root = openingMapRoot("ponziani", []);
  assert.deepEqual(root, ["e2e4", "e7e5", "g1f3", "b8c6", "c2c3"]);
  assert.equal(insideOpening(root, ["d2d4", "e7e6"]), false);
  assert.equal(insideOpening(root, []), false);
  assert.equal(insideOpening(root, [...root, "g8f6"]), true);
});
test("every repertoire has its own named opening root", () => {
  for (const id of ["scotch", "goring", "danish", "french", "slav", "englund", "london"]) assert.ok(openingMapRoot(id, []).length >= 2);
});
test("unprepared Ponziani branches remain inside the opening boundary", () => {
  const root = openingMapRoot("ponziani", []);
  for (const reply of ["f8c5", "d7d6", "f7f5", "g8f6", "d7d5"])
    assert.equal(insideOpening(root, [...root, reply]), true);
  assert.equal(insideOpening(root, ["d2d4", "e7e6"]), false);
});
