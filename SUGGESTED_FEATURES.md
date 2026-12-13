# Shopper — Suggested Features (owner's view)

These are the gaps a regular small-shop owner (grocery, pharmacy, general store) would notice in day-to-day work, after what is already in `FEATURES.md`. Everything here is plain, everyday shop work.

**Priority:** 🔴 Must have · 🟡 Should have · 🟢 Nice to have
**Effort:** S = a day or two · M = about a week · L = more than a week
**DB** = needs a schema change

Mark each item ✅ (do it) or ❌ (skip).

---

## 🔴 Must have — an owner will ask for these in the first week

### 1. Customer dues (credit sales / "baki khata")
- **Problem:** Regular customers buy now and pay later. Today a sale is always treated as fully paid, so the owner keeps a separate paper notebook for dues.
- **Scope:**
  - Customer list (name, phone). Pick a customer at checkout.
  - Record the amount paid now; whatever is unpaid becomes that customer's due.
  - Record later payments against the due.
  - Per-customer page: total due, and the history of purchases and payments.
  - Dashboard card: total due receivable.
- **Effort:** M · **DB:** yes (customers, customer payments, a paid amount on each sale)

### 2. Payment method on each sale + end-of-day cash summary
- **Problem:** The owner needs to know how much cash should be in the drawer, and how much came through bKash / Nagad / card.
- **Scope:**
  - At checkout, choose Cash / bKash / Nagad / Card / Due.
  - A "Today" summary: cash in from sales and due collections, cash out for expenses, supplier payments and refunds, and the expected cash in the drawer.
  - Optional "close day": enter the counted cash, and the difference is shown and recorded.
- **Effort:** M · **DB:** yes (a payment method on the sale; a day-closing record)

### 3. Receipt / invoice (one checkout = one bill)
- **Problem:** Customers ask for a memo. Today a checkout is not stored as one bill, so it can't be printed or found again.
- **Scope:**
  - Group each checkout under an invoice number.
  - A printable receipt for a thermal printer (58/80 mm) and for A4, with the shop name, logo, items, total, paid amount and due.
  - Reprint from the Sales page.
- **Effort:** M · **DB:** yes (an invoice table). This is already listed as pending.

### 4. Default selling price on a product
- **Problem:** At checkout the seller types the price for every item. Most products have a fixed selling price (MRP).
- **Scope:**
  - Add a "Selling price" field to the product.
  - Checkout fills it in automatically; the seller can still change it, but never below the minimum price.
- **Effort:** S · **DB:** yes (one column)

### 5. Discount at checkout
- **Problem:** Shops round off a bill or give regulars a small discount. Today the only way is to edit each unit price.
- **Scope:**
  - One discount on the whole bill, as an amount or a percentage.
  - Profit reports account for it.
  - The minimum-price rule still applies after the discount, or the owner can allow it to be overridden.
- **Effort:** S–M · **DB:** yes (a discount on the invoice)

### 6. Supplier directory + supplier dues (payables)
- **Problem:** Shops often buy on credit from distributors and pay later. Supplier names are free text today, and there is no record of what the shop owes.
- **Scope:**
  - Supplier list (name, phone, company). Pick a supplier at stock-in.
  - Record the amount paid now; the rest becomes a due to that supplier.
  - Record later payments.
  - Per-supplier page: purchases, payments, returns and current due.
  - Dashboard card: total payable.
- **Effort:** M · **DB:** yes. This is already listed as pending.

---

## 🟡 Should have — needed within the first month or two

### 7. Expiry date on batches + expiry alerts
- **Problem:** Pharmacies and grocery shops lose money on expired stock (medicine, food, cosmetics).
- **Scope:**
  - Optional expiry date at stock-in.
  - Dashboard list of batches "expiring in the next 30 days" and "already expired".
  - At checkout, warn before selling an expired batch.
- **Effort:** S–M · **DB:** yes (one column on the batch)

### 8. Per-product low-stock level + reorder list
- **Problem:** A fixed 5-unit threshold doesn't suit every product: 5 bags of rice is plenty, 5 strips of a fast-selling medicine is not.
- **Scope:**
  - A "Reorder at" field on the product.
  - A low-stock page listing what to reorder, with the last supplier and last cost, that can be printed or shared on WhatsApp.
