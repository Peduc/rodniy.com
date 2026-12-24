import test from "node:test";
import assert from "node:assert/strict";
import { branchOverview, openingDecisions } from "../shared/decisions.ts";
import { lessonOffset, lessonProgress, lessonSeries, openingRoots, preparedStart } from "../shared/opening-map.ts";
import { repertoires } from "../shared/repertoires.ts";
import { Chess } from "chess.js";
import { positionKey, uci } from "../shared/chess.ts";

test("prepared openings start in the selected line and leave the user a move", () => {
  for (const rep of repertoires) {
    for (const san of rep.lines) {
      const game = new Chess();
      const moves = san.split(" ").map((m) => uci(game.move(m)));
      const start = preparedStart(rep.id, moves, rep.color);
      assert.ok(start.length > 0 && start.length < moves.length);
      assert.deepEqual(start, moves.slice(0, start.length));
      assert.ok(
        moves
          .slice(start.length)
          .some(
            (_, i) => (start.length + i) % 2 === (rep.color === "w" ? 0 : 1),
          ),
      );
    }
  }
  for (const root of openingRoots("london")) {
    assert.deepEqual(
      preparedStart("london", [...root, "e7e6", "e2e3"], "w"),
      root,
    );
  }
  assert.equal(
    preparedStart(
      "ponziani",
      [...openingRoots("ponziani")[0], "g8f6", "d2d4"],
      "w",
    ).length,
    5,
  );
});

test("decisions separate engine matches, good alternatives, mistakes and missing analysis", () => {
  const rows = ["d4", "d3", "a3", "d4"].flatMap((san, i) => {
    const game_id = String(i);
    return [
      { game_id, color: "w", san: "e4", uci: "e2e4" },
      { game_id, color: "b", san: "e5", uci: "e7e5" },
      {
        game_id,
        color: "w",
        san,
        uci: san[0] + "2" + san,
        best: i === 3 ? undefined : "d2d4",
        suggestion: i === 3 ? undefined : "d4",
        severity: i === 2 ? "mistake" : undefined,
      },
    ];
  });
  const results = openingDecisions(rows, [["e2e4"]], "w");
  assert.equal(results.length, 1);
  const [r] = results;
  assert.deepEqual(r.path, ["e2e4", "e7e5"]);
  assert.deepEqual([r.games, r.analyzed, r.best, r.errors], [4, 3, 1, 1]);
  assert.deepEqual(r.recommendations, [["d4", 3]]);
  assert.deepEqual(r.choices[0], {
    san: "d4", uci:"d2d4", wins:0, finished:0,
    games: 2,
    best: 1,
    analyzed: 1,
    errors: 0,
  });
  assert.deepEqual(openingDecisions(rows, [["d2d4"]], "w"), []);
  assert.equal(openingDecisions(rows, [["e2e4"]], "b")[0].analyzed, 0);
});

test("practice prioritizes repeated errors before limiting the list and ignores sound alternatives", () => {
  const rows = [];
  for (const [reply, count, errors] of [
    ["e5", 144, 0],
    ["c5", 80, 27],
    ["e6", 2, 2],
    ["d5", 18, 6],
  ] as const) {
    for (let i = 0; i < count; i++) {
      const game_id = reply + i;
      rows.push(
        { game_id, color: "w", san: "e4", uci: "e2e4" },
        { game_id, color: "b", san: reply, uci: reply[0] + "7" + reply },
        {
          game_id,
          color: "w",
          san: "Nf3",
          uci: "g1f3",
          best: "d2d4",
          suggestion: "d4",
          severity: i < errors ? "inaccuracy" : undefined,
        },
      );
    }
  }
  const items = openingDecisions(rows, [["e2e4"]], "w", true);
  assert.deepEqual(
    items.map((i) => i.errors),
    [27, 6, 2],
  );
  assert.deepEqual(items[0].path, ["e2e4", "c7c5"]);
});

