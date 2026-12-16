import { test } from "node:test";
import assert from "node:assert/strict";
import { diverseReviewQueue } from "../shared/review-queue";
const row = (gameId: string, date: string, ply: number, due = 0, attempts = 0) => ({ gameId, date, ply, due, attempts });
test("review mixes games before taking another position from the same game", () => {
 const queue = diverseReviewQueue([row("a","2026-10-30",1),row("a","2026-10-30",3),row("b","2026-10-29",2),row("c","2026-10-28",2)],100,3);
 assert.deepEqual(queue.map(r => r.gameId),["a","b","c"]);
});
test("recently practiced positions wait behind new and due positions", () => {
 const queue = diverseReviewQueue([row("a","2026-10-30",1,200,2),row("b","2026-10-29",2),row("c","2026-10-28",2,90,1)],100);
 assert.deepEqual(queue.map(r => r.gameId),["b","c","a"]);
 assert.equal(diverseReviewQueue([],100).length,0);
});
