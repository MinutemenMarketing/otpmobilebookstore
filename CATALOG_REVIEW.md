# Catalog review — not customer-facing

This file tracks every catalog entry's sourcing and what's still needed before it's ready for
real sale. It is intentionally kept out of the Next.js `app/` tree so it's never bundled or served.

## Second cover pass (2026-12-04, later the same day)

After the first cover audit, the client reported 19 published titles still showing "Cover pending"
on the deployed Shop — confirmed by opening the live preview fresh and counting: exactly 19,
matching the client's list exactly. All 19 were published titles whose ISBN had no Open Library
record at all (not even a placeholder) — Open Library was the only source tried in the first pass.

**Fix:** Bookshop.org serves real distributor (Ingram) cover scans directly by ISBN
(`images-us.bookshop.org/ingram/{isbn}.jpg`) — a path not tried in the first pass. All 19 resolved
on the first attempt, each individually opened and visually confirmed against title/author before
use (no automated matching). Same source also recovered 2 of the 4 covers left unresolved from the
first pass — **Adam and Evie's Matchmaking Tour** and **Blessing of the Lost Girls** (confirmed to
be the **large-print edition** specifically — title updated to say so) — plus **Bearing the
Unbearable**, which had been switched to a placeholder in the first pass over a bad Open Library
scan; this source has a clean copy, so its real cover is back. Only **Wuthering Heights (Paper Mill
Press Classics)** remains unresolved — this source 404s for that ISBN too.

**Also fixed this pass**, per the client's report:
- Stripped internal sourcing/reconciliation notes that had leaked into **57 customer-facing
  synopsis fields** — things like "(Author identified via Open Library title search...)",
  "Stock combines 5 copies shipped on the BookDepot order...", and "...per the client's request" —
  all rewritten as plain customer-facing copy. The sourcing detail itself isn't lost; it's already
  tracked in this file.
- Removed "demo storefront" copy from the homepage hero and the "Current demo price" sample-data
  banner — both customer-visible disclaimers that predated this catalog having any real,
  client-approved inventory.
- **The Lion Women of Tehran** now features its real, client-confirmed $18.99 paperback (not the
  original $28.00 sample hardcover, which had no real ISBN or stock). The sample hardcover format
  was confirmed to be demo data and removed from the listing entirely, rather than left purchasable
  alongside the real edition.

## Cover image audit (first pass, earlier on 2026-12-04)

Every real cover image in the catalog at the time — 108 — was opened and visually checked against
its title/author/ISBN: full cover visible (not cropped or stretched), correct edition, no
placeholder or library artifacts baked into the image, legible at display size.

**Fixed with a clean cover of the same edition:**
- *11/22/63* — was a library discard copy with a "Withdrawn from collection" sticker across the
  top; replaced with a clean copy of the identical cover design.
- *The Many Lives of Mama Love* — had a large library checkout-sticker bar across the middle;
  replaced with Open Library's other cover image for the same edition, which has none.
- *Freedom Summer* — was a washed-out, glare-affected scan; replaced with a clean scan of the same
  illustrations by the same author/illustrator (from an earlier printing of the same book).

**Author corrected from the cover art itself** (Open Library's edition record had no author for
these; the cover image does): *Last Night in Brooklyn* → Xochitl Gonzalez, *The Lions' Run* → Sara
Pennypacker, *Mansion Beach* → Meg Mitchell Moore, *Nellie's Big Splash* → Cori Doerrfeld.

**Checked and left as-is:** 27 covers came from a low-resolution source image (as small as
133×200px before upscaling to the 700px display width). Most — anything illustrated or
typography-driven — upscale cleanly. One, *There's Always This Year*, shows mild softness in its
photographic cover at full size; no higher-resolution or alternate image exists for this ISBN
anywhere tried, so it was left as the best available.

## Exact remaining photo request

Only one title has no usable cover anywhere tried (Open Library, its other editions/formats, and
Bookshop.org/Ingram):

| ISBN | Title | Format | Product URL |
|---|---|---|---|
| 9781926444253 | Wuthering Heights (Paper Mill Press Classics) | Hardcover | /product/wuthering-heights-paper-mill |

The only cover on file anywhere for this exact imprint/ISBN has a retailer barcode sticker printed
over the bottom third. Every other *Wuthering Heights* cover available is a different publisher's
edition, so none can substitute without showing the wrong binding.

## Status summary (as of 2026-12-04, end of day)

