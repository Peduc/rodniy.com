import { FinanceLink } from "./FinanceLink";
import { useRef } from "react";

const shortcuts = [
  ["overview", "Обзор", "M3 10L12 3l9 7v10H15v-7H9v7H3Z"],
  ["games", "Партии", "M5 3h14v18H5z M9 8h6M9 12h6M9 16h3"],
  ["review", "Ошибки", "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 8v5m0 3v.1"],
  ["training", "Дебюты", "M6 4l14 8-14 8Z"],
  ["more", "Ещё", "M4 6h16M4 12h16M4 18h16"],
];

export function MobileNav({ tab, tabs, navigate, logout }: {
  tab: string; tabs: string[][]; navigate: (tab: string) => void; logout: () => void;
}) {
  const menu = useRef<HTMLDialogElement>(null);
  const extra = tabs.filter(([id]) => !shortcuts.some(([key]) => key === id));
  return <>
    <div className="mobile-nav" role="navigation" aria-label="Основные разделы">
      {shortcuts.map(([id,label,path]) => {
        const more = id === "more";
        const selected = more ? extra.some(([key]) => key === tab) : tab === id;
        return <button key={id} aria-current={selected ? "page" : undefined}
          aria-haspopup={more ? "dialog" : undefined}
          onClick={() => more ? menu.current?.showModal() : navigate(id)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={path}/></svg>
          {label}
        </button>;
      })}
    </div>
    <dialog className="mobile-menu" ref={menu} aria-label="Другие разделы"
      onClick={e => { if (e.target === menu.current) menu.current.close(); }}>
      <div>
        <div className="panel-heading"><strong>Ещё</strong><button aria-label="Закрыть" onClick={() => menu.current?.close()}>×</button></div>
        {extra.map(([id,label,icon]) => <button key={id} aria-current={tab === id ? "page" : undefined}
          onClick={() => { menu.current?.close(); navigate(id); }}><span aria-hidden="true">{icon}</span>{label}</button>)}
        <FinanceLink onClick={() => menu.current?.close()} />
        <button onClick={() => { menu.current?.close(); logout(); }}>Выйти из аккаунта</button>
      </div>
    </dialog>
  </>;
}