test("win rates use the player's color, include draws and exclude unfinished games",()=>{
  for (const color of ["b","w"]) {
    const rows=["0-1","0-1","1-0","1/2-1/2","*"].flatMap((result,i)=>[
      {game_id:String(i),uci:"e2e4",san:"e4",color:"w",result},
      {game_id:String(i),uci:"e7e5",san:"e5",color:"b",result},
      {game_id:String(i),uci:"g1f3",san:"Nf3",color:"w",result},
    ]);
    const [position]=openingDecisions(rows,[["e2e4"]],color);
    for (const stat of [position,position.choices[0]]) {
      assert.deepEqual([stat.games,stat.finished,stat.wins],[5,4,color==="b"?2:1]);
    }
  }
});

test("branch overview counts games once, excludes missing analysis and stops at four replies",()=>{
  const rows=["e5","e5","c5"].flatMap((reply,i)=>
    ["e4",reply,"Nf3","Nc6","d4","d6","c3","Nf6","Bd3","h6","a3"].map((san,j)=>({
      game_id:String(i),result:i?"0-1":"1-0",color:j%2?"b":"w",san,uci:san,
      best:i===2?undefined:"d4",suggestion:"d4",severity:j===6||j===10?"inaccuracy":undefined
    })));
  const [main,other]=branchOverview(rows,[["e4"]],"w");
  assert.deepEqual([main.games,main.analyzed,main.errors],[2,8,2]);
  assert.deepEqual([main.path,main.wins,main.finished],[["e4","e5"],1,2]);
  assert.equal(main.positions[0].path.length,6);
  assert.equal(main.total,3);
  assert.equal(main.children[0].total,2);
  assert.equal(main.children[0].children[0].analyzed,6);
  assert.equal(main.children[0].children[0].errors,2);
  assert.deepEqual([other.games,other.analyzed,other.errors],[1,0,0]);
});

test("lesson progress requires the actual move on the selected line, excluding setup and opponent replies",()=>{
  const moves=[...openingRoots("ponziani")[0],"g8f6","d2d4","f6e4","d4d5"];
  const board=new Chess();
  for(const m of moves.slice(0,6))board.move(m);
  const entry={line_id:"a",position:positionKey(board.fen()),played:"d2d4"};
  const score=(id:string)=>lessonProgress("ponziani","w",{id,moves},[entry,entry,{...entry,line_id:"b",played:"d2d3"}]);
  assert.deepEqual(score("a"),{done:1,total:2,percent:50});
  assert.equal(score("b").done,0);
});

import { drawLesson } from "../shared/training-choice.ts";
import { curriculum } from "../shared/curriculum.ts";

test("theory rotation exhausts the opening before repeating and varies across cycles",()=>{
  let recent:string[]=[];
  const picks=[];
  for(let i=0;i<6;i++){
    const draw=drawLesson(["a","b","c"],recent,()=>i<3?0:.99);
    picks.push(draw.id);
    recent=draw.recent;
  }
  assert.deepEqual(picks,["a","b","c","b","c","a"]);
});

test("every challenge begins on the player's turn in the opening or an explicit Scotch move order",()=>{
  for(const lesson of curriculum){
    const c=new Chess();
    const moves=lesson.san.split(" ").slice(0,lesson.challenge.ply).map(m=>uci(c.move(m)));
    const rep=repertoires.find(r=>r.id===lesson.id)!;
    assert.equal(c.turn(),rep.color,lesson.name);
    const alternative = lesson.id==="scotch-gambit" && lesson.video &&
      /^e4 e5 Nf3 Nc6 (d4 (Nf6|d6)|Bc4 (Nf6|Bc5)) /.test(lesson.san);
    assert.ok(alternative || openingRoots(lesson.id).some(root=>root.every((m,i)=>m===moves[i])),lesson.name);
    assert.ok(c.move(lesson.san.split(" ")[lesson.challenge.ply]));
  }
});

