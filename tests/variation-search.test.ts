import { test } from "node:test";
import assert from "node:assert/strict";
import { matchingPlies } from "../shared/variation-search";
test("move search finds exact SAN and sequences, ignoring annotations and move numbers", () => {
 const moves = ["e4", "e5", "Nf3", "Nc6", "c3", "Nf6", "d4", "exd4"];
 assert.deepEqual(matchingPlies(moves, "exd4"), [8]);
 assert.deepEqual(matchingPlies(moves, "4. d4 exd4?!"), [8]);
 assert.deepEqual(matchingPlies(moves, "e×d4"), [8]);
 assert.deepEqual(matchingPlies(moves, "d4"), [7]);
 assert.deepEqual(matchingPlies(moves, "d4 Nxe4"), []);
 assert.deepEqual(matchingPlies(["O-O", "Qh4+"], "0-0 Qh4"), [2]);
});
