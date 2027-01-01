# Off the Page Mobile Bookstore — Design System

Legal/working name: Off the Page Mobile Bookstore · Instagram/TikTok handle: `offthepagebook_club`
Intended future domain: `otpmobilebookstore.com` (not yet confirmed connected)
Sector: mobile independent bookstore (trailer-based) · Direction: vintage road-trip Americana, commercially sharp
Conversion goals: browse catalog → add to cart → pay on Clover's page

## Anti-default stance
The generic AI look this brief could collapse into is: flat cream page + bold Playfair-style serif
headline + a single terracotta accent + every product in a soft-shadowed rounded card + a bloated
hero that pushes the shop below the fold.

We deliberately deviate: a near-black "trailer paint" ground used selectively (not cream everywhere),
a chunky idiosyncratic grotesque for display type instead of a serif, the four accents lifted directly
from the client's own supplied artwork (teal / burnt orange / golden yellow / tomato red) run as a
single disciplined tri-stripe rule instead of a decorative rainbow, flat-edged cards with hairline
borders instead of soft drop shadows, and one structural device — **the route line** — carried across
every page instead of icon rows or filler sections. The shop intro stays short: one headline, one button and
the featured book, with the catalog right under it.

## Palette
| Token | Hex | Role | Contrast |
|---|---|---|---|
| `--cream` | `#F3E7CC` | Page background (light sections) | — |
| `--cream-high` | `#FAF3E3` | Card / surface fill on cream | — |
| `--ink` | `#17130F` | Primary text, dark section ground | 14.8:1 on cream |
| `--ink-soft` | `#4A4337` | Secondary text on cream | 7.3:1 on cream |
| `--line` | `#D9C9A3` | Hairlines on cream — too pale for text | — |
| `--line-dark` | `#332C22` | Hairlines on ink ground | — |
| `--teal` | `#166B64` | Accent — links, active state, price rule | 5.9:1 on cream |
| `--burnt-orange` | `#B85A1E` | Accent — hover, secondary CTA ring | 4.6:1 on cream |
| `--golden-yellow` | `#D99A2B` | Accent — highlight chip, never body text | 2.6:1 (decorative only) |
| `--tomato-red` | `#B33B24` | Accent — sale/alert sparingly, out-of-stock | 5.2:1 on cream |
| `--cream-on-ink` | `#F3E7CC` | Text/logo fill on ink ground | 14.8:1 on ink |

Never raw hex in components — tokens only. Golden yellow never carries body text; it is a fill behind
dark ink or a 3–4px stripe segment only.

## Typography
- **Display:** Bricolage Grotesque (700/800), a wide-set idiosyncratic grotesque with road-sign
  character — distinct from the logo's own hand-built lettering, never used to recreate it.
- **Body/UI:** Hanken Grotesk (400/500/600) — warm humanist grotesk, built for dense product listings.
  NOT Inter.
- **Eyebrow:** Hanken Grotesk 600, 12px, 0.14em tracking, uppercase, `--ink-soft` or `--cream-on-ink`.
- Scale desktop → mobile: display `64→36`, h2 `40→28`, h3 `24→20`, body `17→16`, small `14→13`.
- Figures: `font-variant-numeric: tabular-nums` on every price, quantity, and ISBN.

## Signature element
**The route line** — a 3px horizontal rule split into three equal segments (teal / golden-yellow /
tomato-red), taken directly from the road in the supplied artwork. It appears under the active nav
tab, under every section eyebrow, beneath the order total on checkout, and nowhere else — never as a
page border, divider between every paragraph, or decorative repeat.

Secondary motif: a single flying-page corner glyph (cropped from the supplied logo artwork, never
redrawn) used once per page at most — shop intro, empty search state, checkout complete state.
Checkerboard appears only as a 4-tile strip on the merch page, echoing the trailer artwork.

