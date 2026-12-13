# Shopper — Feature Roadmap

One app for a **general store, pharmacy, clothing shop and shoe shop**. The data model is shared by every shop, and the shop's **type only changes which fields appear on screen**. Each feature is the smallest version that does the job.

**How to use this file**
- Work top to bottom: each step builds on the ones above it.
- Tick `[x]` on a task when it is done. Tick the feature heading when all of its tasks are done.
- **DB** = needs a migration. **Effort:** S = a day or two, M = about a week, L = more than a week.

---

## Progress

**Foundation (do first, before new features add more screens and load)**
- [x] F1. Bangla / English
- [x] F2. No double submits (idempotency)
- [x] F3. Tenant isolation guard
- [x] F4. Error handling, end to end
- [ ] F5. Redis cache for hot reads
- [ ] F6. Database load protection

**Features**
- [ ] 1. Shop type & feature settings
- [ ] 2. Selling price on product
- [ ] 3. Sizes / colours (variants)
- [ ] 4. Expiry date (pharmacy)
- [ ] 5. Invoice & receipt
- [ ] 6. Discount on bill
- [ ] 7. Payment method & today's cash
- [ ] 8. Customers & dues (baki)
- [ ] 9. Exchange
- [ ] 10. Barcode
- [ ] 11. Reorder level
- [ ] 12. Suppliers & supplier dues
- [ ] 13. Reports: date range, profit by product, export
- [ ] 14. Import products & opening stock
- [ ] 15. Pharmacy extras: generic name, rack
- [ ] 16. Box ↔ piece units
- [ ] 17. Stock count
- [ ] 18. Small extras: hold sale, receipt settings, label printing

**Before launch**
- [ ] L1. Frontend speed
- [ ] L2. Health checks & monitoring
- [ ] L3. Production setup

---

## Foundation

What already exists, so it isn't redone:
- Redis holds refresh tokens, OTPs and rate limits.
- Pool size and a 15 s statement timeout are set.
- Stock writes lock rows, so overselling is impossible.
- Every response carries an `X-Request-ID`.
- There is a global error envelope, and DB errors map to 409/422.
- The frontend retries only transient errors and caches queries for 30 s.

### F1. Bangla / English — M · DB
**Why:** do it now. Every new screen adds text, so it gets more expensive the longer it waits.

- [x] Frontend: `react-i18next`, one JSON file per area in `web/src/locales/{en,bn}/`, English as the fallback; `npm run i18n:check` fails if en and bn keys or `{{placeholders}}` differ
- [x] Language switch in Settings → Appearance, the account menu, the command palette (Ctrl K) and the sign-in screens
- [x] Choice saved on the user (`users.language`, `PATCH /api/users/me/language`) and applied at sign-in, so it follows them to any device; before login, the browser language is used
- [x] Server messages (toasts, field errors) in the chosen language: the client sends `Accept-Language`, the backend translates its English messages through `app/locales/bn.json` (templates with `{placeholders}`, plus pydantic validation types), and falls back to English for anything missing
- [x] Dates use the chosen language (Bangla month names, Latin digits); money stays `৳1,234.50`
- [x] Bangla font (Noto Sans Bengali) after Inter
- [x] All existing pages moved to translation keys; new screens use keys from day one
- [x] Not translated: product names, customer names and other user data

### F2. No double submits (idempotency) — S
**Why:** a double click, a slow network or a retry must never create two sales, two stock-ins or two payments.

- [x] The client sends an `Idempotency-Key` header on checkout, sale returns, stock-in, stock-out, batch adjust, supplier returns and saving expenses; the key stays the same until the server answers, so a retry after a lost response is recognised
- [x] Backend middleware (`app/core/idempotency.py`): Redis `SET NX`, keyed per user; a finished 2xx result is stored for 24 h and replayed; a repeat while still running gets 409; the same key with a different body gets 422; failed requests release the key; if Redis is down the request runs unguarded (logged)
- [x] Submit buttons stay disabled while the request is in flight

**Redis layout:** DB 0 holds state that must not be evicted (refresh tokens, OTPs, rate limits, idempotency keys). DB 1 is reserved for the F5 cache, with its own eviction policy.

