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

import {
  authorOrder,
  preferredLesson,
  lessonBranch,
} from "../shared/lesson-source.ts";
import { drawLesson } from "../shared/training-choice.ts";

test("French lines list both authors first and rotate them before editorial material", () => {
  const lines = curriculum
    .map((lesson, i) => ({ lesson, id: "course-v2-" + i }))
    .filter((l) => l.lesson.id === "french")
    .sort(authorOrder);
  assert.deepEqual(
    [...new Set(lines.map((l) => lessonSource(l.lesson)))],
    ["Смирнов", "Клюкин", "Rodniy"],
  );
  const ids = lines.map((l) => l.id);
  let recent: string[] = [];
  for (const line of lines) {
    const draw = drawLesson(ids, recent, () => 0.99, preferredLesson);
    assert.equal(preferredLesson(draw.id), preferredLesson(line.id));
    recent = draw.recent;
  }
  assert.equal(new Set(recent).size, ids.length);
});

test("nested variations have a real fork, the same opening and source, and a visible earlier parent", () => {
  const lines = curriculum
    .map((lesson, i) => ({ id: "course-v2-" + i, lesson }))
    .sort(authorOrder);
  for (const [i, line] of lines.entries()) {
    const branch = lessonBranch(line.id);
    if (!branch) continue;
    const parent = lines
      .slice(0, i)
      .find((l) => l.id === branch.parentId)!.lesson;
    assert.equal(parent.id, line.lesson.id);
    assert.equal(lessonSource(parent), lessonSource(line.lesson));
    assert.ok(
      branch.split >= 6 && branch.split < parent.san.split(" ").length,
      line.id,
    );
  }
  assert.equal(lessonBranch("course-v2-22")?.depth, 2);
  assert.equal(lessonBranch("course-v2-32"), undefined);
});