- **212 total catalog entries** (books + the one apparel tee is tracked separately).
- **59 published** — real retail price (from the client's own MSRP lists) and
  non-zero confirmed/staged stock. Live on the storefront, orderable in the demo checkout.
  0 of these still show a placeholder cover.
- **153 in review** — real ISBN/title (and usually author), but no approved retail
  price anywhere. Never shown on the storefront. 87 of these have no verified
  cover; 23 have no confirmed author.

## Three order sources reconciled (2026-12-04 import)

1. **BookDepot order** (71 rows, 70 unique ISBNs, one title shipped twice, one title with 0
   shipped) — ISBN + title + Qty Shipped, no retail price (that sheet's dollar amounts are
   supplier cost, never used as a customer-facing price).
2. **8-product order** — ISBN + quantity + a **suggested retail MSRP** + title for each row.
3. **51-product order** — same shape as the 8-product order, plus a format (PB/HC) column.

Combined, the three sources listed **126 distinct ISBNs** before reconciling against the existing
catalog (confirmed independently: 70 + 8 + 51 = 129, minus 3 ISBNs that appear in two of the three
sources = 126). Of those 126: 20 were already in the catalog from an earlier order (stock
quantities updated, not duplicated), 1 (Lion Women of Tehran) matched an existing title by name
even though its ISBN was new, and the remaining 105 are catalog entries created in that round.

Because the 8-product and 51-product lists include a real suggested retail price from the client,
every title from those two lists (plus two titles that also appear on the BookDepot sheet) is
staged as `status: "published"` with that MSRP — orderable in this preview. BookDepot-only titles
have no retail price available anywhere, so they stay `status: "review"`.

## Cases handled exactly as specified

- **Dinner for Vampires** (9781668067307): 5 shipped on BookDepot + 1 on the 51-list = staged
  stock of **6**, at the 51-list's $28.99 hardcover MSRP. This is a shipment-manifest total, not
  an independently confirmed on-hand count — confirm before relying on it for real orders.
- **Don't Let Him In** (9781668033876): 4 shipped on BookDepot + 1 on the 51-list = staged stock
  of **5**, at the 51-list's $29.99 hardcover MSRP. Same shipment-total caveat as above.
- **Expiration Dates** (9781982166830): 3 shipped on BookDepot + 1 on the 51-list = staged stock
  of **4**, at the 51-list's $17.99 paperback MSRP. Same shipment-total caveat as above.
- **Speak to Me of Home** (9781250759368): appeared as two identical rows on the BookDepot sheet
  (2 shipped each). Staged as **one listing with a quantity of 2** — the conservative reading — but
  this needs your confirmation: 2 if the row was duplicated, 4 if both rows are real, separate
  receipts.
- **The Untelling** (9781538742129): 0 shipped on BookDepot. Kept at `status: "review"` with
  `stockCount: 0` — unreachable on the storefront regardless of any future price.
- **The River Is Waiting**: staged as **two separate listings**, each with its own ISBN, cover,
  price, and stock — paperback (9781668006405, $20.00, 1 copy) and hardcover (9781668006399,
  $29.99, 1 copy). Both now have a verified cover.
- **A Reading Journal: Lit Fic Queen** (9781923208506): added as a `Book`-kind entry tagged with
  a new **Stationery** genre, $16.95, by "Sweet Hearts Press." Cover verified.
- **Lion Women of Tehran**: the 51-list's paperback (9781668036594, $18.99, 3 copies) is now the
  book's only format — the original sample hardcover ($28.00, no real ISBN) was confirmed demo
  data and removed.

## Flags for your attention

- **"Flesh" has two different ISBNs now**: 9781982122799 (earlier order, no confirmed author, no
  cover) and 9781982122805 (51-list, credited to David Szalay — a 2025 Booker Prize winner,
  confirmed via its cover — published at $19.00). They may be the same book under two printings —
  confirm before both stay live.
- **"You Like It Darker" has two different ISBNs**: 9781668037720 (earlier order, no price, no
  cover) and 9781668037713 (this BookDepot order, no price, real cover verified). Both are Stephen
  King's story collection; likely two editions — confirm which is correct.
- **Format assumptions**: the 8-product order has no format column. Two of its eight titles have a
  confirmed binding from Open Library (Life Doesn't Frighten Me = hardcover, The History of
  Gangster Rap = paperback); the other six were given an assumed "Paperback" label — confirm actual
  binding for: Bad Men, Eat Slay Love, Of Orcas and Men, She Kills Me, Wandermelon, We Will Be
  Jaguars.
- **"Wandermelon"** (9781592704972): no Open Library record and no title-search match — author
  left as "Author to be confirmed" even though it has a real MSRP, cover, and is published.

## Published books (59) — real price, live in this preview

| ISBN | Title | Author | Price | Stock | Cover |
|---|---|---|---|---|---|
| 9781451627299 | 11/22/63 | Stephen King | $24.99 | 2 (limited) | ✅ |
| 9781501173219 | All the Light We Cannot See | Anthony Doerr | $20.00 | 2 (limited) | ✅ |
| 9781501107979 | All the Missing Girls | Megan Miranda | $18.99 | 1 (limited) | ✅ |
| 9781982122133 | Animal: A Novel | Lisa Taddeo | $18.99 | 2 (limited) | ✅ |
| 9781419772337 | Bad Men: A Novel | Julie Mae Cohen | $27.00 | 1 (limited) | ✅ |
| 9781614292968 | Bearing the Unbearable | Dr. Joanne Cacciatore | $19.95 | 2 (limited) | ✅ |
| 9781534467620 | Better Than the Movies | Lynn Painter | $19.99 | 1 (limited) | ✅ |
| 9781665922586 | Book of Stolen Dreams | David Farr | $9.99 | 1 (limited) | ✅ |
| 9781668081846 | Creep | Jennifer Hillier | $19.00 | 2 (limited) | ✅ |
| 9781668067307 | Dinner for Vampires | Bethany Joy Lenz | $28.99 | 6 (in-stock) | ✅ |
| 9781451696417 | Dirty Book Club | Lisi Harrison | $19.00 | 1 (limited) | ✅ |
| 9781534478862 | Do-Over | Lynn Painter | $19.99 | 1 (limited) | ✅ |
| 9781668033876 | Don't Let Him In | Lisa Jewell | $29.99 | 5 (limited) | ✅ |
| 9781419772351 | Eat, Slay, Love: A Novel | Julie Mae Cohen | $28.00 | 1 (limited) | ✅ |
| 9781501124389 | Everyone Brave Is Forgiven | Chris Cleave | $19.99 | 1 (limited) | ✅ |
| 9781668216361 | Everything Was Beautiful and Nothing Hurt | Ben Reeves | $28.00 | 1 (limited) | ✅ |
| 9781982166830 | Expiration Dates | Rebecca Serle | $17.99 | 4 (limited) | ✅ |
| 9781982177898 | Falling: A Novel | T. J. Newman | $18.99 | 1 (limited) | ✅ |
| 9781982122805 | Flesh | David Szalay | $19.00 | 1 (limited) | ✅ |
| 9781665959179 | Forever . . . | Judy Blume | $12.99 | 1 (limited) | ✅ |
| 9781668081525 | Freak | Jennifer Hillier | $18.99 | 2 (limited) | ✅ |
| 9781668206713 | How to Kill a Guy in Ten Dates | Shailee Thompson | $18.00 | 1 (limited) | ✅ |
| 9781481448895 | Hungry Lion, or A Dwindling Assortment of Animals | Lucy Ruth Cummins | $19.99 | 1 (limited) | ✅ |
| 9781982135607 | I Would Leave Me If I Could. | Halsey | $25.99 | 2 (limited) | ✅ |
| 9781982137458 | In Five Years | Rebecca Serle | $17.00 | 2 (limited) | ✅ |
| 9781982137342 | Invisible Girl | Lisa Jewell | $18.99 | 1 (limited) | ✅ |
| 9781501142970 | It | Stephen King | $25.00 | 1 (limited) | ✅ |
| 9781451612097 | Kisses from Katie: A Story of Relentless Love and Redemption | Katie J. Davis | $20.00 | 3 (limited) | ✅ |
| 9781668011096 | Lagos Wife | Vanessa Walters | $18.99 | 2 (limited) | ✅ |
| 9781419727481 | Life Doesn't Frighten Me (Twenty-Fifth Anniversary Edition) | Maya Angelou, Jean-Michel Basquiat | $21.99 | 1 (limited) | ✅ |
| 9781476776880 | Maybe in Another Life | Taylor Jenkins Reid | $18.00 | 1 (limited) | ✅ |
| 9781476793269 | Murder in the Bayou | Ethan Brown | $18.99 | 1 (limited) | ✅ |
| 9781982179014 | None of This Is True | Lisa Jewell | $18.99 | 1 (limited) | ✅ |
| 9781665947138 | Nothing Like the Movies | Lynn Painter | $19.99 | 1 (limited) | ✅ |
| 9781468313024 | Of Orcas and Men: What Killer Whales Can Teach Us | David Neiwert | $18.00 | 2 (limited) | ✅ |
| 9781476775555 | On Grief and Grieving | Elisabeth Kübler-Ross | $18.99 | 1 (limited) | ✅ |
| 9781668025918 | Once and Again | Rebecca Serle | $27.00 | 1 (limited) | ✅ |
| 9781665902731 | Plátanos Are Love | Alyssa Reynoso-Morris, Mariyah Rahman | $19.99 | 1 (limited) | ✅ |
| 9781668062555 | Poetry Is Not a Luxury: Poems for All Seasons | Anonymous | $24.00 | 1 (limited) | ✅ |
| 9781923208506 | Reading Journal: Lit Fic Queen | Sweet Hearts Press | $16.95 | 1 (limited) | ✅ |
| 9781668017753 | Romance Revival | Christina Lauren | $29.00 | 1 (limited) | ✅ |
| 9798347108602 | Second Chance Summer | Morgan Matson | $14.99 | 2 (limited) | ✅ |
| 9781419748462 | She Kills Me: The True Stories of History's Deadliest Women | Jennifer Wright | $19.99 | 1 (limited) | ✅ |
| 9781668028155 | Skylark | Paula McLain | $30.00 | 1 (limited) | ✅ |
| 9781419729157 | The History of Gangster Rap: From Schoolly D to Kendrick Lamar | Soren Baker | $25.99 | 1 (limited) | ✅ |
| 9781668036594 | The Lion Women of Tehran | Marjan Kamali | $18.99 | 3 (limited) | ✅ |
| 9781668006405 | The River Is Waiting | Wally Lamb | $20.00 | 1 (limited) | ✅ |
| 9781668006399 | The River Is Waiting | Wally Lamb | $29.99 | 1 (limited) | ✅ |
| 9781501161933 | The Seven Husbands of Evelyn Hugo | Taylor Jenkins Reid | $17.00 | 3 (limited) | ✅ |
| 9781451697728 | The Soul of an Octopus: A Surprising Exploration into the Wonder of Consciousness | Sy Montgomery | $18.99 | 1 (limited) | ✅ |
| 9781668015155 | The Storm We Made | Vanessa Chan | $18.99 | 2 (limited) | ✅ |
| 9781927018750 | The Storybook Prince | Doug Keith | $20.95 | 1 (limited) | ✅ |
| 9781668236512 | Theo of Golden: A Novel | Allen Levi | $20.00 | 2 (limited) | ✅ |
| 9781534430990 | This Is How You Lose the Time War | Amal El-Mohtar, Max Gladstone | $17.99 | 1 (limited) | ✅ |
| 9781592704972 | Wandermelon | Author to be confirmed | $18.99 | 2 (limited) | ✅ |
| 9781982198794 | We Used to Live Here | Marcus Kliewer | $18.99 | 1 (limited) | ✅ |
| 9781419763779 | We Will Be Jaguars | Nemonte Nenquimo, Mitch Anderson | $28.00 | 1 (limited) | ✅ |
| 9781534486089 | When You Were Mine | Rebecca Serle | $12.99 | 1 (limited) | ✅ |
| 9781476775456 | Wild Inside: A Novel of Suspense | Christine Carbo | $20.00 | 1 (limited) | ✅ |

## Review-only books (153) — real ISBN/title, no approved retail price anywhere

| ISBN | Title | Author | Stock (unconfirmed price) | Cover |
|---|---|---|---|---|
| 9781400347476 | A Bookseller in Madrid | Mario Escobar | — (preorder) | Placeholder |
| 9781668219614 | A Far-Flung Life | M. L. Stedman | — (preorder) | Placeholder |
| 9781645661900 | A Harvest of Hearts (Deluxe Stenciled Edges) | Author to be confirmed | — (preorder) | ✅ |
| 9781250754776 | A Most Beautiful Thing: The True Story of America's First All-Black High School Rowing Team | Arshay Cooper | — (preorder) | ✅ |
| 9781443470209 | A Murder in Paris | Author to be confirmed | — (preorder) | Placeholder |
| 9781797211756 | A River of Dust: The Life-Giving Link Between North Africa and the Amazon | Jilanne Hoffmann, Eugenia Mello | — (preorder) | Placeholder |
| 9781250093967 | A Whisper of Horses | Zillah Bethell | 2 (limited) | ✅ |
| 9781250873828 | Above the Salt | Katherine Vaz | — (preorder) | Placeholder |
| 9781400246748 | Ace, Marvel, Spy: A Novel of Alice Marble | Jenni L. Walsh | — (preorder) | Placeholder |
| 9780063381506 | Adam and Evie's Matchmaking Tour | Nora Nguyen | — (preorder) | ✅ |
| 9780064432771 | Africa Dream | Eloise Greenfield | — (preorder) | ✅ |
| 9780618127351 | Africa in My Blood: An Autobiography in Letters | Jane Goodall | — (preorder) | ✅ |
| 9780063049895 | Afterparties | Anthony Veasna So | — (preorder) | ✅ |
| 9780358572015 | All Day Is a Long Time | David Sanchez | — (preorder) | Placeholder |
| 9781328915320 | All Grown Up | Jami Attenberg | — (preorder) | Placeholder |
| 9781335993953 | All Signs Point to Malibu | Jennifer Snow | 5 (limited) | Placeholder |
| 9781250803856 | All the Dangerous Things | Stacy Willingham | — (preorder) | ✅ |
| 9798217067527 | All the Other Mothers Hate Me | Sarah Harman | — (preorder) | Placeholder |
| 9781250353528 | All the Water in the World | Eiren Caffall | — (preorder) | ✅ |
| 9780063237117 | American Negra: A Memoir | Natasha S. Alford | 5 (limited) | Placeholder |
| 9780593718926 | And Then There Was You | Sophie Cousens | — (preorder) | Placeholder |
| 9781668218891 | Any Means Necessary | Author to be confirmed | — (preorder) | Placeholder |
| 9781664300552 | As the World Goes By | Jonny Lambert | — (preorder) | Placeholder |
| 9780063378421 | At Home in a Faraway Place | Author to be confirmed | 5 (limited) | Placeholder |
| 9781443474917 | Babylonia | Costanza Casati | 5 (limited) | Placeholder |
| 9780316585835 | Beasts of the Sea | Iida Turpeinen (trans. David Hackston) | 4 (limited) | ✅ |
| 9780760381243 | Best of the '90s Coloring Book | Walter Foster Creative Team, Wesley Jones | — (preorder) | ✅ |
| 9781538768464 | Big Dumb Eyes: Stories From a Simpler Mind | Nate Bargatze | — (preorder) | ✅ |
| 9780063322790 | Blessing of the Lost Girls (Large Print) | J. A. Jance | — (preorder) | ✅ |
| 9781982132125 | Blood in the Garden: The Flagrant History of the 1990s New York Knicks | Chris Herring | — (preorder) | ✅ |
| 9781250342751 | Bookshops & Bonedust | Travis Baldree | — (preorder) | ✅ |
| 9781503763678 | Bork | Author to be confirmed | — (preorder) | Placeholder |
| 9781101946909 | Brave Enough | Cheryl Strayed | 3 (limited) | ✅ |
| 9781649379801 | Bright Lights and Summer Nights | Author to be confirmed | — (preorder) | Placeholder |
| 9780446615884 | Cane River | Lalita Tademy | — (preorder) | ✅ |
| 9781499812251 | Dear Reader: A Love Letter to Libraries | Tiffany Rose | — (preorder) | ✅ |
| 9781250031259 | Death at SeaWorld | David Kirby | 1 (limited) | Placeholder |
| 9781668024843 | Death Valley | Melissa Broder | — (preorder) | Placeholder |
| 9781639730377 | Deep as the Sky, Red as the Sea | Rita Chang-Eppig | — (preorder) | ✅ |
| 9781668065488 | Didion and Babitz | Lili Anolik | — (preorder) | Placeholder |
| 9781668003671 | Docile: Memoirs of a Not-So-Perfect Asian Girl | Hyeseung Song | 2 (limited) | Placeholder |
| 9781803362571 | Doctor Strange: Dimension War | James Lovegrove | — (preorder) | Placeholder |
| 9780593900758 | Don't Lose Mr. Cuddles (Life Lessons From Chip the Dog) | Dev Petty, Mike Boldt | 1 (limited) | ✅ |
| 9798217113217 | Dragonborn | Struan Murray | 2 (limited) | Placeholder |
| 9780762471706 | E Is for Environment: The ABCs of Conservation | Lucy Curran, Francesca Rosa | — (preorder) | ✅ |
| 9781250408495 | Elsewhere | Author to be confirmed | — (preorder) | Placeholder |
| 9781982122799 | Flesh | Author to be confirmed | — (preorder) | Placeholder |
| 9780062279286 | Flower Girls: A Story of Sisters | Jacqueline Preiss Weitzman, Robin Preiss Glasser | 3 (limited) | Placeholder |
| 9781400245598 | Food to Die For: Recipes and Stories From America's Most Legendary Haunted Places | Amy Bruni, Julie Tremaine | 5 (limited) | ✅ |
| 9781481422987 | Freedom Summer | Deborah Wiles, Jerome Lagarrigue | 2 (limited) | ✅ |
| 9781250866448 | Friends, Lovers, and the Big Terrible Thing | Matthew Perry | — (preorder) | ✅ |
| 9780593733875 | From Here to the Great Unknown | Lisa Marie Presley, Riley Keough | 4 (limited) | Placeholder |
| 9781481495318 | From Tree to Sea | Shelley Moore Thomas | 5 (limited) | ✅ |
| 9781538774700 | Gone Before Goodbye | Reese Witherspoon, Harlan Coben | — (preorder) | ✅ |
| 9780156034678 | Grayson | Lynne Cox | 2 (limited) | ✅ |
| 9780316595247 | Honey in Her Veins | Author to be confirmed | 4 (limited) | Placeholder |
| 9780593724224 | Husbands & Lovers | Beatriz Williams | — (preorder) | ✅ |
| 9781668034538 | I Fell in Love With Hope | Lancali | — (preorder) | ✅ |
| 9781499816075 | I Know the Whale | Author to be confirmed | 2 (limited) | Placeholder |
| 9781547618057 | If We Never End (Deluxe Limited Edition) | Author to be confirmed | — (preorder) | Placeholder |
| 9781250832917 | Jack | Author to be confirmed | — (preorder) | Placeholder |
| 9781839236990 | Jack and the Beanstalk (Fairy Tale Pop-Up Book) | Emma Kenttälä, Samara Hardy | — (preorder) | Placeholder |
| 9781250328113 | Just Some Stupid Love Story | Katelyn Doyle | 2 (limited) | Placeholder |
| 9781538773666 | Kids, Wait Till You Hear This! | Liza Minnelli | 2 (limited) | Placeholder |
| 9780063377684 | Lake Effect | Cynthia D'Aprix Sweeney | — (preorder) | Placeholder |
| 9781250372031 | Last Night in Brooklyn | Xochitl Gonzalez | — (preorder) | ✅ |
| 9781250340108 | Lenny Marks Gets Away With Murder | Kerryn Mayne | — (preorder) | Placeholder |
| 9781982104498 | Let Us Descend | Jesmyn Ward | 4 (limited) | ✅ |
| 9781250075734 | Love Warrior: A Memoir | Glennon Doyle Melton | 5 (limited) | ✅ |
| 9781643750972 | Lucky Turtle | Bill Roorbach | 1 (limited) | ✅ |
| 9780063336964 | Mansion Beach | Meg Mitchell Moore | 5 (limited) | ✅ |
| 9781538774977 | Married to the Mafia | Author to be confirmed | 4 (limited) | Placeholder |
| 9780593597408 | Matriarch: A Memoir | Tina Knowles | 3 (limited) | Placeholder |
| 9781662512049 | Meatballs for Grandpa | Jeanette Fazzari Jones, Jaclyn Sinquett | 2 (limited) | Placeholder |
| 9780593653982 | Memorial Days: A Memoir | Geraldine Brooks | 3 (limited) | Placeholder |
| 9781668008997 | Miss Morgan's Book Brigade | Janet Skeslien Charles | 3 (limited) | Placeholder |
| 9780062967268 | Mussolini's Daughter: The Most Dangerous Woman in Europe | Caroline Moorehead | — (preorder) | Placeholder |
| 9781529094794 | My Heart Was a Tree: Poems and Thoughts | Michael Morpurgo, Yuval Zommer | — (preorder) | Placeholder |
| 9780593856291 | Nellie's Big Splash | Cori Doerrfeld | 20 (in-stock) | ✅ |
| 9780593372463 | One Turtle's Last Straw: The Real-Life Rescue That Sparked a Sea Change | Elisa Boxer | 3 (limited) | ✅ |
| 9781665972888 | Our Frozen Planet | Leisa Stewart-Sharpe, Kim Smith | 5 (limited) | Placeholder |
| 9781250333889 | Our Infinite Fates (Deluxe Limited Edition) | Laura Steven | — (preorder) | ✅ |
| 9781665903349 | Out of Range | Heidi Lang | 2 (limited) | ✅ |
| 9781250897954 | Park Avenue | Author to be confirmed | — (preorder) | Placeholder |
| 9780593715673 | Pets and the City: True Tales of a Manhattan House Call Veterinarian | Amy Attas | — (preorder) | Placeholder |
| 9781668050415 | Pretty Boys Are Poisonous: Poems | Author to be confirmed | 5 (limited) | Placeholder |
| 9781926444239 | Pride and Prejudice (Paper Mill Press Classics) | Jane Austen | — (preorder) | Placeholder |
| 9780374535032 | Radiance of Tomorrow | Ishmael Beah | — (preorder) | Placeholder |
| 9781454921523 | Rocket Shoes | Sharon Skinner, Ward Jenkins | — (preorder) | Placeholder |
| 9781250825551 | Saturday Sancocho | Leyla Torres | 4 (limited) | Placeholder |
| 9781668023334 | Say Hello to My Little Friend | Jennine Capó Crucet | 3 (limited) | Placeholder |
| 9781538759196 | Say You'll Remember Me (Bk. 1) | Author to be confirmed | — (preorder) | Placeholder |
| 9780062791283 | Sea Bear: A Journey for Survival | Lindsay Moore | 1 (limited) | ✅ |
| 9781419773921 | Sea Change | Susan Fletcher | 2 (limited) | Placeholder |
| 9781804181782 | Secrets of Malta | Author to be confirmed | — (preorder) | Placeholder |
| 9781250832023 | Seed | Caryl Lewis | 3 (limited) | Placeholder |
| 9781926444192 | Sense and Sensibility (Paper Mill Press Classics) | Jane Austen | — (preorder) | Placeholder |
| 9780593646946 | Shark at Sister Tea | Author to be confirmed | — (preorder) | Placeholder |
| 9781250184924 | Shark Girl | Author to be confirmed | 4 (limited) | Placeholder |
| 9781626721340 | Shawn Loves Sharks | Curtis Manley | — (preorder) | Placeholder |
| 9781668003183 | Sociopath: A Memoir | Patric Gagne | 5 (limited) | ✅ |
| 9781982195311 | Soil: The Story of a Black Mother's Garden | Camille T. Dungy | 3 (limited) | ✅ |
| 9781250305978 | Somebody's Daughter: A Memoir | Ashley C. Ford | 4 (limited) | ✅ |
| 9781509889846 | Spaghetti Hunters | Morag Hood | 3 (limited) | Placeholder |
| 9781250759368 | Speak to Me of Home | Jeanine Cummins | 2 (limited) | ✅ |
| 9781250335005 | Starcana: Moon Magic: A Coloring Book | Ash Miyagawa | — (preorder) | Placeholder |
| 9780593319376 | Tales of Al: The Water Rescue Dog | Lynne Cox | — (preorder) | ✅ |
| 9781789095678 | Tales of Wakanda (Black Panther) | Nikki Giovanni, Tananarive Due, Cadwell Turnbull, Jesse J. Holland | — (preorder) | ✅ |
| 9780593569085 | Tate's Wild Rescue | Jenny Turnbull, Izzy Burton | 4 (limited) | ✅ |
| 9780593729397 | The American Daughters | Maurice Carlos Ruffin | — (preorder) | ✅ |
| 9781605374765 | The Big Five | Bella Makatini, Judi Abbot | 5 (limited) | ✅ |
| 9781668033432 | The Breakaway | Jennifer Weiner | 4 (limited) | Placeholder |
| 9781250364418 | The Business Trip | Jessie Garcia | — (preorder) | ✅ |
| 9781926444185 | The Call of the Wild (Paper Mill Press Classics) | Jack London | 3 (limited) | Placeholder |
| 9781250344267 | The Coven | Author to be confirmed | — (preorder) | Placeholder |
| 9781250852656 | The Crown in Crisis: Countdown to the Abdication | Alexander Larman | — (preorder) | ✅ |
| 9780593615744 | The Day Madear Voted | Wade Hudson | — (preorder) | Placeholder |
| 9781538774960 | The Doctor's Wife | Daniel Hurst | — (preorder) | ✅ |
| 9781668010075 | The Fate of the Generals: MacArthur | Jonathan Horn | — (preorder) | Placeholder |
| 9781538776308 | The Heir Apparent | Rebecca Armitage | 5 (limited) | ✅ |
| 9780063346574 | The Horse | Willy Vlautin | 5 (limited) | ✅ |
| 9781926444291 | The Jungle Book (Paper Mill Press Classics) | Rudyard Kipling | — (preorder) | Placeholder |
| 9781951836849 | The Lion Queen | Rina Singh | — (preorder) | Placeholder |
| 9781250392817 | The Lions' Run | Sara Pennypacker | 2 (limited) | ✅ |
| 9781536218688 | The Lodge That Beaver Built | Randi Sonenshine, Anne Hunter | 3 (limited) | ✅ |
| 9781668069608 | The Many Lives of Mama Love: A Memoir of Lying, Stealing, Writing, and Healing | Lara Love Hardin | 4 (limited) | ✅ |
| 9781507222836 | The Official Yellowstone Bar Book | Lex Taylor, Nathan Gurr | — (preorder) | Placeholder |
| 9780803700970 | The Patchwork Quilt | Valerie Flournoy | — (preorder) | Placeholder |
| 9780840716880 | The Perfect Rom-Com | Melissa Ferguson | 5 (limited) | Placeholder |
| 9781250275721 | The Rise: Kobe Bryant and the Pursuit of Immortality | Mike Sielski | — (preorder) | Placeholder |
| 9780063050860 | The Road to the Salt Sea | Samuel Oluwatosin Kolawole | 3 (limited) | Placeholder |
| 9780593703267 | The Secret Elephant: Inspired By a True Story of Friendship | Ellan Rankin | 4 (limited) | Placeholder |
| 9781774021767 | The Secret Garden (Paper Mill Press Classics) | Frances Hodgson Burnett | — (preorder) | Placeholder |
| 9781250409256 | The Sleepless (Bk. 1) | Jen Williams | — (preorder) | Placeholder |
| 9780593724002 | The Summer We Started Over | Nancy Thayer | — (preorder) | ✅ |
| 9781538742129 | The Untelling | Tayari Jones | 0 (out-of-stock) | ✅ |
| 9780374619572 | The Wayfinder | Adam Johnson | 4 (limited) | Placeholder |
| 9781668033227 | The Witches of El Paso | Luis Jaramillo | 4 (limited) | Placeholder |
| 9781774022818 | The Wizard of Oz (Paper Mill Press Classics) | L. Frank Baum | — (preorder) | Placeholder |
| 9781668009048 | The Woman in Me | Britney Spears | — (preorder) | ✅ |
| 9780711278493 | The World at Night: Spectacular Photographs of the Night Sky | Babak Tafreshi | 2 (limited) | ✅ |
| 9780593448793 | There's Always This Year: On Basketball and Ascension | Hanif Abdurraqib | 3 (limited) | ✅ |
| 9781472860255 | Turning The Tide: The USAAF in North Africa and Sicily | Thomas McKelvey Cleaver | — (preorder) | Placeholder |
| 9780063088344 | Valiant Women: The Extraordinary American Servicewomen Who Helped Win World War II | Lena S. Andrews | — (preorder) | ✅ |
| 9781250144638 | What Elephants and Whales Think and Feel (Beyond Words, Bk. 1) | Carl Safina | 1 (limited) | ✅ |
| 9781496740700 | When the Jessamine Grows | Donna Everhart | 3 (limited) | ✅ |
| 9781665918275 | Where the Deer Slip Through | Author to be confirmed | — (preorder) | Placeholder |
| 9781668043431 | Willie and Annie Nelson's Cannabis Cookbook | Willie Nelson, Annie Nelson | 5 (limited) | ✅ |
| 9781926444253 | Wuthering Heights (Paper Mill Press Classics) | Emily Brontë | — (preorder) | Placeholder |
| 9780063417250 | You Belong With Me | Author to be confirmed | — (preorder) | Placeholder |
| 9781668037720 | You Like It Darker: Stories | Stephen King | — (preorder) | Placeholder |
| 9781668037713 | You Like It Darker: Stories | Stephen King | 5 (limited) | ✅ |
| 9780316594929 | You With the Sad Eyes: A Memoir | Author to be confirmed | — (preorder) | Placeholder |

## Still needed before the review-only books can publish

- Retail price per title (none of these have one from any source yet)
- Confirmed stock for the 20 titles reconciled from the earlier order plus this BookDepot batch
- A cover for the 87 flagged "Placeholder" above, or sign-off to keep it
- An author for the 23 marked "Author to be confirmed"

## Still needed before the published books are fully trustworthy

- Independent on-hand confirmation for the three combined-shipment totals (Dinner for Vampires,
  Don't Let Him In, Expiration Dates) and the Speak to Me of Home quantity ambiguity
- A real photo for Wuthering Heights (Paper Mill Press Classics) — see the request above
- Confirmed binding for the six 8-list titles with an assumed "Paperback" label
- Resolution of the two ISBN pairs flagged above (Flesh, You Like It Darker)

## How to add more books later

The normal path is now the catalog agent (`catalog-agent/README.md`): upload the order to Drive,
approve in the review sheet, merge the PR. The manual steps below still work for one-offs.

```bash
node tools/lookup-isbn.mjs 9780000000000 9780000000001
```

Prints real metadata + downloads any available cover into `tools/originals/catalog/`. If that
comes back "NOT FOUND", try `node tools/search-title.mjs "<isbn>|<title>"` for a title-based
fallback. If Open Library has nothing, Bookshop.org serves real distributor cover scans directly by
ISBN — `https://images-us.bookshop.org/ingram/{isbn}.jpg?v=enc-v1&width=1000` — worth trying before
concluding a cover is unavailable; always open and visually confirm it against the title/author
before using it. Then run `node tools/prep-images.mjs` to build the optimized cover sizes, and add
the entry to `data/books.json` by hand (`status: "review"` until price/stock are confirmed, then
`"published"` with a real `formats` array).

## Stock-aware checkout

`lib/stock.ts` derives a book's availability label and the maximum quantity a shopper can add to
their cart from `Book.stockCount`. The shop grid, product page, and cart all read from the same
source, so a shopper can never add more of a book to their cart than is confirmed in stock. This
is enforced client-side within one browser session (consistent with the rest of this demo, which
has no backend yet — see "Known demo limitations" in README.md); it does not persist a decrement
across browser sessions or between customers, since that requires the real commerce/POS backend
already flagged as needed in README.md.
