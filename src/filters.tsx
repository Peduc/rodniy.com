import { useImperativeHandle, useRef, useState } from "react";
import { api, status } from "./api";

export type GameFilters = Partial<
  Record<"color" | "time" | "phase" | "category" | "opening" | "from" | "to", string>
>;
const colors = { "": "Оба цвета", w: "Белыми", b: "Чёрными" };
const controls = {
  "": "Все контроли",
  bullet: status.bullet,
  blitz: status.blitz,
  rapid: status.rapid,
  daily: status.daily,
  other: status.other,
};
const phases = {
  "": "Вся партия",
  opening: status.opening,
  middlegame: status.middlegame,
  endgame: status.endgame,
};
const categories = {
  "": "Все ошибки",
  "evaluation-loss": "Потеря оценки",
  "missed-mate": "Упущенный мат",
  "allowed-mate": "Допущенный мат",
};
const presets = [7, 30, 90, 365];

function interval(days: number) {
  const now = new Date();
  const to = now.toISOString().slice(0, 10);
  now.setUTCDate(now.getUTCDate() - days + 1);
  return { from: now.toISOString().slice(0, 10), to };
}
function compact(values: GameFilters) {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v));
}
const short = (iso?: string) => iso?.split("-").reverse().join(".");
const choices = (map: Record<string, string>) =>
  Object.entries(map).map(([key, label]) => (
    <option key={key} value={key}>
      {label}
    </option>
  ));

export function Filters({ value, setValue, ref }: {
  value: GameFilters;
  setValue: (next: GameFilters) => void;
  ref?: React.Ref<{ open: () => void }>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState<GameFilters>({});
  const [openings, setOpenings] = useState<string[]>();
  const [failed, setFailed] = useState(false);
  const edit = (key: keyof GameFilters) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft({ ...draft, [key]: event.target.value });
  const update = (patch: GameFilters) => setValue(compact({ ...value, ...patch }));
  const hasDates = value.from || value.to;
  const period = hasDates
    ? (presets.find((n) => interval(n).from === value.from && interval(n).to === value.to) ?? "custom")
    : "";
  const dates =
    value.from && value.to
      ? short(value.from) + " – " + short(value.to)
      : value.from
        ? "С " + short(value.from)
        : "По " + short(value.to);
  const chips: [keyof GameFilters, string][] = [
    ["phase", status[value.phase || ""]],
    ["opening", value.opening || ""],
    ["category", categories[value.category as keyof typeof categories]],
  ];
  const active = Object.values(value).some(Boolean);
  useImperativeHandle(ref, () => ({ open }));
  function open() {
    setDraft(value);
    dialog.current?.showModal();
    if (!openings) {
      setFailed(false);
      api("/opening-names")
        .then(setOpenings)
        .catch(() => setFailed(true));
    }
  }
  return (
    <div className="game-filters">
      <div className="filter-bar">
        <div className="filter-color" role="group" aria-label="Цвет фигур">
          {Object.entries(colors).map(([key, label]) => (
            <button
              type="button"
              key={key}
              aria-pressed={(value.color || "") === key}
              onClick={() => update({ color: key })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="period-select">
          <svg
            width="17"
            height="17"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <rect x="3" y="5" width="18" height="16" rx="3" />
            <path d="M7 3v4m10-4v4M3 10h18" />
          </svg>
          <select
            aria-label="Период"
            value={period}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "edit") {
                open();
                return;
              }
              update(v ? interval(Number(v)) : { from: "", to: "" });
            }}
          >
            <option value="">Всё время</option>
            {presets.map((n) => (
              <option key={n} value={n}>
                {n} дней
              </option>
            ))}
            {period === "custom" && (
              <option value="custom" disabled>
                Свои даты
              </option>
            )}
            <option value="edit">Свой период…</option>
          </select>
        </div>
        <select
          className="control-select"
          aria-label="Контроль времени"
          value={value.time || ""}
          onChange={(e) => update({ time: e.target.value })}
        >
          {choices(controls)}
        </select>
        <button
          className="more-filters"
          aria-label="Фильтры"
          type="button"
          aria-haspopup="dialog"
          onClick={open}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M3 7h3m6 0h9M3 17h9m6 0h3" />
            <circle cx="9" cy="7" r="3" />
            <circle cx="15" cy="17" r="3" />
          </svg>
          Фильтры
        </button>
      </div>
      {active && (
        <div className="filter-selection">
          {period === "custom" && (
            <button aria-label={"Убрать период " + dates} onClick={() => update({ from: "", to: "" })}>
              {dates} <span aria-hidden="true">×</span>
            </button>
          )}
          {chips.map(
            ([k, v]) =>
              v && (
                <button key={k} aria-label={"Убрать фильтр «" + v + "»"} onClick={() => update({ [k]: "" })}>
                  {v} <span aria-hidden="true">×</span>
                </button>
              ),
          )}
          <button className="text-button" onClick={() => setValue({})}>
            Сбросить фильтры
          </button>
        </div>
      )}
      <dialog
        ref={dialog}
        className="filter-dialog"
        aria-labelledby="filter-title"
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setValue(compact(draft));
            dialog.current?.close();
          }}
        >
          <div className="filter-heading">
            <h2 id="filter-title">Фильтры</h2>
            <button
              type="button"
              className="text-button"
              aria-label="Закрыть фильтры"
              onClick={() => dialog.current?.close()}
            >
              ×
            </button>
          </div>
          <div className="filter-fields">
            <label>
              С даты
              <input
                type="date"
                value={draft.from || ""}
                max={draft.to || undefined}
                onChange={edit("from")}
              />
            </label>
            <label>
              По дату
              <input type="date" value={draft.to || ""} min={draft.from || undefined} onChange={edit("to")} />
            </label>
            <label>
              Цвет фигур
              <select value={draft.color || ""} onChange={edit("color")}>
                {choices(colors)}
              </select>
            </label>
            <label>
              Контроль времени
              <select value={draft.time || ""} onChange={edit("time")}>
                {choices(controls)}
              </select>
            </label>
            <label>
              Стадия партии
              <select value={draft.phase || ""} onChange={edit("phase")}>
                {choices(phases)}
              </select>
            </label>
            <label>
              Тип ошибки
              <select value={draft.category || ""} onChange={edit("category")}>
                {choices(categories)}
              </select>
            </label>
            <label className="opening-select">
              Дебют
              {failed ? (
                <input
                  placeholder="Название или ECO"
                  value={draft.opening || ""}
                  onChange={edit("opening")}
                />
              ) : (
                <select value={draft.opening || ""} onChange={edit("opening")} disabled={!openings}>
                  <option value="">{openings ? "Все дебюты" : "Загрузка…"}</option>
                  {draft.opening && !openings?.includes(draft.opening) && <option>{draft.opening}</option>}
                  {openings?.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                </select>
              )}
            </label>
          </div>
          <div className="filter-actions">
            <button type="button" className="text-button" onClick={() => setDraft({})}>
              Сбросить
            </button>
            <button type="submit" className="primary">
              Применить
            </button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