- **Effort:** S · **DB:** yes. This is already listed as pending.

### 9. Barcode support at checkout
- **Problem:** Searching by typing is slow when the shop is busy.
- **Scope:**
  - A barcode field on the product.
  - At checkout, a USB scanner (which acts like a keyboard) adds the item to the cart at once.
  - No camera scanning needed at first.
- **Effort:** S–M · **DB:** yes (one column, unique per shop)

### 10. Custom date ranges + export
- **Problem:** Owners need monthly figures and reports for the accountant or for tax.
- **Scope:**
  - A date-range picker on the Dashboard, Sales and Expenses pages.
  - CSV/Excel download of sales, expenses and stock.
  - A simple monthly summary: sales, cost, gross profit, expenses and net profit.
- **Effort:** M · **DB:** no. This is already listed as pending.

### 11. Profit by product
- **Problem:** "Which products actually make me money?" Top products are ranked by sales today, not by profit.
- **Scope:** A table for the chosen period: units sold, sales, cost, profit and margin %, sortable.
- **Effort:** S · **DB:** no (the cost per batch is already tracked)

### 12. Stock count (stock take)
- **Problem:** Once a month the owner counts the shelves. Adjusting batch by batch is tedious.
- **Scope:**
  - A count sheet listing products with their system quantity.
  - The owner enters the counted quantity, and the system posts the difference as an adjustment (oldest batches first for a shortfall).
  - Shows the loss value.
- **Effort:** M · **DB:** maybe (or reuse adjustment movements)

### 13. Import products and opening stock from Excel/CSV
- **Problem:** A new shop already has 300+ products. Entering them one by one stops people from adopting the app.
- **Scope:** Upload a template (name, unit, category, selling price, min price, quantity, unit cost); preview it; import.
- **Effort:** M · **DB:** no

---

## 🟢 Nice to have — later, when the basics are solid

### 14. Box / piece units
- **Problem:** Shops buy by the box (1 box = 10 strips) and sell by the piece.
- **Scope:** A pack size on the product, so stock-in can be entered in boxes and is stored in pieces.
- **Effort:** M · **DB:** yes

### 15. Hold a sale
- **Problem:** A customer goes to fetch one more item while the next customer is waiting.
- **Scope:** Park the current cart and serve the next customer; resume the parked cart later. Stored on the device is enough.
- **Effort:** S · **DB:** no

### 16. Owner cash in/out (cash book)
- **Problem:** The owner takes money from the drawer for personal use or puts capital in. This is not a business expense, but it changes the cash.
- **Scope:** Simple "cash in / cash out" entries with a note, counted in the day's cash summary (#2).
- **Effort:** S · **DB:** yes

### 17. Daily summary message to the owner
- **Problem:** The owner isn't always in the shop.
- **Scope:** An end-of-day SMS/WhatsApp with today's sales, profit, expenses and cash expected. Needs the SMS provider that is already pending.
- **Effort:** S once SMS exists · **DB:** no

### 18. Shop settings for receipts
- **Problem:** Each shop wants its own memo.
- **Scope:** Receipt header and footer text, phone and address shown on receipts, and an optional VAT/BIN line.
- **Effort:** S · **DB:** yes (shop settings)

### 19. Mobile-first quick sale screen
- **Problem:** Many sellers use a phone behind the counter.
- **Scope:** A simplified checkout layout for small screens: large buttons, product search, cart and pay.
- **Effort:** M · **DB:** no

### 20. Data backup / full export
- **Problem:** The owner wants peace of mind that their data is theirs.
- **Scope:** A one-click download of all shop data (products, sales, stock, expenses) as Excel files.
- **Effort:** S–M · **DB:** no

---

## Suggested order

1. Selling price (#4) and discount (#5): small changes that make checkout fast.
2. Invoice / receipt (#3), payment method and cash summary (#2).
3. Customer dues (#1), then supplier dues (#6).
4. Expiry (#7), reorder level (#8), barcode (#9).
5. Reports: date range, export, profit by product (#10, #11).
6. Stock count (#12) and import (#13).
7. The rest, as shops ask for them.

Items #1, #2, #3 and #5 all touch the sale or checkout. Designing them together (one invoice carrying discount, paid amount, payment method and due) avoids reworking the same schema three times.
