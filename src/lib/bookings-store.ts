import { event, parkingProducts, type DirectionId } from "@/lib/tickets-data";
import type { SlotId } from "@/lib/arrival-slots";

/** A completed booking, kept in this browser so Manage booking can find it (prototype only). */
export type SavedBooking = {
  ref: string;
  email: string;
  firstName?: string;
  eventId: string;
  fixtureId: string;
  productId: string;
  direction?: DirectionId;
  /** Home postcode from checkout: the route page starts from here when GPS isn't available. */
  postcode?: string;
  qty: number;
  slot?: SlotId;
  reg: string;
  total: number;
  cancelRequested?: boolean;
  sample?: boolean;
};

const KEY = "ok27:bookings";

const sampleProduct = parkingProducts.find((p) => p.area === "blue") ?? parkingProducts[0];

export const SAMPLE_BOOKING: SavedBooking = {
  ref: "OK27-482915",
  email: "you@example.com",
  firstName: "Liam",
  eventId: event.id,
  fixtureId: event.fixtures[0].id,
  productId: sampleProduct.id,
  direction: "north",
  postcode: "SG1 2AX",
  qty: 1,
  slot: "morning",
  reg: "LV26 KXT",
  total: sampleProduct.price + 1.5,
  sample: true,
};

function read(): SavedBooking[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as SavedBooking[]) : [];
  } catch {
    return [];
  }
}

function write(list: SavedBooking[]) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage unavailable: changes last for this page view only */
  }
}

/** In-memory copy of the sample so edits to it survive navigation within the session. */
let sample: SavedBooking = { ...SAMPLE_BOOKING };

export function saveBooking(b: SavedBooking) {
  const list = read().filter((x) => x.ref !== b.ref);
  write([b, ...list]);
  try {
    window.localStorage.setItem("ok27:lastRef", b.ref);
  } catch {
    /* ignore */
  }
}

export function lastBookingRef(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem("ok27:lastRef") ?? "";
  } catch {
    return "";
  }
}

export function findBooking(ref: string): SavedBooking | null {
  const r = ref.trim().toUpperCase();
  if (r === sample.ref) return sample;
  return read().find((x) => x.ref === r) ?? null;
}

export function updateBooking(ref: string, patch: Partial<SavedBooking>): SavedBooking | null {
  if (ref === sample.ref) {
    sample = { ...sample, ...patch };
    return sample;
  }
  const list = read();
  const i = list.findIndex((x) => x.ref === ref);
  if (i < 0) return null;
  list[i] = { ...list[i], ...patch };
  write(list);
  return list[i];
}

/** UK plates: letters and numbers only, 2 to 8 characters. */
export const normPlate = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");
export const isValidPlate = (v: string) => /^[A-Z0-9]{2,8}$/.test(normPlate(v));
/** Current-style plates (AB12CDE) get the space; anything else is left as typed. */
export const prettyPlate = (v: string) => {
  const n = normPlate(v);
  return /^[A-Z]{2}[0-9]{2}[A-Z]{3}$/.test(n) ? `${n.slice(0, 4)} ${n.slice(4)}` : n;
};
