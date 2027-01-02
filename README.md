# Off the Page Mobile Bookstore

Next.js (App Router) + TypeScript + Tailwind v4. See [`DESIGN.md`](./DESIGN.md) for the full
design system and the commerce architecture decision.

## Run it

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # production build
npm run lint
npm test        # catalog and checkout tests, see "Testing checkout"
```

Images are pre-built from `tools/originals/` into `public/images/` via `node tools/prep-images.mjs`
(only needs to be re-run if you replace a source image — already-built output is committed).

## Content model

`data/books.json` is the source of truth for book titles, prices, and received stock. `lib/catalog.ts` loads
it and holds the tee. Pages read both through `lib/commerce`, which swaps in live stock counts from the database once checkout is connected.

The shop's Featured order and its "Featured now" books are shuffled on every visit (`lib/shelf.ts`). "Featured
now" changes every five seconds and shows every available book once before any comes round again. Sold-out
books go last and are never featured. The order holds until the visitor refreshes, so the order of the `books` array doesn't matter.

**To add a book:** add its cover (see "How to add more books" in `CATALOG_REVIEW.md`) and an entry in
`data/books.json`. It shows in the shop only with `status: "published"`, a real retail price, and a
confirmed `stockCount`.

The Off the Page tee has a sample $28.00 price and no size counts, so it can't be bought yet. To sell
it, set the real price, set `demoPricing: false`, and give each size a `stockCount`.

## Newsletter signup

The form saves each address to a contact list in [Brevo](https://www.brevo.com/pricing/). Mandy writes, adds
photos to, and sends newsletters in Brevo's dashboard, and Brevo adds the unsubscribe link. The code is in
`lib/brevo.ts` and `lib/newsletter.ts`.

"You're on the list" shows only after the site reads the contact back from Brevo and finds it on the list.
Until both settings exist, the form says signups open soon.

| Variable | Where to find it |
|---|---|
| `BREVO_API_KEY` | Brevo → Settings → SMTP & API → API keys. It opens the whole account. Mark it Secret in Vercel. |
| `BREVO_LIST_ID` | The number beside the list's name in Brevo → Contacts → Lists |

Set both in Vercel for Preview and Production, then redeploy. They share one list, so delete test signups.

- **Turn off IP blocking for API keys** in Brevo → Security → Authorized IPs. Vercel's addresses change, and
  Brevo can start blocking unknown ones about 30 days after the key's first use. Signups would stop.
- **The free plan sends 300 emails a day**, tests included. A list over 300 takes more than one day or a paid
  plan.
- **Sending from a Gmail address:** Brevo swaps in an address of its own, because nobody but Google can
  authenticate gmail.com. Once the store owns a domain, authenticate it in Brevo and send from that.
- **Someone who unsubscribed can't rejoin through the form**, because anyone could type their address. Remove
  the block on their contact page in Brevo when they ask.

To try the form without Brevo, run the site outside Vercel with `BREVO_API_BASE` set to a stand-in.

## Events

`lib/events.ts` is the source of truth — currently empty, since no dates have been confirmed.
`getUpcomingEvents()` auto-excludes anything before today, so adding a past-dated entry by
mistake can't surface it. Add an object to the `events` array (date, time, venue, address,
directions link) and it appears on `/events` automatically, in date order.

## Book catalog

384 books: 218 published, 166 in review. `CATALOG_REVIEW.md` lists every review title and what it
still needs. Supplier costs must never go in this repository.

## Checkout

Shoppers pay on Clover's own page, through
[Hosted Checkout](https://docs.clover.com/dev/docs/creating-a-hosted-checkout-session). Card numbers never
touch this site.

1. The browser sends product ids, quantities, the contact details and the total it showed. The server looks
   up the real prices, adds shipping and tax, and stops if the total differs.
2. The server takes the books out of stock and records the order in one step. If two people go for the last
   copy, one gets it and the other sees "just sold out".
3. It asks Clover for a payment page and sends the shopper there. The page lasts 15 minutes.
4. Clover sends a signed notice to `/api/clover/webhook`. **That notice is the only thing that can mark an
   order paid.** The signature, merchant, session and amount all have to match.
5. The shopper lands on the success page, which waits for the notice before it shows a receipt.

| What happens | Result |
|---|---|
| Card declined | Clover lets the shopper try again. After five tries it sends them to the failed page. |
| Shopper leaves without paying | Stock is held for 25 minutes, then goes back on sale. |
| Shopper comes back and pays | Same order, same payment page. A changed cart gets a new order, and the held stock moves to it. |
| Double click, refresh, repeated notice | Nothing changes. One order, one stock deduction. |
| Notice arrives late | The order is paid if the books are still there. If they sold, it becomes `needs_review`. |
| Wrong amount or merchant, or a second payment | `needs_review`, with the reason in `review_reason`. |
| Shopper reached the success page but no notice came | `needs_review`, and the stock stays held until someone checks. |

Checkout says it "isn't open yet" until the required settings exist. Previews also name what's missing.

| Variable | Value |
|---|---|
| `CLOVER_ENVIRONMENT` | `sandbox` on Preview, `production` on Production. The wrong pairing is refused. |
| `CLOVER_MERCHANT_ID` | The 13-character merchant ID |
| `CLOVER_PRIVATE_TOKEN` | Private Ecommerce API token of the **Hosted checkout** type. It starts payments. |
| `CLOVER_WEBHOOK_SECRET` | Signing Secret from Clover's Hosted Checkout page. It only proves that notices come from Clover. |
| `DATABASE_URL` | Postgres connection string (`POSTGRES_URL` also works) |
| `CLOVER_TEST_TAX_RATE_ID` | Optional, Preview only. ID of a 10% tax rate in the test merchant, to try tax. |
| `CLOVER_LIVE_PAYMENTS` | Production only. `testers` takes real cards from people with the test code, `on` from everyone. Unset, nobody can pay. |
| `CHECKOUT_TEST_CODE` | Production only, for `testers`. 16 characters or more, made up by the store. |
| `OWNER_CODE` | Production only. Opens the store's pages at `/owner`. 20 characters or more, made up by the store. Without it they don't exist. |

Set each one for the matching Vercel environment only, mark the token, secret and codes Sensitive, then redeploy.
Never put either in this repository, a chat, or an email.

### Addresses for Clover's dashboard

Settings → View all settings → Ecommerce → Hosted Checkout. Addresses saved there override the ones the
site sends, so each merchant needs its own set.

- **Test merchant:** `https://otpmobilebookstore-git-preview-minutemen-marketing.vercel.app` plus the path
- **Real store:** `https://otpmobilebookstore.vercel.app` plus the path. All four have been live since
  December 30, 2026.

