/** The event booking page. Rendered at "/" (homepage) and at /events/$eventId. */
import { Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import {
  ChevronRight,
  ChevronDown,
  AlertTriangle,
  CalendarDays,
  MapPin,
  Car,
  Footprints,
  Navigation,
  LogOut,
  Route as RouteIcon,
  Minus,
  Plus,
  ShoppingCart,
} from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { TrustBadges } from "@/components/trust-badges";
import { ParkingMap } from "@/components/parking-map";
import {
  BookingPanel,
  TripPicker,
  initialBooking,
  pickProduct,
  type BookingState,
} from "@/components/booking-panel";
import {
  type Event,
  areas,
  getProduct,
  formatPrice,
  formatDayMonth,
  parkingProducts,
  recommendedZones,
  routes,
  productLabel,
  availableOn,
} from "@/lib/tickets-data";
import { summarise, cartToSearch, sameLine, fixtureFor, type CartLine } from "@/lib/booking";
import { scrollBehavior } from "@/lib/motion";
import { SHOW_ARRIVAL_SLOTS, slotFits, type SlotId } from "@/lib/arrival-slots";
import { ArrivalSlotPicker } from "@/components/arrival-slot-picker";

/** Cheapest car park, for the "Parking from" label. */
const LOWEST_PRICE = Math.min(...parkingProducts.map((p) => p.price));

export function EventPage({ event }: { event: Event }) {
  const navigate = useNavigate();
  const [booking, setBooking] = useState<BookingState>(initialBooking);
  // One line per car park per night, so several car parks or nights can be booked together.
  const [cart, setCart] = useState<CartLine[]>([]);
  const cartCount = cart.reduce((n, l) => n + l.qty, 0);

  const summary = summarise(booking);
  /** Night, direction and car park chosen: the arrival time is all that's left. */
  const chosen = !!summary && !!booking.fixtureId && !!booking.direction;
  const ready = chosen && (!SHOW_ARRIVAL_SLOTS || !!booking.slot);
  const setSlot = (slot: SlotId) => setBooking((b) => ({ ...b, slot }));

  // What the map should emphasise, even before a car park is chosen.
  const focusArea =
    summary?.product.area ??
    (booking.parkingType === "onsite" || booking.vehicle === "campervan"
      ? "onsite"
      : booking.direction
        ? recommendedZones(booking.direction, booking.origin?.lat)[0]
        : null);
  const previewRoute =
    summary?.route.id ?? (focusArea && focusArea !== "onsite" ? areas[focusArea].route : null);
  /**
   * Before a night is chosen the map is an overview: availability and price depend on the night,
   * and the route on the direction. A click there only previews a car park; it is selected once a
   * night is picked, if it is on sale that night.
   */
  const [mapPreview, setMapPreview] = useState<string | null>(null);
  /** A previewed car park that turned out not to be on sale on the night picked. */
  const [previewSoldOut, setPreviewSoldOut] = useState<string | null>(null);
  const pickOnMap = (productId: string) => {
    if (!booking.fixtureId) {
      setMapPreview(productId);
      return;
    }
    setMapPreview(null);
    setPreviewSoldOut(null);
    setBooking((b) => pickProduct(b, productId));
  };
  useEffect(() => {
    if (!booking.fixtureId || !mapPreview) return;
    const p = getProduct(mapPreview);
    if (p && availableOn(p, booking.fixtureId)) {
      setBooking((b) => (b.productId ? b : pickProduct(b, mapPreview)));
    } else {
      setPreviewSoldOut(mapPreview);
    }
    setMapPreview(null);
  }, [booking.fixtureId, mapPreview]);
  const previewProduct = mapPreview ? getProduct(mapPreview) : undefined;
  const soldOutProduct =
    previewSoldOut && !booking.productId ? getProduct(previewSoldOut) : undefined;

  // Phones: the map sits below the steps and stays hidden until the customer asks for it.
  const [mapOpen, setMapOpen] = useState(false);
  const showMap = () => {
    setMapOpen(true);
    requestAnimationFrame(() =>
      document
        .getElementById("map-panel")
        ?.scrollIntoView({ behavior: scrollBehavior(), block: "start" }),
    );
  };

  // Same cart as the full-screen map: add the selection first, then carry on to checkout.
  const cartLine = cart.find((l) => sameLine(l, booking)) ?? null;
  const inCart = !!cartLine && cartLine.qty === booking.qty && cartLine.slot === booking.slot;
  // Confirmation that drops down from the header cart, then clears itself.
  const [notice, setNotice] = useState<{ id: number; updated: boolean; line: CartLine } | null>(
    null,
  );
  const addToCart = () => {
    if (!booking.productId) return;
    const line: CartLine = {
      fixtureId: booking.fixtureId,
      direction: booking.direction,
      productId: booking.productId,
      qty: booking.qty,
      badge: booking.blueBadge,
      slot: booking.slot,
    };
    // Same car park and night replaces its line (a new count); anything else is added to the cart.
    setCart((c) =>
      c.some((l) => sameLine(l, line))
        ? c.map((l) => (sameLine(l, line) ? line : l))
        : [...c, line],
    );
    setNotice({ id: Date.now(), updated: !!cartLine, line });
  };
  // A car park added from the map before the night or direction was chosen takes them once they are.
  useEffect(() => {
    setCart((c) =>
      c.some((l) => (!l.fixtureId && booking.fixtureId) || (!l.direction && booking.direction))
        ? c.map((l) => ({
            ...l,
            fixtureId: l.fixtureId ?? booking.fixtureId,
            direction: l.direction ?? booking.direction,
          }))
        : c,
    );
  }, [booking.fixtureId, booking.direction]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 6000);
    return () => clearTimeout(t);
  }, [notice]);
  const noticeProduct = notice ? getProduct(notice.line.productId) : undefined;
  const noticeFixture = fixtureFor(notice?.line.fixtureId);

  // Checkout takes everything in the cart, not just the car park on screen.
  const canCheckout =
    cart.length > 0 &&
    cart.every((l) => l.fixtureId && l.direction && (!SHOW_ARRIVAL_SLOTS || l.slot));
  const goCheckout = () => {
    if (!canCheckout) return;
    navigate({
      to: "/checkout/$eventId",
      params: { eventId: event.id },
      search: cartToSearch(cart),
    });
  };

  const [title, subtitle] = event.name.split(" - ");
  const firstFixture = event.fixtures[0];
  const lastFixture = event.fixtures[event.fixtures.length - 1];
  const fixture = fixtureFor(booking.fixtureId);

  const ctaLabel = !booking.fixtureId
    ? "Pick a date"
    : !booking.direction
      ? "Tell us where you're coming from"
      : !booking.productId
        ? "Choose a car park"
        : SHOW_ARRIVAL_SLOTS && !booking.slot
          ? "Choose an arrival time"
          : inCart
            ? "Continue to checkout"
            : cartLine
              ? "Update cart"
              : "Add to cart";
  const onCta = inCart ? goCheckout : addToCart;
  // More vehicles than a slot has left means picking the time again.
  const setQty = (qty: number) =>
    setBooking((b) => ({
      ...b,
      qty,
      slot:
        b.slot && b.productId && !slotFits(b.productId, b.fixtureId, b.slot, qty) ? null : b.slot,
    }));
  const qtyNoun = booking.vehicle === "campervan" ? "campervan" : "vehicle";

  return (
    <div className="min-h-screen bg-surface pb-28 lg:pb-0">
      <SiteHeader
        containerClassName="max-w-7xl px-4"
        cartCount={cartCount}
        cartNotice={
          notice && noticeProduct
            ? {
                id: notice.id,
                title: notice.updated ? "Cart updated" : "Added to your cart",
                detail: `${notice.line.qty} × ${noticeProduct.name}${noticeFixture ? ` · ${formatDayMonth(noticeFixture.date)}` : ""}`,
                price: formatPrice(noticeProduct.price * notice.line.qty),
                onCheckout: canCheckout ? goCheckout : undefined,
                onClose: () => setNotice(null),
              }
            : null
        }
        onCartClick={canCheckout ? goCheckout : undefined}
      />

      <main>
        {/* Hero */}
        <section className="relative w-full overflow-hidden bg-black">
          {/* Photo sits on the right; black on the left carries the text */}
          <div className="absolute inset-y-0 right-0 w-full md:w-[62%] lg:w-[58%]">
            <img
              src={event.heroImage ?? event.image}
              alt=""
              width={1581}
              height={1054}
              // The hero photo is the page's largest paint: fetch it ahead of other images.
              fetchPriority="high"
              className="size-full object-cover object-[center_25%]"
            />
            {/* Fade the photo's left edge into the black */}
            <div className="absolute inset-0 hidden md:block bg-gradient-to-r from-black via-black/30 via-35% to-transparent" />
            {/* Soft fade at the bottom where the planner card overlaps */}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent via-40% to-transparent" />
            {/* On mobile the text sits over the photo, so darken it */}
            <div className="absolute inset-0 md:hidden bg-black/60" />
          </div>
          <div className="relative z-10 max-w-7xl mx-auto px-4 pt-24 md:pt-32 pb-36 md:pb-48">
            <div className="md:max-w-[46%] lg:max-w-[50%]">
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs sm:text-sm font-medium uppercase tracking-wider text-white/85 mb-4">
                <CalendarDays className="size-4 shrink-0" />
                {formatDayMonth(firstFixture.date)} – {formatDayMonth(lastFixture.date)} 2027 · 6
                nights
                <MapPin className="size-4 shrink-0 ml-1" />
                {event.venue}
              </p>
              <h1>
                <span className="event-hero-title block">{title}</span>
                <span className="block mt-2 text-lg sm:text-2xl font-bold tracking-tight text-white">
                  {subtitle} · Official Parking
                </span>
              </h1>
              <p className="mt-3 max-w-xl text-sm sm:text-base leading-relaxed text-white/80">
                {event.tagline}
              </p>
            </div>
          </div>
        </section>

        {/* Journey planner: chooser + map across the full content width, overlapping the hero */}
        <section
          id="planner"
          className="relative z-20 [.map-expanded_&]:z-[70] -mt-24 md:-mt-36 px-4 max-w-7xl mx-auto scroll-mt-20"
          aria-labelledby="planner-title"
        >
          <div className="bg-white rounded-3xl border border-border shadow-[0_30px_80px_-30px_rgba(15,23,42,0.45)] overflow-clip grid grid-cols-1 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,28rem)_minmax(0,1fr)]">
            {/* Chooser */}
            <div className="p-6 sm:p-8">
              <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-accent-blue mb-2">
                Plan your journey
              </p>
              <h2
                id="planner-title"
                tabIndex={-1}
                className="outline-none text-2xl sm:text-3xl font-bold tracking-tight mb-1.5"
              >
                Book your parking
              </h2>
              <p className="text-sm text-muted-foreground mb-8">
                Three quick choices and we&apos;ll put you on the route that gets you in and out
                fastest. One pass per vehicle, per show date.
              </p>
              <BookingPanel
                fixtures={event.fixtures}
                state={booking}
                onChange={setBooking}
                onShowMap={showMap}
              />
            </div>

            {/* Map, route and total, pinned beside the chooser on desktop */}
            <div
              id="map-panel"
              className={`${mapOpen ? "" : "hidden"} lg:block scroll-mt-20 bg-surface border-t lg:border-t-0 lg:border-l border-border p-4 sm:p-6`}
            >
              <div className="lg:sticky lg:top-20 flex flex-col gap-4 lg:h-[calc(100vh-6rem)] lg:min-h-[640px]">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <h3 className="font-bold text-base flex items-center gap-2">
                      <RouteIcon className="size-4 text-accent-blue" />{" "}
                      {booking.fixtureId
                        ? "Choose your car park on the map"
                        : "Explore the car parks"}
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {parkingProducts.length} car parks across Knebworth Park and three Stevenage
                      zones.{" "}
                      {booking.fixtureId
                        ? "Click one to select it."
                        : "Pick your night to see what's available."}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMapOpen(false);
                      const title = document.getElementById("planner-title");
                      title?.scrollIntoView({ behavior: scrollBehavior() });
                      // The button is about to be hidden, so keep focus in the planner.
                      title?.focus({ preventScroll: true });
                    }}
                    className="lg:hidden order-first w-full text-left text-sm font-semibold text-accent-blue cursor-pointer"
                  >
                    ← Back to the list
                  </button>
                  {previewRoute && (
                    <span
                      className="text-[11px] font-bold uppercase tracking-wide text-white rounded-full px-2.5 py-1"
                      style={{ background: routes[previewRoute].colour }}
                    >
                      {routes[previewRoute].name}
                    </span>
                  )}
                </div>
                <ParkingMap
                  className="h-[min(440px,60svh)] sm:h-[520px] lg:h-auto lg:flex-1 lg:min-h-[340px]"
                  selectedId={booking.productId ?? mapPreview}
                  focusArea={focusArea}
                  direction={booking.direction}
                  origin={booking.origin}
                  blueBadge={booking.blueBadge}
                  fixtureId={booking.fixtureId}
                  onSelect={pickOnMap}
                  qty={booking.qty}
                  onQty={setQty}
                  maxQty={MAX_QTY}
                  onAddToCart={booking.fixtureId ? addToCart : undefined}
                  cart={cartLine}
                  slot={booking.slot}
                  onSlot={SHOW_ARRIVAL_SLOTS ? setSlot : undefined}
                  trip={
                    <TripPicker fixtures={event.fixtures} state={booking} onChange={setBooking} />
                  }
                  nextLabel={
                    !booking.fixtureId
                      ? "Next: pick a show date"
                      : !booking.direction
                        ? "Next: where you're coming from"
                        : "Continue to checkout"
                  }
                  onNext={() => {
                    const step = !booking.fixtureId
                      ? "step-night"
                      : !booking.direction
                        ? "step-from"
                        : null;
                    if (!step) return goCheckout();
                    requestAnimationFrame(() =>
                      document
                        .getElementById(step)
                        ?.scrollIntoView({ behavior: scrollBehavior(), block: "start" }),
                    );
                  }}
                />

                {summary ? (
                  <details className="group rounded-2xl border border-border bg-white overflow-hidden shrink-0">
                    <summary
                      className="list-none cursor-pointer px-4 py-2.5 text-white text-sm font-semibold flex items-center gap-2"
                      style={{ background: summary.route.colour }}
                    >
                      <Navigation className="size-4 shrink-0" />
                      <span className="flex-1 min-w-0 truncate">
                        {summary.product.name}: follow the {summary.route.name}
                      </span>
                      <span className="text-xs font-medium text-white/80 shrink-0">
                        <span className="group-open:hidden">Show directions</span>
                        <span className="hidden group-open:inline">Hide</span>
                      </span>
                      <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" />
                    </summary>
                    <div className="p-3.5 grid sm:grid-cols-3 gap-4 max-h-56 overflow-y-auto">
                      <RouteFact
                        icon={<Navigation className="size-3.5" />}
                        label="Arriving"
                        text={summary.arrive}
                      />
                      <RouteFact
                        icon={<Footprints className="size-3.5" />}
                        label="Entry"
                        text={summary.gate}
                      />
                      <RouteFact
                        icon={<LogOut className="size-3.5" />}
                        label="Leaving"
                        text={summary.depart}
                      />
                    </div>
                  </details>
                ) : previewProduct ? (
                  <div className="shrink-0 flex items-start gap-3 rounded-2xl border border-border bg-white px-4 py-3">
                    <span
                      className="mt-1 size-3 rounded-[4px] shrink-0"
                      style={{ background: previewProduct.colour }}
                      aria-hidden
                    />
                    <div className="min-w-0 text-sm" aria-live="polite">
                      <p className="font-semibold truncate">
                        {productLabel(previewProduct)} ·{" "}
                        {previewProduct.area === "onsite"
                          ? "On-site"
                          : areas[previewProduct.area].name}
                      </p>
                      <p className="text-muted-foreground text-xs mt-0.5">
                        Pick your night to check it&apos;s available and see the price. We&apos;ll
                        keep it in mind.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMapPreview(null)}
                      className="ml-auto shrink-0 text-xs font-semibold text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      Clear
                    </button>
                  </div>
                ) : (
                  <p
                    className="shrink-0 rounded-2xl border border-dashed border-border bg-white/60 px-4 py-3 text-sm text-muted-foreground"
                    aria-live="polite"
                  >
                    {soldOutProduct && fixture
                      ? `${productLabel(soldOutProduct)} isn't on sale on ${formatDayMonth(fixture.date)}. Choose another car park.`
                      : !booking.fixtureId
                        ? "Pick your night and where you're travelling from, and we'll recommend parking on your route."
                        : booking.direction
                          ? "Choose a car park to see your arrival, entry and exit directions."
                          : "Tell us where you're travelling from and we'll highlight the zone on your route."}
                  </p>
                )}

                {/* Total + CTA (desktop; smaller screens use the sticky bar) */}
                <div className="hidden lg:block shrink-0 rounded-2xl bg-black text-white p-4 pl-5">
                  {SHOW_ARRIVAL_SLOTS && chosen && summary && (
                    <div className="pb-3.5 mb-3.5 border-b border-white/15">
                      <ArrivalSlotPicker
                        tone="dark"
                        productId={summary.product.id}
                        fixtureId={booking.fixtureId}
                        qty={booking.qty}
                        value={booking.slot}
                        onPick={setSlot}
                      />
                    </div>
                  )}
                  <div className="flex items-center gap-4">
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] uppercase tracking-wider text-white/60 truncate">
                        {summary && fixture
                          ? `${booking.qty} × ${summary.product.name} · ${formatDayMonth(fixture.date)}`
                          : "Parking from"}
                      </p>
                      <p className="text-2xl font-bold tabular-nums">
                        {summary ? formatPrice(summary.subtotal) : formatPrice(LOWEST_PRICE)}
                      </p>
                      {summary && summary.fee > 0 && (
                        <p className="text-[11px] text-white/60">
                          + {formatPrice(summary.fee)} booking fee
                        </p>
                      )}
                    </div>
                    {chosen && (
                      <QtyStepper qty={booking.qty} onQty={setQty} noun={qtyNoun} tone="dark" />
                    )}
                    <button
                      type="button"
                      onClick={onCta}
                      disabled={!ready}
                      className="shrink-0 bg-white text-black font-semibold px-5 py-3 rounded-xl hover:bg-white/90 transition flex items-center gap-1.5 disabled:bg-white/15 disabled:text-white/60 disabled:cursor-not-allowed text-sm"
                    >
                      {ready && !inCart && <ShoppingCart className="size-4" />}
                      {ctaLabel}
                      {ready && inCart && <ChevronRight className="size-4" />}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Supporting content */}
        <section className="px-4 max-w-7xl mx-auto pt-14 md:pt-20">
          <div className="mb-12">
            <ServiceExplainer
              icon={<Car className="size-5" />}
              title="Parking"
              text="On-site car parks at Knebworth Park (Red, Green and Accessible, plus White with campervan pitches on Saturdays only), and Park & Walk across three Stevenage zones: Blue (north and town centre), Purple (east, Fairlands Valley) and Pink (south, Shephall and Bedwell). Each has its own signed approach."
            />
          </div>

          <div className="grid lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-10 mb-12">
            <div>
              <h2 className="font-bold text-xl mb-3">About parking at Knebworth &apos;27</h2>
              <p className="text-sm text-muted-foreground leading-relaxed whitespace-pre-line mb-8">
                {event.description}
              </p>
              <div className="flex flex-col divide-y divide-border sm:grid sm:grid-cols-3 sm:gap-4 sm:divide-y-0 py-2 sm:py-6 border border-border bg-white rounded-xl px-5">
                <Fact label="Show dates" value="11–12, 18–19, 25–26 Sep" />
                <Fact label="Car parks open" value="12:00 (TBC)" />
                <Fact label="Egress target" value="2.5 hours" />
              </div>
            </div>
            <div className="bg-warning/10 border border-warning/30 rounded-2xl p-6 self-start">
              <h2 className="font-semibold text-base mb-3 flex items-center gap-2">
                <AlertTriangle className="size-4 text-warning shrink-0" />
                Important information
              </h2>
              <ul className="text-sm text-muted-foreground space-y-2 list-disc pl-5">
                <li>Pre-booked only. There is no pay-on-the-day parking at the venue.</li>
                <li>
                  Controlled Parking Zones will operate on residential streets. Unbooked vehicles
                  will be turned away or fined.
                </li>
                <li>
                  On show days the A1(M) J7 roundabout serves the venue only, with no through access
                  to Stevenage.
                </li>
                <li>
                  Follow the signed route for the car park on your pass, even if your sat-nav
                  suggests another road.
                </li>
              </ul>
            </div>
          </div>

          <div className="max-w-3xl">
            <h2 id="faq-title" className="font-bold text-xl mb-3">
              Frequently asked
            </h2>
            {/* Native <details> disclosures: keyboard and screen reader support built in, and
              closed answers still turn up in find-in-page. */}
            <div
              role="group"
              aria-labelledby="faq-title"
              className="border-y border-border divide-y divide-border mb-8"
            >
              {event.faq.map((f: { q: string; a: string }, i: number) => (
                <details key={i} className="group" open={i === 0 || undefined}>
                  <summary className="list-none [&::-webkit-details-marker]:hidden flex items-center gap-2 py-4 text-left cursor-pointer">
                    <ChevronDown
                      aria-hidden
                      className="size-4 shrink-0 text-muted-foreground -rotate-90 group-open:rotate-0 motion-safe:transition-transform"
                    />
                    <span className="font-medium text-sm">{f.q}</span>
                  </summary>
                  <p className="text-sm text-muted-foreground pb-4 pl-6 max-w-prose">{f.a}</p>
                </details>
              ))}
            </div>

            <details className="border border-border rounded-xl p-4 bg-white">
              <summary className="font-medium text-sm cursor-pointer">Terms & conditions</summary>
              <p className="text-sm text-muted-foreground mt-3 leading-relaxed">{event.terms}</p>
            </details>
          </div>
        </section>
      </main>

      <TrustBadges className="mt-16 bg-white" />
      <SiteFooter containerClassName="max-w-7xl px-4" />

      {/* Mobile / tablet sticky CTA */}
      <div className="lg:hidden fixed bottom-0 inset-x-0 bg-white border-t border-border px-4 py-3 z-40 shadow-2xl">
        {SHOW_ARRIVAL_SLOTS && chosen && summary && (
          <div className="pb-3 mb-3 border-b border-border">
            <ArrivalSlotPicker
              tone="light"
              productId={summary.product.id}
              fixtureId={booking.fixtureId}
              qty={booking.qty}
              value={booking.slot}
              onPick={setSlot}
            />
          </div>
        )}
        <div className="flex items-center justify-between gap-2.5">
          {/* The price block gives way first: long car park names truncate, the button never wraps. */}
          <div className={`${chosen ? "min-w-[4.75rem] flex-1" : "shrink-0"}`}>
            <p className="truncate text-[10px] uppercase font-medium text-muted-foreground tracking-wider">
              {summary ? productLabel(summary.product) : "Parking from"}
            </p>
            <p className="text-xl font-bold text-accent-blue tabular-nums whitespace-nowrap">
              {summary ? formatPrice(summary.subtotal) : formatPrice(LOWEST_PRICE)}
            </p>
          </div>
          {chosen && <QtyStepper qty={booking.qty} onQty={setQty} noun={qtyNoun} tone="light" />}
          <button
            type="button"
            onClick={onCta}
            disabled={!ready}
            className={`${chosen ? "shrink-0 whitespace-nowrap px-3 min-[360px]:px-4" : "flex-1 min-w-0 px-3 text-center leading-tight"} min-h-12 bg-accent-blue text-white font-semibold py-2.5 rounded-xl disabled:opacity-40 flex items-center justify-center gap-1.5 text-sm`}
          >
            {ready && !inCart && (
              <ShoppingCart className="hidden min-[360px]:block size-4 shrink-0" />
            )}
            {ready && inCart ? "Checkout" : chosen && !ready ? "Pick a time" : ctaLabel}
            {ready && inCart && <ChevronRight className="size-4 shrink-0" />}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Most passes one customer can book for a night. */