### F3. Tenant isolation guard — S
**Why:** in a SaaS, one shop must never see or touch another shop's data.

- [x] Rule: the shop always comes from the URL plus the caller's **active membership** (`require_shop_member` / `require_shop_owner`), never from the body; every record lookup filters by `shop_id` (audited: every repository `*_by_uid` takes `shop_id`)
- [x] A foreign shop or record answers **404**, never 403, so a UID's existence is not confirmed
- [x] Redis keys: no shop data in Redis yet (keys are per user, phone or route). Rule for F5: every shop-data key starts with `shop:{shop_id}:`
- [x] Integration suite `tests/integration/test_tenant_isolation.py`, on a throwaway `<db>_test` database (dropped, recreated and migrated each run; skipped when Postgres is down):
  - shop A's owner calls **every** shop route (read from the app's OpenAPI) on shop B → 404, nothing of B in the response
  - shop A's owner sends B's UIDs in the path, query and body of A's own routes → 404 (or an empty list)
  - shop B's records are unchanged afterwards
  - a new endpoint is covered automatically; if it needs a body, add one in `_request_kwargs`
- [x] Frontend: every query key includes `shopUid`, and switching shop clears the cache
- [ ] Run the suite in CI (with L3)
- [ ] Later (future work): Postgres row-level security as a second wall

### F4. Error handling, end to end — S
- [x] **503 "The server is busy" + `Retry-After: 2`** for lock and statement timeouts (`55P03`, `57014`), pool exhaustion, lost connections (`08*`), too many connections (`53*`) and a restarting database (`57P*`), instead of 500
- [x] Redis down → the app keeps working: rate limiting and idempotency fail open with a log line; Redis-hard paths (sign-in tokens, OTP) answer 503, not 500. (Cache fallback comes with F5.)
- [x] Frontend: a page-level error boundary inside the dashboard and admin layouts (sidebar and header stay usable) with a "Try again" button; `RouteError` stays the last resort
- [x] Every failed save toasts the translated message; field errors stay next to their fields (`toFieldErrors`)
- [x] A non-JSON error (proxy page) or no response shows a translated "server problem" / "can't reach the server" message, never raw text
- [x] Offline banner while the network is down, and a short "Back online" when it returns
- [x] Every 5xx is logged with its request ID and returns it in `X-Request-ID` (unhandled errors included); the error toast shows the first 8 characters as "Error ID"

### F5. Redis cache for hot reads — M
**Rule:** cache only what is read often and can be a few seconds stale. Stock and money writes **always** go to the DB with locks; never decide a sale from the cache.

- [ ] **Auth context** (the biggest win): cache the user's active flag and their membership role per shop (`auth:user:{id}`, `auth:member:{shop_id}:{user_id}`, TTL 5 min). This removes about 2 DB queries from **every** request. Delete the key when a role changes, a member is removed, or a user or shop is deactivated.
- [ ] **Dashboard and reports:** cache per shop and period (TTL 60 s). The key includes a per-shop version (`shop:{id}:ver`, bumped with `INCR` on every sale, stock or expense write), so old entries simply stop being used, with no scanning or deleting.
- [ ] **Small lists:** categories and expense categories per shop (TTL 10 min, version-bumped on change)
- [ ] Short TTLs everywhere, so even a missed invalidation heals itself quickly
- [ ] Keep Redis memory bounded: `maxmemory` with the `allkeys-lru` policy on a dedicated cache DB, separate from tokens/OTP (`volatile-lru` there, or a second Redis DB number)

