// Original Cburnett SVGs from Wikimedia Commons, CC BY-SA 3.0.
// Attribution and individual sources: public/pieces/cburnett/credits.html.
export function Piece({ type, color }: { type: string; color: string }) {
  return <img
    className="piece-art"
    src={`/chess/pieces/cburnett/Chess%20${type}${color === "w" ? "l" : "d"}t45.svg`}
    alt=""
    aria-hidden="true"
    draggable={false}
  />;
}
