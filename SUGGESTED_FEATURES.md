# Shopper — Suggested Features (owner's view)

These are the gaps a regular shop owner would hit in day-to-day work, beyond what `FEATURES.md` already lists as done. The goal is one simple app that works for a **pharmacy**, a **clothing shop** and a **shoe shop**, as well as a general store. The minimal way to get there is a small shared core plus a few optional fields. There are no separate apps or modes per business.

**Priority:** 🔴 Must have · 🟡 Should have · 🟢 Nice to have
**Effort:** S = a day or two · M = about a week · L = more than a week
**DB** = needs a schema change

Mark each item ✅ (do it) or ❌ (skip).

---

## 1. Can these businesses run on Shopper today?

| Need | General store | Pharmacy | Clothing | Shoes |
|---|---|---|---|---|
| Products, stock in, FIFO batches, cost & profit | ✅ | ✅ | ✅ | ✅ |
| Sales, returns, expenses, staff, audit | ✅ | ✅ | ✅ | ✅ |
| Fast checkout (fixed price, discount, receipt) | ❌ missing | ❌ missing | ❌ missing | ❌ missing |
| Customer dues (baki) | ❌ missing | ❌ missing | ❌ missing | ❌ missing |
| Expiry date per batch | — | ❌ **critical** | — | — |
| Size / colour per product | — | — | ❌ **critical** | ❌ **critical** |
| Box ↔ piece units | optional | ❌ needed (box/strip) | — | — |
| Exchange (swap size) | optional | — | ❌ needed | ❌ **very common** |

**Summary:**
- **General store:** usable now, but checkout is slow and there are no dues.
- **Pharmacy:** needs expiry dates, and box ↔ strip units would help.
- **Clothing and shoe shops:** cannot really be run today, because stock must be tracked per size (and per colour). Today a shop would have to create "Shoe X 40", "Shoe X 41", … by hand as separate products.

---

## 2. Core features (every business)

### 🔴 C1. Default selling price on a product
- **Problem:** At checkout the seller types the price for every item.
- **Scope:** A "Selling price" field on the product. Checkout fills it in automatically and the seller can still change it, but never below the minimum price.
- **Effort:** S · **DB:** yes (one column)

### 🔴 C2. One checkout = one invoice (receipt)
- **Problem:** Customers ask for a memo, and today a checkout is not stored as one bill.
- **Scope:**
  - Group each checkout under an invoice number.
  - A printable receipt (thermal 58/80 mm and A4) with shop name, items, total, paid amount and due.
  - Reprint from the Sales page.
- **Effort:** M · **DB:** yes (an invoice table)

### 🔴 C3. Discount on the bill
- **Problem:** Shops round off a bill or give regulars a discount.
- **Scope:** One discount on the invoice, as an amount or a percentage. Profit accounts for it. The minimum-price rule still applies.
- **Effort:** S · **DB:** yes (stored on the invoice)

### 🔴 C4. Payment method + today's cash summary
- **Problem:** The owner must know the cash expected in the drawer, and how much came through bKash / Nagad / card.
- **Scope:**
  - At checkout, choose Cash / bKash / Nagad / Card. This is only a label: no gateway, no online payment.
  - A "Today" view with sales by method, expenses, refunds and the expected cash.
- **Effort:** S–M · **DB:** yes (stored on the invoice)

### 🔴 C5. Customer dues (baki khata)
- **Problem:** Regular customers buy now and pay later.
- **Scope:**
  - A customer list (name, phone), picked at checkout.
  - Enter the amount paid now; the rest becomes that customer's due.
  - Record later payments against the due.
  - Per-customer page: total due and history.
  - Dashboard card: total receivable.
- **Effort:** M · **DB:** yes (customers, payments, a paid amount on the invoice)

### 🟡 C6. Supplier list + supplier dues
- **Problem:** Shops buy on credit from distributors and wholesalers.
- **Scope:**
  - A supplier list (name, phone), picked at stock-in.
  - Enter the amount paid now; the rest becomes a due to that supplier.
  - Record later payments.
  - Per-supplier page and a "total payable" card.
- **Effort:** M · **DB:** yes

### 🟡 C7. Barcode at checkout
- **Problem:** Typing to search is slow when the shop is busy.
- **Scope:** A barcode field on the product (and on each size, see B1). A USB scanner acts like a keyboard and adds the item to the cart at once.
- **Effort:** S · **DB:** yes (one column, unique per shop)

### 🟡 C8. Per-product reorder level
- **Problem:** A fixed 5-unit low-stock threshold doesn't suit every product.
- **Scope:** A "Reorder at" field on the product, and a low-stock list showing the last supplier and last cost.
- **Effort:** S · **DB:** yes

### 🟡 C9. Reports: date range, profit by product, export
- **Problem:** Owners need monthly numbers for themselves and their accountant.
- **Scope:**
  - A custom date range on the Dashboard, Sales and Expenses pages.
  - A profit-by-product table.
  - CSV/Excel download.
- **Effort:** M · **DB:** no

