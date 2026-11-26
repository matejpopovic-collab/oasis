import { useEffect, useRef, useState } from "react";
import type { StevenageZoneId } from "@/lib/stevenage-car-parks";
import {
  Check,
  Accessibility,
  AlertTriangle,
  MapPin,
  Loader2,
  LocateFixed,
  Search,
  ShieldCheck,
  Caravan,
  Footprints,
  Map as MapIcon,
  ChevronDown,
} from "lucide-react";
import {
  lookupOrigin,
  milesBetween,
  directionFrom,
  VENUE,
  formatMiles,
  type Origin,
} from "@/lib/geo";
import {
  directions,
  areas,
  getProduct,
  availableOn,
  parkingProducts,
  recommendedOnsite,
  recommendedZones,
  westSide,
  routes,
  formatDayMonth,
  formatPrice,
  type DirectionId,
  type Fixture,
  type Product,
  type ParkingProduct,
  codeNumber,
} from "@/lib/tickets-data";
import { ParkCode } from "@/components/park-code";
import type { SlotId } from "@/lib/arrival-slots";
import { scrollBehavior } from "@/lib/motion";

export type Vehicle = "car" | "campervan";
export type ParkingType = "onsite" | "walk";

export type BookingState = {
  fixtureId: string | null;
  direction: DirectionId | null;
  /** Campervans only go in the Campervan Field; everything else is a car. */
  vehicle: Vehicle;
  /** On-site at Knebworth, or Park & Walk in Stevenage. Chosen before the car park. */
  parkingType: ParkingType | null;
  blueBadge: boolean;
  productId: string | null;
  qty: number;
  /** Arrival time slot. Picked in the total bar once a car park is chosen (limits are per car park). */
  slot: SlotId | null;
  /** Where the customer said they're travelling from (postcode / town / GPS). */
  origin: Origin | null;
};

export const initialBooking: BookingState = {
  fixtureId: null,
  direction: null,
  vehicle: "car",
  parkingType: null,
  blueBadge: false,
  productId: null,
  qty: 1,
  slot: null,
  origin: null,
};

const CAMPERVAN_ID = "campervan";

/**
 * Select a car park, from the list or the map, and keep the other choices consistent with it:
 * the vehicle type, On-site / Park & Walk, and the Blue Badge for the accessible car park.
 */
export function pickProduct(state: BookingState, productId: string): BookingState {
  const p = getProduct(productId);
  // Not on sale that night (White Car Park and campervans are Saturdays only).
  if (!p || !availableOn(p, state.fixtureId)) return state;
  return {
    ...state,
    productId,
    qty: Math.max(1, state.qty),
    // Slot limits are per car park, so a different car park means choosing the time again.
    slot: productId === state.productId ? state.slot : null,
    vehicle: p.id === CAMPERVAN_ID ? "campervan" : "car",
    parkingType: p.area === "onsite" ? "onsite" : "walk",
    // Blue Badge holders have one car park; picking any other one means parking without it.
    blueBadge: !!p.requiresBlueBadge,
  };
}

/** Change the show night, dropping a car park that isn't on sale that night. */
function withFixture(state: BookingState, fixtureId: string): BookingState {
  const p = state.productId ? getProduct(state.productId) : undefined;
  // Slot availability is per night, so a new night means choosing the time again.
  if (!p || availableOn(p, fixtureId)) return { ...state, fixtureId, slot: null };
  return {
    ...state,
    fixtureId,
    productId: null,
    parkingType: null,
    vehicle: "car",
    qty: 1,
    slot: null,
  };
}

type Props = {
  fixtures: Fixture[];
  state: BookingState;
  onChange: (next: BookingState) => void;
  /** Called after the customer picks a direction of travel. */
  onDirectionPick?: () => void;
  /** Phones: show the map (it sits below the booking steps and is hidden until asked for). */
  onShowMap?: () => void;
};

