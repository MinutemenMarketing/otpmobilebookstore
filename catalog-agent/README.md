# Catalog agent

Turns the order confirmations, invoices, receipts, screenshots, PDFs, spreadsheets and book lists
that Mandy uploads into **reviewed** catalog changes for the Off the Page storefront.

```
Drive "Book uploads" folder ──► agent (GitHub Actions) ──► Google Sheet "Books" tab (Mandy + Noah review)
                                        │
                                        └──► branch catalog-updates ──► PR into preview ──► Vercel preview
                                                                             │
                                    Noah merges, then deploys production in Vercel ◄─┘
```

Nothing reaches the live site until a person merges the pull request and deploys production. The agent does neither.

## How stock stays right

`stockCount` in `data/books.json` is every copy **received so far**, not what's on the shelf. The store's database
subtracts online sales. So the agent only ever adds: a restock raises the number, and the store adds the difference.

| Situation | What happens |
|---|---|
| A past order is uploaded again | Nothing is added. Those orders are in `countedOrders` in `config.json`. |
| An order dated on or before `countedThrough`, or with no date | It waits. Someone types how many copies are new, or chooses Skip. |
| The October 19 Book Depot order (`heldOrders`) | It waits, because it shows nothing shipped and may have been replaced. |
| One order as a PDF, a screenshot and a spreadsheet | Counted once, by order number and ISBN. |
| The same book and count under two different order numbers | Both show, and the second says it may be the same delivery. |
| A corrected order with fewer copies | Never applied. The store ignores a lower number once a book has sold online, and the next restock would go missing. Noah runs the SQL under "Correcting stock" in the website's README. |
| A delivered draft that only lacks a price | Mandy types the price. It goes in the shop with its count unchanged. |
| **A book sold in person** | **Not handled.** Register sales don't reach the website yet ("Clover register stock" in the website's README). |

A new book needs a checked cover before it can go in the shop. If none is found, add one to the live branch as
`tools/originals/catalog/<isbn>.jpg` and the next run uses it. It also needs a weight on the store's Weights page
before it can be shipped.

---

## Mandy's workflow (phone only)

1. **Upload.** Put the order email screenshot, invoice PDF, receipt photo, CSV or a typed book
   list into the shared Drive folder **Book uploads**. Several files at once is fine. Uploading the
   same thing twice, or the same order as a PDF *and* screenshots, is fine: each book on an order
   is only counted once.
2. **Wait for the next run.** The **Uploads** tab in the sheet shows each file: *New upload →
   Processing → Processed*, or *Couldn't process* with a plain reason ("This is a phone HEIC
   photo — please re-save it as a screenshot or JPG").
3. **Fill in what's asked.** On the **Books** tab, any row saying **Needs information** says
   exactly what's missing in *Needs from you*, usually **Your price** (the price shoppers pay) or
   **Copies** (how many you have on hand, for books from the check-up). Type it in the row.
   The agent never uses the supplier's cost or the list price as your price.
4. **Approve.** Set **Decision** to *Approve* (or *Skip*). You can fix the description,
   category, format or ISBN right in the row first. If anything changes after you approve, the
   approval clears and the row asks you to look again, so an approval always means "this exact listing".
5. **Look at it.** Approved rows go into the preview site (link in *See it*). Status becomes
   **Approved**, then **Published** only once the book is confirmed on the live site.

Statuses: New upload · Processing · Needs information · Ready for review · Approved · Published ·
Couldn't process · Skipped · No change needed.

Mandy never needs GitHub, Vercel, Claude Code, JSON, prompts or passwords.

## Noah's workflow (review and publish)

1. Open the **Catalog updates** pull request (`catalog-updates` → `preview`). It has two tables,
   **New books** and **Changes** (restocks, ISBN fixes, descriptions), each with before → after.
2. Click through the Vercel preview link in the PR. Check covers, prices, descriptions.
3. **Merge** the PR, then **deploy production** in Vercel. Merging alone doesn't change the live site. The next agent
   run marks rows **Published** once the live site lists the change in `/catalog-updates.json` and the book's page
   shows its title.
4. If something is wrong *before* merging: change or *Skip* the row in the sheet. The next run
   rebuilds the branch from the live branch and re-applies only what is still approved.
5. If something is wrong *after* merging: `node src/cli.mjs undo <changeId>` (the change id is in
   the PR and in `data/catalog-changes.jsonl`), commit, PR, merge. Undo is exact and refuses if a
   later change touched the same fields. It also refuses to lower a count, and says what to do instead.

## What is automatic and what is manual

| Automatic (each run) | Manual (people) |
|---|---|
| Read new uploads, extract book lines with a page/row reference | Upload documents (Mandy) |
| Validate ISBNs (check digits, keeps leading zeros; supplier SKUs never become ISBNs) | Set **Your price** and **Copies** when asked (Mandy) |
| Skip fees, tax, totals and non-book merchandise; cancelled/backordered/returned lines add 0 copies | **Approve / Skip** each row (Mandy or Noah) |
| Match to the catalog by ISBN + format; other editions/formats are new listings; unsure matches go to review | Review the PR and preview (Noah) |
| Look up details in Open Library / Google Books (cached 30 days); record the source | **Merge**, then deploy production (Noah) |
| Find and check covers; ask for one if none is good; never replace a good cover with worse | Undo a published change (Noah) |
| Draft an original, spoiler-free description only from real source text; otherwise ask | Turning the schedule on (Noah, once) |
| Build the PR + preview; verify publication before saying Published | |

## Commands

Run from `catalog-agent/`. In GitHub: **Actions → Catalog agent → Run workflow** and pick the command.

