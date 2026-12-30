import type { Lesson } from "./curriculum.ts";
import { frenchSources } from "./french-defense.ts";

const authors = new Map([
  ...frenchSources.map((s) => [s.id, s.label] as const),
  ["zrY9eaBRnzs", "Смирнов"],
  ["QEYybZ8FYGE", "Смирнов"],
]);

export function lessonSource(lesson: Lesson) {
  if (lesson.video) return authors.get(lesson.video.id) ?? "YouTube";
  if (lesson.id === "scotch-gambit") return "Ian’s Chess Gambits · Chessreps";
  return "Rodniy";
}
