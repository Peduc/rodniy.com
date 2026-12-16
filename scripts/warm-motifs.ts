import { all } from "../server/db.ts";
import { positionMotifs } from "../server/motifs.ts";
const rows = all(`SELECT m.fen,a.result FROM review r
  JOIN moves m ON m.game_id=r.game_id AND m.ply=r.ply
  JOIN analysis a ON a.game_id=r.game_id AND a.ply=r.ply`);
for (const row of rows) positionMotifs(row.fen, row.result);
console.log("Cached tactical motifs for",rows.length,"positions");