## Layout
- Shell 1280px max; gutters 20px mobile / 48px desktop; spacing scale 4/8/12/16/24/32/48/64/96/128.
- Section rhythm: eyebrow → display heading → short lede → content, separated by hairlines, not shadow.
- Shop intro is one centered column: eyebrow, headline, lede, button, route line, featured book.
- Header: the logo sits in the exact middle with two links on each side and the cart at the right edge.
- One full ink (near-black) section per primary page: footer band on Shop/Merch, trailer gallery
  ground on About.
- Mobile: header stays slim with menu button, centered logo and cart; no sticky bottom action bar needed since Add
  to Cart buttons are already in-flow and prominent.

## Components
- **Buttons:** primary = ink fill / cream text, 2px square-cornered (not pill), hover = burnt-orange
  fill; 48px min height. Secondary = cream fill, 1.5px ink border, hover = ink fill.
- **Cards:** flat `--cream-high` fill, 1px `--line` border, no radius beyond 2px, no shadow at rest;
  on hover, border shifts to ink and cover lifts 2px via `translateY`.
- **Price:** tabular-nums, ink, 600 weight; route-line stripe (6px wide, 3-segment) sits left of price
  on product cards as a repeating identity mark, not as full-width rules everywhere.
- **Filters/sort:** flat select + pill-less toggle chips, ink border, active = ink fill.
- **Forms:** visible labels above inputs, 48px inputs, 1.5px border, teal focus ring, inline error
  text under the field tied by `aria-describedby`.

## Motion
- `--ease: cubic-bezier(.22,.61,.36,1)`, `--dur-fast: 150ms`, `--dur: 250ms`.
- Cart add: button micro-press + cart badge count tick, no confetti/toast spam — a single inline
  "Added" state for 1.2s.
- Reveals limited to the shop intro and section eyebrows: opacity + 8px translateY, 250ms, staggered
  60ms. No animation on checkout/purchasing controls.
- Featured book: changes every 5s with a 700ms crossfade in a fixed-size box. It waits on hover, touch, keyboard
  focus, a hidden tab or when scrolled past, and has a stop button.
- `prefers-reduced-motion`: the featured book stays on one cover; all reveals resolve to final state instantly; road-line never animates.

## Commerce architecture decision
Online orders are paid on Clover's Hosted Checkout page, with stock and orders in Postgres. The catalog stays in
`lib/catalog.ts`, and pages read it through the `CommerceProvider` interface (`lib/commerce/types.ts`).
Card details never reach this codebase. In-person trailer sales aren't connected, so those need a
manual stock correction. Setup and rules are in `README.md`.

## Pages
| Route | Purpose | Sections |
|---|---|---|
| `/` | Shop (home) | Compact intro + CTA, search/filter/sort, book grid |
| `/product/[slug]` | Book detail | Cover, price, format, qty, add to cart, synopsis, collapsible details |
| `/merch` | Merch | Off the Page tee: front/back toggle, size, qty, add to cart |
| `/about` | About | Concept intro, trailer concept imagery (labeled), follow-the-journey links |
| `/checkout` | Checkout | Order review, how to get the books, contact details, then on to Clover's payment page |
| `/checkout/success` | Order result | Waits for Clover's confirmation, then totals and order number |
| `/checkout/failed` | Payment refused | Short message, try again, keep shopping |
| `/checkout/canceled` | Left before paying | Short message, back to checkout, keep shopping |

Cart is a slide-in drawer reachable from the header on every page, plus state persisted to
localStorage (cart contents only — never checkout form data).

## Facts of record
- Business concept, name, logo, trailer concept renders, merch artwork, and the initial book (The Lion
  Women of Tehran by Marjan Kamali) — supplied directly by the client.
- Social handles `offthepagebook_club` (Instagram + TikTok) — supplied directly by the client.
- Intended domain `otpmobilebookstore.com` — stated by client as a future/intended domain, not
  confirmed live; not linked anywhere as if active.
- The Lion Women of Tehran's price, ISBN, and stock were confirmed by the client on 2026-12-04
  (paperback, $18.99).
- `TODO(client):` confirmed founder story and founding year; confirmed contact email; service area
  and schedule (where the trailer will be); apparel price, sizes, and fabric details. The tee's price is a sample in
  `lib/catalog.ts`, so the tee can't be bought until it's confirmed.
