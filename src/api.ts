export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export async function api(path: string, body?: any, method?: string, timeoutMs?: number) {
  const request = () => fetch("/chess/api" + path, {
    signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    method: method || (body ? "POST" : "GET"),
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  // Never replay an action or extend a caller's explicit timeout.
  let r: Response;
  if (!body && (!method || method === "GET") && !timeoutMs) {
    const first = await request().catch(() => null);
    if (!first || [502, 503, 504].includes(first.status) && !first.headers.has("retry-after") && !first.headers.get("content-type")?.includes("json")) {
      await new Promise(resolve => setTimeout(resolve, 1200));
      r = await request();
    } else r = first;
  } else r = await request();
  const text = await r.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new ApiError("Сервер временно не отвечает. Повторите попытку чуть позже.", r.status);
  }
  if (!r.ok) throw new ApiError(data.error || "Не удалось выполнить запрос.", r.status);
  return data;
}
export const date = (s: any) =>
  String(s).startsWith("1970-01-01")
    ? "Дата неизвестна"
    : s
      ? new Date(s).toLocaleDateString("ru-RU", {
          day: "numeric",
          month: "short",
          year: "numeric",
        })
      : "Ещё не было";
export const status: Record<string, string> = {
  pending: "Ожидает анализа",
  queued: "В очереди",
  running: "В процессе",
  complete: "Готово",
  failed: "Ошибка",
  cancelled: "Отменено",
  opening: "Дебют",
  middlegame: "Миттельшпиль",
  endgame: "Эндшпиль",
  inaccuracy: "Неточность",
  mistake: "Ошибка",
  blunder: "Зевок",
  bullet: "Пуля",
  blitz: "Блиц",
  rapid: "Рапид",
  daily: "Заочные",
  other: "Другой",
  insufficient: "Недостаточно сопоставимых данных",
  persistent: "Повторяется",
  emerging: "Появилась недавно",
  improving: "Частота снизилась",
  "not-observed": "Не наблюдалась недавно",
};
