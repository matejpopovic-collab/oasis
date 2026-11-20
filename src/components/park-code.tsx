/** Car park code pill (B1, P3, PU2…) in the zone colour. Renders nothing for on-site car parks. */
export function ParkCode({ code, colour }: { code?: string; colour: string }) {
  if (!code) return null;
  return (
    <span
      className="inline-flex items-center justify-center rounded-[4px] px-1.5 py-px text-[11px] font-extrabold leading-tight tracking-wide text-white tabular-nums shrink-0"
      style={{ background: colour }}
    >
      {code}
    </span>
  );
}
