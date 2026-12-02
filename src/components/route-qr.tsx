import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { encode } from "uqr";
import { ChevronRight, Navigation } from "lucide-react";
import type { DirectionId } from "@/lib/tickets-data";
import { cleanPostcode, routePath } from "@/lib/guidance";

/** A QR code drawn as one SVG path (dark modules only), with a quiet zone. */
export function QrSvg({ text, size = 112 }: { text: string; size?: number }) {
  const { d, n } = useMemo(() => {
    const qr = encode(text, { ecc: "M", border: 2 });
    let path = "";
    qr.data.forEach((row, y) =>
      row.forEach((on, x) => {
        if (on) path += `M${x} ${y}h1v1h-1z`;
      }),
    );
    return { d: path, n: qr.size };
  }, [text]);
  return (
    <svg
      viewBox={`0 0 ${n} ${n}`}
      width={size}
      height={size}
      shapeRendering="crispEdges"
      className="block bg-white"
      role="img"
      aria-label="QR code for your route"
    >
      <path d={d} fill="#000" />
    </svg>
  );
}

/**
 * "Your route on the day" on a parking pass: a QR code to open the route page on a phone
 * (from a printed pass or another screen), and a link to open it here.
 */
export function RouteQr({
  productId,
  direction,
  bookingRef,
  postcode,
}: {
  productId: string;
  direction?: DirectionId | null;
  bookingRef: string;
  /** Home postcode from checkout, so the route can start from home without location. */
  postcode?: string | null;
}) {
  const path = routePath(productId, direction, bookingRef, postcode);
  // The QR needs the full address, which is only known in the browser.
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => setUrl(`${window.location.origin}${path}`), [path]);
  return (
    <div className="flex items-center gap-4 px-4 py-3 border-t border-border bg-white text-left">
      <div className="shrink-0 rounded-md border border-border p-1">
        {url ? <QrSvg text={url} size={96} /> : <div className="size-24" />}
      </div>
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 font-semibold text-sm">
          <Navigation className="size-3.5" /> Your route on the day
        </p>
        <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
          Scan with your phone for turn-by-turn directions on the event route only, avoiding closed
          roads.
        </p>
        <Link
          to="/route/$productId"
          params={{ productId }}
          search={{
            from: direction ?? undefined,
            ref: bookingRef,
            postcode: cleanPostcode(postcode),
          }}
          className="mt-1.5 inline-flex items-center gap-0.5 text-sm font-semibold text-accent-blue hover:underline"
        >
          Open route <ChevronRight className="size-4" />
        </Link>
      </div>
    </div>
  );
}
