import { test } from "node:test";
import assert from "node:assert/strict";
import { curriculum } from "../shared/curriculum.ts";
import { repertoires } from "../shared/repertoires.ts";
import { lessonSource } from "../shared/lesson-source.ts";
import { trainerNotes } from "../shared/trainer-notes.ts";

test("every course decision has a prompt and every lesson names its source", () => {
  const keys = new Set<string>();
  for (const lesson of curriculum) {
    const color = repertoires.find((r) => r.id === lesson.id)!.color;
    assert.ok(
      lessonSource(lesson) && lessonSource(lesson) !== "YouTube",
      lesson.name,
    );
    const moves = lesson.san.split(" ");
    for (let i = color === "w" ? 0 : 1; i < moves.length; i += 2) {
      const path = moves.slice(0, i + 1).join(" ");
      assert.ok(trainerNotes[path]?.trim(), path);
      keys.add(path);
    }
  }
  assert.equal(keys.size, Object.keys(trainerNotes).length);
});
