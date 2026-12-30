import { courseEntry, type Lesson } from "./curriculum.ts";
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

function rank(id: string) {
  const lesson = courseEntry(id);
  if (!lesson) return 3;
  const source = lessonSource(lesson);
  return source === "Смирнов" ? 0 : source === "Клюкин" ? 1 : 2;
}

export const preferredLesson = (id: string) => rank(id) < 2;
export function authorOrder(a: { id: string }, b: { id: string }) {
  const diff = rank(a.id) - rank(b.id);
  if (diff) return diff;
  const left = ancestry(a.id),
    right = ancestry(b.id);
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    if (left[i] !== right[i]) return left[i] - right[i];
  }
  return left.length - right.length;
}

// Course IDs are persistent. Only related variations get a parent, since
// sharing an opening's setup alone does not make one lesson a subvariation.
const parents = new Map<number, number>([
  [16, 15],
  [18, 0],
  [21, 20],
  [22, 21],
  [24, 23],
  [26, 25],
  [27, 25],
  [29, 28],
  [31, 30],
  [35, 34],
  [38, 37],
  [39, 37],
  [41, 40],
  [42, 40],
  [46, 45],
  [49, 48],
  [54, 53],
  [58, 57],
  [62, 61],
  [67, 66],
  [69, 68],
  [71, 70],
  [80, 79],
  [81, 77],
  [83, 77],
  [84, 78],
]);

function ancestry(id: string) {
  const chain: number[] = [];
  let index: number | undefined = courseEntry(id)
    ? Number(id.slice("course-v2-".length))
    : undefined;
  while (index !== undefined && !chain.includes(index)) {
    chain.unshift(index);
    index = parents.get(index);
  }
  return chain;
}

export function lessonBranch(id: string) {
  const chain = ancestry(id);
  if (chain.length < 2) return;
  const parentId = "course-v2-" + chain.at(-2);
  const parent = courseEntry(parentId)!.san.split(" ");
  const moves = courseEntry(id)!.san.split(" ");
  const split = moves.findIndex((m, i) => m !== parent[i]);
  return { parentId, depth: chain.length - 1, split };
}
