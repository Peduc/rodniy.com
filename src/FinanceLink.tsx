export function FinanceLink({ onClick }: { onClick?: () => void }) {
  return (
    <a className="finance-link" href="/tricount/" onClick={onClick}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"
        strokeLinecap="round" aria-hidden="true">
        <path d="M19 7V4a1 1 0 0 0-1.2-1L5 6a2.5 2.5 0 0 0-2 2.5V18a3 3 0 0 0 3 3h13a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H4" />
        <path d="M21 12h-4a2 2 0 0 0 0 4h4" />
      </svg>
      Финансы
      <span aria-hidden="true">→</span>
    </a>
  );
}
