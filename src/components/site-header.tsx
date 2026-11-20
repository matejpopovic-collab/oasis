import { Link } from "@tanstack/react-router";
import { useId } from "react";
import { Check, ChevronRight, ShoppingCart, X } from "lucide-react";
import parkLiveLogo from "@/assets/park-live-logo-light.png";

export type CartNotice = {
  /** Changes on every add or update, to replay the entrance. */
  id: number;
  title: string;
  detail: string;
  price: string;
  onCheckout?: () => void;
  onClose: () => void;
};

type Props = {
  back?: React.ReactNode;
  cartCount?: number;
  /** Shown under the cart after "Add to cart". The page clears it after a few seconds. */
  cartNotice?: CartNotice | null;
  /** Makes the cart a button (to checkout) once there is something to check out. */
  onCartClick?: () => void;
  /** Tailwind container classes for the inner bar, to align with page content. */
  containerClassName?: string;
};

/** Park-Live! by EP Team logo (white artwork, for the black header and footer). */
export function Wordmark({ small = false }: { small?: boolean }) {
  return (
    <img
      src={parkLiveLogo}
      alt="Park-Live! by EP Team"
      width={300}
      height={87}
      className={`block w-auto ${small ? "h-9" : "h-9 sm:h-11"}`}
    />
  );
}

export function SiteHeader({
  back,
  cartCount = 0,
  cartNotice,
  onCartClick,
  containerClassName = "max-w-6xl px-6",
}: Props) {
  const CartTag = onCartClick ? "button" : "span";
  const noticeId = useId();
  return (
    <header className="sticky top-0 z-50 bg-black border-b border-white/10">
      <div
        className={`${containerClassName} mx-auto h-16 sm:h-20 flex items-center justify-between gap-3`}
      >
        <div className="flex items-center gap-3 sm:gap-6 whitespace-nowrap min-w-0">
          <Link to="/" className="shrink-0">
            <Wordmark />
          </Link>
          {back}
        </div>
        <nav
          aria-label="Account"
          className="flex items-center gap-4 sm:gap-6 text-sm font-medium text-white whitespace-nowrap shrink-0"
        >
          <Link
            to="/manage"
            className="-my-2 py-2 text-white/70 hover:text-white transition-colors [&.active]:text-white"
          >
            Manage booking
          </Link>
          <span className="relative flex items-center">
            <CartTag
              type={onCartClick ? "button" : undefined}
              onClick={onCartClick}
              aria-describedby={onCartClick ? `${noticeId}-checkout` : undefined}
              className={`-m-2 p-2 flex items-center gap-2 ${onCartClick ? "cursor-pointer hover:opacity-80" : ""}`}
            >
              <span className="relative">
                <ShoppingCart aria-hidden className="size-5" />
                {cartCount > 0 && (
                  <span
                    aria-hidden
                    key={cartNotice?.id}
                    className="absolute -top-2 -right-2.5 grid min-w-[18px] h-[18px] place-items-center rounded-full bg-emerald-500 px-1 text-[11px] font-bold leading-none text-white ring-2 ring-black animate-in zoom-in-50 duration-300 motion-reduce:animate-none"
                  >
                    {cartCount}
                  </span>
                )}
              </span>
              <span aria-hidden className={`hidden sm:inline ${cartCount > 0 ? "ml-1.5" : ""}`}>
                {cartCount > 0 ? "Passes" : "Passes (0)"}
              </span>
              <span className="sr-only">
                {cartCount} {cartCount === 1 ? "pass" : "passes"} in your cart
              </span>
            </CartTag>
            {onCartClick && (
              <span id={`${noticeId}-checkout`} hidden>
                Go to checkout
              </span>
            )}
            {/* Always in the page so it is announced when the text changes; a live region
                that is added along with its text isn't read out reliably. */}
            <span role="status" className="sr-only">
              {cartNotice ? `${cartNotice.title}. ${cartNotice.detail}. ${cartNotice.price}` : ""}
            </span>
            {cartNotice && (
              <div
                key={cartNotice.id}
                className="absolute right-0 top-full mt-4 w-72 max-w-[calc(100vw-2rem)] whitespace-normal rounded-2xl bg-white p-3.5 text-foreground shadow-2xl ring-1 ring-black/5 animate-in fade-in slide-in-from-top-2 zoom-in-95 duration-300 motion-reduce:animate-none"
              >
                <span
                  className="absolute -top-1.5 right-3 size-3 rotate-45 rounded-[2px] bg-white"
                  aria-hidden
                />
                <div className="flex items-start gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-emerald-500 text-white">
                    <Check className="size-4" strokeWidth={3} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold">{cartNotice.title}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{cartNotice.detail}</p>
                    <p className="mt-1 text-sm font-bold tabular-nums">{cartNotice.price}</p>
                  </div>
                  <button
                    type="button"
                    onClick={cartNotice.onClose}
                    aria-label="Dismiss notification"
                    className="-mr-1 -mt-1 grid size-7 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface hover:text-foreground cursor-pointer"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                {cartNotice.onCheckout && (
                  <button
                    type="button"
                    onClick={cartNotice.onCheckout}
                    className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-foreground py-2.5 text-sm font-semibold text-background hover:opacity-90 cursor-pointer"
                  >
                    Continue to checkout
                    <ChevronRight className="size-4" />
                  </button>
                )}
              </div>
            )}
          </span>
        </nav>
      </div>
    </header>
  );
}
