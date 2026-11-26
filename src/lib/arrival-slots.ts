import { event, getProduct } from "@/lib/tickets-data";

/**
 * Arrival time slots.
 *
 * Car parks are open 06:00–18:00 on show days. The council wants to keep traffic off the roads
 * in the early afternoon, so 13:00–16:00 is the peak slot and only 15% of each car park's spaces
 * are sold for it (140 spaces → 21 peak passes). The other 85% is split across the off-peak
 * slots in proportion to how long each one is.
 */
/**
 * Arrival time slots are hidden until the client confirms them. Set to true to show the
 * slot pickers again and make choosing a time a step before checkout.
 */
export const SHOW_ARRIVAL_SLOTS = false;

export type SlotId = "early" | "morning" | "peak" | "late";

export type ArrivalSlot = {
  id: SlotId;
  label: string; // "6am – 9am"
  short: string; // "6–9am", for tight spaces
  start: string; // "06:00"
  end: string; // "09:00"
  hours: number;
  peak?: boolean;
  /** Short line under the time. */
  note: string;
};

export const arrivalSlots: ArrivalSlot[] = [
  {
    id: "early",
    label: "6am – 9am",
    short: "6–9am",
    start: "06:00",
    end: "09:00",
    hours: 3,
    note: "Quietest roads",
  },
  {
    id: "morning",
    label: "9am – 1pm",
    short: "9am–1pm",
    start: "09:00",
    end: "13:00",
    hours: 4,
    note: "Quiet roads",
  },
  {
    id: "peak",
    label: "1pm – 4pm",
    short: "1–4pm",
    start: "13:00",
    end: "16:00",
    hours: 3,
    peak: true,
    note: "Busiest time. Expect long queues",
  },
  {
    id: "late",
    label: "4pm – 6pm",
    short: "4–6pm",
    start: "16:00",
    end: "18:00",
    hours: 2,
    note: "Last entry 6pm",
  },
];

/** Share of a car park's spaces sold for the peak slot. */
export const PEAK_SHARE = 0.15;

export const SLOT_IDS = arrivalSlots.map((s) => s.id);
export const getSlot = (id?: string | null) => arrivalSlots.find((s) => s.id === id);

/** Passes on sale for one slot in one car park, or null if the car park's size isn't known yet. */
export function slotCapacity(productId: string, slotId: SlotId): number | null {
  const total = getProduct(productId)?.capacity;
  if (!total) return null;
  const peak = Math.round(total * PEAK_SHARE);
  if (slotId === "peak") return peak;
  // Split the rest by slot length, giving any rounding remainder to the earliest slot.
  const offPeak = arrivalSlots.filter((s) => !s.peak);
  const hours = offPeak.reduce((n, s) => n + s.hours, 0);
  const rest = total - peak;
  const shares = offPeak.map((s) => Math.floor((rest * s.hours) / hours));
  shares[0] += rest - shares.reduce((a, b) => a + b, 0);
  return shares[offPeak.findIndex((s) => s.id === slotId)];
}

/* ------------------------------------------------------------------ */
/*  Demo sales (prototype only: the real numbers come from the API)    */
/* ------------------------------------------------------------------ */

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
}

/** How many passes are already sold, made up but stable per car park, night and slot. */
function demoSold(productId: string, fixtureId: string, slotId: SlotId, cap: number) {
  const fixture = event.fixtures.find((f) => f.id === fixtureId);
  const busy = fixture?.status === "selling-fast" ? 0.2 : 0;
  const r = hash(`${productId}|${fixtureId}|${slotId}`);
  // The peak slot is small, so it fills first; one in three peak slots is already gone.
  const share = slotId === "peak" ? (r < 0.33 ? 1 : 0.55 + r * 0.4 + busy) : 0.1 + r * 0.55 + busy;
  return Math.min(cap, Math.round(cap * share));
}

export type SlotAvailability = {
  slot: ArrivalSlot;
  /** Null when the car park's size is still to be confirmed. */
  capacity: number | null;
  left: number | null;
  soldOut: boolean;
};

export function slotAvailability(productId: string, fixtureId: string | null): SlotAvailability[] {
  return arrivalSlots.map((slot) => {
    const capacity = slotCapacity(productId, slot.id);
    if (capacity === null || !fixtureId) return { slot, capacity, left: null, soldOut: false };
    const left = capacity - demoSold(productId, fixtureId, slot.id, capacity);
    return { slot, capacity, left, soldOut: left <= 0 };
  });
}

/** Whether a slot can take this many more vehicles. */
export function slotFits(
  productId: string,
  fixtureId: string | null,
  slotId: SlotId,
  qty: number,
): boolean {
  const a = slotAvailability(productId, fixtureId).find((x) => x.slot.id === slotId);
  return !!a && !a.soldOut && (a.left === null || a.left >= qty);
}
