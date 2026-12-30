import { Chess } from "chess.js";

const symbols: Record<string, string> = {
  кр: "K",
  к: "N",
  ф: "Q",
  л: "R",
  с: "B",
  "♔": "K",
  "♚": "K",
  "♕": "Q",
  "♛": "Q",
  "♖": "R",
  "♜": "R",
  "♗": "B",
  "♝": "B",
  "♘": "N",
  "♞": "N",
};

// Resolve a single move against the live board. Never pick one of two pieces
// when the origin is ambiguous, even if one of them is in the lesson.
export function notationMove(fen: string, text: string) {
  const value = text
    .trim()
    .replace(/^\d+\s*(?:\.{1,3}|…)/, "")
    .replace(/\s/g, "")
    .replace(/[хХ×:]/g, "x")
    .replace(/[0оОo]/g, "O")
    .replace(/[–—]/g, "-")
    .replace(/кр|[кфлс♔-♞]/gi, (s) => symbols[s.toLowerCase()] ?? s)
    .replace(/[+#?!]+$/, "")
    .replace(/=/g, "");
  const legal = new Chess(fen).moves({ verbose: true });
  const exact = legal.find(
    (m) => m.san.replace(/[+#]$/, "").replace(/=/g, "") === value,
  );
  if (exact) return exact.lan;
  const long = value
    .replace(/^([KQRBN])(?=[a-h][1-8])/, "")
    .replace(/[-x]/, "")
    .toLowerCase();
  if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(long)) {
    return legal.find(
      (m) =>
        m.lan === long &&
        (!/^[KQRBN]/.test(value) || m.piece === value[0].toLowerCase()),
    )?.lan;
  }
  const matches = legal.filter(
    (m) =>
      m.san.replace(/[+#]$/, "").replace(/=/g, "").replace("x", "") === value,
  );
  return matches.length === 1 ? matches[0].lan : undefined;
}