### F6. Database load protection — M
- [ ] Turn on `pg_stat_statements` and `log_min_duration_statement = 300ms`; review the top 10 queries with `EXPLAIN ANALYZE`
- [ ] Composite indexes that start with `shop_id` for each list's filter and sort, for example sales `(shop_id, sold_at DESC)`, movements `(shop_id, created_at DESC)`, batches `(shop_id, product_id, purchased_at)`, expenses `(shop_id, expense_date)`
- [ ] Name and SKU search: a `pg_trgm` GIN index so `ILIKE '%text%'` stays fast as catalogues grow
- [ ] Keep transactions short: no file uploads, HTTP calls or SMS inside a DB transaction
- [ ] Lower the read statement timeout (for example 5 s) and keep 15 s for writes and reports
- [ ] Hard limits stay: `limit` ≤ 100 on every list, 2-character minimum for search, debounced search on the client
- [ ] Heavy jobs (CSV export, import, monthly reports) run in a background worker (`arq`, which uses Redis), not inside a web request
- [ ] Production: PgBouncer in transaction mode in front of Postgres; keep `workers × (pool + overflow)` below Postgres `max_connections`

---

## 1. Shop type & feature settings — S · DB
**Why:** each shop sees only the fields it needs. This must exist before steps 3 and 4.

- [ ] Add `business_type` to the shop (`general` / `pharmacy` / `clothing` / `shoes`)
- [ ] Add two switches to the shop: `use_variants` (sizes) and `track_expiry`
- [ ] Type presets on creation:

  | Type | Sizes | Expiry | Default unit |
  |---|---|---|---|
  | General | off | off | pcs |
  | Pharmacy | off | on | pcs |
  | Clothing | on | off | pcs |
  | Shoes | on | off | pair |

- [ ] Type picker on the shop registration form
- [ ] Settings page lets the owner change the type and each switch later
- [ ] Frontend hides fields whose switch is off

## 2. Selling price on product — S · DB
**Why:** the seller shouldn't have to type the price for every item.

- [ ] Add a `selling_price` column (optional, must be ≥ min price) to products
- [ ] Field on the product form and in the products list
- [ ] Checkout fills it in automatically, stays editable, never goes below the min price

## 3. Sizes / colours (variants) — L · DB
**Why:** clothing and shoe stock must be tracked per size. Do this **before real shops enter data**, so no migration of live data is needed later.

**Minimal design:** a product has one or more variants. Products without sizes get one hidden default variant. Stock, batches, sales and returns point at the **variant**.

- [ ] Add a `product_variants` table (product, size, colour, optional barcode, optional price override)
- [ ] Migration: create a default variant for every existing product, and repoint batches, sales and movements
- [ ] Product form: "Sizes" (for example `39,40,41,42`) and "Colours" inputs, which create the variants in one go
- [ ] Stock in: quantity grid per size
- [ ] Checkout: pick the product, then the size
- [ ] Products page: per-size stock (`40: 3 · 41: 0 · 42: 5`)
- [ ] Reports and low stock work per variant and add up to the product total

## 4. Expiry date (pharmacy) — S · DB
**Why:** expired medicine is a direct loss and a legal risk.

- [ ] Add optional `expiry_date` and `lot_number` columns to the batch (shown when `track_expiry` is on)
- [ ] Sales use the nearest-expiry batch first (FEFO); expired batches are never sold
- [ ] Dashboard card: expiring in 30 days / already expired
- [ ] Batch list and batch details show the expiry

## 5. Invoice & receipt — M · DB
**Why:** customers ask for a memo, and steps 6, 7, 8 and 9 all hang off the invoice.

- [ ] Add an `invoices` table (number per shop, total, discount, paid, due, method, customer, seller); each checkout creates one invoice and its sale lines
- [ ] Sales page lists invoices, with line details inside each
- [ ] Printable receipt: thermal 80 mm and A4 (browser print)
- [ ] Returns work from the invoice

## 6. Discount on bill — S
- [ ] Discount on the invoice, as an amount or a %
- [ ] Profit and net sales subtract the discount
- [ ] The min-price rule is checked after the discount

## 7. Payment method & today's cash — S
**Why:** the owner needs to know how much cash should be in the drawer. The method is only a label, with no gateway.

- [ ] Method on the invoice: Cash / bKash / Nagad / Card
- [ ] "Today" summary: sales per method, due collected, expenses, refunds and **expected cash**

