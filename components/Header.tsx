"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCart } from "@/lib/cart-context";
import { RouteLine } from "./RouteLine";
import { CartIcon } from "./icons";
import { MobileMenu } from "./MobileMenu";

// Natural size of public/images/logo-horizontal-*.webp after padding trim — keeps next/image's
// layout reservation accurate at every rendered size.
const LOGO_WIDTH = 1903;
const LOGO_HEIGHT = 489;

const NAV_ITEMS = [
  { href: "/", label: "Shop" },
  { href: "/about", label: "About" },
  { href: "/merch", label: "Merch" },
  { href: "/events", label: "Events" },
] as const;

function NavLinks({ items, className }: { items: readonly (typeof NAV_ITEMS)[number][]; className: string }) {
  const pathname = usePathname();
  return (
    <ul className={`hidden items-center gap-7 md:flex lg:gap-10 ${className}`}>
      {items.map((item) => {
        const active = pathname === item.href;
        return (
          <li key={item.href} className="relative py-2">
            <Link
              href={item.href}
              aria-current={active ? "page" : undefined}
              className="font-body text-[14px] font-semibold uppercase tracking-wide text-ink-soft transition-colors hover:text-ink data-[active=true]:text-ink"
              data-active={active}
            >
              {item.label}
            </Link>
            {active && (
              <RouteLine
                width={28}
                thickness={3}
                className="absolute -bottom-0.5 left-1/2 -translate-x-1/2"
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** The logo sits in the exact middle: two links on each side of it, or the menu button and cart on
 * phones. Equal outer columns keep it there whatever is in them. */
export function Header() {
  const { itemCount, openDrawer } = useCart();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-cream/95 backdrop-blur supports-[backdrop-filter]:bg-cream/90">
      <div className="mx-auto grid h-[68px] max-w-[1280px] grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 sm:gap-3 sm:px-4 md:h-[84px] md:gap-7 md:px-12 lg:gap-10">
        <nav aria-label="Primary" className="contents">
          {/* Below md the menu button stands in for the links, so four labels never have to fight the
              logo and cart for space on a 320px screen. */}
          <MobileMenu />
          <NavLinks items={NAV_ITEMS.slice(0, 2)} className="justify-self-end" />
          <Link href="/" className="col-start-2 transition-opacity hover:opacity-80">
            <Image
              src="/images/logo-horizontal-900.webp"
              alt="Off the Page Mobile Bookstore"
              width={LOGO_WIDTH}
              height={LOGO_HEIGHT}
              priority
              className="h-7 w-auto min-w-0 sm:h-10 md:h-12"
              sizes="(min-width: 768px) 210px, (min-width: 640px) 175px, 110px"
            />
          </Link>
          <NavLinks items={NAV_ITEMS.slice(2)} className="col-start-3 row-start-1 justify-self-start" />
        </nav>

        <button
          type="button"
          onClick={openDrawer}
          className="relative col-start-3 row-start-1 flex h-11 w-11 shrink-0 items-center justify-center justify-self-end text-ink transition-colors hover:text-burnt-orange"
          aria-label={`Open cart${itemCount > 0 ? `, ${itemCount} item${itemCount === 1 ? "" : "s"}` : ""}`}
        >
          <CartIcon className="h-6 w-6" />
          {itemCount > 0 && (
            <span
              className="tabular absolute -right-0.5 -top-0.5 flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-tomato-red px-1 text-[11px] font-bold text-cream"
              aria-hidden="true"
            >
              {itemCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}