test("video lessons start at the demonstrated position and credit only its remaining moves", () => {
  const videos = curriculum.filter(l=>l.video);
  assert.equal(new Set(videos.map(l=>l.san)).size, videos.length);
  assert.equal(videos.filter(l=>l.id!=="french").length, 33);
  const french = videos.filter(l=>l.id==="french");
  assert.equal(curriculum.indexOf(french[0]), 66);
  assert.equal(french.filter(l=>l.video?.id==="f0FIJePXmgk").length, 9);
  assert.equal(french.filter(l=>l.video?.id==="EDcMkLKO4Pg").length, 10);
  for (const [i, lesson] of curriculum.entries()) {
    if (!lesson.video) continue;
    const {id, start, seconds} = lesson.video;
    const color = repertoires.find(r=>r.id===lesson.id)!.color;
    if (lesson.id==="french") {
      assert.equal(color, "b");
      assert.ok(["f0FIJePXmgk","EDcMkLKO4Pg"].includes(id));
      assert.ok(seconds < (id==="f0FIJePXmgk" ? 1359 : 2142));
    } else assert.equal(id, lesson.id==="ponziani" ? "zrY9eaBRnzs" : "QEYybZ8FYGE");
    assert.ok(seconds > 0 && start > 0 && start <= lesson.challenge.ply && start % 2 === (color==="w"?0:1));
    const c = new Chess();
    const moves = lesson.san.split(" ").map(m=>uci(c.move(m)));
    const line = {id: "course-v2-"+i, moves};
    assert.equal(lessonOffset(lesson.id,color,line), start);
    const total = Math.ceil((moves.length-start)/2);
    assert.ok(total > 0);
    assert.equal(c.turn()===color, false, lesson.name);
    assert.deepEqual(lessonSeries(line,color,start,8,null), {video:true,available:total,limit:total},lesson.name);
    const challengeTotal = Math.ceil((moves.length-lesson.challenge.ply)/2);
    assert.equal(lessonSeries(line,color,lesson.challenge.ply,8,null).limit,challengeTotal,lesson.name);
    const progress = lessonProgress(lesson.id,color,line,[]);
    assert.deepEqual(progress, {done:0,total,percent:0});
    if (lesson.id==="french") {
      const position = new Chess();
      for (const san of lesson.san.split(" ").slice(0,start)) position.move(san);
      const recall = {line_id:line.id, position:positionKey(position.fen()), played:moves[start]};
      assert.equal(lessonProgress(lesson.id,color,line,[recall]).done,1);
      assert.equal(lessonProgress(lesson.id,color,line,[{...recall,line_id:"another"}]).done,0);
    }
  }
});

test("a shorter video series can continue to the end without changing ordinary training", () => {
  const index = curriculum.findIndex(l => l.video && l.san.split(" ").length-l.video.start === 23);
  const lesson = curriculum[index];
  const line = {id:"course-v2-"+index, moves:lesson.san.split(" ")};
  const start = lesson.video!.start;
  const color = repertoires.find(r=>r.id===lesson.id)!.color;
  assert.equal(lessonSeries(line,color,start,3,null).limit,12);
  assert.equal(lessonSeries(line,color,start,3,10).limit,10);
  // Ten answers played, the opponent replies first in the remaining segment.
  assert.equal(lessonSeries(line,color,start+19,3,null).limit,2);
  assert.equal(lessonSeries(line,color,start+20,3,null).limit,2);
  assert.equal(lessonSeries(line,color,start+22,3,null).limit,1);
  const normal = {id:"course-v2-0",moves:curriculum[0].san.split(" ")};
  assert.equal(lessonSeries(normal,"w",0,3,10).limit,3);
});

test("Scotch Gambit theory extends the video course with distinct lines from move five", () => {
  const lessons = curriculum.filter(l => l.id === "scotch-gambit");
  const main = lessons.filter(l => !l.video);
  assert.equal(main.length, 13);
  assert.equal(new Set(lessons.map(l=>l.san)).size, lessons.length);
  assert.equal(curriculum.indexOf(main[0]), 53);
  for (const lesson of main) {
    const c = new Chess();
    const moves = lesson.san.split(" ").map(m => uci(c.move(m, {strict:true})));
    const line = {id: "course-v2-"+curriculum.indexOf(lesson), moves};
    const start = lessonOffset(lesson.id,"w",line);
    assert.equal(start, 7);
    assert.ok(lesson.challenge.ply > start);
    assert.ok(lessonProgress(lesson.id,"w",line,[]).total <= 8);
  }
  const continuations = main.map(l=>l.san.split(" ").slice(7).join(" "));
  for (const prefix of ["Nf6 e5 d5", "Nf6 O-O Nxe4", "Nf6 O-O Bc5", "Bc5 c3 Nf6", "Bb4+", "Be7", "d6"])
    assert.ok(continuations.some(s => s.startsWith(prefix)), prefix);
});
