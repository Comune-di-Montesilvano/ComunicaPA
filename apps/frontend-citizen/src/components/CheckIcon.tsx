/** Spunta SVG: il tratto `.check-path` si "disegna" via CSS (stroke-dasharray 24, keyframes mo-draw). */
export function CheckIcon({ className }: { className?: string }): React.JSX.Element {
  return (
    <svg className={className} width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" focusable="false">
      <path className="check-path" d="M3 8.5l3.2 3.2L13 5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
