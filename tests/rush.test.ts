import { test } from "node:test";
import assert from "node:assert/strict";
import { Chess } from "chess.js";
import { rushPositions } from "../shared/rush.ts";
import { uci, positionKey } from "../shared/chess.ts";
const path = (pgn: string) => { const c = new Chess(); c.loadPgn(pgn); return c.history({ verbose:true }).map(uci); };
test("rush stays inside Ponziani, on the player's turn, and deduplicates positions", () => {
  const root = path("1. e4 e5 2. Nf3 Nc6 3. c3");
  const line = path("1. e4 e5 2. Nf3 Nc6 3. c3 Nf6 4. d4 exd4 5. e5");
  const result = rushPositions(root, [line,line,path("1. d4 d5 2. c4")], "w");
  assert.equal(result.length, 2);
  assert.ok(result.every(p => new Chess(p.fen).turn() === "w" && p.ply >= root.length));
  assert.equal(result[1].last, "e5d4");
});
test("rush black repertoire produces only black turns and ignores invalid continuations", () => {
  const root = path("1. e4 e6");
  const result = rushPositions(root, [[...root,"d2d4","z9z1"]], "b");
  assert.equal(result.length,1);
  assert.equal(new Chess(result[0].fen).turn(),"b");
});

import {rushWeight, rushLearning, chooseRush} from "../shared/rush.ts";
test("frequent early mistakes get priority and successes reduce it",()=>{
  const plain=rushWeight(10,0,[],6);
  assert.ok(rushWeight(20,0,[],6)>plain);
  assert.ok(rushWeight(10,200,[],6)>plain);
  assert.ok(rushWeight(10,0,[{correct:0,assisted:0}],6)>plain);
  assert.ok(rushWeight(10,0,[{correct:1,assisted:0}],6)<plain);
  assert.ok(rushWeight(10,0,[],22)<plain);
});
test("learning requires successful cards and marks failed or assisted cards for repetition",()=>{
  const fen=new Chess().fen();const p=[{fen}];
  const a={fen,variant:"v",created:1,correct:1,assisted:0};
  assert.equal(rushLearning(p,[]).state,"new");
  assert.equal(rushLearning(p,[a]).state,"learning");
  assert.equal(rushLearning(p,[a,{...a,created:2}]).state,"learned");
  assert.equal(rushLearning(p,[a,{...a,correct:0,created:2}]).state,"repeat");
  assert.equal(rushLearning(p,[{...a,assisted:1}]).state,"repeat");
});
test("rush starts with the most repeated errors, not a random rare position",()=>{
  const c=new Chess();const positions=[0,1,2].map((_,i)=>{if(i===1)c.move("e4");if(i===2)c.move("e5");return {fen:c.fen(),ply:i+1,weight:1,count:[2,150,80][i],errors:[2,60,30][i]};});
  const groups=[{id:"g",variants:[{id:"a",prepared:false,positions},{id:"b",prepared:true,positions:[positions[0]]}]}];
  const first=chooseRush(groups);
  assert.equal(first.position.errors,60);
  const seen=new Set([positionKey(first.position.fen)]);
  assert.equal(chooseRush(groups,first.key,"","",seen,1).position.errors,30);
  assert.equal(chooseRush(groups,first.key,"","",seen,4).variant.id,"b");
  const duplicates=[...groups,{id:"g2",variants:[{id:"c",prepared:false,positions:[positions[1]]}]}];
  assert.equal(chooseRush(duplicates,first.key,"","",seen,1).position.errors,30);
});
