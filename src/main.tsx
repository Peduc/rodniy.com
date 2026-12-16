import { MobileNav } from "./MobileNav";
import { OpeningRush } from "./rush";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Chess } from "chess.js";
import { Board } from "./Board";
import { api, ApiError, date, status } from "./api";
import { Games, Review, GameDetail } from "./games";
import { Repertoire } from "./repertoire";
import "./style.css";
const tabs = [
  ["overview", "Обзор", "◫"],
  ["games", "Партии и анализ", "♙"],
  ["review", "Работа над ошибками", "◎"],
  ["repertoire", "Мой репертуар", "⑂"],
  ["training", "Тренировка", "▷"],
  ["rush", "Дебютный раш", "⚡"],
  ["settings", "Настройки", "⚙"],
];
function App() {
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem("rodniy-theme") === "light"
        ? "light"
        : "dark";
    } catch {
      return "dark";
    }
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem("rodniy-theme", theme);
    } catch {}
  }, [theme]);
  const themeToggle = (
    <button
      type="button"
      className="theme-toggle"
      aria-label={
        theme === "dark" ? "Включить светлую тему" : "Включить тёмную тему"
      }
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
    >
      {theme === "dark" ? "☀ Светлая тема" : "☾ Тёмная тема"}
    </button>
  );
  const [session, setSession] = useState<any>(null),
    [tab, setTab] = useState("overview"),
    [error, setError] = useState(""),
    [password, setPassword] = useState(""),
    [target, setTarget] = useState<any>(null),
    [settings, setSettings] = useState<any>(null),
    [jobs, setJobs] = useState<any[]>([]),
    [sync, setSync] = useState<any>(null),
    [filters, setFilters] = useState<any>({}),
    [busy, setBusy] = useState(false);
  const fail = (e: any) => setError(e.message || String(e));
  function navigate(t: string, data?: any) {
    if (t !== tab || data || target)
      history.pushState({ section: t, data }, "");
    window.scrollTo(0, 0);
    setTab(t);
    setTarget(data || null);
    setError("");
  }
  useEffect(() => {
    function back() {
      const state = history.state;
      setTab(state?.section || "overview");
      setTarget(state?.data || null);
      setError("");
    }
    back();
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  async function logout() {
    try {
      await api("/logout");
      setSession({ authenticated: false, configured: true });
      setPassword("");
    } catch (e) { fail(e); }
  }
  const [reconnecting, setReconnecting] = useState(false);
  const [revision, setRevision] = useState(0);
  const refresh = () => setRevision(n => n + 1);
  const working = sync?.active > 0 || ["queued", "running"].includes(sync?.import?.status);
  const details = tab === "settings";
  useEffect(() => {
    if (session && !session.authenticated) return;
    let stopped = false, pending = false, failures = 0, timer: number;
    async function poll() {
      if (pending || stopped || document.hidden) return;
      clearTimeout(timer);
      pending = true;
      let delay = 60000;
      try {
        if (!session) {
          const current = await api("/session", undefined, "GET", 15000);
          if (!stopped) setSession(current);
        } else {
          const read = (path: string) => api(path, undefined, "GET", 15000);
          const [progress, profile, recent] = await Promise.all([
            read("/sync-status"),
            details || !settings ? read("/settings") : null,
            details ? read("/jobs") : null,
          ]);
          if (stopped) return;
          setSync(progress);
          if (profile) setSettings(profile);
          if (recent) setJobs(recent);
          if (progress.active || ["queued","running"].includes(progress.import?.status) || details)
            delay = 5000;
        }
        failures = 0;
        if (!stopped) setReconnecting(false);
      } catch (e) {
        if (stopped) return;
        if (e instanceof ApiError && e.status === 401) {
          setReconnecting(false);
          setSession(null);
          return;
        }
        failures++;
        delay = Math.min(30000, 2000 * 2 ** (failures - 1));
        if (failures >= 2) setReconnecting(true);
      } finally {
        pending = false;
        if (!stopped) timer = window.setTimeout(poll, delay);
      }
    }
    void poll();
    document.addEventListener("visibilitychange", poll);
    window.addEventListener("online", poll);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener("online", poll);
    };
  }, [session, details, revision, !!settings]);
  if (!session)
    return (
      <div className="app-loading" role="status">
        Rodniy / Chess · {reconnecting ? "Восстанавливаем связь…" : "Загружаем мастерскую…"}
      </div>
    );
  if (!session.authenticated)
    return (
      <div className="login">
        <div className="login-art">
          <div className="brand">
            <span>♞</span> Rodniy / Chess
          </div>
          <h1>
            Каждая партия —<br />
            <em>следующий шаг.</em>
          </h1>
          <p>
            Изучайте свои решения. Собирайте репертуар.
            <br />
            Возвращайтесь к доске с пониманием.
          </p>
          <Board fen={new Chess().fen()} />
          <span className="eyebrow">ЛИЧНАЯ ШАХМАТНАЯ МАСТЕРСКАЯ</span>
        </div>
        <form
          className="login-form"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await api("/login", { password });
              setSession(await api("/session"));
              setError("");
            } catch (e) {
              fail(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          {themeToggle}
          <span className="eyebrow">ДОБРО ПОЖАЛОВАТЬ</span>
          <h2>
            Ваша игра.
            <br />
            Ваш путь.
          </h2>
          <p>Войдите, чтобы продолжить изучение партий и сохранить прогресс.</p>
          <label>
            Пароль владельца
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="primary" disabled={busy || !session?.configured}>
            {busy ? "Входим…" : "Открыть мастерскую →"}
          </button>
          {session && !session.configured && (
            <p className="notice">
              Сначала настройте пароль владельца на сервере. Инструкция
              находится в README проекта.
            </p>
          )}
          {error && (
            <p role="alert" className="error">
              {error}
            </p>
          )}
          <small>
            Личное пространство. Данные партий и прогресс защищены паролем.
          </small>
        </form>
      </div>
    );
  return (
    <div className="layout">
      <aside>
        <button className="brand" onClick={() => navigate("overview")}>
          <span>♞</span>
          <div>
            Rodniy / Chess<small>Шахматная мастерская</small>
          </div>
        </button>
        <div className="sidebar-caption">ВАША ПРАКТИКА</div>
        <nav>
          {tabs.map(([id, label, icon]) => (
            <button
              key={id}
              className={tab === id ? "active" : ""}
              onClick={() => navigate(id)}
            >
              <span>{icon}</span>
              {label}
              {id === "review" && <i>↗</i>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <span className="small-dot" /> Личное пространство
          <p>{settings?.owner || "Аккаунт ещё не подключён"}</p>
          <button
            className="text-button"
            onClick={logout}
          >
            Выйти ↗
          </button>
        </div>
      </aside>
      <main className={tab === "training" ? "practice-page" : tab === "rush" ? "rush-page" : undefined}>
        <header>
          <div>
            <span className="breadcrumb">
              Мастерская <span>/</span> {tabs.find((t) => t[0] === tab)?.[1]}
            </span>
          </div>
          <div className="header-actions">
            <span className="header-date">{date(Date.now())}</span>
            {themeToggle}
          </div>
        </header>
        {error && (
          <div className="error global" role="alert">
            {error}
            <button aria-label="Закрыть" onClick={() => setError("")}>
              ×
            </button>
          </div>
        )}
        {reconnecting && <p className="notice" role="status">Восстанавливаем связь. Обновим данные автоматически.</p>}
        {tab === "overview" && (
          <Overview
            navigate={navigate}
            fail={fail}
            filters={filters}
            setFilters={setFilters}
          />
        )}
        {tab === "games" &&
          (target?.gameId ? (
            <GameDetail
              id={target.gameId}
              initialPly={target.ply}
              navigate={navigate}
              fail={fail}
            />
          ) : (
            <Games
              filters={filters}
              setFilters={setFilters}
              navigate={navigate}
              fail={fail}
            />
          ))}
        {tab === "review" && (
          <Review
            filters={filters}
            setFilters={setFilters}
            navigate={navigate}
            fail={fail}
          />
        )}
        {(tab === "repertoire" || tab === "training") && (
          <Repertoire
            training={tab === "training"}
            target={target}
            fail={fail}
            navigate={navigate}
          />
        )}
        {tab === "rush" && <OpeningRush />}
        {tab === "settings" && settings && (
          <Settings
            value={settings}
            jobs={jobs}
            refresh={refresh}
            fail={fail}
          />
        )}
        {sync && (sync.import || sync.games.total > 0) && (
          <section className={working || sync.import?.status === "failed" ? "sync-status busy" : "sync-status"} aria-label="Синхронизация партий">
            <div className="sync-heading">
              <strong>
                {sync.import?.status === "running" ||
                sync.import?.status === "queued"
                  ? "Загружаем партии с Chess.com"
                  : sync.active > 0
                    ? "Анализируем ваши партии"
                    : sync.import?.status === "failed"
                      ? "Не удалось загрузить архив"
                      : `Партий: ${sync.games.total} · Разобрано: ${sync.games.done}`}
              </strong>
              <button onClick={() => navigate("settings")}>Подробнее →</button>
            </div>
            <div className="sync-stages">
              <div>
                <span>
                  Загружено партий: <b>{sync.games.total}</b>
                </span>
                {sync.import && (
                  <>
                    <progress
                      aria-label="Загрузка месячных архивов"
                      max={sync.import.total || 1}
                      value={sync.import.progress}
                    />
                    <small>
                      {sync.import.status === "complete"
                        ? "Архив загружен"
                        : sync.import.status === "failed"
                          ? "Ошибка загрузки — откройте подробности"
                          : sync.import.status === "cancelled"
                            ? "Загрузка отменена"
                            : `Месяцев обработано: ${sync.import.progress} из ${sync.import.total || "…"}`}
                    </small>
                  </>
                )}
              </div>
              <div>
                <span>
                  Разобрано:{" "}
                  <b>
                    {sync.games.done} из {sync.games.total}
                  </b>
                </span>
                <progress
                  aria-label="Анализ партий"
                  max={sync.games.total || 1}
                  value={sync.games.done}
                />
                <small>
                  {sync.active > 0
                    ? `В очереди и в работе: ${sync.active}`
                    : sync.games.total > 0 &&
                        sync.games.done === sync.games.total
                      ? "Все партии разобраны"
                      : "Ожидают анализа: " +
                        (sync.games.total - sync.games.done)}
                  {sync.games.failed > 0
                    ? ` · С ошибкой: ${sync.games.failed}`
                    : ""}
                </small>
              </div>
            </div>
          </section>
        )}
        <footer>
          Rodniy / Chess <span>Осмысленная практика. Ход за ходом.</span>
          <a href="/chess/pieces/cburnett/credits.html" target="_blank" rel="noreferrer">Фигуры: Cburnett · CC BY-SA 3.0</a>
        </footer>
      </main>
      <MobileNav tab={tab} tabs={tabs} navigate={navigate} logout={logout} />
    </div>
  );
}
export function Filters({
  value,
  setValue,
}: {
  value: any;
  setValue: (x: any) => void;
}) {
  const update = (key: string, v: string) => setValue({ ...value, [key]: v });
  const [expanded, setExpanded] = useState(false);
  const count = Object.values(value).filter(Boolean).length;
  return (
    <>
    <button className="filter-toggle" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      Фильтры{count ? " · " + count : ""} {expanded ? "−" : "+"}
    </button>
    <div className={expanded ? "filters expanded" : "filters"}>
      <label>
        С даты
        <input
          type="date"
          value={value.from || ""}
          onChange={(e) => update("from", e.target.value)}
        />
      </label>
      <label>
        По дату
        <input
          type="date"
          value={value.to || ""}
          onChange={(e) => update("to", e.target.value)}
        />
      </label>
      <label>
        Контроль
        <select
          value={value.time || ""}
          onChange={(e) => update("time", e.target.value)}
        >
          <option value="">Все контроли</option>
          {["bullet", "blitz", "rapid", "daily", "other"].map((t) => (
            <option key={t} value={t}>
              {status[t]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Цвет
        <select
          value={value.color || ""}
          onChange={(e) => update("color", e.target.value)}
        >
          <option value="">Оба цвета</option>
          <option value="w">Белые</option>
          <option value="b">Чёрные</option>
        </select>
      </label>
      <label>
        Стадия
        <select
          value={value.phase || ""}
          onChange={(e) => update("phase", e.target.value)}
        >
          <option value="">Вся партия</option>
          {["opening", "middlegame", "endgame"].map((t) => (
            <option key={t} value={t}>
              {status[t]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Дебют
        <input
          placeholder="Название или ECO"
          value={value.opening || ""}
          onChange={(e) => update("opening", e.target.value)}
        />
      </label>
      <label>
        Тип
        <select
          value={value.category || ""}
          onChange={(e) => update("category", e.target.value)}
        >
          <option value="">Все ошибки</option>
          <option value="evaluation-loss">Потеря оценки</option>
          <option value="missed-mate">Упущенный мат</option>
          <option value="allowed-mate">Допущенный мат</option>
        </select>
      </label>
      <button className="text-button" onClick={() => setValue({})}>
        Сбросить
      </button>
    </div>
    </>
  );
}
export function PageTitle({
  eyebrow,
  title,
  children,
  action,
}: {
  eyebrow: string;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-title">
      <div>
        <span className="eyebrow">{eyebrow}</span>
        <h1>{title}</h1>
        {children && <p>{children}</p>}
      </div>
      {action}
    </div>
  );
}
export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <span>♙</span>
      <h3>{title}</h3>
      <p>{children}</p>
      {action}
    </div>
  );
}
function Overview({ navigate, fail, filters, setFilters }: any) {
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    api("/stats?" + new URLSearchParams(filters))
      .then(setData)
      .catch(fail);
  }, [JSON.stringify(filters)]);
  return (
    <>
      <PageTitle
        eyebrow="ВИДЕТЬ БОЛЬШЕ. ИГРАТЬ ЛУЧШЕ."
        title="Ваша игра в перспективе"
        action={
          <button className="primary" onClick={() => navigate("training")}>
            Начать тренировку ↗
          </button>
        }
      >
        Прошлые решения становятся планом следующей победы.
      </PageTitle>
      <div className="hero">
        <div>
          <span className="eyebrow">НЕ ПРОСТО ЕЩЁ ОДНА ПАРТИЯ</span>
          <h2>
            Замечайте закономерности.
            <br />
            <em>Меняйте свою игру.</em>
          </h2>
          <p>
            Разбор ваших партий и дебютный репертуар —<br />в одном пространстве
            для спокойной практики.
          </p>
          <button onClick={() => navigate("games")}>
            Перейти к партиям <span>→</span>
          </button>
        </div>
        <div className="hero-chess" aria-hidden="true">
          <span>♞</span>
          <div className="hero-caption">01 / АНАЛИЗ → ПРАКТИКА</div>
        </div>
      </div>
      <Filters value={filters} setValue={setFilters} />
      <div className="metrics">
        {[
          [
            "Партий в выборке",
            data?.games ?? "—",
            "Реальные импортированные партии",
          ],
          [
            "Изучено позиций",
            data?.analyzed ?? "—",
            `Из ${data?.moves ?? 0} ваших ходов`,
          ],
          [
            "Ошибок на 100 ходов",
            data?.analyzed
              ? ((100 * data.mistakes) / data.analyzed).toFixed(1)
              : "—",
            "Только проанализированные ходы",
          ],
          [
            "Покрытие анализа",
            data?.moves
              ? Math.round((100 * data.analyzed) / data.moves) + "%"
              : "—",
            "Учитывайте перед сравнением",
          ],
        ].map(([title, value, note], i) => (
          <button
            className="metric"
            key={title}
            onClick={() => navigate(i === 2 ? "review" : "games")}
          >
            <small>
              {title} <span>↗</span>
            </small>
            <strong>{value}</strong>
            <p>{note}</p>
          </button>
        ))}
      </div>
      <div className="two-col">
        <section className="panel">
          <div className="panel-heading">
            <div>
              <span className="eyebrow">ДИНАМИКА</span>
              <h3>Решения со временем</h3>
            </div>
            <span className="badge">Ошибок / 100 ходов</span>
          </div>
          {data?.series.length ? (
            <>
              <div className="chart">
                {data.series.map((m: any) => (
                  <button
                    title={`${m.month}: ${m.mistakes} ошибок, ${m.analyzed} ходов, покрытие ${Math.round(m.coverage * 100)}%`}
                    key={m.month}
                    onClick={() => {
                      setFilters({
                        ...filters,
                        from: m.month + "-01",
                        to: new Date(
                          Number(m.month.slice(0, 4)),
                          Number(m.month.slice(5, 7)),
                          0,
                          12,
                        ).toLocaleDateString("sv-SE"),
                      });
                      navigate("review");
                    }}
                  >
                    <span>{m.rate.toFixed(1)}</span>
                    <i
                      style={{
                        height: Math.max(
                          4,
                          (m.rate /
                            Math.max(
                              ...data.series.map((x: any) => x.rate),
                              1,
                            )) *
                            130,
                        ),
                      }}
                    />
                    <small>{m.month}</small>
                  </button>
                ))}
              </div>
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Месяц</th>
                      <th>Партий</th>
                      <th>Ошибок / тяжёлых</th>
                      <th>Изучено ходов</th>
                      <th>Покрытие</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.series.map((m: any) => (
                      <tr key={m.month}>
                        <td>{m.month}</td>
                        <td>{m.games}</td>
                        <td>
                          {m.mistakes} / {m.severe}
                        </td>
                        <td>
                          {m.analyzed} / {m.moves}
                        </td>
                        <td>{Math.round(m.coverage * 100)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="subtle">
                Нажмите на месяц, чтобы открыть позиции. Высота столбца —
                частота ошибок, а не их число.
              </p>
            </>
          ) : (
            <Empty
              title="Здесь появится ваша история"
              action={
                <button
                  className="primary"
                  onClick={() => navigate("settings")}
                >
                  Подключить Chess.com →
                </button>
              }
            >
              Импортируйте партии. Движок изучит их по порядку, от ранних к
              новым.
            </Empty>
          )}
        </section>
        <section className="panel dark-panel">
          <span className="eyebrow">ОСОЗНАННОЕ ПОВТОРЕНИЕ</span>
          <h2>
            Знать ход.
            <br />
            <em>Понимать идею.</em>
          </h2>
          <p>
            Восемь дебютов, отдельные репертуары за белых и чёрных. Изучайте
            планы и проверяйте себя на доске.
          </p>
          <div className="opening-pills">
            <span>Понциани</span>
            <span>Французская</span>
            <span>Лондон</span>
            <span>+5 дебютов</span>
          </div>
          <button onClick={() => navigate("repertoire")}>
            Открыть репертуар →
          </button>
        </section>
      </div>
      <section className="panel problem-breakdown">
        <h3>Где возникают проблемы</h3>
        <p className="subtle">По уже проанализированным ходам. По мере завершения анализа распределение обновляется при открытии обзора.</p>
        <div className="problem-splits">
          {([['color', 'По цвету'], ['phase', 'По стадии партии'], ['tactics', 'Тактические мотивы']] as const).map(([dimension, title]) => (
            <section key={dimension}>
              <h3>{title}</h3>
              {data?.breakdown?.[dimension]?.length ? data.breakdown[dimension].map((group: any) => {
                const names: Record<string, string> = { w: 'Белыми', b: 'Чёрными', opening: 'Дебют', middlegame: 'Миттельшпиль', endgame: 'Эндшпиль' };
                const percent = dimension === 'tactics' ? group.count * 100 / Math.max(1, data.mistakes) : group.rate;
                return <div className="problem-group" key={group.key}>
                  <div><strong>{names[group.key] || group.label || group.key}</strong><b>{group.count}</b></div>
                  <progress max="100" value={percent} />
                  <small>{percent.toLocaleString('ru-RU', { maximumFractionDigits: 1 })}{dimension === 'tactics' ? '% проблемных позиций' : ` ошибки на 100 ходов · изучено ${group.analyzed} из ${group.total}`}</small>
                  {group.examples.length > 0 && <div className="problem-examples">{group.examples.map((example: any, i: number) => <button key={`${example.gameId}:${example.ply}`} onClick={() => navigate('games', { gameId: example.gameId, ply: example.ply })}>Пример {i + 1} ↗</button>)}</div>}
                </div>;
              }) : <p className="subtle">Данные появятся после анализа.</p>}
            </section>
          ))}
        </div>
        <p className="subtle">Мотивы распознаются в первых шести полуходах вариантов Stockfish. Это найденные тактические признаки, а не доказанная причина ошибки. В одной позиции может быть несколько мотивов; нераспознанные показаны отдельно.</p>
      </section>
    </>
  );
}
function Settings({ value, jobs, refresh, fail }: any) {
  const [owner, setOwner] = useState(value.owner),
    [analysis, setAnalysis] = useState(value.analysis),
    [message, setMessage] = useState(""),
    [pgn, setPgn] = useState("");
  const act = async (f: () => Promise<any>, text: string) => {
    try {
      await f();
      setMessage(text);
      refresh();
    } catch (e) {
      fail(e);
    }
  };
  return (
    <>
      <PageTitle eyebrow="ВАШЕ ПРОСТРАНСТВО" title="Настройки и импорт">
        Подключите историю партий и выберите глубину изучения.
      </PageTitle>
      {message && (
        <p role="status" className="notice">
          {message}
        </p>
      )}
      <div className="two-col">
        <section className="panel">
          <h3>Партии Chess.com</h3>
          <p className="subtle">
            Импорт завершённых партий стандартных шахмат, от ранних к новым.
            Повторная синхронизация не создаёт дубликаты. Независимый проект, не
            связанный с Chess.com.
          </p>
          <label>
            Имя пользователя или ссылка
            <input
              value={owner}
              onChange={(e) => setOwner(e.target.value)}
              placeholder="chess.com/member/…"
            />
          </label>
          <button
            className="primary"
            onClick={() =>
              act(
                () => api("/import", { owner }),
                "Импорт поставлен в очередь.",
              )
            }
          >
            Синхронизировать партии
          </button>
          <label className="auto-sync">
            <input type="checkbox" checked={value.sync.enabled}
              onChange={e => {
                const enabled = e.target.checked;
                act(() => api("/auto-sync", { enabled }, "PUT"), enabled ? "Автозагрузка включена." : "Автозагрузка выключена.");
              }} />
            Проверять новые партии каждые 6 часов
          </label>
          <p className="subtle">
            {value.lastSync && <>Последняя загрузка · {new Date(value.lastSync).toLocaleString("ru-RU", {dateStyle:"short", timeStyle:"short"})}<br /></>}
            {value.sync.enabled && (value.sync.next ?
              (value.sync.next <= Date.now() ? "Проверка при освобождении очереди" : "Следующая проверка · " + new Date(value.sync.next).toLocaleString("ru-RU", {dateStyle:"short", timeStyle:"short"}))
              : "Для запуска нажмите «Синхронизировать партии».")}
          </p>
          <hr />
          <h3>Или загрузите PGN</h3>
          <input
            aria-label="Файл PGN"
            type="file"
            accept=".pgn,.txt"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (f) setPgn(await f.text());
            }}
          />
          <textarea
            placeholder="Вставьте PGN с заголовками White, Black, Result и Date"
            value={pgn}
            onChange={(e) => setPgn(e.target.value)}
          />
          <button
            onClick={async () => {
              try {
                const r = await api("/import/pgn", { owner, pgn });
                setMessage(
                  `Добавлено: ${r.results.filter((x: any) => x.id && !x.duplicate).length}. Дубликатов: ${r.results.filter((x: any) => x.duplicate).length}. Неподдерживаемых вариантов: ${r.results.filter((x: any) => x.excluded === "unsupported-variant").length}. Незавершённых: ${r.results.filter((x: any) => x.excluded === "unfinished").length}. Чужих партий: ${r.results.filter((x: any) => x.excluded === "different-owner").length}. Ошибок PGN: ${r.results.filter((x: any) => x.error).length}.`,
                );
                refresh();
              } catch (e) {
                fail(e);
              }
            }}
          >
            Импортировать PGN
          </button>
        </section>
        <section className="panel">
          <h3>Как анализировать партии</h3>
          <p className="subtle">
            Начните с обычного анализа. Программа сама найдёт ошибки и покажет,
            какие ходы стоило сыграть.
          </p>
          <label>
            Качество анализа
            <select
              value={
                analysis.screenNodes === 20000 &&
                analysis.deepNodes === 200000 &&
                analysis.mode === "screen"
                  ? "normal"
                  : analysis.screenNodes === 10000 &&
                      analysis.deepNodes === 50000 &&
                      analysis.mode === "screen"
                    ? "fast"
                    : analysis.screenNodes === 20000 &&
                        analysis.deepNodes === 500000 &&
                        analysis.mode === "deep"
                      ? "thorough"
                      : "custom"
              }
              onChange={(e) => {
                const presets: Record<string, any> = {
                  fast: {
                    mode: "screen",
                    screenNodes: 10000,
                    deepNodes: 50000,
                  },
                  normal: {
                    mode: "screen",
                    screenNodes: 20000,
                    deepNodes: 200000,
                  },
                  thorough: {
                    mode: "deep",
                    screenNodes: 20000,
                    deepNodes: 500000,
                  },
                };
                if (presets[e.target.value])
                  setAnalysis({ ...analysis, ...presets[e.target.value] });
              }}
            >
              <option value="fast">Быстрый — для первого знакомства</option>
              <option value="normal">Обычный — рекомендуется</option>
              <option value="thorough">
                Тщательный — для подробного разбора
              </option>
              <option value="custom" disabled>
                Свои настройки
              </option>
            </select>
          </label>
          <p className="subtle">
            Быстрый режим тратит меньше времени, но может пропустить ошибки.
            Обычный подробнее проверяет подозрительные ходы. Тщательный подробно
            проверяет каждый ваш ход и занимает больше времени.
          </p>
          <details>
            <summary>Дополнительные настройки</summary>
            <p className="subtle">
              Эти параметры можно оставить без изменений. Узлы — объём поиска
              движка; 100 единиц оценки соответствуют одной пешке.
            </p>
            <label>
              Режим
              <select
                value={analysis.mode}
                onChange={(e) =>
                  setAnalysis({ ...analysis, mode: e.target.value })
                }
              >
                <option value="screen">
                  Первичный проход + углубление ошибок
                </option>
                <option value="deep">Углублённо: каждый мой ход</option>
              </select>
            </label>
            {[
              ["screenNodes", "Узлов первичного прохода"],
              ["deepNodes", "Узлов углублённого поиска"],
            ].map(([key, label]) => (
              <label key={key}>
                {label}
                <input
                  type="number"
                  value={analysis[key]}
                  onChange={(e) =>
                    setAnalysis({ ...analysis, [key]: Number(e.target.value) })
                  }
                />
              </label>
            ))}
            <div className="thresholds">
              {["inaccuracy", "mistake", "blunder"].map((k) => (
                <label key={k}>
                  {status[k]}, cp
                  <input
                    type="number"
                    value={analysis.thresholds[k]}
                    onChange={(e) =>
                      setAnalysis({
                        ...analysis,
                        thresholds: {
                          ...analysis.thresholds,
                          [k]: Number(e.target.value),
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
          </details>
          <button
            className="primary"
            onClick={() =>
              act(
                () => api("/settings", { analysis, owner }, "PUT"),
                "Настройки сохранены для новых заданий.",
              )
            }
          >
            Сохранить настройки
          </button>
          <p className="subtle">
            Выбор применяется к новым заданиям. Уже готовые разборы не
            изменятся. Оценки ошибок могут отличаться от Chess.com.
          </p>
        </section>
      </div>
      <section className="panel">
        <div className="panel-heading">
          <h3>Очередь обработки</h3>
          <span className="badge">Можно закрыть вкладку</span>
        </div>
        <p className="subtle">
          При локальном запуске оставьте Mac включённым, а обработчик —
          запущенным. Во время сна обработка приостановится.
        </p>
        {!jobs.length && <p className="subtle">Заданий пока нет.</p>}
        {jobs.map((j: any) => (
          <div className="job" key={j.id}>
            <div>
              <strong>
                {j.kind === "import"
                  ? "Импорт архива"
                  : j.kind === "position"
                    ? "Углубление позиции"
                    : "Анализ партии"}
              </strong>
              <p>
                {status[j.status]} · {j.progress} / {j.total || "—"} ·{" "}
                {date(j.created)}
              </p>
              {j.error && <small className="error">{j.error}</small>}
              {j.kind === "import" && j.result && (
                <p>
                  Добавлено {j.result.imported}; дубликатов{" "}
                  {j.result.duplicates}; исключено {j.result.excluded}; ошибок{" "}
                  {j.result.failures?.length || 0}.
                </p>
              )}
            </div>
            <progress max={j.total || 1} value={j.progress} />
            {["queued", "running"].includes(j.status) ? (
              <button
                onClick={() =>
                  act(
                    () => api("/jobs/" + j.id + "/cancel", {}),
                    "Запрошена отмена.",
                  )
                }
              >
                Отменить
              </button>
            ) : (
              ["failed", "cancelled"].includes(j.status) && (
                <button
                  onClick={() =>
                    act(
                      () => api("/jobs/" + j.id + "/retry", {}),
                      "Задание возвращено в очередь.",
                    )
                  }
                >
                  Повторить
                </button>
              )
            )}
          </div>
        ))}
      </section>
      <div className="two-col">
        <section className="panel">
          <h3>Статистика Lichess</h3>
          <p>
            {value.lichessConfigured
              ? "Токен настроен на сервере."
              : "Токен Lichess пока не настроен."}
          </p>
          <p className="subtle">
            Токен задаётся через LICHESS_TOKEN в окружении сервера и не
            передаётся в браузер. Частота хода, результат партий и оценка движка
            — разные показатели.
          </p>
        </section>
        <section className="panel">
          <h3>Ваши данные</h3>
          <p className="subtle">
            Экспорт партий, результатов анализа, репертуара и тренировок. Пароли
            и токены не входят в файл.
          </p>
          <a className="button" href="/chess/api/export" download>
            Скачать полную копию ↓
          </a>
        </section>
      </div>
    </>
  );
}
// Reuse the root during Vite updates instead of mounting duplicate applications.
const rootContainer = document.getElementById("root")! as HTMLElement & {
  chessRoot?: ReturnType<typeof createRoot>;
};
rootContainer.chessRoot ??= createRoot(rootContainer);
rootContainer.chessRoot.render(<App />);
