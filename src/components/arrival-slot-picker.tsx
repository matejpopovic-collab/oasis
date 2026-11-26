import { slotAvailability, type SlotId } from "@/lib/arrival-slots";

type Props = {
  productId: string;
  fixtureId: string | null;
  qty: number;
  value: SlotId | null;
  onPick: (slot: SlotId) => void;
  /** "dark" for the black total bar on desktop, "light" for the sticky bar on phones. */
  tone: "dark" | "light";
  /** Two columns for narrow panels (the full-screen map), four elsewhere. */
  columns?: 2 | 4;
};

/**
 * Compact arrival-time picker that sits with the price and the checkout button, so the time is
 * chosen in the same place the booking is completed. 1pm–4pm is the council's peak slot.
 */
export function ArrivalSlotPicker({
  productId,
  fixtureId,
  qty,
  value,
  onPick,
  tone,
  columns = 4,
}: Props) {
  const dark = tone === "dark";
  const slots = slotAvailability(productId, fixtureId);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 mb-2">
        <p
          id={`arrival-${tone}`}
          className={`text-[11px] font-semibold uppercase tracking-wider ${
            dark ? "text-white/60" : "text-muted-foreground"
          }`}
        >
          {value ? "Arrival time" : "Choose your arrival time"}
        </p>
        <p className={`text-[11px] ${dark ? "text-white/50" : "text-muted-foreground"}`}>
          {dark ? "Car parks open 6am – 6pm" : "Open 6am – 6pm"}
        </p>
      </div>
      <div
        role="radiogroup"
        aria-labelledby={`arrival-${tone}`}
        className={`grid gap-1.5 ${columns === 2 ? "grid-cols-2" : "grid-cols-4"}`}
      >
        {slots.map(({ slot, left, soldOut }) => {
          const active = value === slot.id;
          const tooFew = left !== null && !soldOut && left < qty;
          const disabled = soldOut || tooFew;
          const status = soldOut
            ? "Sold out"
            : tooFew
              ? `${left} left`
              : slot.peak
                ? left === null
                  ? "Peak"
                  : `Peak · ${left} left`
                : left !== null && left <= 10
                  ? `${left} left`
                  : "Quiet";
          const base = dark
            ? active
              ? "bg-white text-black border-white"
              : slot.peak
                ? "border-danger/60 bg-danger/15 text-white hover:bg-danger/25"
                : "border-white/20 text-white hover:border-white/50"
            : active
              ? "bg-accent-blue text-white border-accent-blue"
              : slot.peak
                ? "border-danger/40 bg-danger/5 text-foreground"
                : "border-border text-foreground";
          const statusColour = active
            ? dark
              ? "text-black/60"
              : "text-white/80"
            : disabled || slot.peak
              ? dark
                ? "text-[#ff8a8a]"
                : "text-danger"
              : dark
                ? "text-[#6ee7a8]"
                : "text-success";
          return (
            <button
              key={slot.id}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${slot.label}, ${status}`}
              disabled={disabled}
              onClick={() => onPick(slot.id)}
              className={`min-w-0 rounded-lg border px-1.5 py-1.5 text-center transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${base}`}
            >
              <span className="block text-[13px] font-semibold tabular-nums leading-tight truncate">
                {slot.short}
              </span>
              <span
                className={`block text-[10px] font-medium leading-tight mt-0.5 truncate ${statusColour}`}
              >
                {status}
              </span>
            </button>
          );
        })}
      </div>
      <p
        className={`mt-2 text-[11px] leading-snug ${dark ? "text-white/55" : "text-muted-foreground"}`}
      >
        <span className={dark ? "text-[#ff8a8a] font-semibold" : "text-danger font-semibold"}>
          1–4pm is the busiest time on the roads
        </span>
        , so spaces are limited. Arrive earlier or later to get in faster.
      </p>
    </div>
  );
}
