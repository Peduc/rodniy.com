import { Chess } from "chess.js";
import { curriculum } from "./curriculum.ts";
import { positionKey } from "./chess.ts";

export type Grade = "book" | "best" | "ok" | "error";
export const gradeLabel = {book:"По теории", best:"Лучший ход Stockfish", ok:"Допустимый ход", error:"Неточность или ошибка"};
export const earnsPoint = (grade: Grade) => grade === "book" || grade === "best";

// Use only authored continuations for the first four moves of each side.
const book = new Map<string,Set<string>>();
for (const lesson of curriculum) {
  // Trap examples include intentional mistakes. Only grade them within their own lesson.
  if (lesson.video) continue;
  const board = new Chess();
  for (const san of lesson.san.split(" ").slice(0,8)) {
    const key = positionKey(board.fen());
    const choices = book.get(key) ?? new Set<string>();
    choices.add(lesson.id + ":" + board.move(san).lan);
    book.set(key,choices);
  }
}
export function isBookMove(fen:string, played:string, opening?:string) {
  if (Number(fen.split(" ")[5]) > 4) return false;
  const choices = book.get(positionKey(fen));
  if (!choices) return false;
  return opening ? choices.has(opening + ":" + played) : [...choices].some(v=>v.endsWith(":"+played));
}
