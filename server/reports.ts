import { cachedReport, revision, type ReportKind } from "./report-cache.ts";
import {
  decisions,
  gameDetail,
  gameList,
  personal,
  search,
} from "./library.ts";
import { fork, type ChildProcess } from "node:child_process";
import {
  practicePriorities,
  statistics,
  reviewPositions,
} from "./analytics.ts";
import { rushCatalog } from "./rush-catalog.ts";
import { positionKey } from "../shared/chess.ts";

function compute(kind: string, input: any) {
  switch (kind) {
    case "games":
      return gameList(input);
    case "detail":
      return gameDetail(input.id);
    case "decisions":
      return decisions(input);
    case "personal":
      return personal(input);
    case "search":
      return search(input);
    case "review":
      return reviewPositions(input);
    case "stats":
      return statistics(input);
    case "priorities":
      return practicePriorities();
    case "rush":
      return rushCatalog();
    case "validate": {
      const key = positionKey(input.fen);
      return !!rushCatalog()
        .find((g) => g.id === input.repertoireId)
        ?.variants.some(
          (v: any) =>
            v.id === input.variant &&
            v.positions.some((p: any) => positionKey(p.fen) === key),
        );
    }
    default:
      throw new Error("Unknown report");
  }
}

// Keep CPU-intensive catalogue and statistics work off the HTTP event loop.
if (process.send && process.argv[1]?.endsWith("reports.ts")) {
  process.on("message", ({ id, kind, input }: any) => {
    try {
      process.send!({
        id,
        data:
          kind === "validate"
            ? compute(kind, input)
            : cachedReport(kind, input, () => compute(kind, input)),
      });
    } catch (error) {
      console.error(error);
      process.send!({ id, failed: true });
    }
  });
  process.on("disconnect", () => process.exit());
}

let child: ChildProcess | undefined;
let serial = 0;
const pending = new Map<
  number,
  { resolve: (data: any) => void; reject: (e: Error) => void }
>();
const shared = new Map<string, Promise<any>>();
function start() {
  const worker = fork(new URL("./reports.ts", import.meta.url), [], {
    execArgv: ["--import", "tsx"],
    serialization: "advanced",
  });
  worker.unref();
  function reset() {
    if (worker !== child) return;
    child = undefined;
    for (const task of pending.values())
      task.reject(new Error("Расчёт прервался. Повторите запрос."));
    pending.clear();
  }
  worker.on("error", reset);
  worker.on("exit", reset);
  worker.on("message", ({ id, data, failed }: any) => {
    const task = pending.get(id);
    if (!task) return;
    pending.delete(id);
    if (failed) task.reject(new Error("Не удалось рассчитать данные."));
    else task.resolve(data);
    if (!pending.size) worker.channel?.unref();
  });
  return worker;
}

export function report(kind: ReportKind, input: any = {}) {
  const key = JSON.stringify([kind, input, revision(kind)]);
  const running = shared.get(key);
  if (running) return running;
  const result = new Promise<any>((resolve, reject) => {
    child ??= start();
    child.channel?.ref();
    const id = ++serial;
    pending.set(id, { resolve, reject });
    child.send({ id, kind, input });
  }).finally(() => shared.delete(key));
  shared.set(key, result);
  return result;
}
