import { useEffect, useState } from "react";
import type { openingDecisions } from "../shared/decisions";
import { api } from "./api";
import { PlayButton } from "./personal-branches";

type Decision = ReturnType<typeof openingDecisions>[number];
function rate(item: Decision) {
  return item.analyzed
    ? Math.round((100 * item.best) / item.analyzed) + "%"
    : "—";
}
export function Decisions({
  id,
  onTrain,
}: {
  id: string;
  onTrain: (path: string[]) => void;
}) {
  const [items, setItems] = useState<Decision[]>();
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api("/repertoires/" + id + "/decisions")
      .then((data) => {
        if (active) setItems(data);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [id]);
  return (
    <section className="panel decisions">
      <div className="panel-heading">
        <h3>Мои решения в ключевых развилках</h3>
        <span className="badge">Stockfish</span>
      </div>
      <p className="subtle">
        Процент совпадений с лучшим ходом Stockfish в разобранных партиях.
        Другие хорошие ходы не считаются ошибками.
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : !items ? (
        <p>Собираем позиции…</p>
      ) : !items.length ? (
        <p>В ваших партиях пока нет ответов в этом дебюте.</p>
      ) : (
        <div className="decision-list">
          {items.map((item) => {
            const key = item.path.join(" ");
            const sequence = item.sans
              .map((san, i) => (i % 2 ? "" : i / 2 + 1 + ". ") + san)
              .join(" ");
            return (
              <div className="decision" key={key}>
                <details>
                  <summary>
                    <span className="decision-sequence">{sequence}</span>
                    <span>
                      Чаще всего <b>{item.choices[0].san}</b>
                    </span>
                    <span>
                      Stockfish <b>{item.recommendations[0]?.[0] ?? "—"}</b>
                    </span>
                    <span className="decision-score">
                      {item.analyzed ? (
                        <>
                          <b>{rate(item)}</b> · {item.best} из {item.analyzed}
                        </>
                      ) : (
                        "Нет анализа"
                      )}
                      {item.errors > 0 && <small>Ошибок: {item.errors}</small>}
                    </span>
                  </summary>
                  <div className="decision-detail">
                    <p>
                      Партий в позиции — {item.games}. Проверено —{" "}
                      {item.analyzed}. С неточностями и ошибками — {item.errors}
                      .
                    </p>
                    {item.analyzed > 0 && (
                      <p>
                        Рекомендации Stockfish —{" "}
                        {item.recommendations
                          .map(([san, n]) => san + " (" + n + ")")
                          .join(", ")}
                        .
                      </p>
                    )}
                    <table>
                      <thead>
                        <tr>
                          <th>Мой ход</th>
                          <th>Партий</th>
                          <th>Проверено</th>
                          <th>Лучший</th>
                          <th>Ошибок</th>
                        </tr>
                      </thead>
                      <tbody>
                        {item.choices.map((c) => (
                          <tr key={c.san}>
                            <th>{c.san}</th>
                            <td data-label="Партий">{c.games}</td>
                            <td data-label="Проверено">{c.analyzed}</td>
                            <td data-label="Лучший">
                              {c.analyzed ? c.best : "—"}
                            </td>
                            <td data-label="Ошибок">
                              {c.analyzed ? c.errors : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
                <PlayButton
                  label={"Тренироваться после " + sequence}
                  onClick={() => onTrain(item.path)}
                />
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
