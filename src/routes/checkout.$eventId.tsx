import { createFileRoute, Link, notFound } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Lock,
  CreditCard,
  ShieldCheck,
  Check,
  Clock,
  MapPin,
  CalendarDays,
  Compass,
  Navigation,
  QrCode,
  AlertCircle,
} from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { AppleLogo, ApplePayMark, GoogleG, GooglePayMark } from "@/components/pay-icons";
import {
  getEvent,
  getProduct,
  availableOn,
  formatDate,
  formatPrice,
  type DirectionId,
  type Fixture,
  productLabel,
} from "@/lib/tickets-data";
import {
  summarise,
  directionLabel,
  fixtureFor,
  checkoutItems,
  orderTotals,
  type CheckoutSearch,
  type CheckoutItem,
  type BookingSummary,
} from "@/lib/booking";
import { saveBooking, prettyPlate } from "@/lib/bookings-store";
import { RouteQr } from "@/components/route-qr";
import { checkForm, useUserInvalidAria } from "@/lib/form-a11y";
import { scrollBehavior } from "@/lib/motion";
import { getSlot, SLOT_IDS, type SlotId } from "@/lib/arrival-slots";

const DIRS: DirectionId[] = ["north", "south", "west", "east"];
const clampQty = (v: unknown) => Math.min(4, Math.max(1, Number(v) || 1));

/** Cart lines from the URL, dropping anything malformed. */
function parseItems(v: unknown): CheckoutItem[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const items = v.flatMap((x): CheckoutItem[] => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    if (typeof o.fixture !== "string" || typeof o.product !== "string") return [];
    return [
      {
        fixture: o.fixture,
        direction: DIRS.includes(o.direction as DirectionId)
          ? (o.direction as DirectionId)
          : undefined,
        product: o.product,
        qty: clampQty(o.qty),
        badge: o.badge === true ? true : undefined,
        slot: SLOT_IDS.includes(o.slot as SlotId) ? (o.slot as SlotId) : undefined,
      },
    ];
  });
  return items.length ? items.slice(0, 12) : undefined;
}

/** A cart line resolved against the event data. */
type Line = { item: CheckoutItem; fixture: Fixture; summary: BookingSummary };

export const Route = createFileRoute("/checkout/$eventId")({
  validateSearch: (s: Record<string, unknown>): CheckoutSearch => ({
    items: parseItems(s.items),
    fixture: typeof s.fixture === "string" ? s.fixture : undefined,
    direction: DIRS.includes(s.direction as DirectionId) ? (s.direction as DirectionId) : undefined,
    product: typeof s.product === "string" ? s.product : undefined,
    qty: s.qty === undefined ? undefined : clampQty(s.qty),
    badge: s.badge === true || s.badge === "true" ? true : undefined,
  }),
  loader: ({ params }) => {
    const event = getEvent(params.eventId);
    if (!event) throw notFound();
    return { event };
  },
  head: ({ loaderData }) => ({
    meta: loaderData
      ? [{ title: `Checkout: ${loaderData.event.name}` }, { name: "robots", content: "noindex" }]
      : [],
  }),
  component: CheckoutPage,
  errorComponent: ({ error }) => (
    <div className="p-8">{error instanceof Error ? error.message : String(error)}</div>
  ),
  notFoundComponent: () => <div className="p-8">Event not found</div>,
});

