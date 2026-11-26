import {
  areas,
  arriveFor,
  BOOKING_FEE,
  directions,
  event,
  getProduct,
  routes,
  type DirectionId,
  type Product,
  type TravelRoute,
} from "@/lib/tickets-data";
import type { BookingState } from "@/components/booking-panel";
import type { SlotId } from "@/lib/arrival-slots";

export type BookingSummary = {
  product: Product;
  route: TravelRoute;
  arrive: string;
  depart: string;
  gate: string;
  subtotal: number;
  fee: number;
  total: number;
};

export function summarise(state: {
  productId: string | null;
  direction: DirectionId | null;
  qty: number;
}): BookingSummary | null {
  if (!state.productId) return null;
  const product = getProduct(state.productId);
  if (!product) return null;
  const subtotal = product.price * state.qty;
  const fee = subtotal > 0 ? BOOKING_FEE : 0;
  return {
    product,
    route: routes[product.route],
    arrive: arriveFor(product, state.direction),
    depart: product.depart,
    gate:
      product.area === "onsite" ? product.gate : `${product.name} · ${areas[product.area].name}`,
    subtotal,
    fee,
    total: subtotal + fee,
  };
}

/** One line in the cart: a car park, for one show night. */
export type CartLine = {
  /** Null until a show night is picked (a car park can be added from the map first). */
  fixtureId: string | null;
  direction: DirectionId | null;
  productId: string;
  qty: number;
  badge: boolean;
  /** Arrival time slot. Null if the car park was added from the map before a time was picked. */
  slot: SlotId | null;
};

/** A cart line as it travels in the checkout URL. */
export type CheckoutItem = {
  fixture: string;
  direction?: DirectionId;
  product: string;
  qty: number;
  badge?: boolean;
  slot?: SlotId;
};

/** Same car park on the same night is one line; anything else is a separate line. */
export const sameLine = (l: CartLine, s: { productId: string | null; fixtureId: string | null }) =>
  l.productId === s.productId && l.fixtureId === s.fixtureId;

export function cartToSearch(lines: CartLine[]): CheckoutSearch {
  return {
    items: lines.flatMap((l) =>
      l.fixtureId
        ? [
            {
              fixture: l.fixtureId,
              direction: l.direction ?? undefined,
              product: l.productId,
              qty: l.qty,
              badge: l.badge || undefined,
              slot: l.slot ?? undefined,
            },
          ]
        : [],
    ),
  };
}

/** The lines to check out: the cart, or a single booking from an older link. */
export function checkoutItems(s: CheckoutSearch): CheckoutItem[] {
  if (s.items?.length) return s.items;
  if (!s.fixture || !s.product) return [];
  return [
    {
      fixture: s.fixture,
      direction: s.direction,
      product: s.product,
      qty: s.qty ?? 1,
      badge: s.badge,
    },
  ];
}

/** One booking fee per order, however many car parks or nights are in it. */
export function orderTotals(subtotals: number[]) {
  const subtotal = subtotals.reduce((a, b) => a + b, 0);
  const fee = subtotal > 0 ? BOOKING_FEE : 0;
  return { subtotal, fee, total: subtotal + fee };
}

/** URL search params used to hand the booking to checkout. */
export type CheckoutSearch = {
  /** The whole cart. The single-booking fields below are kept for older links. */
  items?: CheckoutItem[];
  fixture?: string;
  direction?: DirectionId;
  product?: string;
  qty?: number;
  badge?: boolean;
};

export function toSearch(s: BookingState): CheckoutSearch {
  return {
    fixture: s.fixtureId ?? undefined,
    direction: s.direction ?? undefined,
    product: s.productId ?? undefined,
    qty: s.qty,
    badge: s.blueBadge || undefined,
  };
}

export const directionLabel = (id?: DirectionId | null) =>
  directions.find((d) => d.id === id)?.label ?? "";
export const fixtureFor = (id?: string | null) => event.fixtures.find((f) => f.id === id);