### 🟡 C10. Import products and opening stock (Excel/CSV)
- **Problem:** A shop that is already running has hundreds of items, and typing them all in stops adoption.
- **Scope:** Download a template, fill it, upload it, preview, import. Supports sizes (B1) and expiry (P1).
- **Effort:** M · **DB:** no

### 🟢 C11. Stock count (monthly stock take)
- **Scope:** A count sheet listing each product (or size) with its system quantity. The owner enters the counted quantity, and the difference is posted as an adjustment with the loss value shown.
- **Effort:** M · **DB:** no (reuses adjustments)

### 🟢 C12. Hold a sale
- **Scope:** Park the current cart and serve the next customer, then resume it. Stored on the device only.
- **Effort:** S · **DB:** no

### 🟢 C13. Receipt settings
- **Scope:** Header and footer text, address and phone on the receipt.
- **Effort:** S · **DB:** yes (shop settings)

---

## 3. Business-specific features (all optional fields, no "business type" switch)

A field is simply left empty when a shop doesn't need it. A general store never sees sizes unless it adds them.

### Clothing & shoe shops

#### 🔴 B1. Sizes / colours (product variants) — minimal design
- **Problem:** One shoe model comes in sizes 39–44, and each size has its own stock. A shirt has sizes, and sometimes colours.
- **Minimal approach:**
  - Each size (or size + colour) is a **variant row under the product**, with its own stock, optional barcode and optional price.
  - Batches, stock in, sales, returns and FIFO all work **per variant**, exactly as they work per product today.
  - A product without sizes simply has one hidden default variant, so nothing changes for a pharmacy or grocery.
- **UI:**
  - When creating a product, an optional "Sizes" field (for example `39, 40, 41, 42, 43, 44`) and an optional "Colours" field create the variants in one go.
  - Stock in: pick the product, then enter a quantity per size in a small grid.
  - Checkout: pick the product, then the size; or scan the variant's barcode.
  - Products page: total stock, with a per-size breakdown (for example `40: 3 · 41: 0 · 42: 5`).
- **Not included:** separate attributes per category, size charts, or matrix pricing rules.
- **Effort:** L (touches inventory, sales and reports) · **DB:** yes

#### 🔴 B2. Exchange
- **Problem:** "This size doesn't fit, give me the next size." Very common in shoe and clothing shops.
- **Scope:**
  - From an invoice, choose the item to return and the new item or size to give.
  - The system makes the return and the new sale in one step.
  - It shows the difference to pay or to refund.
- **Effort:** M · **DB:** no if invoices (C2) exist

#### 🟢 B3. Price-tag / barcode label printing
- **Scope:** Print simple labels (name, size, price, barcode) for selected variants on a label or A4 sheet.
- **Effort:** S–M · **DB:** no

### Pharmacy

#### 🔴 P1. Expiry date per batch + alerts
- **Problem:** Expired medicine is a direct loss and a legal risk.
- **Scope:**
  - An optional expiry date and manufacturer batch number at stock-in.
  - Dashboard lists: "Expiring in 30/60/90 days" and "Expired".
  - Checkout blocks expired batches and sells the nearest-expiry batch first. This is FEFO, used instead of FIFO when expiry is set.
- **Effort:** S–M · **DB:** yes (two optional columns on the batch)

#### 🟡 P2. Generic name search
- **Problem:** Customers ask for "paracetamol", not "Napa".
- **Scope:** An optional "Generic name" on the product, included in checkout and product search.
- **Effort:** S · **DB:** yes (one column)

#### 🟡 P3. Box ↔ strip/piece units
- **Problem:** The shop buys by the box (1 box = 10 strips) and sells by the strip.
- **Scope:** An optional "pack size" on the product. Stock-in can be entered in boxes and is stored in the selling unit, so cost per unit is worked out automatically.
- **Effort:** M · **DB:** yes

#### 🟢 P4. Rack / shelf location
- **Scope:** An optional "Rack" text on the product, shown in search results so staff find the item fast.
- **Effort:** S · **DB:** yes

---

## 4. Suggested order

1. **Checkout basics:** C1 selling price, C2 invoice/receipt, C3 discount, C4 payment method. Design these together, because they all live on the invoice.
2. **C5 customer dues.** This matters to every shop.
3. **Pick the target business first:**
   - Pharmacy → P1 expiry, P2 generic name.
   - Clothing/shoes → B1 sizes, then B2 exchange.
4. C7 barcode, C8 reorder level, C9 reports, C6 supplier dues.
5. C10 import, C11 stock count and the rest, as shops ask for them.

**Note on B1 (sizes):** this is the one large change. It is worth doing **before** real shops start entering data, because adding variants later means migrating every existing product, batch and sale.

---

## 5. Future work (not now)

- SMS: OTP delivery, invite links, daily summary, due reminders to customers
- WhatsApp / email notifications
- Payment gateway / online payments (bKash API, SSLCommerz)
- Online store / customer ordering
- Loyalty points, gift cards, coupons
- VAT/tax returns, full accounting (ledger, balance sheet)
- Multiple branches sharing stock / stock transfer between shops
- Prescription records for pharmacies
- Offline mode / mobile app
- S3 file storage, frontend automated tests (already listed in `FEATURES.md`)