| Clover's field | Path |
|---|---|
| Failure URL | `/checkout/failed` |
| Success URL | `/checkout/success` |
| Cancel URL | `/checkout/canceled` |
| Webhook URL | `/api/clover/webhook` |

If the store gets its own domain, change all four and `SITE_URL` in `lib/site.ts`.

Deploying a preview build to production also moves the preview address onto the production build. Push to
`preview` before testing in the sandbox, then check in Vercel that the address is on the new build.

### Try it in Clover's sandbox

1. Create a free [Clover developer account](https://docs.clover.com/dev/docs/gdp-create-global-developer-account)
   and a [test merchant](https://docs.clover.com/dev/docs/gdp-manage-test-merchants-accounts).
2. In the test merchant's dashboard, open Settings → View all settings → Ecommerce →
   **Ecommerce API Tokens** → Create New Token, and choose **Hosted checkout**.
   [Clover's instructions](https://docs.clover.com/dev/docs/create-ecommerce-api-tokens)
3. On its Hosted Checkout page, save the four preview addresses and generate a Signing Secret.
4. In the Vercel Marketplace, install [Neon](https://vercel.com/marketplace/neon) on its free plan and
   connect it to this project. It adds `DATABASE_URL`.
5. Set the `CLOVER_*` sandbox values for Preview and redeploy.
6. Pay with `4242 4242 4242 4242` (approved) and `4264 2815 1111 7771` (declined), any future date and
   any security code. Keep test orders under $100:
   [larger amounts can trigger errors on purpose](https://docs.clover.com/dev/docs/test-card-numbers).

Until `FULFILLMENT` and `SALES_TAX` are filled in, test orders use sample shipping, pickup and delivery
options, and a made-up New York tax rate if `CLOVER_TEST_TAX_RATE_ID` is set.

Look for these in the sandbox, because Clover's docs don't settle them:

- The exact JSON of a payment notice. The docs name the fields but show no example. If an order stays
  unconfirmed, the function log says which fields arrived, without their values.
- What the dashboard's TEST URL button sends. It may show an error for a notice that isn't about a payment.
- Whether Clover sends a notice again after an error.

### Shipping

Shoppers pay for shipping in Clover. The store buys the label later in Pirate Ship, which has
[no API](https://support.pirateship.com/en/articles/2309246-does-pirate-ship-have-an-api), so nothing links
the two prices. The site works out postage from weights it already has:

1. Each book or shirt size has a weight, and for books whether USPS takes it as Media Mail.
2. The site picks the first package in `PACKAGES` that holds the cart and adds that package's weight.
3. Each shipping option in `FULFILLMENT` has a price list by weight. The shopper sees the options that fit.

Anything unknown stops shipping for that cart, and checkout names the item. It never charges $0.00 for it.
The server works the price out again when the shopper pays.

- **Media Mail** costs the same across the country, and Pirate Ship charges USPS's own price. If the packed
  weight is right, the shopper pays exactly what the label costs. `MEDIA_MAIL_RATES` has the prices from
  [Notice 123](https://pe.usps.com/text/dmm300/Notice123.htm), 1 to 20 pounds. **Check them on January 17,
  2027, when USPS changes its prices**, and after each later change.
- One shirt, journal or unchecked book takes Media Mail away from the whole cart.
  [USPS's rules](https://pe.usps.com/text/dmm300/173.htm) want books of 8 or more printed pages, with no ads.
  [Crosswords and pattern or cut-out books don't count](https://pe.usps.com/text/csr/PS-064.htm).
- **Ground Advantage** depends on distance too, so the store's price by weight is an average. Some labels
  will cost more than the shopper paid and some less.

A weight comes from one of two places:

| Where | Used at checkout |
|---|---|
| The `measurements` table, filled in by the store at `/owner/weights` | Always. Nothing else writes to it. |
| `measurements` on a book in `data/books.json`, with its `source` | Only with `verified: true`, and only where the store entered nothing |

Open Library lists a weight for about a third of these books. Most have no unit or are placeholders, so none
were imported.

### The store's pages

`/owner` asks for `OWNER_CODE` and stays open for 12 hours. Ten wrong codes lock that visitor out for 15 minutes.

- **Orders:** paid orders with addresses, charges, the estimated parcel, packed weight, status and tracking.
  It makes one spreadsheet per service and package type, in
  [Pirate Ship's layout](https://support.pirateship.com/en/articles/2797613-how-do-i-upload-a-spreadsheet-with-different-weights-and-dimensions).
  Refunded orders drop off the list.
- **Weights:** every book and shirt size, with the missing ones first.

### Turn on real payments

1. The store's Clover account has online payments active. Clover support can confirm.
2. A **Hosted checkout** token from the store's real dashboard. An account has one Ecommerce token pair, so
   check that nothing else uses the existing one before replacing it.
3. Approved options in `FULFILLMENT` (`lib/checkout/fulfillment.ts`): shipping services and prices, pickup
   place and time, delivery ZIP codes and price. Shipping also needs the store's boxes and mailers in
   `PACKAGES`, and weights at `/owner/weights`.
4. Approved states and rates in `SALES_TAX` (`lib/checkout/tax.ts`). **Clover's Hosted Checkout ignores the
   store's default taxes**, so the site has to send them. Each rate needs the ID of the matching tax rate in
   Clover, from [`GET /v3/merchants/{mId}/tax_rates`](https://docs.clover.com/reference/taxrategettaxrates).
   The site handles one rate per state. County or city rates need a tax service.
5. The four production addresses and a Signing Secret saved in the store's real dashboard.
6. The `production` values in the Production environment.
7. A private test that passes (below).
8. `CLOVER_LIVE_PAYMENTS=on`, last.

### Private test with a real card

The store chose to test in its real Clover account instead of a sandbox. Everyone else keeps seeing that
checkout isn't open.

1. Set `CHECKOUT_TEST_CODE`, set `CLOVER_LIVE_PAYMENTS` to `testers`, and redeploy production.
2. Open `/checkout/test` and enter the code. That browser can use checkout for a day.
3. With the store owner's approval, buy one in-stock book. Write down its stock count first.
4. Check all of these:
   - Clover shows one payment for the exact total, with the order number in the first item's note.
   - The success page shows the receipt and the same order number.
   - The order is `paid`, with a `clover_payment_id`.
   - The book's count went down by the number bought.
   - Another browser still sees that checkout isn't open.
5. Refund the payment in Clover, then run the SQL under "Refunds" and check that the count came back.
6. Remove `CLOVER_LIVE_PAYMENTS` and redeploy until the store is ready to open.

Clover [voids a sale for 25 minutes and refunds it after that](https://docs.clover.com/dev/docs/voids-and-refunds).
Which fees come back depends on the store's merchant agreement, so check it before paying.

### Refunds

Refund in Clover first. Nothing tells this site about it, so this marks the order refunded (`canceled`, with
`paid_at` kept) and puts its books back. It does nothing the second time. Skip it if the books aren't coming
back.

```sql
WITH refunded AS (
  UPDATE orders SET status = 'canceled', released_at = now(), review_reason = 'refunded in Clover'
  WHERE reference = 'OTP-XXXXXXXX' AND status = 'paid'
  RETURNING id, mode
)
UPDATE inventory SET available = available + item.quantity, updated_at = now()
FROM order_items item JOIN refunded ON refunded.id = item.order_id
WHERE inventory.mode = refunded.mode AND inventory.sku = item.sku;
```

Test and live stock are counted separately, even in one database. Databases made by the earlier Stripe
version keep every order row and their old `stripe_*` columns.

### Orders that need review

List them in the database's SQL editor:

```sql
SELECT reference, review_reason, clover_payment_id, total_cents, customer_name, customer_email, paid_at
FROM orders WHERE mode = 'live' AND status = 'needs_review' ORDER BY created_at;
```

Find the payment in Clover. The order number is in the sale's first item note. If Clover took the right
amount and the books are there:

```sql
UPDATE orders SET status = 'paid', paid_at = COALESCE(paid_at, now()), review_reason = NULL
WHERE reference = 'OTP-XXXXXXXX' AND status = 'needs_review';
```

If Clover has no payment for it, this closes the order and puts the books back. It does nothing to an order
Clover reported as paid, and nothing the second time:

```sql
WITH closed AS (
  UPDATE orders SET status = 'expired', released_at = now()
  WHERE reference = 'OTP-XXXXXXXX' AND status = 'needs_review' AND paid_at IS NULL
  RETURNING id, mode
)
UPDATE inventory SET available = available + item.quantity
FROM order_items item JOIN closed ON closed.id = item.order_id
WHERE inventory.mode = closed.mode AND inventory.sku = item.sku;
```

### Clover register stock

Not connected. Website sales lower the website's count, and register sales lower Clover's count. Until
they are linked, take in-person sales off the website by hand (see "Correcting stock").

Linking them needs a Clover plan with inventory, a
[private Clover app](https://docs.clover.com/dev/docs/gdp-work-with-private-apps) that Clover approves and
the store owner installs (read and write inventory, read orders), and every book in Clover's inventory
with its ISBN as the SKU or barcode.

### Correcting stock

- **Restock:** raise `stockCount` in `data/books.json`. The difference is added to live stock.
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
Clover's sandbox agrees. Outside Vercel, `CLOVER_API_BASE` points the site at a stand-in too.

## Before launch

1. Finish "Turn on real payments" under "Checkout".
2. Confirm on-hand stock. Published counts are the quantities delivered, so copies already sold in person
   still need subtracting.
3. Settle the open questions in `CATALOG_REVIEW.md`.
4. Set the two `BREVO_*` variables to turn on newsletter signups.
5. Confirm the founder story, contact email, service area, first event, and the domain.

## Limits

- `/owner` covers orders and weights. Prices, stock and descriptions are still edited in `data/books.json`, by hand or
  through the catalog agent (`catalog-agent/README.md`).
- No order emails from this site. The shopper gets a receipt page with an order number. Pirate Ship can
  email tracking, and the spreadsheet includes the address for it.
- One parcel per order. A cart that fits no package can't ship.
- Refunds are made in Clover. Putting the book back in stock takes the SQL under "Refunds".
- Ships to US addresses only.
- Clover can't cancel an open payment page. A shopper who starts over could still pay the old one, and
  that order becomes `needs_review`.
