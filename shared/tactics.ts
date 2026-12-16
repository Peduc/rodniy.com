import { Chess } from "chess.js";
import { playUci } from "./chess";
export const tacticLabels: Record<string, string> = {
  fork: "Вилка / двойной удар", loose: "Незащищённая фигура",
  promotion: "Превращение пешки", "missed-mate": "Упущенный мат",
  "allowed-mate": "Матовая угроза соперника", unclassified: "Мотив пока не определён",
};
// Motifs observed in engine continuations; not a claim of a proven cause.
export function tacticalMotifs(fen: string, analysis: any): string[] {
  const found = new Set<string>();
  if (["missed-mate", "allowed-mate"].includes(analysis.category)) found.add(analysis.category);
  for (const search of [analysis.best, analysis.played]) {
    const c = new Chess(fen);
    for (const uci of (search?.pv || []).slice(0, 6)) {
      try {
        const target = c.get(uci.slice(2, 4));
        const loose = target && target.type !== "p" && target.type !== "k" &&
          c.attackers(uci.slice(2, 4), target.color).length === 0;
        const move = playUci(c, uci);
        if (move.captured && loose) found.add("loose");
        if (move.promotion) found.add("promotion");
        const attacked = c.board().flat().filter((p) => p && p.color !== move.color && p.type !== "p" &&
          c.attackers(p.square, move.color).includes(move.to));
        if (attacked.length >= 2) found.add("fork");
      } catch { break; }
    }
  }
  return found.size ? [...found] : ["unclassified"];
}
