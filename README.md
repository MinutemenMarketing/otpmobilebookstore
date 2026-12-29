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

Shoppers pay on our checkout page, in card fields that Clover hosts. The card number goes from the
shopper to Clover and never touches this site. Clover gives the page a single-use token, and the server
uses that to charge the card through Clover's
[Ecommerce API](https://docs.clover.com/dev/docs/ecommerce-accepting-payments).

1. The browser sends product ids, quantities, the address, the card token, and the total it showed. The
   server looks up the real prices and works out shipping and tax. If the total differs, it stops.
2. The server takes the stock out of the database in one step and records the order. If two people go for
   the last copy, one gets it and the other sees "just sold out", before any card is charged.
3. It creates an itemized order in Clover, checks that Clover's total matches, and pays it.
4. An order becomes `paid` only when Clover's own record of it shows the full amount. A wrong amount, or a
   card whose security code or billing ZIP didn't match, is marked `needs_review` with a `review_reason`.
5. A declined card puts the stock back at once. The shopper can try another card on the same order.

**Lost answers.** If Clover's answer doesn't arrive, the server never charges again. The order stays
`pending` with its stock held, and the site asks Clover what happened. After three minutes, a "not paid"
from Clover releases the stock. No answer from Clover never counts as "not paid". Orders whose shopper
left are checked the next time anyone opens the checkout page.

**Repeats.** The browser keeps one order id for one purchase. A double click, a resent request, a refresh,
or a repeated status check finds the same order and changes nothing. Clover also refuses to charge one
order twice. There is no webhook to set up.

Checkout says it "isn't open yet" until the required settings exist. Previews also name what's missing.

| Variable | Value |
|---|---|
| `CLOVER_ENVIRONMENT` | `sandbox` on Preview, `production` on Production. The wrong pairing is refused. |
| `CLOVER_MERCHANT_ID` | The 13-character merchant ID |
| `CLOVER_PUBLIC_TOKEN` | Public Ecommerce API token. The checkout page uses it. |
| `CLOVER_PRIVATE_TOKEN` | Private Ecommerce API token. Mark it Sensitive in Vercel. It never leaves the server. |
| `DATABASE_URL` | Postgres connection string (`POSTGRES_URL` also works) |
| `CLOVER_LIVE_PAYMENTS` | Production only. Real cards are refused until this is `on`. |

Set each one for the matching Vercel environment only, then redeploy. Never put a token in this
repository, a chat, or an email.

### Try it in Clover's sandbox

1. Create a free [Clover developer account](https://docs.clover.com/dev/docs/gdp-create-global-developer-account)
   and a [test merchant](https://docs.clover.com/dev/docs/gdp-manage-test-merchants-accounts).
2. In the test merchant's dashboard, open Settings → View all settings → Ecommerce →
   **Ecommerce API Tokens** → Create New Token, and choose **Hosted iFrame + API/SDK**.
   [Clover's instructions](https://docs.clover.com/dev/docs/create-ecommerce-api-tokens)
3. In the Vercel Marketplace, install [Neon](https://vercel.com/marketplace/neon) on its free plan and
   connect it to this project. It adds `DATABASE_URL`.
4. Set the four `CLOVER_*` sandbox values for Preview and redeploy.
5. Pay with `4242 4242 4242 4242` (approved) and `4264 2815 1111 7771` (declined), any future date and
   any security code. Keep test orders under $100:
   [larger amounts can trigger errors on purpose](https://docs.clover.com/dev/docs/test-card-numbers).

Until `SHIPPING_RATES` and `SALES_TAX` are filled in, test orders use a sample shipping price and a
made-up New York tax rate, both labeled or limited to test mode.

Look for these in the sandbox, because Clover's docs don't settle them: whether the shipping address and
items show on the order in the Clover dashboard, and whether Clover emails the buyer a receipt.

### Turn on real payments

1. The store's Clover account has online payments active. Clover support can confirm.
2. The same token type, created in the store's real dashboard. An account has one Ecommerce token pair, so
   check that nothing else uses the existing one before replacing it.
3. Ecommerce settings in the Clover dashboard: reCAPTCHA on for iFrame payments, and
   [fraud rules](https://docs.clover.com/dev/docs/confirming-customer-information-with-ecommerce-fraud-tools)
   that reject a wrong security code and a wrong billing ZIP. Leave the street address rule off. We don't
   ask for a billing street.
4. Approved prices in `SHIPPING_RATES` (`lib/checkout/shipping.ts`).
5. Approved states and rates in `SALES_TAX` (`lib/checkout/tax.ts`). It takes one rate per state. If the
   store has to charge county or city rates, it needs a tax service.
6. The `production` values in the Production environment, and one real order placed and refunded, before
   announcing it.
7. `CLOVER_LIVE_PAYMENTS=on`, last.

The checkout page loads Clover's script, so the store is responsible for
[PCI rules 6.4.3 and 11.6.1](https://docs.clover.com/dev/docs/pci-dss-version-40-requirements-643-and-1161)
on that page: keep a list of its scripts and watch for changes. Clover's script is the only outside
script on it.

Test and live stock are counted separately, even in one database. Databases made by the earlier Stripe
version keep every order row and their old `stripe_*` columns.

### Clover register stock

Not connected. Website sales lower the website's count, and register sales lower Clover's count. Until
they are linked, take in-person sales off the website by hand (see "Correcting stock").

Linking them needs a Clover plan with inventory, a
[private Clover app](https://docs.clover.com/dev/docs/gdp-work-with-private-apps) that Clover approves and
the store owner installs (read and write inventory, read orders), and every book in Clover's inventory
with its ISBN as the SKU or barcode.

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
there**, so never point it at a real one. It uses a local stand-in for Clover, so it can't prove that
Clover's sandbox agrees. Outside Vercel, `CLOVER_API_BASE` and `CLOVER_SDK_URL` point the site at a
stand-in too.

## Before launch

1. Finish "Turn on real payments" under "Checkout".
2. Confirm on-hand stock. Published counts are the quantities delivered, so copies already sold in person
   still need subtracting.
3. Settle the open questions in `CATALOG_REVIEW.md`.
4. Set the three `MAILCHIMP_*` variables to turn on newsletter signups.
5. Confirm the founder story, contact email, service area, first event, and the domain.

## Limits

- No admin page. Orders and customer details are in Clover and the `orders` table.
- No order emails from this site. The shopper gets a receipt page with an order number.
- Refunds are made in Clover and don't put the book back in stock.
- Ships to US addresses only.
