import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  Mail,
  Navigation,
  QrCode,
  Car,
  XCircle,
  Check,
} from "lucide-react";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { RouteQr } from "@/components/route-qr";
import { formatDate, formatPrice, productLabel } from "@/lib/tickets-data";
import { summarise, fixtureFor } from "@/lib/booking";
import {
  findBooking,
  updateBooking,
  lastBookingRef,
  isValidPlate,
  prettyPlate,
  SAMPLE_BOOKING,
  type SavedBooking,
} from "@/lib/bookings-store";

type ManageSearch = { ref?: string };

export const Route = createFileRoute("/manage")({
  validateSearch: (s: Record<string, unknown>): ManageSearch => ({
    ref: typeof s.ref === "string" ? s.ref : undefined,
  }),
  head: () => ({
    meta: [
      { title: "Manage booking | Knebworth '27 Official Parking" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ManagePage,
});

const card =
  "bg-white border border-border rounded-2xl shadow-[0_1px_2px_rgba(16,24,40,0.04),0_16px_40px_-16px_rgba(16,24,40,0.14)]";
const labelCls =
  "block text-[11px] font-semibold uppercase tracking-wider text-muted-foreground mb-1.5";
const inputCls =
  "w-full h-11 bg-surface border border-border rounded-lg px-3 focus:outline-hidden focus:ring-2 focus:ring-accent-blue/30 focus:border-accent-blue transition-all";

function ManagePage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [booking, setBooking] = useState<SavedBooking | null>(null);
  const [toast, setToast] = useState("");

  // A ?ref= link (from the confirmation page) opens that booking straight away.
  useEffect(() => {
    setBooking(search.ref ? findBooking(search.ref) : null);
  }, [search.ref]);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(""), 3500);
    return () => clearTimeout(id);
  }, [toast]);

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

  return (
    <div className="min-h-screen bg-surface">
      <SiteHeader containerClassName="max-w-5xl px-4" back={backLink} />
      <main className="max-w-xl mx-auto px-4 py-10 sm:py-14">
        <h1 className="text-3xl sm:text-4xl font-bold tracking-tight">Manage booking</h1>
        <p className="mt-2 text-muted-foreground">
          Change your vehicle registration, resend your pass or ask to cancel.
        </p>

        {booking ? (
          <Found
            booking={booking}
            onChange={(b) => setBooking(b)}
            onToast={setToast}
            onReset={() => navigate({ search: {} })}
          />
        ) : (
          <Lookup initialRef={search.ref} onFound={(ref) => navigate({ search: { ref } })} />
        )}
      </main>
      <SiteFooter containerClassName="max-w-5xl px-4" />

      <div
        role="status"
        aria-live="polite"
        className={`fixed left-1/2 bottom-6 -translate-x-1/2 z-50 transition-all ${toast ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2 pointer-events-none"}`}
      >
        {toast && (
          <span className="inline-flex items-center gap-2 rounded-full bg-black text-white text-sm font-medium px-4 py-2.5 shadow-lg">
            <Check className="size-4 text-success" /> {toast}
          </span>
        )}
      </div>
    </div>
  );
}

function Lookup({ initialRef, onFound }: { initialRef?: string; onFound: (ref: string) => void }) {
  const [ref, setRef] = useState(initialRef ?? "");
  const [email, setEmail] = useState("");
  const [refErr, setRefErr] = useState("");
  const [emailErr, setEmailErr] = useState("");
  const refInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);

  // Prefill with the booking just made in this browser.
  useEffect(() => {
    if (initialRef) return;
    const last = lastBookingRef();
    if (last) {
      setRef(last);
      const b = findBooking(last);
      if (b) setEmail(b.email);
    }
  }, [initialRef]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = ref.trim().toUpperCase();
    const em = email.trim().toLowerCase();
    const b = r ? findBooking(r) : null;
    const rErr = !r
      ? "Enter your booking reference."
      : !b
        ? "We can't find a booking with that reference. Check it matches your email, including the OK27- part."
        : "";
    const eErr = !em
      ? "Enter the email you booked with."
      : b && b.email.toLowerCase() !== em
        ? "That email doesn't match this booking."
        : "";
    setRefErr(rErr);
    setEmailErr(eErr);
    // Take the customer (and their screen reader) to the first field that needs fixing.
    if (rErr) refInput.current?.focus();
    else if (eErr) emailInput.current?.focus();
    else onFound(r);
  };

  return (
    <form
      method="post"
      onSubmit={submit}
      noValidate
      className={`${card} mt-8 p-6 sm:p-8 space-y-5`}
    >
      <div>
        <label htmlFor="m-ref" className={labelCls}>
          Booking reference
        </label>
        {/* Hint above the input so the autofill popover and keyboard don't cover it. */}
        <span id="m-ref-hint" className="block mb-1.5 text-xs text-muted-foreground">
          On your pass and at the top of your confirmation email.
        </span>
        <input
          ref={refInput}
          id="m-ref"
          name="ref"
          value={ref}
          onChange={(e) => {
            setRef(e.target.value);
            setRefErr("");
          }}
          required
          placeholder="OK27-XXXXXX"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="next"
          aria-invalid={!!refErr}
          aria-describedby={refErr ? "m-ref-hint m-ref-err" : "m-ref-hint"}
          className={`${inputCls} uppercase tabular-nums`}
        />
        {refErr && <FieldError id="m-ref-err" text={refErr} />}
      </div>
      <div>
        <label htmlFor="m-email" className={labelCls}>
          Email used to book
        </label>
        <input
          ref={emailInput}
          id="m-email"
          name="email"
          type="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            setEmailErr("");
          }}
          required
          placeholder="you@example.com"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          aria-invalid={!!emailErr}
          aria-describedby={emailErr ? "m-email-err" : undefined}
          className={inputCls}
        />
        {emailErr && <FieldError id="m-email-err" text={emailErr} />}
      </div>
      <button
        type="submit"
        className="w-full bg-accent-blue text-white font-semibold py-3.5 rounded-xl shadow-lg shadow-accent-blue/25 hover:opacity-90 transition"
      >
        Find booking
      </button>
      <p className="text-xs text-muted-foreground">
        Prototype: try the sample booking {SAMPLE_BOOKING.ref} with {SAMPLE_BOOKING.email}.
      </p>
    </form>
  );
}