## 8. Customers & dues (baki) — M · DB
- [ ] Add a `customers` table (name, phone; unique phone per shop)
- [ ] Checkout: pick or create a customer, enter the amount paid, and the rest becomes the due
- [ ] Record a due payment (with its method)
- [ ] Customers page: list with the due of each, and a detail page with invoices and payments
- [ ] Dashboard card: total receivable

## 9. Exchange — M
**Why:** "Give me the next size." Very common in shoe and clothing shops.

- [ ] From an invoice, return an item and add the new item in one step
- [ ] Shows the difference to pay or refund, and creates one return plus one new invoice

## 10. Barcode — S · DB
- [ ] Barcode on the product, or on the variant when sizes are on (unique per shop)
- [ ] Checkout: a scanner (keyboard input) adds the item to the cart at once
- [ ] Product search matches the barcode

## 11. Reorder level — S · DB
- [ ] Optional `reorder_level` on the product (replaces the fixed 5 units)
- [ ] Low-stock list uses it and shows the last supplier and last cost

## 12. Suppliers & supplier dues — M · DB
- [ ] Add a `suppliers` table (name, phone); stock-in picks a supplier instead of typing free text
- [ ] Stock-in: amount paid now, and the rest becomes a due to the supplier
- [ ] Record supplier payments
- [ ] Suppliers page with each supplier's due, and a dashboard card for total payable

## 13. Reports — M
- [ ] Custom date range on the Dashboard, Sales and Expenses pages
- [ ] Profit by product (units, sales, cost, profit, margin %)
- [ ] CSV download for sales, expenses and stock

## 14. Import products & opening stock — M
**Why:** a shop that is already running has hundreds of items.

- [ ] Downloadable CSV template (name, unit, category, selling/min price, size, quantity, unit cost, expiry)
- [ ] Upload, then a preview with errors, then import (each row creates a product, plus a batch if a quantity is given)

## 15. Pharmacy extras — S · DB
- [ ] Optional `generic_name` on the product, included in search
- [ ] Optional `rack` (shelf location), shown in search results

## 16. Box ↔ piece units — M · DB
- [ ] Optional `pack_size` on the product (for example 1 box = 10 strips)
- [ ] Stock-in can be entered in boxes and is stored in the selling unit; cost per unit is calculated

## 17. Stock count — M
- [ ] Count sheet: products (or sizes) with their system quantity, and a field for the counted quantity
- [ ] Posts the differences as adjustments and shows the loss value

## 18. Small extras — S each
- [ ] Hold / resume a cart (stored on the device only)
- [ ] Receipt settings: header, footer, address, phone
- [ ] Price-tag / barcode label printing

---

## Before launch

### L1. Frontend speed — S
- [ ] Lazy-load each page (`React.lazy` per route); today the bundle is a single chunk over 500 kB
- [ ] Prefetch a page's data when hovering its sidebar link
- [ ] Keep the 30 s `staleTime`; refresh lists from mutations, not on every window focus
- [ ] Optimistic updates only where safe (toggles); never for stock or money

### L2. Health checks & monitoring — S
- [ ] `/health/live` (process up) and `/health/ready` (DB and Redis reachable) for the load balancer
- [ ] Structured JSON logs with the request ID, shop ID and user ID on every line
- [ ] Error tracking (Sentry or similar) for both backend and frontend

### L3. Production setup — S
- [ ] Gunicorn/Uvicorn workers ≈ CPU cores, behind Nginx with `TRUSTED_PROXIES` set
- [ ] Daily automated Postgres backups, with a test restore once a month
- [ ] Redis with persistence (AOF) for tokens; the cache DB can be volatile
- [ ] Load-test checkout and the dashboard (for example `k6`, 50 shops at once) before onboarding real shops

---

## Future work (not now)

- [ ] SMS: OTP delivery, invite links, daily summary, due reminders
- [ ] WhatsApp / email notifications
- [ ] Payment gateway / online payments
- [ ] Online store / customer ordering
- [ ] Loyalty points, coupons, gift cards
- [ ] VAT returns, full accounting
- [ ] Multiple branches / stock transfer
- [ ] Prescription records (pharmacy)
- [ ] Offline mode / mobile app
- [ ] S3 file storage, frontend automated tests
