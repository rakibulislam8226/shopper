# Shopper — Task List

✅ = Done &nbsp;&nbsp; ⏳ = Pending (business-needed or recommended)

_Last updated: 2026-12-13._

## Auth
- ✅ Phone + password login, JWT access/refresh tokens
- ✅ Forgot password via OTP (phone → OTP → reset)
- ⏳ Real SMS provider — OTP codes are currently just logged, not sent (`app/core/otp.py`)

## Shop (Organization) onboarding
- ✅ Shop registration with NID + optional logo/trade license/TIN documents
- ✅ Shop profile view/edit, logo upload, document upload
- ✅ Shop lifecycle: PENDING → ACTIVE/SUSPENDED/REJECTED/REMOVED
- ✅ Dashboard locked for owner/manager/staff until shop is ACTIVE ("contact admin" notice shown instead)
- ✅ Multi-shop switch — a shop switcher in the sidebar and an Organizations page, both shown only to users who belong to two or more shops; shops under review/suspended are listed but can't be selected; switching clears cached data so nothing from the previous shop is shown

## Employees (staff management)
- ✅ Add employee (owner adds manager/staff; manager adds staff only)
- ✅ List, search, filter by role, pagination, per-staff lifetime sales
- ✅ Edit role, remove/deactivate
- ✅ Invite by link — owner/manager creates a one-time link (7-day expiry) for a name, phone and role; the person sets their own password, or confirms their existing account's password, and is signed straight in
- ✅ Pending invites list with new link (old link stops working) and cancel; share via copy or WhatsApp
- ✅ Direct add with a password set by the owner/manager is still available
- ⏳ Invite links are shared by hand — automatic SMS delivery waits on a real SMS provider

## Products
- ✅ Categories: search, select, or create inline
- ✅ Products: full CRUD, image upload, activate/deactivate, search/filter, pagination
- ✅ Owner/manager can manage; staff can view only
- ✅ Stock quantity is live — kept in sync by Inventory

## Inventory
- ✅ Stock in: each delivery becomes its own batch (quantity, unit cost, carry cost, optional min. price, purchase date)
- ✅ Stock out (damage/loss/expiry) consumes the oldest batches first (FIFO)
- ✅ Per-batch adjustment for count corrections (can't go below 0 or above what was received)
- ✅ Movement ledger: every change logged with type, signed quantity, balance after, note, who
- ✅ Owner/manager can change stock; staff can view batches and movements, but not costs
- ✅ Sales and sale returns move stock automatically
- ✅ Optional sale price per batch (can't be below its minimum price)
- ✅ Every batch gets a QR code (its permanent batch ID, never changes) — shown right after stock-in and on the batch page; print sticker labels (any number of copies) or download as PNG

## Sales
- ✅ Checkout with a cart: several products in one all-or-nothing sale, optional customer name
- ✅ Scan a batch QR code at checkout (USB/Bluetooth scanner or the device camera) to add the product at the batch's sale price; scanning again adds one more. No sale price, or the batch is sold out → the product is pre-filled in the normal form instead. Manual product selection still works as before
- ✅ Stock taken from the oldest batches first (FIFO); a line spanning batches is stored per batch so cost stays exact
- ✅ Minimum price enforced (batch floor, else product floor); can't oversell, even with simultaneous sales
- ✅ Sales list: period (today / 7 / 30 days / all) and product filters, totals (count, gross, refunds, net)
- ✅ Returns: partial or full, refund defaults to the price paid, stock goes back onto the original batch
- ✅ Anyone in the shop can sell; staff see only their own sales; only owner/manager can process returns
- ⏳ Printable receipt / invoice grouping — a checkout isn't stored as one receipt yet (needs a schema change)

## Dashboard overview (reports)
- ✅ Period picker: today / last 7 days / last 30 days, in the user's own time zone
- ✅ Net sales (gross − refunds), sales count, units sold — same numbers as the Sales page
- ✅ Gross profit and cost of goods (from each batch's real cost), stock value at cost — owner/manager only
- ✅ Daily net sales chart, top 5 products, low stock list (active products at or below 5 units), active staff
- ✅ Staff see their own sales figures and no cost/profit numbers
- ⏳ Per-product low-stock level — threshold is a fixed 5 units for now (a per-product setting needs a schema change)
- ⏳ Downloadable reports (CSV/PDF), custom date ranges

## Purchases
- ✅ Stock in records the supplier name (optional) on each batch
- ✅ Return stock to the supplier from a specific batch; refund defaults to what those units cost (freight share included) and can't exceed it
- ✅ Supplier returns list with total refunded; returned stock leaves inventory and shows in the movement log
- ✅ Owner/manager only
- ⏳ Supplier directory (contacts, dues/payables) — supplier is free text for now
- ⏳ Purchase orders / bills grouping several products — each stock-in is still one batch

## Expenses
- ✅ Categories (search or create inline), add / edit / delete expenses (delete is soft — removed from totals, record kept)
- ✅ Optional link to a staff member for salary or advance payments
- ✅ Filters: this month / last 30 days / last month / all time, by category; total and per-category share
- ✅ Dashboard shows expenses and net profit (gross profit − expenses) for the chosen period
- ✅ Owner/manager only; staff see an "owner or manager only" notice

## Audit log
- ✅ Every change is recorded with who, what and when, saved in the same transaction (a failed action leaves no entry)
- ✅ Covers products, inventory, sales and returns, supplier returns, expenses, staff changes, shop profile and documents, and admin status decisions on the shop
- ✅ Before → after values for edits; only changed fields are shown
- ✅ Filters: period (today / 7 / 30 days / all), area, person; paginated
- ✅ Owner only; managers and salesmen see an "owner only" notice
- ⏳ Platform-wide admin view: admin actions on user accounts are recorded but have no screen yet

## Platform Admin (superuser)
- ✅ Separate admin interface (`/admin`) with its own unlisted login URL
- ✅ Review & manage every organization: approve / reject / suspend / reactivate / remove
- ✅ Manage every user account: list, search, activate/deactivate, see which organizations they belong to
- ✅ Platform overview: shop counts by status, user counts
- ⏳ Web UI to promote a user to superuser — currently CLI-only (`app/cli/superadmin.py`)

## Recommended, not yet requested
- ⏳ Real file storage (S3) — only local disk works today; fine for one server, not for scaling or multiple deployments.
- ⏳ Automated tests on the frontend — backend has tests, frontend has none yet.

## My suggested order
1. ~~Inventory~~ ✅ → 2. ~~Sales~~ ✅ → 3. ~~Reports/Overview numbers~~ ✅ → 4. ~~Purchases & Expenses~~ ✅ → 5. ~~Audit log~~ ✅ → 6. Real SMS provider → 7. ~~Invite-by-link for staff~~ ✅ → 8. ~~Multi-shop switch UI~~ ✅ → 9. S3 storage
