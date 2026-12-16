import { useEffect, useState } from "react";
import { api } from "./api";
export function PersonalBranches({ id, name, onTrain }: any) {
  const [data, setData] = useState<any>(null);
  const [depth, setDepth] = useState(3);
  const [error, setError] = useState("");
  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError("");
    api(`/repertoires/${id}/personal`, { depth })
      .then((r) => {
        if (!cancelled) setData(r);
      })
      .catch((e) => {
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
    };
  }, [id, depth]);
  const first = data?.branches[0];
  const prefix = first ? first.sans.length - depth : 0;
  const moves = (sans: string[], offset = 0) =>
    sans
      .map((san, i) => {
        const ply = i + offset;
        return (
          (ply % 2 === 0
            ? Math.floor(ply / 2) + 1 + ". "
            : i === 0
              ? Math.floor(ply / 2) + 1 + "… "
              : "") + san
        );
      })
      .join(" ");
  return (
    <details
      className="panel personal-branches"
      open={!window.matchMedia("(max-width: 850px)").matches}
    >
      <summary title={name}>Частые варианты из моих партий</summary>
      <div className="personal-head">
        <span className="subtle">
          {name}
          {data && " · партий: " + data.total}
        </span>
        <select
          aria-label="Глубина развилки"
          value={depth}
          onChange={(e) => setDepth(Number(e.target.value))}
        >
          <option value={3}>3 полухода</option>
          <option value={5}>5 полуходов</option>
          <option value={7}>7 полуходов</option>
        </select>
      </div>
      {error ? (
        <p role="alert">{error}</p>
      ) : !data ? (
        <p role="status">Собираем варианты…</p>
      ) : first ? (
        <>
          {prefix > 0 && (
            <div className="personal-root">
              {moves(first.sans.slice(0, prefix))}
            </div>
          )}
          <div className="personal-branch-list">
            {data.branches.slice(0, 20).map((b: any) => {
              const sequence = moves(b.sans.slice(prefix), prefix);
              const percent =
                (100 * b.frequency).toLocaleString("ru-RU", {
                  maximumFractionDigits: 1,
                }) + "%";
              return (
                <div className="personal-line" key={b.path.join(" ")}>
                  <strong>{sequence}</strong>
                  <span title={"Партий: " + b.games + " из " + data.total}>
                    {percent} <small>({b.games})</small>
                  </span>
                  <PlayButton
                    label={"Тренировать вариант " + sequence}
                    onClick={() => onTrain(b)}
                  />
                </div>
              );
            })}
          </div>
          <small className="subtle">
            Доля среди ваших партий в этой позиции. В скобках — число партий.
          </small>
        </>
      ) : (
        <p className="subtle">Нет партий на этой глубине.</p>
      )}
    </details>
  );
}

export function PlayButton({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      className="line-play"
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
        <path
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          fill="none"
          d="M4 2.5 13 8 4 13.5Z"
        />
      </svg>
    </button>
  );
}