const MAX_QTY = 4;

/** Number of vehicles, sitting beside the CTA (same pairing as the full-screen map). */
function QtyStepper({
  qty,
  onQty,
  noun,
  tone,
}: {
  qty: number;
  onQty: (qty: number) => void;
  noun: string;
  tone: "dark" | "light";
}) {
  const btn =
    tone === "dark"
      ? "border-white/30 text-white hover:border-white"
      : "border-slate-300 bg-white hover:border-accent-blue";
  return (
    <div
      className="flex items-center gap-1.5 shrink-0"
      role="group"
      aria-label={`Number of ${noun}s`}
    >
      <button
        type="button"
        onClick={() => onQty(Math.max(1, qty - 1))}
        disabled={qty <= 1}
        className={`size-8 border rounded-full grid place-items-center disabled:opacity-30 transition-colors cursor-pointer disabled:cursor-not-allowed ${btn}`}
        aria-label={`Remove ${noun}`}
      >
        <Minus className="size-3.5" />
      </button>
      <span className="w-6 text-center font-bold tabular-nums text-base" aria-live="polite">
        {qty}
      </span>
      <button
        type="button"
        onClick={() => onQty(Math.min(MAX_QTY, qty + 1))}
        disabled={qty >= MAX_QTY}
        className={`size-8 border rounded-full grid place-items-center disabled:opacity-30 transition-colors cursor-pointer disabled:cursor-not-allowed ${btn}`}
        aria-label={`Add ${noun}`}
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

function ServiceExplainer({
  icon,
  title,
  text,
}: {
  icon: React.ReactNode;
  title: string;
  text: string;
}) {
  return (
    <div className="rounded-2xl border border-border p-5 bg-white">
      <div className="flex items-center gap-2 mb-2 text-accent-blue">
        {icon}
        <h3 className="font-bold text-sm text-foreground">{title}</h3>
      </div>
      <p className="text-sm text-muted-foreground leading-relaxed">{text}</p>
    </div>
  );
}

function RouteFact({ icon, label, text }: { icon: React.ReactNode; label: string; text: string }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-[10px] uppercase font-semibold tracking-wider text-muted-foreground mb-1">
        {icon}
        {label}
      </p>
      <p className="text-xs leading-relaxed">{text}</p>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 sm:block sm:py-0">
      <p className="text-[10px] uppercase font-medium text-muted-foreground tracking-wider sm:mb-1">
        {label}
      </p>
      <p className="text-base font-semibold text-right sm:text-left">{value}</p>
    </div>
  );
}