export function BookingPanel({ fixtures, state, onChange, onDirectionPick, onShowMap }: Props) {
  const set = (patch: Partial<BookingState>) => onChange({ ...state, ...patch });

  const step2 = state.fixtureId !== null;
  const step3 = step2 && state.direction !== null;

  /** Which answered step is open for changing (answered steps collapse to a summary line). */
  const [editing, setEditing] = useState<1 | 2 | null>(null);
  const fixture = fixtures.find((f) => f.id === state.fixtureId);
  const direction = directions.find((d) => d.id === state.direction);

  // Bring the car parks into view once the first two answers are in. The answered steps have
  // folded up by now, so framing the whole planner keeps them (and the map) visible too.
  const goToParking = () =>
    requestAnimationFrame(() => {
      const target = document.getElementById("planner") ?? document.getElementById("step-parking");
      target?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    });
  const wasReady = useRef(step3);
  useEffect(() => {
    if (step3 && !wasReady.current) goToParking();
    wasReady.current = step3;
  }, [step3]);

  return (
    <div className="space-y-8">
      {/* 1. Date */}
      <Step
        id="step-night"
        n={1}
        title="Which night are you attending?"
        done={step2}
        collapsed={step2 && editing !== 1}
        summary={fixture ? formatDayMonth(fixture.date) : undefined}
        onEdit={() => setEditing(1)}
      >
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {fixtures.map((f) => {
            const active = state.fixtureId === f.id;
            const soldOut = f.status === "sold-out";
            return (
              <button
                key={f.id}
                type="button"
                disabled={soldOut}
                aria-pressed={active}
                onClick={() => {
                  onChange(withFixture(state, f.id));
                  setEditing(null);
                }}
                className={`relative text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer disabled:cursor-not-allowed ${
                  active
                    ? "border-accent-blue bg-accent-blue/5 ring-2 ring-accent-blue/20"
                    : "border-border hover:border-foreground/30"
                } ${soldOut ? "opacity-40" : ""}`}
              >
                <p className="text-sm font-semibold">{formatDayMonth(f.date)}</p>
                <p
                  className={`text-[11px] font-medium mt-0.5 ${
                    f.status === "selling-fast"
                      ? "text-warning"
                      : soldOut
                        ? "text-danger"
                        : "text-success"
                  }`}
                >
                  {f.status === "selling-fast"
                    ? "Selling fast"
                    : soldOut
                      ? "Sold out"
                      : "Available"}
                </p>
              </button>
            );
          })}
        </div>
      </Step>

      {/* 2. Direction */}
      <Step
        id="step-from"
        n={2}
        title="Where are you travelling from?"
        done={step3}
        disabled={!step2}
        collapsed={step3 && editing !== 2}
        summary={
          direction
            ? state.origin
              ? `${state.origin.label} · ${direction.label.toLowerCase()}`
              : direction.label
            : undefined
        }
        onEdit={() => setEditing(2)}
      >
        <OriginLookup
          disabled={!step2}
          origin={state.origin}
          onFound={(origin) => {
            set({ origin, direction: origin.direction });
            onDirectionPick?.();
            setEditing(null);
            if (step3) goToParking();
          }}
          onClear={() => set({ origin: null })}
        />
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mt-4 mb-2">
          {state.origin
            ? "Your approach (change if you're taking a different road)"
            : "Or pick your direction"}
        </p>
        <div className="grid sm:grid-cols-2 gap-2">
          {directions.map((d) => {
            const active = state.direction === d.id;
            return (
              <button
                key={d.id}
                type="button"
                disabled={!step2}
                aria-pressed={active}
                onClick={() => {
                  set({ direction: d.id });
                  onDirectionPick?.();
                  setEditing(null);
                  if (step3) goToParking();
                }}
                className={`w-full flex items-start gap-3 text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer disabled:cursor-not-allowed ${
                  active
                    ? "border-accent-blue bg-accent-blue/5 ring-2 ring-accent-blue/20"
                    : "border-border hover:border-foreground/30"
                }`}
              >
                <span
                  className={`size-6 mt-px rounded-full grid place-items-center text-[11px] font-bold shrink-0 ${
                    active
                      ? "bg-accent-blue text-white"
                      : "bg-surface border border-border text-muted-foreground"
                  }`}
                  aria-hidden
                >
                  {d.id[0].toUpperCase()}
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{d.label}</span>
                  <span className="block text-xs font-medium text-foreground/70">{d.roads}</span>
                  <span className="block text-xs text-muted-foreground truncate">{d.from}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Step>

      {/* 3. Parking */}
      <Step
        id="step-parking"
        n={3}
        title="Choose your parking"
        done={!!state.productId}
        disabled={!step3}
      >
        {step3 && state.direction ? (
          <ParkingOptions state={state} set={set} onChange={onChange} onShowMap={onShowMap} />
        ) : (
          <div className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Pick a date and your direction of travel, and we&apos;ll show the parking on your
              route. You can also click any car park on the map.
            </p>
            {state.productId && <SelectedChip productId={state.productId} />}
          </div>
        )}
      </Step>
    </div>
  );
}

/**
 * Night and direction for the full-screen map panel: the first two booking steps in compact form,
 * so a car park can be booked without leaving the map. Answered questions fold to a summary row.
 */
export function TripPicker({
  fixtures,
  state,
  onChange,
}: {
  fixtures: Fixture[];
  state: BookingState;
  onChange: (next: BookingState) => void;
}) {
  const [editing, setEditing] = useState<"night" | "from" | null>(null);
  const fixture = fixtures.find((f) => f.id === state.fixtureId);
  const direction = directions.find((d) => d.id === state.direction);
  const showNight = !fixture || editing === "night";
  const showFrom = !!fixture && (!direction || editing === "from");

  const row = (n: number, label: string, value: string, onEdit: () => void) => (
    <div className="flex items-center gap-2.5 rounded-lg bg-white border border-slate-200 px-2.5 py-1.5">
      <span className="size-5 rounded-full bg-success text-white grid place-items-center shrink-0">
        <Check className="size-3" strokeWidth={3} aria-label={`Step ${n} done`} />
      </span>
      <span className="min-w-0 flex-1 text-xs">
        <span className="text-muted-foreground">{label} </span>
        <span className="font-semibold truncate">{value}</span>
      </span>
      <button
        type="button"
        onClick={onEdit}
        className="text-xs font-semibold text-accent-blue hover:underline cursor-pointer"
      >
        Change
      </button>
    </div>
  );
  const heading = (n: number, title: string) => (
    <p className="flex items-center gap-2 text-xs font-semibold mb-1.5">
      <span className="size-5 rounded-full bg-foreground text-background grid place-items-center text-[10px] font-bold">
        {n}
      </span>
      {title}
    </p>
  );

  return (
    <div data-no-drag className="space-y-2">
      {showNight ? (
        <div>
          {heading(1, "Which night are you attending?")}
          <div className="grid grid-cols-3 gap-1.5">
            {fixtures.map((f) => {
              const active = state.fixtureId === f.id;
              const soldOut = f.status === "sold-out";
              return (
                <button
                  key={f.id}
                  type="button"
                  disabled={soldOut}
                  aria-pressed={active}
                  onClick={() => {
                    onChange(withFixture(state, f.id));
                    setEditing(null);
                  }}
                  className={`text-left rounded-lg border px-2 py-1.5 transition-all cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 ${
                    active
                      ? "border-accent-blue bg-accent-blue/5 ring-2 ring-accent-blue/20"
                      : "bg-white border-border hover:border-foreground/30"
                  }`}
                >
                  <span className="block text-xs font-semibold">{formatDayMonth(f.date)}</span>
                  <span
                    className={`block text-[10px] font-medium ${
                      f.status === "selling-fast"
                        ? "text-warning"
                        : soldOut
                          ? "text-danger"
                          : "text-success"
                    }`}
                  >
                    {f.status === "selling-fast"
                      ? "Selling fast"
                      : soldOut
                        ? "Sold out"
                        : "Available"}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        row(1, "Night", formatDayMonth(fixture!.date), () => setEditing("night"))
      )}

      {showFrom ? (
        <div>
          {heading(2, "Where are you travelling from?")}
          <OriginLookup
            origin={state.origin}
            onFound={(origin) => {
              onChange({ ...state, origin, direction: origin.direction });
              setEditing(null);
            }}
            onClear={() => onChange({ ...state, origin: null })}
          />
          <div className="grid grid-cols-2 gap-1.5 mt-2">
            {directions.map((d) => {
              const active = state.direction === d.id;
              return (
                <button
                  key={d.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onChange({ ...state, direction: d.id });
                    setEditing(null);
                  }}
                  className={`text-left rounded-lg border px-2 py-1.5 transition-all cursor-pointer ${
                    active
                      ? "border-accent-blue bg-accent-blue/5 ring-2 ring-accent-blue/20"
                      : "bg-white border-border hover:border-foreground/30"
                  }`}
                >
                  <span className="block text-xs font-semibold">{d.label}</span>
                  <span className="block text-[10px] text-muted-foreground truncate">
                    {d.roads}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        direction &&
        row(
          2,
          "From",
          state.origin
            ? `${state.origin.label} · ${direction.label.toLowerCase()}`
            : direction.label.replace("From the ", "the "),
          () => setEditing("from"),
        )
      )}
    </div>
  );
}

/** How many Stevenage car parks to list before "Show all". */
const SHORT_LIST = 5;

/** Clears the sticky site header, plus a little breathing room. */
const HEADER_OFFSET = 96;

/**
 * Keep the chosen car park — and the map beside it — in view after a pick.
 *
 * Two things can strand the customer. A plain scrollIntoView edge-aligns the row, and switching
 * zones changes the list's height underneath them (the on-site list is three cards where the Blue
 * Zone is sixteen rows), which can leave the page scrolled past the card with the sticky map
 * cropped. So the scroll is always clamped to the card: never above its top, and never past the
 * point where its bottom meets the window bottom, which is exactly where the sticky map still
 * sits fully framed.
 */
function keepSelectionInView(row: Element) {
  const vh = window.innerHeight;
  const r = row.getBoundingClientRect();
  const rowVisible = r.top >= HEADER_OFFSET && r.bottom <= vh - 24;

  // Stay put unless the row needs bringing into view; the clamp below still applies either way.
  let top = rowVisible ? window.scrollY : r.top + window.scrollY - HEADER_OFFSET;

  const card = document.getElementById("planner");
  if (card) {
    const c = card.getBoundingClientRect();
    const min = c.top + window.scrollY - HEADER_OFFSET;
    const max = Math.max(min, c.bottom + window.scrollY - vh);
    top = Math.min(Math.max(top, min), max);
  }

  top = Math.max(0, top);
  if (Math.abs(top - window.scrollY) < 2) return;
  window.scrollTo({
    top,
    behavior: scrollBehavior(),
  });
}

function ParkingOptions({
  state,
  set,
  onChange,
  onShowMap,
}: {
  state: BookingState;
  set: (p: Partial<BookingState>) => void;
  onChange: (next: BookingState) => void;
  onShowMap?: () => void;
}) {
  const direction = state.direction!;
  const [zone, ...otherZones] = recommendedZones(direction, state.origin?.lat);
  const fromSouthWest = direction === "west" && westSide(state.origin?.lat) === "south";
  const pick = (id: string) => onChange(pickProduct(state, id));

  // Car parks by type. The Campervan Field is a vehicle choice, not a car park option.
  const onsiteCars = parkingProducts.filter(
    (p) =>
      p.area === "onsite" &&
      p.id !== CAMPERVAN_ID &&
      !p.requiresBlueBadge &&
      availableOn(p, state.fixtureId),
  );
  const routeIds = recommendedOnsite(direction, false);
  const onsiteSorted = [...onsiteCars].sort(
    (a, b) =>
      (routeIds.includes(a.id) ? routeIds.indexOf(a.id) : 99) -
      (routeIds.includes(b.id) ? routeIds.indexOf(b.id) : 99),
  );
  const campervanProduct = getProduct(CAMPERVAN_ID) as ParkingProduct | undefined;
  const campervan =
    campervanProduct && availableOn(campervanProduct, state.fixtureId)
      ? campervanProduct
      : undefined;
  const walkZone = sortZone(zone);
  const walkOthers = otherZones.map((z) => ({ zone: z, products: sortZone(z) }));

  const onsiteFrom = Math.min(...onsiteCars.map((p) => p.price));
  const walkFrom = Math.min(
    ...[walkZone, ...walkOthers.map((o) => o.products)].flat().map((p) => p.price),
  );
  const walkTimes = walkZone.map((p) => p.walkMinutes).filter((m): m is number => !!m);
  const walkRange = walkTimes.length
    ? `${Math.min(...walkTimes)}–${Math.max(...walkTimes)} min walk`
    : "Signed walk to the arena";

  const setVehicle = (vehicle: Vehicle) => {
    if (vehicle === state.vehicle) return;
    if (vehicle === "campervan" && campervan)
      onChange({ ...state, vehicle, parkingType: "onsite", productId: campervan.id, qty: 1 });
    else onChange({ ...state, vehicle, parkingType: null, productId: null, qty: 1 });
  };

  const setType = (parkingType: ParkingType) => {
    const current = state.productId ? getProduct(state.productId) : undefined;
    const keep = current && (current.area === "onsite") === (parkingType === "onsite");
    const productId = keep ? state.productId : null;
    onChange({ ...state, parkingType, productId, qty: Math.max(1, state.qty) });
  };

  // A Blue Badge means one option: the Accessible Car Park. Ticking it selects that car park.
  const accessibleCp = parkingProducts.find((p) => p.requiresBlueBadge);
  const setBadge = (blueBadge: boolean) => {
    if (blueBadge && accessibleCp)
      onChange({
        ...state,
        blueBadge,
        parkingType: "onsite",
        productId: accessibleCp.id,
        qty: Math.max(1, state.qty),
      });
    else onChange({ ...state, blueBadge: false, parkingType: null, productId: null });
  };

  const selected = state.productId ? getProduct(state.productId) : undefined;

  // Keep the list in step with the map: when a car park is picked (often by clicking the map,
  // which may be in a different zone), bring its row into view. Its zone group has already
  // opened and expanded by the time this runs, so the row is there to scroll to.
  const listEl = useRef<HTMLDivElement>(null);
  const lastPicked = useRef(state.productId);
  useEffect(() => {
    const id = state.productId;
    if (id && id !== lastPicked.current) {
      const row = listEl.current?.querySelector(`[data-cp="${CSS.escape(id)}"]`);
      if (row) keepSelectionInView(row);
    }
    lastPicked.current = id;
  }, [state.productId]);

  return (
    <div ref={listEl} className="space-y-5">
      {/* Cars are the default: no vehicle question. Campervans opt in with the link below. */}
      {state.vehicle === "car" && (
        <label className="flex items-center gap-2.5 rounded-xl border border-dashed border-border px-3 py-2.5 text-sm cursor-pointer">
          <input
            type="checkbox"
            checked={state.blueBadge}
            onChange={(e) => setBadge(e.target.checked)}
            className="size-4 accent-[var(--accent-blue)]"
          />
          <Accessibility className="size-4 text-sky-600" />
          <span>
            I have a Blue Badge
            <span className="block text-xs text-muted-foreground">
              You&apos;ll park in the Accessible Car Park, on-site with its own quiet route.
            </span>
          </span>
        </label>
      )}

      {state.vehicle === "car" && state.blueBadge && accessibleCp ? (
        <div className="space-y-2">
          <OptionCard
            product={accessibleCp}
            active={state.productId === accessibleCp.id}
            onPick={() => pick(accessibleCp.id)}
            note={`${routes[accessibleCp.route].name} · ${accessibleCp.gate}`}
          />
          <p className="text-xs text-muted-foreground leading-relaxed">
            This is the car park for Blue Badge holders: on-site, with its own approach on the{" "}
            {routes[accessibleCp.route].name}: {routes[accessibleCp.route].summary}. On show days
            that road is shared only with coaches. There&apos;s no accessible entry from the Red or
            Green side. Your badge is checked at the gate.
          </p>
        </div>
      ) : state.vehicle === "campervan" && campervan ? (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <p className="flex items-center gap-1.5 text-sm font-semibold">
              <Caravan className="size-4 text-muted-foreground" /> Campervan parking
            </p>
            <button
              type="button"
              onClick={() => setVehicle("car")}
              className="text-xs font-semibold text-accent-blue hover:underline cursor-pointer"
            >
              I&apos;m bringing a car instead
            </button>
          </div>
          <OptionCard
            product={campervan}
            active={state.productId === campervan.id}
            onPick={() => pick(campervan.id)}
          />
          <p className="text-xs text-muted-foreground leading-relaxed">
            Campervan pitches are on sale for the Saturday shows only. All campervans park in the
            White Car Park on the west of the estate, reached by the {routes[campervan.route].name}{" "}
            ({routes[campervan.route].summary}). One pitch per van.
            {direction !== "west" &&
              " It's signed from the Hitchin side, so allow extra time to drive round."}
          </p>
        </div>
      ) : (
        <>
          {/* On-site or Park & Walk */}
          <fieldset>
            <legend className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Where do you want to park?
            </legend>
            <div className="grid grid-cols-2 gap-2">
              <TypeCard
                active={state.parkingType === "onsite"}
                onClick={() => setType("onsite")}
                title="On-site"
                where="Knebworth Park"
                price={formatPrice(onsiteFrom)}
                walk="Short walk to the arena"
                tag="Shortest walk"
              />
              <TypeCard
                active={state.parkingType === "walk"}
                onClick={() => setType("walk")}
                title="Park & Walk"
                where={`Stevenage · ${areas[zone].name}`}
                price={formatPrice(walkFrom)}
                walk={walkRange}
                tag="Lowest price"
              />
            </div>
          </fieldset>

          {direction === "west" && state.parkingType === "walk" && (
            <p className="flex gap-1.5 rounded-xl bg-surface border border-border px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
              <AlertTriangle className="size-3.5 shrink-0 mt-px text-warning" />
              {fromSouthWest ? (
                <span>
                  From the south-west you can&apos;t drive straight into Stevenage. Come round the
                  south side via the A1(M) at J6 and the B197 into the{" "}
                  <span className="font-semibold text-foreground">Pink Zone</span>.
                </span>
              ) : (
                <span>
                  From the west you can&apos;t drive straight into Stevenage. You&apos;ll cross the
                  A1(M) at J8, which leads into the{" "}
                  <span className="font-semibold text-foreground">Blue Zone</span>.
                  {state.origin
                    ? ""
                    : " South of Knebworth? Enter your postcode above and we'll check."}
                </span>
              )}
            </p>
          )}

          {state.parkingType === "onsite" && (
            <div className="space-y-2">
              {onsiteSorted.map((p) => {
                const onRoute = routeIds.includes(p.id);
                return (
                  <OptionCard
                    key={p.id}
                    product={p}
                    active={state.productId === p.id}
                    onPick={() => pick(p.id)}
                    badge={onRoute ? "Best for your route" : undefined}
                    note={
                      onRoute
                        ? `${routes[p.route].name} · ${p.gate}`
                        : `${routes[p.route].name} · signed from a different direction, expect a longer drive`
                    }
                  />
                );
              })}
            </div>
          )}

          {state.parkingType === "walk" && (
            <div className="space-y-3">
              <ZoneList
                zone={zone}
                products={walkZone}
                selectedId={state.productId}
                onPick={pick}
                recommended
              />
              {walkOthers.length > 0 && (
                <p className="pt-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                  Other zones
                </p>
              )}
              {walkOthers.map((o) => (
                <details
                  key={o.zone}
                  className="group rounded-xl border border-border bg-white overflow-hidden open:border-transparent open:bg-transparent"
                  open={selected?.area === o.zone || undefined}
                >
                  <summary className="flex items-center gap-3 px-3 py-3 cursor-pointer select-none list-none hover:bg-surface group-open:px-0 group-open:pt-0 group-open:hover:bg-transparent [&::-webkit-details-marker]:hidden">
                    <span
                      className="size-3.5 rounded-[4px] shrink-0"
                      style={{ background: areas[o.zone].colour }}
                      aria-hidden
                    />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-semibold">
                        {areas[o.zone].name}{" "}
                        <span className="font-normal text-muted-foreground">
                          · {o.products.length} car park{o.products.length === 1 ? "" : "s"}
                        </span>
                      </span>
                      <span className="block text-xs text-muted-foreground mt-0.5">
                        Signed from a different direction, expect a longer drive
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent-blue shrink-0">
                      <span className="group-open:hidden">View</span>
                      <span className="hidden group-open:inline">Hide</span>
                      <ChevronDown className="size-4 transition-transform group-open:rotate-180" />
                    </span>
                  </summary>
                  <div className="mt-1">
                    <ZoneList
                      zone={o.zone}
                      products={o.products}
                      selectedId={state.productId}
                      onPick={pick}
                    />
                  </div>
                </details>
              ))}
            </div>
          )}
        </>
      )}

      {state.vehicle === "car" && campervan && (
        <button
          type="button"
          onClick={() => setVehicle("campervan")}
          className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
        >
          <Caravan className="size-3.5" />
          Bringing a campervan? Book a pitch in the White Car Park (Saturdays only)
        </button>
      )}
      {state.vehicle === "car" && !campervan && campervanProduct && (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Caravan className="size-3.5" />
          Campervan pitches and the White Car Park are Saturday shows only.
        </p>
      )}

      {onShowMap && (
        <button
          type="button"
          onClick={onShowMap}
          className="lg:hidden w-full inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-white px-3 py-2.5 text-sm font-semibold hover:bg-surface cursor-pointer"
        >
          <MapIcon className="size-4" /> View car parks and route on the map
        </button>
      )}
    </div>
  );
}

/** Stevenage car parks in a zone, in code order (B1, B2…: shortest walk first, then confirmed). */
function sortZone(zone: string): ParkingProduct[] {
  return parkingProducts
    .filter((p) => p.area === zone)
    .sort(
      (a, b) =>
        codeNumber(a) - codeNumber(b) ||
        (a.walkMinutes ?? 999) - (b.walkMinutes ?? 999) ||
        Number(!!b.confirmed) - Number(!!a.confirmed) ||
        (b.capacity ?? 0) - (a.capacity ?? 0) ||
        a.name.localeCompare(b.name),
    );
}

function TypeCard({
  active,
  onClick,
  title,
  where,
  price,
  walk,
  tag,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  where: string;
  price: string;
  walk: string;
  tag: string;
}) {
  return (
    <label
      className={`relative flex flex-col items-start text-left rounded-xl border p-3 transition-all cursor-pointer ${CHOICE_FOCUS} ${
        active
          ? "border-accent-blue bg-accent-blue/5 ring-2 ring-accent-blue/20"
          : "border-border hover:border-foreground/30"
      }`}
    >
      <input
        type="radio"
        name="parking-type"
        value={title}
        checked={active}
        onChange={onClick}
        className="sr-only"
      />
      <span className="text-[10px] font-bold uppercase tracking-wide text-success bg-success/10 rounded-full px-1.5 py-0.5">
        {tag}
      </span>
      <span className="mt-2 text-sm font-bold">{title}</span>
      <span className="text-xs text-muted-foreground">{where}</span>
      <span className="mt-2 text-base font-bold text-accent-blue tabular-nums">{price}</span>
      <span className="mt-0.5 flex items-center gap-1 text-xs text-foreground/80">
        <Footprints className="size-3.5 shrink-0 text-muted-foreground" />
        {walk}
      </span>
      {active && <Check aria-hidden className="absolute top-3 right-3 size-4 text-accent-blue" />}
    </label>
  );
}

/**
 * Car park and parking-type choices are native radio buttons (visually hidden inside a card
 * label), so arrow keys move between them and screen readers announce "1 of 6, selected".
 * The card shows the keyboard focus ring for its radio.
 */
const CHOICE_FOCUS =
  "has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent-blue";

function ZoneList({
  zone,
  products,
  selectedId,
  onPick,
  recommended,
}: {
  zone: StevenageZoneId;
  products: ParkingProduct[];
  selectedId: string | null;
  onPick: (id: string) => void;
  recommended?: boolean;
}) {
  const a = areas[zone];
  const from = Math.min(...products.map((p) => p.price));
  // Short list by default; always include the selected one (e.g. picked on the map).
  const [showAll, setShowAll] = useState(false);
  const selectedIndex = products.findIndex((p) => p.id === selectedId);
  const expanded = showAll || selectedIndex >= SHORT_LIST;
  const shown = expanded ? products : products.slice(0, SHORT_LIST);
  return (
    <div className="rounded-xl border border-border overflow-hidden">
      <div className="flex items-start gap-2.5 px-3 py-2.5 bg-surface border-b border-border">
        <span
          className="mt-1 size-3.5 rounded-[4px] shrink-0"
          style={{ background: a.colour }}
          aria-hidden
        />
        <div className="flex-1 min-w-0">
          <p className="flex items-center gap-2 flex-wrap text-sm font-semibold">
            {a.name}
            {recommended && (
              <span className="text-[10px] font-bold uppercase tracking-wide text-success bg-success/10 rounded-full px-1.5 py-0.5">
                Best for your route
              </span>
            )}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {a.short} · {routes[a.route].name}: {routes[a.route].summary}
          </p>
        </div>
      </div>
      <div className="divide-y divide-border">
        {shown.map((p) => (
          <ZoneRow
            key={p.id}
            product={p}
            active={selectedId === p.id}
            showPrice={p.price !== from}
            onPick={() => onPick(p.id)}
          />
        ))}
      </div>
      {products.length > SHORT_LIST && (
        <button
          type="button"
          onClick={() => setShowAll(!expanded)}
          className="w-full border-t border-border px-3 py-2.5 text-xs font-semibold text-accent-blue hover:bg-surface cursor-pointer"
        >
          {expanded ? "Show fewer" : `Show all ${products.length} car parks in the ${a.name}`}
        </button>
      )}
    </div>
  );
}

function ZoneRow({
  product,
  active,
  showPrice,
  onPick,
}: {
  product: ParkingProduct;
  active: boolean;
  showPrice: boolean;
  onPick: () => void;
}) {
  return (
    <div data-cp={product.id} className="scroll-mt-24 scroll-mb-28">
      <label
        className={`w-full flex items-center gap-3 text-left px-3 py-2.5 transition-colors cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:-outline-offset-2 has-[:focus-visible]:outline-accent-blue ${
          active ? "bg-accent-blue/5" : "hover:bg-surface"
        }`}
      >
        <input
          type="radio"
          name="car-park"
          value={product.id}
          checked={active}
          onChange={onPick}
          className="sr-only"
        />
        <span
          className={`size-4 rounded-full border-2 grid place-items-center shrink-0 ${
            active ? "border-accent-blue" : "border-border"
          }`}
          aria-hidden
        >
          {active && <span className="size-2 rounded-full bg-accent-blue" />}
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-center gap-1.5 flex-wrap">
            <ParkCode code={product.code} colour={product.colour} />
            <span className="text-sm font-medium">{product.name}</span>
            {product.confirmed && (
              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold uppercase tracking-wide text-success bg-success/10 rounded-full px-1.5 py-0.5">
                <ShieldCheck className="size-3" /> Confirmed
              </span>
            )}
          </span>
          <span className="flex items-center gap-1 text-xs text-muted-foreground">
            <Footprints className="size-3 shrink-0" />
            {product.walkMinutes
              ? `${product.walkMinutes} min walk to the arena`
              : "Walk time to be confirmed"}
          </span>
        </span>
        {showPrice && (
          <span className="text-sm font-bold text-accent-blue tabular-nums">
            {formatPrice(product.price)}
          </span>
        )}
        {active && <Check aria-hidden className="size-4 text-accent-blue shrink-0" />}
      </label>
    </div>
  );
}

function SelectedChip({ productId }: { productId: string }) {
  const p = getProduct(productId);
  if (!p) return null;
  return (
    <p className="flex items-center gap-2 rounded-xl border border-accent-blue/30 bg-accent-blue/5 px-3 py-2 text-xs">
      <span
        className="size-3 rounded-[4px] shrink-0"
        style={{ background: p.colour }}
        aria-hidden
      />
      <span>
        Selected on the map:{" "}
        <span className="font-semibold">{p.code ? `${p.code} ${p.name}` : p.name}</span> ·{" "}
        {p.area === "onsite" ? "On-site" : areas[p.area].name}
      </span>
    </p>
  );
}

function OptionCard({
  product,
  active,
  onPick,
  badge,
  note,
}: {
  product: Product;
  active: boolean;
  onPick: () => void;
  badge?: string;
  note?: string;
}) {
  return (
    <label
      data-cp={product.id}
      className={`w-full flex items-start gap-3 text-left rounded-xl border p-3 transition-all cursor-pointer scroll-mt-24 scroll-mb-28 ${CHOICE_FOCUS} ${
        active
          ? "border-accent-blue bg-accent-blue/5 ring-2 ring-accent-blue/20"
          : "border-border hover:border-foreground/30"
      }`}
    >
      <input
        type="radio"
        name="car-park"
        value={product.id}
        checked={active}
        onChange={onPick}
        className="sr-only"
      />
      <span
        className="mt-0.5 size-4 rounded-[5px] shrink-0 border border-black/10"
        style={{ background: product.colour }}
        aria-hidden
      />
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2 flex-wrap">
          <ParkCode code={product.code} colour={product.colour} />
          <span className="text-sm font-semibold">{product.name}</span>
          {badge && (
            <span className="text-[10px] font-bold uppercase tracking-wide text-success bg-success/10 rounded-full px-1.5 py-0.5">
              {badge}
            </span>
          )}
          {product.provisional && (
            <span className="text-[10px] font-bold uppercase tracking-wide text-warning bg-warning/10 rounded-full px-1.5 py-0.5">
              Provisional
            </span>
          )}
        </span>
        <span className="block text-xs text-muted-foreground mt-0.5">{note ?? product.short}</span>
      </span>
      <span className="text-right shrink-0">
        <span className="block text-sm font-bold text-accent-blue">
          {formatPrice(product.price)}
        </span>
        <span className="block text-[10px] text-muted-foreground">{product.unit}</span>
      </span>
      {active && <Check aria-hidden className="size-4 text-accent-blue shrink-0 mt-0.5" />}
    </label>
  );
}

function Step({
  id,
  n,
  title,
  done,
  disabled,
  collapsed,
  summary,
  onEdit,
  children,
}: {
  id?: string;
  n: number;
  title: string;
  done?: boolean;
  disabled?: boolean;
  /** Answered steps fold into a one-line summary, to keep the parking choices in view. */
  collapsed?: boolean;
  summary?: string;
  onEdit?: () => void;
  children: React.ReactNode;
}) {
  const fold = collapsed && !!summary;
  return (
    <section id={id} className={`scroll-mt-28 ${disabled ? "opacity-45" : ""}`}>
      {fold ? (
        <button
          type="button"
          onClick={onEdit}
          className="group w-full flex items-center gap-2.5 rounded-xl border border-border bg-surface px-3 py-2.5 text-left transition-colors hover:border-foreground/30 cursor-pointer"
        >
          <span className="size-6 rounded-full grid place-items-center bg-success text-white shrink-0">
            <Check className="size-3" strokeWidth={3} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {title}
            </span>
            <span className="block text-sm font-semibold truncate">{summary}</span>
          </span>
          <span className="text-xs font-semibold text-accent-blue shrink-0 group-hover:underline">
            Change
          </span>
        </button>
      ) : (
        <>
          <h3 className="flex items-center gap-2.5 text-base font-semibold mb-3">
            <span
              className={`size-6 rounded-full grid place-items-center text-xs font-bold shrink-0 ${
                done ? "bg-success text-white" : "bg-foreground text-white"
              }`}
            >
              {done ? <Check className="size-3" strokeWidth={3} /> : n}
            </span>
            {title}
          </h3>
          {children}
        </>
      )}
    </section>
  );
}

const DIRECTION_WORD = {
  north: "the North",
  south: "the South",
  east: "the East",
  west: "the West",
} as const;

function OriginLookup({
  disabled,
  origin,
  onFound,
  onClear,
}: {
  disabled?: boolean;
  origin: Origin | null;
  onFound: (o: Origin) => void;
  onClear: () => void;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState<"search" | "gps" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim() || busy) return;
    setBusy("search");
    setError(null);
    try {
      const o = await lookupOrigin(query);
      if (o) onFound(o);
      else
        setError("We couldn't find that. Try a full UK postcode (e.g. SW1A 1AA) or a town name.");
    } catch {
      setError("Postcode lookup isn't responding. Pick your direction below instead.");
    } finally {
      setBusy(null);
    }
  };

  const locate = () => {
    if (!navigator.geolocation || busy) return;
    setBusy("gps");
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        onFound({
          ...p,
          label: "your current location",
          miles: milesBetween(p, VENUE),
          direction: directionFrom(p),
        });
        setBusy(null);
      },
      () => {
        setError("We couldn't get your location. Enter a postcode instead.");
        setBusy(null);
      },
      { timeout: 10000, maximumAge: 300000 },
    );
  };

  return (
    <div>
      <search>
        <form onSubmit={search} className="flex gap-2">
          <label className="relative flex-1">
            <span className="sr-only">Postcode or town you're travelling from</span>
            <MapPin
              className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground"
              aria-hidden
            />
            <input
              type="text"
              name="from"
              autoComplete="postal-code"
              autoCorrect="off"
              spellCheck={false}
              enterKeyHint="search"
              placeholder="Postcode or town, e.g. SG1 2AX"
              value={query}
              disabled={disabled}
              onChange={(e) => setQuery(e.target.value)}
              className="w-full rounded-xl border border-border bg-white pl-9 pr-3 py-2.5 text-base sm:text-sm uppercase placeholder:normal-case focus:outline-hidden focus:ring-2 focus:ring-accent-blue/30 focus:border-accent-blue disabled:cursor-not-allowed"
            />
          </label>
          <button
            type="submit"
            disabled={disabled || !query.trim() || !!busy}
            className="inline-flex items-center gap-1.5 rounded-xl bg-foreground text-white px-4 text-sm font-semibold disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            {busy === "search" ? (
              <Loader2 aria-hidden className="size-4 motion-safe:animate-spin" />
            ) : (
              <Search className="size-4" />
            )}
            Find
          </button>
        </form>
      </search>
      <button
        type="button"
        onClick={locate}
        disabled={disabled || !!busy}
        className="mt-1 -ml-1 inline-flex items-center gap-1.5 px-1 py-2.5 sm:py-1 text-sm sm:text-xs font-semibold text-accent-blue hover:underline disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
      >
        {busy === "gps" ? (
          <Loader2 aria-hidden className="size-3.5 motion-safe:animate-spin" />
        ) : (
          <LocateFixed className="size-3.5" />
        )}
        Use my current location
      </button>
      {error && (
        <p className="flex gap-1.5 text-xs text-danger mt-2" role="alert">
          <AlertTriangle className="size-3.5 shrink-0 mt-px" /> {error}
        </p>
      )}
      {origin && !error && (
        <p className="flex items-start gap-1.5 text-xs text-success mt-2" role="status">
          <Check className="size-3.5 shrink-0 mt-px" strokeWidth={3} />
          <span>
            <span className="font-semibold">{origin.label}</span> is about{" "}
            {formatMiles(origin.miles)} from Knebworth, so you'll be arriving from{" "}
            {DIRECTION_WORD[origin.direction]}.{" "}
            <button
              type="button"
              onClick={onClear}
              className="underline text-muted-foreground cursor-pointer"
            >
              Clear
            </button>
          </span>
        </p>
      )}
    </div>
  );
}
