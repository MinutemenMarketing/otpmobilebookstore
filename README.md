# Off the Page Mobile Bookstore

Next.js (App Router) + TypeScript + Tailwind v4. See [`DESIGN.md`](./DESIGN.md) for the full
design system and the commerce architecture decision.

## Run it

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # production build
npm run lint
npm test        # checkout tests, see "Testing checkout"
```

Images are pre-built from `tools/originals/` into `public/images/` via `node tools/prep-images.mjs`
(only needs to be re-run if you replace a source image — already-built output is committed).

## Content model

`lib/catalog.ts` is the source of truth for titles, prices, and received stock. Pages read it through
`lib/commerce`, which swaps in live stock counts from the database once checkout is connected.

**To add a book:** add its cover (see "How to add more books" in `CATALOG_REVIEW.md`) and an entry in
the `books` array. It shows in the shop only with `status: "published"`, a real retail price, and a
confirmed `stockCount`.

The Off the Page tee has a sample $28.00 price and no size counts, so it can't be bought yet. To sell
it, set the real price, set `demoPricing: false`, and give each size a `stockCount`.

## Newsletter signup

`lib/newsletter.ts` is a server action written against the **Mailchimp Marketing API** — the
most common small-business choice, and the client manages contacts/campaigns/unsubscribes
entirely from Mailchimp's own dashboard, no code needed on her end. It is **not connected**: no
API key is configured, so the form currently shows an honest "not connected yet" state and never
claims a subscriber was saved.

To go live, set these server-only env vars (never `NEXT_PUBLIC_`, never sent to the client):

| Variable | Where to find it |
|---|---|
| `MAILCHIMP_API_KEY` | Mailchimp → Account → Extras → API keys |
| `MAILCHIMP_SERVER_PREFIX` | The suffix on that key, e.g. `us21` |
| `MAILCHIMP_AUDIENCE_ID` | Mailchimp → Audience → Settings → Audience name and defaults |

Once set, signups use double opt-in (Mailchimp emails the subscriber to confirm) and the
"Member Exists" case is treated as success so existing subscribers aren't shown an error.

## Events

`lib/events.ts` is the source of truth — currently empty, since no dates have been confirmed.
`getUpcomingEvents()` auto-excludes anything before today, so adding a past-dated entry by
mistake can't surface it. Add an object to the `events` array (date, time, venue, address,
directions link) and it appears on `/events` automatically, in date order.

## Book catalog

384 books: 218 published, 166 in review. `CATALOG_REVIEW.md` lists every review title and what it
still needs. Supplier costs must never go in this repository.

## Checkout

Shoppers pay on Stripe's hosted page. The browser sends only product ids, quantities, and the prices
it displayed. The server looks up the real price, and tells the shopper if one changed.

1. `POST /api/checkout` takes the stock out of the database in one step, then opens a Stripe session.
   If two people go for the last copy, one gets it and the other sees "just sold out".
2. The hold lasts 31 minutes. Canceling, or the session expiring, puts the stock back.
3. An order becomes `paid` only after Stripe reports the payment, through the signed webhook or a
   direct check when the success page loads. A paid amount that doesn't match the order is marked
   `needs_review`.

Checkout says it "isn't open yet" until the required settings exist. Previews also name what's missing.

| Variable | Needed | Value |
|---|---|---|
| `STRIPE_SECRET_KEY` | Yes | Test key on Preview, live key on Production. The wrong kind is refused. |
| `DATABASE_URL` | Yes | Postgres connection string (`POSTGRES_URL` also works) |
| `STRIPE_WEBHOOK_SECRET` | No | Only if you make the webhook yourself (see below) |
| `SHIPPING_COUNTRIES` | No | Two-letter codes, default `US` |

**Preview.** In the Vercel Marketplace, install [Stripe](https://vercel.com/marketplace/stripe) as a new
sandbox and [Neon](https://vercel.com/marketplace/neon) on its free plan, and connect both to this
project. They add the two required settings. Redeploy, then test. Until Stripe Tax and
`SHIPPING_RATES` are set, test orders use a sample shipping price and no tax.

**Production** also needs:

- The store's own live Stripe account, imported through the same Stripe integration.
- Approved prices in `SHIPPING_RATES` (`lib/checkout/shipping.ts`).
- Stripe Tax: the business address and a registration for each state where tax is collected. Without the
  address, live checkout fails. Stripe charges no tax in a state without a registration.
- Stripe → Settings → Customer emails → **Successful payments**, so buyers get an emailed receipt.
  Stripe doesn't email receipts for test payments.

The site registers its own Stripe webhook on the first order and keeps the signing secret in the
database. To manage it by hand, point a webhook at `https://<site>/api/stripe/webhook` with
`checkout.session.completed` and `checkout.session.expired`, and set `STRIPE_WEBHOOK_SECRET`.

Test and live stock are counted separately, even in one database.

### Correcting stock

- **Restock:** raise `stockCount` in `lib/catalog.ts`. The difference is added to live stock.
- **Sold in person, lost, or miscounted:** lowering `stockCount` does nothing once a book has a
  database row, because the store can't tell a correction from an old count. Run this instead, with
  the book's ISBN and the number of copies to remove:

```sql
UPDATE inventory SET available = available - 1
WHERE mode = 'live' AND sku = '9780000000000' AND available >= 1;
```

### Testing checkout

`npm test` needs an empty Postgres database in `TEST_DATABASE_URL`. **It wipes the store's tables
there**, so never point it at a real one. It uses a local stand-in for Stripe, so also try the
connected preview with Stripe's test card `4242 4242 4242 4242`.

## Before launch

1. Finish the Production list under "Checkout".
2. Confirm on-hand stock. Published counts are the quantities delivered, so copies already sold in person
   still need subtracting.
3. Settle the open questions in `CATALOG_REVIEW.md`.
4. Set the three `MAILCHIMP_*` variables to turn on newsletter signups.
5. Confirm the founder story, contact email, service area, first event, and the domain.

## Limits

- No admin page. Orders and customer details are in Stripe and the `orders` table.
- No order emails from this site. Stripe sends the receipt.
- Refunds are made in Stripe and don't put the book back in stock.
