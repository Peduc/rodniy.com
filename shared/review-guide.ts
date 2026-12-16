import { Chess } from "chess.js";
import { playUci } from "./chess";

// Describe verifiable move features, not an invented tactical cause.
export function reviewGuide(fen: string, analysis: any) {
  const board = new Chess(fen);
  const move = playUci(board, analysis.best.bestmove);
  const ideas: string[] = [];
  const pieces: Record<string, string> = { p: "пешку", n: "коня", b: "слона", r: "ладью", q: "ферзя", k: "короля" };
  if (move.flags.includes("k") || move.flags.includes("q")) ideas.push("Рокировка уводит короля из центра и вводит ладью в игру.");
  if (move.captured) ideas.push(`Ход забирает ${pieces[move.captured]} на ${move.to}. Проверьте ответ соперника в варианте ниже, прежде чем считать материал выигранным.`);
  if (move.piece === "p" && ["d4", "e4", "d5", "e5"].includes(move.to)) {
    const rank = Number(move.to[1]) + (move.color === "w" ? 1 : -1);
    const file = move.to.charCodeAt(0);
    const targets = [String.fromCharCode(file - 1) + rank, String.fromCharCode(file + 1) + rank];
    ideas.push(`Пешка занимает центр на ${move.to} и контролирует ${targets.join(" и ")}. Это конкретный ориентир: сравните борьбу за центр с ходом из партии.`);
  }
  if (["n", "b"].includes(move.piece) && move.from[1] === (move.color === "w" ? "1" : "8")) ideas.push(`Ход развивает ${pieces[move.piece]} с ${move.from} на ${move.to}, выводя фигуру с начальной горизонтали.`);
  if (board.isCheckmate()) ideas.push("Этот ход ставит мат: у соперника нет защиты от шаха.");
  else if (board.isCheck()) ideas.push("Ход даёт шах — соперник обязан сначала защитить короля.");
  if (move.promotion) ideas.push(`Пешка превращается в ${pieces[move.promotion]}.`);
  function line(moves: string[]) {
    const c = new Chess(fen);
    const tokens: string[] = [];
    for (const uci of moves.slice(0, 6)) {
      try {
        const number = c.moveNumber();
        const prefix = c.turn() === "w" ? `${number}.` : `${number}…`;
        const m = playUci(c, uci);
        tokens.push(`${prefix} ${m.san}`);
      } catch { break; }
    }
    return tokens;
  }
  const variation = new Chess(fen);
  for (const uci of (analysis.best.pv || []).slice(0, 6)) {
    try {
      const m = playUci(variation, uci);
      if (m.piece !== "p") continue;
      const rank = Number(m.to[1]) + (m.color === "w" ? 1 : -1);
      const targets = [-1, 1].map((offset) => String.fromCharCode(m.to.charCodeAt(0) + offset) + rank);
      const attacked = targets.filter((square) => {
        if (!/^[a-h][1-8]$/.test(square)) return false;
        const piece = variation.get(square as any);
        return piece && piece.color !== m.color && piece.type !== "p";
      });
      if (attacked.length >= 2) {
        ideas.unshift(`Ключевая идея в варианте: после ${m.san} пешка одновременно атакует фигуры на ${attacked.join(" и ")} — это пешечная вилка. Проследите, как предыдущие ходы привели фигуры на эти поля.`);
        break;
      }
    } catch { break; }
  }
  if (!ideas.length) ideas.push(`Сравните ответ соперника после ${move.san} с ответом на ход из партии: разница видна в двух продолжениях ниже.`);
  return { ideas: ideas.slice(0, 3), best: line(analysis.best.pv || []), played: line(analysis.played.pv || []) };
}