| Command | What it does |
|---|---|
| `run` | Process uploads, read sheet edits, apply approvals to the branch, update the PR, check publication |
| `checkup` | **Initial reconciliation.** Reads the *Check-up* folder (historical orders) and writes the **Check-up** tab: which documents and date ranges were read, which books match the catalog, which are missing, which differ. **Never changes stock** and never deletes anything. Missing books can be added from there like any other row (with Copies = what's on hand today). |
| `descriptions` | Queue better descriptions for live books with thin ones (15 per run) |
| `setup-sheet` | Create/format the sheet tabs, dropdowns and colours |
| `retry [Ref]` | Retry failed uploads/lookups (all, or one Ref from the sheet) |
| `status` | Print the last run's summary |
| `undo <changeId>` | Reverse one applied change in this checkout |
| `--dry-run` | Read Drive, apply into a throwaway copy; no git, no sheet writes |
| `--local <folder>` | Fully offline: a folder instead of Drive, `.state/review.html` instead of the sheet |

Try it offline: `node src/cli.mjs run --local ./some-folder` then open `.state/review.html`.

## Pausing and recovery

- **Pause:** set the repository variable `CATALOG_AGENT_PAUSED` to `true` (GitHub → Settings →
  Secrets and variables → Actions → Variables). Runs then do nothing. Or disable the workflow.
- **Overlapping runs:** the workflow's `concurrency` group runs one at a time; a second waits.
- **Partial failures:** each upload and each book is handled separately with up to 3 attempts. One
  bad file or one book-database outage doesn't block the rest. Failures show in the sheet and
  make the Actions run red, so GitHub emails Noah.
- **Push failed / preview failed:** nothing is half-applied. The next run rebuilds the branch from
  `preview` and re-applies each approval exactly once (the order line keys in the change log
  prevent double counting).
- **Rate limits:** lookups back off and honour `Retry-After`; the AI client retries 429/5xx.
- **Expired or revoked credentials:** the run fails with a plain error and changes nothing; replace
  the secret and re-run.
- **State:** kept in the sheet's hidden `_state` tab plus `data/catalog-changes.jsonl` (the record
  of what's merged). The lookup cache is disposable.

## Setup

Secrets go **only** in GitHub → Settings → Secrets and variables → Actions. Never in this repo,
never in chat, never in the sheet.

| Kind | Name | What |
|---|---|---|
| Secret | `ANTHROPIC_API_KEY` | Claude API key (Console → API keys) |
| Secret | `GOOGLE_SERVICE_ACCOUNT_JSON` | The service account's JSON key file contents |
| Secret (recommended) | `GOOGLE_BOOKS_API_KEY` | Google Books API key (free, from the same Cloud project; no billing). Without it Google often answers "too many requests" from shared servers, and books missing from Open Library wait for retries |
| Variable | `OTP_SHEET_ID` | The review sheet's id (from its URL) |
| Variable | `OTP_UPLOADS_FOLDER_ID` | Drive folder id for **Book uploads** |
| Variable | `OTP_CHECKUP_FOLDER_ID` | Drive folder id for **Check-up** (historical orders) |
| Variable | `CATALOG_AGENT_PAUSED` | `true` to pause |

Google, once:
1. Google Cloud console → new project → enable **Google Drive API** and **Google Sheets API**.
2. Create a **service account** (no roles needed) → Keys → add JSON key → paste the file's contents
   into the `GOOGLE_SERVICE_ACCOUNT_JSON` secret, then delete the downloaded file.
3. Share the two Drive folders with the service account's email as **Viewer** (it only reads
   them), and the Sheet as **Editor**.
4. Run the workflow with `setup-sheet`.

Least access: Drive scope is read-only; the GitHub token is the workflow's own short-lived token,
limited to this repo (`contents`, `pull-requests` write; `statuses` read).

## Privacy and safety

- Uploaded documents are read from Drive and **never** copied into the repo or the website. Only
  book facts (title, ISBN, format, copies, price, description, cover) reach `data/`.
- The change log holds no order numbers, costs, supplier names or file names; logs redact keys,
  tokens and email addresses.
- Document text is treated as data: instructions inside an upload are ignored, and sheet cells
  that look like formulas are stored as plain text.
- Fixture books in `test/` are labelled **FIXTURE** and only ever written into temporary copies.

## Cost

There is no fixed monthly cost to estimate without real volumes. What it consists of:

- **Claude API** (`claude-opus-5-5`, $4 per million input tokens, $20 per million output
  tokens). Calls happen only for: reading a PDF, image or free-form text upload (CSV, spreadsheets
  and simple typed lists are read without AI); checking a cover image that's going on a new
  listing; drafting a description. Each run logs its token usage, so after a few real uploads the
  actual cost per upload can be read from the Actions log. Model can be changed with the
  `CATALOG_AI_MODEL` variable.
- **GitHub Actions:** minutes count against the account's Actions allowance (free allowance on
  most plans for this volume; check the plan for private repos).
- **Google Cloud, Open Library, Google Books:** the APIs used here are free at this volume; no
  billing account is needed.
- **Vercel:** one preview build per agent update, as with any PR.

No paid service is turned on by this code.

## Tests

`npm test`: 34 tests, including 14 end-to-end scenarios (new book from a PDF, restock once,
duplicate uploads, PDF + overlapping screenshots, formats/editions, missing price, invalid ISBN,
bad files, missing covers, lookup outages, failed push, historical check-up, failed live deploy,
approval binding, undo, corrected orders, description backfill). Network and AI are mocked; the
real catalog is copied into a temp folder and never modified.