function CheckoutPage() {
  const { event } = Route.useLoaderData();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [step, setStep] = useState<1 | 2>(1);
  const [done, setDone] = useState(false);
  const [email, setEmail] = useState("");
  const [confirmEmail, setConfirmEmail] = useState("");
  const [reg, setReg] = useState("");
  const [firstName, setFirstName] = useState("");
  const [postcode, setPostcode] = useState("");
  const [orderRef] = useState(() => `OK27-${Math.floor(100000 + Math.random() * 900000)}`);

  const [secondsLeft, setSecondsLeft] = useState(10 * 60);
  useEffect(() => {
    if (done) return;
    const id = setInterval(() => setSecondsLeft((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [done]);
  const mmss = `${String(Math.floor(secondsLeft / 60)).padStart(2, "0")}:${String(secondsLeft % 60).padStart(2, "0")}`;
  const timeLow = secondsLeft <= 120;

  // Each step replaces the form without a page load, so take focus (and screen readers) to the
  // new step's heading, and keep the tab title in step with what's on screen.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const firstRender = useRef(true);
  useEffect(() => {
    document.title = `${done ? "Booking confirmed" : step === 2 ? "Payment" : "Checkout"}: ${event.name}`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    if (done) window.scrollTo({ top: 0, behavior: scrollBehavior() });
    headingRef.current?.focus({ preventScroll: done });
  }, [step, done, event.name]);

  // The two email fields must match: a custom validity message blocks submit natively and
  // shows the field's error once the customer has left it.
  const confirmEmailRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    confirmEmailRef.current?.setCustomValidity(
      confirmEmail && email.trim().toLowerCase() !== confirmEmail.trim().toLowerCase()
        ? "Email addresses do not match."
        : "",
    );
  }, [email, confirmEmail, step]);

  const [formArea, setFormArea] = useState<HTMLDivElement | null>(null);
  useUserInvalidAria(formArea);

  // Keep the booking so it can be found again in Manage booking.
  useEffect(() => {
    if (!done) return;
    // One saved booking per car park and night; the order's booking fee sits on the first.
    // Saved last to first, so Manage booking opens on the first line.
    [...lines].reverse().forEach((l, n) => {
      const i = lines.length - 1 - n;
      saveBooking({
        ref: i === 0 ? orderRef : `${orderRef}-${i + 1}`,
        email: email.trim(),
        firstName: firstName.trim() || undefined,
        eventId: event.id,
        fixtureId: l.fixture.id,
        productId: l.item.product,
        direction: l.item.direction,
        postcode: postcode || undefined,
        qty: l.item.qty,
        slot: l.item.slot,
        reg: reg ? prettyPlate(reg) : "",
        total: l.summary.subtotal + (i === 0 ? totals.fee : 0),
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  // White Car Park and campervan pitches are Saturdays only: a Sunday link counts as nothing chosen.
  const lines = checkoutItems(search).flatMap((item): Line[] => {
    const fixture = fixtureFor(item.fixture);
    const product = getProduct(item.product);
    const summary = summarise({
      productId: item.product,
      direction: item.direction ?? null,
      qty: item.qty,
    });
    if (!fixture || !product || !summary || !availableOn(product, fixture.id)) return [];
    return [{ item, fixture, summary }];
  });
  const totals = orderTotals(lines.map((l) => l.summary.subtotal));
  const qty = lines.reduce((n, l) => n + l.item.qty, 0);
  const free = totals.total === 0;
  const removeLine = (i: number) =>
    navigate({
      search: { items: lines.filter((_, n) => n !== i).map((l) => l.item) },
      replace: true,
    });
  const passWord = qty === 1 ? "pass" : "passes";

  const backLink = (
    <Link
      to="/"
      aria-label="Back to booking"
      className="-my-2 -ml-1.5 flex items-center gap-1 py-2 px-1.5 text-sm text-white/70 hover:text-white transition-colors"
    >
      <ChevronLeft className="size-4 sm:size-3.5" />
      {/* Phones: arrow only, so it doesn't run into "Manage booking". */}
      <span className="hidden sm:inline">Back to booking</span>
    </Link>
  );

  if (lines.length === 0) {
    return (
      <div className="min-h-screen bg-white">
        <SiteHeader containerClassName="max-w-5xl px-4" back={backLink} />
        <main className="max-w-5xl mx-auto px-4 py-12 text-center">
          <h1 className="text-2xl font-bold mb-2">Nothing selected yet</h1>
          <p className="text-muted-foreground mb-6">
            Choose your date, where you&apos;re travelling from to continue.
          </p>
          <Link
            to="/"
            className="inline-flex bg-accent-blue text-white font-medium px-5 py-3 rounded-xl"
          >
            Back to booking
          </Link>
        </main>
      </div>
    );
  }

  if (done) {
    return (
      <div className="min-h-screen bg-surface">
        <SiteHeader containerClassName="max-w-5xl px-4" back={backLink} />
        <main className="max-w-lg mx-auto px-4 py-14 sm:py-20">
          <div className="bg-white border border-border rounded-2xl p-6 sm:p-8 text-center shadow-[0_1px_2px_rgba(16,24,40,0.04),0_16px_40px_-16px_rgba(16,24,40,0.14)]">
            <div className="mx-auto mb-5 grid place-items-center size-20 rounded-full bg-success/10">
              <div className="size-16 rounded-full bg-success/15 grid place-items-center motion-safe:animate-in motion-safe:zoom-in-75 motion-safe:fade-in motion-safe:duration-500">
                <Check className="size-8 text-success" strokeWidth={2.5} />
              </div>
            </div>
            <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold mb-2 outline-none">
              You&apos;re booked in!
            </h1>
            <p className="text-sm text-muted-foreground mb-6">
              Your {lines.length === 1 ? `${productLabel(lines[0].summary.product)} ` : ""}
              {passWord} and route directions are on their way to{" "}
              <span className="font-semibold text-foreground">{email || "your email"}</span>.
            </p>

            {/* One pass per car park and night */}
            {lines.map(({ item, fixture, summary }, i) => (
              <div
                key={`${item.fixture}-${item.product}`}
                className={`rounded-xl border border-border overflow-hidden text-left ${i === lines.length - 1 ? "mb-6" : "mb-3"}`}
              >
                <div
                  className="px-4 py-3 text-white flex items-center justify-between gap-3"
                  style={{ background: summary.product.colour }}
                >
                  <div className="min-w-0">
                    <p className="text-[10px] uppercase tracking-wider font-semibold text-white/80">
                      Parking pass
                    </p>
                    <p className="font-bold leading-tight truncate">
                      {productLabel(summary.product)}
                    </p>
                  </div>
                  <QrCode className="size-10 shrink-0 opacity-90" />
                </div>
                <div className="p-4 grid grid-cols-2 gap-3 text-sm bg-white">
                  <PassFact label="Show date" value={formatDate(fixture.date)} />
                  <PassFact
                    label="Arrive"
                    value={getSlot(item.slot)?.label ?? `From ${fixture.carParksOpen} (TBC)`}
                  />
                  <PassFact label="Entry" value={summary.gate} />
                  <PassFact label="Vehicle" value={reg ? reg.toUpperCase() : "-"} />
                </div>
                <div className="px-4 py-3 border-t border-border bg-surface text-sm">
                  <p
                    className="flex items-center gap-1.5 font-semibold mb-1"
                    style={{ color: summary.route.colour }}
                  >
                    <Navigation className="size-3.5" /> Follow the {summary.route.name}
                  </p>
                  <p className="text-muted-foreground text-xs leading-relaxed">{summary.arrive}</p>
                </div>
                <RouteQr
                  productId={summary.product.id}
                  direction={item.direction}
                  bookingRef={i === 0 ? orderRef : `${orderRef}-${i + 1}`}
                  postcode={postcode}
                />
                <div className="flex items-center justify-between gap-3 border-t border-border bg-white px-4 py-2.5 text-sm">
                  <span className="text-muted-foreground">
                    {item.qty} {item.qty === 1 ? "pass" : "passes"} ·{" "}
                    {i === 0 ? orderRef : `${orderRef}-${i + 1}`}
                  </span>
                  <span className="font-bold tabular-nums">{formatPrice(summary.subtotal)}</span>
                </div>
              </div>
            ))}
            {lines.length > 1 && (
              <p className="-mt-3 mb-6 flex items-center justify-between gap-3 rounded-xl bg-surface px-4 py-2.5 text-sm">
                <span className="text-muted-foreground">
                  Total paid
                  {totals.fee > 0 ? ` (incl. ${formatPrice(totals.fee)} booking fee)` : ""}
                </span>
                <span className="font-bold tabular-nums">{formatPrice(totals.total)}</span>
              </p>
            )}

            <div className="mb-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                Add your pass to your wallet
              </p>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3">
                <button
                  type="button"
                  className="h-11 px-4 bg-black text-white rounded-lg flex items-center justify-center gap-2 shadow-sm hover:opacity-90 transition"
                >
                  <AppleLogo />
                  <span className="text-sm font-medium">Add to Apple Wallet</span>
                </button>
                <button
                  type="button"
                  className="h-11 px-4 bg-black text-white rounded-lg flex items-center justify-center gap-2 shadow-sm hover:opacity-90 transition"
                >
                  <GoogleG />
                  <span className="text-sm font-medium">Add to Google Wallet</span>
                </button>
              </div>
            </div>

            <Link
              to="/"
              className="w-full inline-flex items-center justify-center bg-accent-blue text-white font-semibold px-8 py-3.5 rounded-xl shadow-lg shadow-accent-blue/25 hover:opacity-90 transition"
            >
              Book parking for another date
            </Link>
            <p className="mt-4 text-sm text-muted-foreground">
              Wrong registration or need to cancel?{" "}
              <Link
                to="/manage"
                search={{ ref: orderRef }}
                className="font-semibold text-accent-blue hover:underline"
              >
                Manage booking
              </Link>
            </p>
          </div>

          <p className="flex items-center justify-center gap-1.5 mt-5 text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5 text-success" />
            We&apos;ll send live route updates on the day by SMS.
          </p>
        </main>
      </div>
    );
  }

  const submitDetails = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!checkForm(e.currentTarget)) return;
    // Kept with the booking so the route page can start from home if GPS is off.
    const pc = new FormData(e.currentTarget).get("postcode");
    setPostcode(typeof pc === "string" ? pc.trim().toUpperCase().replace(/\s+/g, " ") : "");
    if (free) setDone(true);
    else setStep(2);
  };

  return (
    <div className="min-h-screen bg-surface pb-12">
      <SiteHeader containerClassName="max-w-5xl px-4" back={backLink} cartCount={qty} />

      <main className="max-w-5xl mx-auto px-4 py-8">
        <div className="flex items-center mb-8">
          <ol aria-label="Checkout progress" className="flex items-center">
            <StepIndicator step={1} label="Your details" active={step === 1} completed={step > 1} />
            {!free && (
              <StepIndicator step={2} label="Payment" active={step === 2} completed={false}>
                <span
                  aria-hidden
                  className={`w-8 sm:w-12 h-0.5 rounded-full mx-2 sm:mx-3 transition-colors ${step > 1 ? "bg-success" : "bg-border"}`}
                />
              </StepIndicator>
            )}
          </ol>
          <span
            aria-hidden
            className="ml-auto pl-4 text-sm text-muted-foreground whitespace-nowrap hidden sm:block"
          >
            Step <span className="font-semibold text-foreground">{step}</span> of {free ? 1 : 2}
          </span>
        </div>

        <div className="-mt-3 mb-6">
          <span
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
              timeLow
                ? "border-orange-200 bg-orange-50 text-orange-700"
                : "border-border bg-white text-muted-foreground"
            }`}
          >
            <Clock
              aria-hidden
              className={`size-3.5 shrink-0 ${timeLow ? "motion-safe:animate-pulse" : ""}`}
            />
            Space held for
            <span className="tabular-nums font-semibold text-foreground">{mmss}</span>
          </span>
        </div>

        <div className="grid md:grid-cols-[1fr_340px] gap-6">
          <div
            ref={setFormArea}
            className="bg-white border border-border rounded-2xl p-6 md:p-8 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_16px_40px_-16px_rgba(16,24,40,0.14)]"
          >
            {step === 1 ? (
              <>
                {!free && (
                  <>
                    <p className="text-sm font-semibold text-center mb-4">Express checkout</p>
                    <div className="grid grid-cols-2 gap-3 mb-5">
                      <button
                        type="button"
                        aria-label="Pay with Apple Pay"
                        onClick={() => setDone(true)}
                        className="h-12 bg-black text-white rounded-full flex items-center justify-center hover:bg-neutral-800 transition"
                      >
                        <ApplePayMark className="h-[22px] w-auto fill-current" />
                      </button>
                      <button
                        type="button"
                        aria-label="Pay with Google Pay"
                        onClick={() => setDone(true)}
                        className="h-12 bg-white border border-[#747775] rounded-full flex items-center justify-center hover:bg-[#f8f9fa] transition"
                      >
                        <GooglePayMark className="h-[24px] w-auto" />
                      </button>
                    </div>
                    <div className="flex items-center gap-3 mb-6">
                      <div className="h-px flex-1 bg-border" />
                      <span className="text-xs font-medium text-muted-foreground">OR</span>
                      <div className="h-px flex-1 bg-border" />
                    </div>
                  </>
                )}
                <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold mb-1 outline-none">
                  Your details
                </h1>
                <p className="text-sm text-muted-foreground mb-6">
                  We&apos;ll send your {passWord} and live route updates here.
                </p>
                <form method="post" noValidate onSubmit={submitDetails} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Field
                      label="First name"
                      name="firstName"
                      autoComplete="given-name"
                      enterKeyHint="next"
                      placeholder="Liam"
                      required
                      error="Enter your first name."
                      value={firstName}
                      onChange={(e) => setFirstName(e.target.value)}
                    />
                    <Field
                      label="Last name"
                      name="lastName"
                      autoComplete="family-name"
                      enterKeyHint="next"
                      placeholder="Smith"
                      required
                      error="Enter your last name."
                    />
                    <Field
                      label="Email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      placeholder="you@example.com"
                      required
                      error="Enter an email address in the format you@example.com."
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                    />
                    <Field
                      ref={confirmEmailRef}
                      label="Confirm email"
                      name="confirmEmail"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      placeholder="you@example.com"
                      required
                      error="Enter the same email address as above."
                      value={confirmEmail}
                      onChange={(e) => setConfirmEmail(e.target.value)}
                    />
                    <Field
                      label="Mobile (for on-the-day updates)"
                      name="phone"
                      type="tel"
                      autoComplete="tel"
                      enterKeyHint="next"
                      placeholder="07700 900123"
                      required
                      error="Enter your mobile number, like 07700 900123."
                    />
                    <Field
                      label="Home postcode"
                      name="postcode"
                      autoComplete="postal-code"
                      autoCapitalize="characters"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="next"
                      placeholder="SG1 2AX"
                      required
                      error="Enter your home postcode."
                      aria-describedby="postcode-note"
                    />
                    <PlateField
                      label="Vehicle registration"
                      name="reg"
                      enterKeyHint="next"
                      placeholder="AB12 CDE"
                      required
                      error="Enter the registration of the vehicle you're arriving in."
                      value={reg}
                      onChange={(e) => setReg(e.target.value)}
                    />
                    <Field
                      label="Concert ticket order no. (optional)"
                      name="ticketRef"
                      autoComplete="off"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint={free ? "done" : "next"}
                      placeholder="e.g. 12-34567/UK"
                    />
                  </div>
                  {lines.some((l) => l.item.badge && l.summary.product.id === "accessible") && (
                    <label className="flex items-start gap-2.5 text-sm text-muted-foreground">
                      <input
                        type="checkbox"
                        name="blueBadge"
                        required
                        aria-invalid="false"
                        className="mt-0.5 size-4 accent-[var(--accent-blue)]"
                      />
                      I hold a valid Blue Badge and will display it on arrival.
                    </label>
                  )}
                  <p id="postcode-note" className="text-xs text-muted-foreground">
                    Your postcode helps us plan traffic across the road network. It isn&apos;t used
                    for marketing.
                  </p>
                  <button
                    type="submit"
                    className="group w-full bg-accent-blue text-white font-semibold py-3.5 rounded-xl mt-2 flex items-center justify-center gap-2 shadow-lg shadow-accent-blue/25 hover:opacity-90 transition"
                  >
                    {free ? "Confirm free pass" : "Continue to payment"}
                    <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" />
                  </button>
                </form>
              </>
            ) : (
              <>
                <h1 ref={headingRef} tabIndex={-1} className="text-2xl font-bold mb-1 outline-none">
                  Payment
                </h1>
                <p className="text-sm text-muted-foreground mb-6">Enter your card details.</p>
                <form
                  method="post"
                  noValidate
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (checkForm(e.currentTarget)) setDone(true);
                  }}
                  className="space-y-4"
                >
                  <Field
                    label="Card number"
                    name="cc-number"
                    autoComplete="cc-number"
                    inputMode="numeric"
                    enterKeyHint="next"
                    // Spaces are fine, as printed on the card. Up to 19 digits.
                    pattern="[\d ]{12,23}"
                    maxLength={23}
                    placeholder="4242 4242 4242 4242"
                    required
                    error="Enter the long number on the front of your card."
                    icon={<CreditCard aria-hidden className="size-4 text-muted-foreground" />}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <Field
                      label="Expiry"
                      name="cc-exp"
                      autoComplete="cc-exp"
                      inputMode="numeric"
                      enterKeyHint="next"
                      pattern="(0[1-9]|1[0-2]) ?\/ ?\d{2}"
                      maxLength={7}
                      placeholder="MM/YY"
                      hint="MM/YY"
                      required
                      error="Enter the expiry date as MM/YY, like 04/29."
                    />
                    <Field
                      label="Security code"
                      name="cc-csc"
                      autoComplete="cc-csc"
                      inputMode="numeric"
                      enterKeyHint="done"
                      pattern="\d{3,4}"
                      maxLength={4}
                      hint="3 or 4 digits"
                      required
                      error="Enter the 3 or 4 digit code from your card."
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs text-success font-medium">
                    <ShieldCheck className="size-3.5" />
                    Encrypted end-to-end · We never store card details
                  </div>
                  <button
                    type="submit"
                    className="w-full bg-accent-blue text-white font-semibold py-3.5 rounded-xl mt-1 flex items-center justify-center gap-2 shadow-lg shadow-accent-blue/25 hover:opacity-90 transition"
                  >
                    <Lock className="size-4" />
                    Pay <span className="tabular-nums">{formatPrice(totals.total)}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="w-full text-sm text-muted-foreground py-1.5 flex items-center justify-center gap-1 hover:text-foreground transition-colors"
                  >
                    <ChevronLeft className="size-3.5" />
                    Back to your details
                  </button>
                </form>
              </>
            )}
          </div>

          <OrderSummary
            eventName={event.name}
            image={event.heroImage ?? event.image}
            lines={lines}
            totals={totals}
            onRemove={lines.length > 1 ? removeLine : undefined}
          />
        </div>
      </main>
    </div>
  );
}

function OrderSummary({
  eventName,
  image,
  lines,
  totals,
  onRemove,
}: {
  eventName: string;
  image: string;
  lines: Line[];
  totals: { subtotal: number; fee: number; total: number };
  /** Set when there's more than one line: take a car park out of the order. */
  onRemove?: (index: number) => void;
}) {
  return (
    <aside>
      <div className="md:sticky md:top-24 bg-white border border-border rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(16,24,40,0.04),0_16px_40px_-16px_rgba(16,24,40,0.14)]">
        <div className="relative h-28">
          <img src={image} alt="" className="absolute inset-0 size-full object-cover" />
          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/10" />
          <p className="absolute inset-x-0 bottom-0 p-4 font-bold text-sm leading-tight text-white line-clamp-2">
            {eventName}
          </p>
        </div>

        <ul className="divide-y divide-border border-b border-border">
          {lines.map(({ item, fixture, summary }, i) => (
            <li key={`${item.fixture}-${item.product}`} className="px-5 py-4 space-y-2">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="inline-flex items-center justify-center min-w-6 h-6 px-1.5 rounded-md bg-surface border border-border text-xs font-semibold tabular-nums">
                    {item.qty}
                  </span>
                  <span
                    className="size-3 shrink-0 rounded-[4px]"
                    style={{ background: summary.product.colour }}
                  />
                  <span className="truncate font-semibold">{productLabel(summary.product)}</span>
                </span>
                <span className="font-medium tabular-nums">{formatPrice(summary.subtotal)}</span>
              </div>
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <CalendarDays className="size-3.5 shrink-0 text-foreground/50" />
                {formatDate(fixture.date)}
              </p>
              {getSlot(item.slot) && (
                <p className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Clock className="size-3.5 shrink-0 text-foreground/50" />
                  Arrive {getSlot(item.slot)?.label}
                </p>
              )}
              {item.direction && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Compass className="size-3.5 shrink-0 text-foreground/50" />
                  {directionLabel(item.direction)}
                </p>
              )}
              <p className="flex items-center gap-2 text-xs text-muted-foreground">
                <MapPin className="size-3.5 shrink-0 text-foreground/50" />
                {summary.gate}
              </p>
              <p
                className="flex items-center gap-2 text-xs font-semibold"
                style={{ color: summary.route.colour }}
              >
                <Navigation className="size-3.5 shrink-0" />
                {summary.route.name}
              </p>
              {onRemove && (
                <button
                  type="button"
                  onClick={() => onRemove(i)}
                  className="text-xs font-semibold text-muted-foreground underline underline-offset-2 hover:text-destructive cursor-pointer"
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>

        <div className="p-5">
          <div className="space-y-2 text-sm">
            <Row label="Subtotal" value={formatPrice(totals.subtotal)} />
            <Row label="Booking fee" value={formatPrice(totals.fee)} muted />
            <div className="pt-3 mt-2 border-t border-border flex items-baseline justify-between font-bold">
              <span>Total</span>
              <span className="text-lg tabular-nums">{formatPrice(totals.total)}</span>
            </div>
          </div>
          <div className="flex items-center gap-1.5 mt-4 text-xs text-success font-medium">
            <ShieldCheck className="size-3.5" />
            Secure checkout · Instant e-pass delivery
          </div>
        </div>
      </div>
    </aside>
  );
}

function PassFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase font-semibold tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="font-semibold text-sm leading-snug">{value}</p>
    </div>
  );
}

function StepIndicator({
  step,
  label,
  active,
  completed,
  children,
}: {
  step: number;
  label: string;
  active: boolean;
  completed: boolean;
  /** Drawn before the step, e.g. the connector line from the previous one. */
  children?: React.ReactNode;
}) {
  return (
    <li className="flex items-center gap-2" aria-current={active ? "step" : undefined}>
      {children}
      <div
        aria-hidden
        className={`size-7 rounded-full flex items-center justify-center text-sm font-semibold shrink-0 transition-colors ${
          completed
            ? "bg-success text-white"
            : active
              ? "bg-accent-blue text-white"
              : "border-2 border-border text-muted-foreground"
        }`}
      >
        {completed ? <Check className="size-3.5" strokeWidth={3} /> : step}
      </div>
      <span
        className={`text-sm font-medium whitespace-nowrap ${active ? "text-foreground" : "text-muted-foreground"}`}
      >
        {label}
        {completed && <span className="sr-only"> (completed)</span>}
      </span>
    </li>
  );
}

function FieldLabel({
  label,
  required,
  htmlFor,
}: {
  label: string;
  required?: boolean;
  htmlFor: string;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5"
    >
      {label}
      {required && (
        <span aria-hidden className="text-accent-blue">
          {" "}
          *
        </span>
      )}
    </label>
  );
}

type FieldProps = React.ComponentProps<"input"> & {
  label: string;
  /** Persistent help or format hint, shown above the input so autofill and keyboards don't hide it. */
  hint?: string;
  /** Shown (and read out) once the field is :user-invalid, i.e. after the customer has left it. */
  error?: string;
  icon?: React.ReactNode;
};

/** Hint and error ids for a field, plus the attributes that wire them to the input. */
function useFieldIds(hint?: string, error?: string) {
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return {
    id,
    hintId,
    errorId,
    inputProps: {
      id,
      "aria-describedby": hintId,
      "aria-invalid": "false" as const,
      "data-error": errorId,
    },
  };
}

function FieldHint({ id, text }: { id?: string; text?: string }) {
  if (!id || !text) return null;
  return (
    <span id={id} className="block -mt-0.5 mb-1.5 text-xs text-muted-foreground">
      {text}
    </span>
  );
}

function FieldError({ id, text }: { id?: string; text?: string }) {
  if (!id || !text) return null;
  return (
    <span
      id={id}
      className="hidden group-has-[:user-invalid]:flex items-start gap-1.5 mt-1.5 text-sm text-destructive"
    >
      <AlertCircle aria-hidden className="size-4 shrink-0 mt-0.5" />
      {text}
    </span>
  );
}

const inputCls =
  "w-full h-11 bg-surface border border-border rounded-lg px-3 focus:outline-hidden focus:ring-2 focus:ring-accent-blue/30 focus:border-accent-blue user-invalid:border-destructive user-invalid:bg-destructive/5 transition-all";

function Field({ label, hint, error, icon, className = "", ...props }: FieldProps) {
  const { id, hintId, errorId, inputProps } = useFieldIds(hint, error);
  return (
    <div className="group">
      <FieldLabel label={label} required={props.required} htmlFor={id} />
      <FieldHint id={hintId} text={hint} />
      <div className="relative">
        {icon && (
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 grid">
            {icon}
          </span>
        )}
        <input
          {...inputProps}
          {...props}
          className={`${inputCls} ${icon ? "pl-10" : ""} ${className}`}
        />
      </div>
      <FieldError id={errorId} text={error} />
    </div>
  );
}

/** Vehicle registration input styled as a UK rear number plate (yellow, blue "UK" band). */
function PlateField({ label, hint, error, className = "", ...props }: FieldProps) {
  const { id, hintId, errorId, inputProps } = useFieldIds(hint, error);
  return (
    <div className="group">
      <FieldLabel label={label} required={props.required} htmlFor={id} />
      <FieldHint id={hintId} text={hint} />
      <span className="flex h-11 overflow-hidden rounded-lg border border-[#1d1d1b]/60 bg-[#ffe100] transition-all focus-within:border-accent-blue focus-within:ring-2 focus-within:ring-accent-blue/30 group-has-[:user-invalid]:border-destructive group-has-[:user-invalid]:border-2">
        <span
          aria-hidden
          className="flex w-8 shrink-0 items-end justify-center bg-[#4267c4] pb-1 text-[10px] font-bold leading-none text-white"
        >
          UK
        </span>
        <input
          {...inputProps}
          {...props}
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          className={`min-w-0 flex-1 bg-transparent px-3 text-[22px] font-bold leading-none uppercase tracking-wider text-[#1d1d1b] placeholder:text-[#b8a600] focus:outline-hidden ${className}`}
        />
      </span>
      <FieldError id={errorId} text={error} />
    </div>
  );
}

function Row({ label, value, muted }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className={`flex justify-between ${muted ? "text-muted-foreground" : ""}`}>
      <span>{label}</span>
      <span className="font-medium tabular-nums">{value}</span>
    </div>
  );
}