function Found({
  booking: b,
  onChange,
  onToast,
  onReset,
}: {
  booking: SavedBooking;
  onChange: (b: SavedBooking) => void;
  onToast: (msg: string) => void;
  onReset: () => void;
}) {
  const summary = summarise({ productId: b.productId, direction: b.direction ?? null, qty: b.qty });
  const fixture = fixtureFor(b.fixtureId);
  const [editing, setEditing] = useState(false);
  const [plate, setPlate] = useState(b.reg);
  const [plateErr, setPlateErr] = useState("");
  const plateInput = useRef<HTMLInputElement>(null);
  // Buttons and panels below swap in and out, so put focus somewhere sensible each time
  // rather than letting it drop to the top of the page.
  const changeBtn = useRef<HTMLButtonElement>(null);
  const cancelPanel = useRef<HTMLParagraphElement>(null);
  const cancelBtn = useRef<HTMLButtonElement>(null);
  const cancelDone = useRef<HTMLParagraphElement>(null);
  const prevEditing = useRef(editing);
  useEffect(() => {
    if (prevEditing.current && !editing) changeBtn.current?.focus();
    prevEditing.current = editing;
  }, [editing]);
  const [confirmCancel, setConfirmCancel] = useState(false);

  if (!summary || !fixture) {
    return (
      <div className={`${card} mt-8 p-6`}>
        <p>
          This booking is for a car park that&apos;s no longer listed. Please contact us and quote{" "}
          {b.ref}.
        </p>
      </div>
    );
  }

  const passWord = b.qty === 1 ? "pass" : "passes";

  const savePlate = () => {
    if (!isValidPlate(plate)) {
      setPlateErr("Check the registration. It should be letters and numbers, like AB12 CDE.");
      plateInput.current?.focus();
      return;
    }
    const next = updateBooking(b.ref, { reg: prettyPlate(plate) });
    if (next) {
      onChange(next);
      onToast(`Registration updated to ${next.reg}`);
    }
    setPlateErr("");
    setEditing(false);
  };

  const openCancel = () => {
    setConfirmCancel(true);
    requestAnimationFrame(() => cancelPanel.current?.focus());
  };
  const keepBooking = () => {
    setConfirmCancel(false);
    requestAnimationFrame(() => cancelBtn.current?.focus());
  };

  return (
    <>
      {/* Pass */}
      <div className={`${card} mt-8 overflow-hidden`}>
        <div
          className="px-4 py-3 text-white flex items-center justify-between gap-3"
          style={{ background: summary.product.colour }}
        >
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wider font-semibold text-white/80">
              Parking pass
            </p>
            <p className="font-bold leading-tight truncate">{productLabel(summary.product)}</p>
          </div>
          <QrCode className="size-10 shrink-0 opacity-90" />
        </div>
        <div className="p-4 grid grid-cols-2 gap-3 text-sm">
          <Fact label="Show date" value={formatDate(fixture.date)} />
          <Fact label="Opens" value={`${fixture.carParksOpen} (TBC)`} />
          <Fact label="Entry" value={summary.gate} />
          <Fact label="Vehicle" value={b.reg || "-"} />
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
          productId={b.productId}
          direction={b.direction}
          bookingRef={b.ref}
          postcode={b.postcode}
        />
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2.5 text-sm">
          <span className="text-muted-foreground">
            {b.qty} {passWord} · {b.ref}
          </span>
          <span className="font-bold tabular-nums">{formatPrice(b.total)}</span>
        </div>
      </div>

      {/* Actions */}
      <div className={`${card} mt-6 divide-y divide-border`}>
        <section className="p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <Car className="size-5 text-muted-foreground" /> Vehicle registration
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Must match the vehicle you arrive in. It&apos;s checked at the gate.
          </p>
          {editing ? (
            <form
              className="mt-4"
              onSubmit={(e) => {
                e.preventDefault();
                savePlate();
              }}
            >
              <label htmlFor="new-plate" className="sr-only">
                New vehicle registration
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={plateInput}
                  autoFocus
                  id="new-plate"
                  name="reg"
                  value={plate}
                  maxLength={9}
                  onChange={(e) => {
                    setPlate(e.target.value.toUpperCase().replace(/[^A-Z0-9 ]/g, ""));
                    setPlateErr("");
                  }}
                  autoComplete="off"
                  autoCapitalize="characters"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  aria-invalid={!!plateErr}
                  aria-describedby={plateErr ? "plate-err" : undefined}
                  className="h-12 w-44 rounded-lg border-2 border-black bg-[#ffd307] px-3 text-center text-xl font-extrabold tracking-wider uppercase focus:outline-hidden focus:ring-2 focus:ring-accent-blue/40"
                />
                <button
                  type="submit"
                  className="h-10 px-4 rounded-lg bg-accent-blue text-white text-sm font-semibold hover:opacity-90 transition"
                >
                  Save registration
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false);
                    setPlate(b.reg);
                    setPlateErr("");
                  }}
                  className="text-sm text-muted-foreground hover:text-foreground"
                >
                  Cancel
                </button>
              </div>
              {plateErr && <FieldError id="plate-err" text={plateErr} />}
            </form>
          ) : (
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <span className="inline-flex h-11 items-center rounded-lg border-2 border-black bg-[#ffd307] px-4 text-xl font-extrabold tracking-wider">
                {b.reg || "Not set"}
              </span>
              <button
                ref={changeBtn}
                type="button"
                onClick={() => {
                  setPlate(b.reg);
                  setEditing(true);
                }}
                className="text-sm font-semibold text-accent-blue hover:underline"
              >
                Change<span className="sr-only"> vehicle registration</span>
              </button>
            </div>
          )}
        </section>

        <section className="p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold">
              <Mail className="size-5 text-muted-foreground" /> Confirmation email
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Sent to <span className="font-medium text-foreground">{b.email}</span>. Check your
              junk folder first.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onToast(`Pass resent to ${b.email}`)}
            className="h-11 px-5 rounded-lg border border-border bg-white text-sm font-semibold hover:bg-surface transition"
          >
            Resend pass
          </button>
        </section>

        <section className="p-5 sm:p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold">
            <XCircle className="size-5 text-muted-foreground" /> Cancel booking
          </h2>
          {b.cancelRequested ? (
            <p ref={cancelDone} tabIndex={-1} className="mt-2 text-sm font-medium outline-none">
              Cancellation requested. We&apos;ll email {b.email} with the outcome.
            </p>
          ) : (
            <>
              <p className="mt-1 text-sm text-muted-foreground">
                Parking passes are non-refundable. If your car park becomes unavailable we&apos;ll
                move you or refund you in full. You can still ask us to review a cancellation.
              </p>
              {confirmCancel ? (
                <div className="mt-4 rounded-xl bg-surface p-4">
                  <p ref={cancelPanel} tabIndex={-1} className="text-sm outline-none">
                    Send a cancellation request for booking {b.ref}? We&apos;ll reply by email. If a
                    refund is approved, it reaches your account in 5 to 10 working days.
                  </p>
                  <div className="mt-4 flex flex-wrap gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        const next = updateBooking(b.ref, { cancelRequested: true });
                        if (next) onChange(next);
                        setConfirmCancel(false);
                        requestAnimationFrame(() => cancelDone.current?.focus());
                      }}
                      className="h-10 px-4 rounded-lg bg-destructive text-white text-sm font-semibold hover:opacity-90 transition"
                    >
                      Send request
                    </button>
                    <button
                      type="button"
                      onClick={keepBooking}
                      className="h-10 px-4 rounded-lg border border-border bg-white text-sm font-semibold hover:bg-surface transition"
                    >
                      Keep booking
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  ref={cancelBtn}
                  type="button"
                  onClick={openCancel}
                  className="mt-4 text-sm font-semibold text-destructive hover:underline"
                >
                  Request cancellation
                </button>
              )}
            </>
          )}
        </section>
      </div>

      <p className="mt-6 text-center">
        <button
          type="button"
          onClick={onReset}
          className="text-sm font-medium text-accent-blue hover:underline"
        >
          Look up a different booking
        </button>
      </p>
    </>
  );
}

function FieldError({ id, text }: { id: string; text: string }) {
  return (
    <span id={id} className="flex items-start gap-1.5 mt-1.5 text-sm text-destructive">
      <AlertCircle aria-hidden className="size-4 shrink-0 mt-0.5" />
      {text}
    </span>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] uppercase font-semibold tracking-wider text-muted-foreground">
        {label}
      </p>
      <p className="font-semibold text-sm leading-snug">{value}</p>
    </div>
  );
}
