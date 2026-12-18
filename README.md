# FreshTrack — Market Product Expiration & Shelf-Life Tracking System

Web Programming 2026 · Final Project
Muhammet Enes Demir (230408046) · Muhammet Eren Ekinci (230408059)

FreshTrack helps grocery store teams log incoming product batches, see which batches expire soon, apply clearance discounts and keep a waste log by category.

- **GitHub repository:** https://github.com/erenekinci017-creator/freshtrack
- **Live demo (GitHub Pages):** https://erenekinci017-creator.github.io/freshtrack/

The app is already connected to our Supabase project, so it runs as-is: open the live demo (or `index.html`) and register an account. New accounts start as **Staff**; a Manager can promote them on the *Team* page.

## Extra features (beyond the proposal)

- **Camera barcode scan** — on *Add Batch*, the **Scan** button reads EAN/UPC barcodes with the phone or laptop camera (library: html5-qrcode). Works on the live demo (HTTPS); typing the barcode still works everywhere.
- **"Sell first" badge (FEFO)** — when the same product has several batches on the shelf, the one with the nearest expiry date gets a green **Sell first** badge on the Dashboard and Inventory, so staff put it in front.

- **New-member approval** — anyone can register, but a new account cannot see or change any stock until a manager presses **Approve** on the *Team* page (a yellow number next to *Team* shows waiting sign-ups). Enforced by Row Level Security in the database (`sql/approval.sql`), not only by the web page.

## Team contributions

| Member | Area (as in the proposal) | Commits |
|---|---|---|
| Muhammet Enes Demir (@EnesDmr44) | Frontend UI, page layouts & theme, batch form with Open Food Facts lookup, dashboard alerts, search & filters, automated tests | Layouts/theme · Batch form + barcode + filters · Tests · README links · Camera scan |
| Muhammet Eren Ekinci (@erenekinci017-creator) | Supabase schema & RLS, auth flow, batch CRUD, UTC urgency engine, waste summary & charts, team roles, realtime, demo data | Schema/RLS · Auth + CRUD + urgency · Waste/team/realtime · Reset script + README · Sell-first (FEFO) |

---

## Project status

| Part | Scope (matches the 4-week plan in the proposal) | Status |
|---|---|---|
| **1. Plan, wireframes & DB setup** | All 5 screens with Bootstrap 5, modular JavaScript with demo data, database schema with security rules | ✅ Done |
| **2. Auth, CRUD & barcode API** | Supabase Auth, PostgreSQL connection, Open Food Facts barcode lookup | ✅ Done |
| **3. Alerts, filters & analytics** | Team page, charts, quick quantity update, sortable inventory, CSV export, live refresh | ✅ Done |
| **4. Testing & presentation** | Automated tests page, demo-data reset, final README, presentation guide | ✅ Done |

---

## Setup on your own Supabase project (optional)

1. **Supabase project** — create a project at supabase.com.
2. **Database** — Supabase → *SQL Editor* → paste `sql/schema.sql` → *Run*.
   (Databases created with an older `schema.sql`: also run `sql/grants.sql`, `sql/part3.sql` and `sql/approval.sql`.)
3. **Email confirmation (for testing)** — *Authentication → Sign In / Providers → Email* → switch off *Confirm email*.
4. **Connection** — put the Project URL and the **publishable / anon** key in `js/supabase-config.js`.
   Never put the secret / service_role key in the frontend.
5. **First manager** — open the app, register, then in the SQL Editor run:
   ```sql
   update public.profiles set role = 'manager', approved = true
   where id = (select id from auth.users where email = 'your-email@example.com');
   ```
6. **Demo data** — run `sql/reset-demo.sql` in the SQL Editor (after step 5). It deletes all products and batches and loads a clean demo set; run it again any time (e.g. on presentation day).

## How to run

Open `index.html` in a browser, or in VS Code right-click `index.html` → *Open with Live Server* (recommended).
An internet connection is needed (Bootstrap, Supabase and Open Food Facts are online services).

**Barcodes to try on *Add Batch*:** `5449000000996` (Coca-Cola) and `3017620422003` (Nutella) are found on Open Food Facts. A barcode that Open Food Facts does not know unlocks manual entry.

---

## Screens

| File | Screen (proposal Part 4) | What it does |
|---|---|---|
| `index.html` | Screen A — Sign in & Register | Supabase Auth email/password sign in, registration (new accounts are always **Staff**), form validation |
| `dashboard.html` | Screen B — Expiration dashboard | 4 KPI counters (click → filtered inventory), priority table sorted by expiry with Discount / Dispose buttons, aisles to check today; refreshes live when a colleague changes a batch |
| `inventory.html` | Inventory list | Search by name or barcode; filter by category, urgency and status (incl. sold out); click column headers to sort; click a quantity to update it in place (0 = sold out); CSV export; live refresh |
| `batch.html` | Screen C — Add / Edit batch | Barcode lookup (own products → Open Food Facts) with manual fallback, category, aisle code, quantity, expiry date, live urgency preview; `batch.html?id=…` edits a batch |
| `waste.html` | Screen D — Waste reports (managers only) | KPI counters, Chart.js charts (active vs. disposed by category, disposed units per week), disposal reasons, disposal log with CSV export, print |
| `tests.html` | Automated tests | 57 checks of the business rules (urgency tiers, date math, validation, category mapping, HTML escaping); no sign-in needed |
| `team.html` | Team (managers only) | Every member with email, role, join date, batches added and disposals; managers promote/demote members (FR-01 staff overview) |

---

## Roles & permissions

| Action | Staff | Manager |
|---|:---:|:---:|
| View dashboard & inventory | ✅ | ✅ |
| Add batch, edit quantity / aisle / expiry | ✅ | ✅ |
| Dispose a batch (move to waste log) | ✅ | ✅ |
| Apply clearance discount | — | ✅ |
| Delete a batch permanently | — | ✅ |
| Update quantity / mark sold out | ✅ | ✅ |
| View waste reports | — | ✅ |
| View team & change roles | — | ✅ |

These rules are enforced in the user interface **and** in the database (`sql/schema.sql`: Row Level Security policies and triggers), so they cannot be bypassed from the browser.

---

## Urgency rule (FR-06)

```
daysLeft < 0      → Expired
0 ≤ daysLeft ≤ 3  → Critical
4 ≤ daysLeft ≤ 7  → Warning
daysLeft > 7      → Safe
```

`daysLeft` is calculated from calendar dates (expiry `DATE` vs. today, both at UTC midnight), so time zones cannot shift the countdown by a day. See `js/utils.js`.

---

## Folder structure

```
freshtrack/
├── index.html            Sign in / Register
├── dashboard.html        Expiration dashboard
├── inventory.html        Inventory list with search & filters
├── batch.html            Add / Edit batch
├── waste.html            Waste reports with charts (manager)
├── team.html             Team overview & roles (manager)
├── tests.html            Automated tests (open in the browser)
├── SUNUM_REHBERI.md      Presentation guide (Turkish)
├── css/
│   └── style.css         "Cinematic" theme: blurred backdrop, serif headings, frosted-glass nav & cards, mobile card layout
├── js/
│   ├── config.js         Categories, urgency thresholds, labels
│   ├── utils.js          Date math, urgency rule, formatting, HTML escaping
│   ├── supabase-config.js  Supabase URL + publishable key
│   ├── store.js          Data service — the ONLY file that talks to Supabase and Open Food Facts
│   ├── layout.js         Navbar, page guard, toasts, modals, badges, action buttons
│   ├── tests.js          Test cases + a tiny test runner
│   └── pages/            One script per page
│       ├── login.js
│       ├── dashboard.js
│       ├── inventory.js
│       ├── batch.js
│       ├── waste.js
│       └── team.js
└── sql/
    ├── schema.sql        Supabase tables, RLS policies, triggers, functions, permissions
    ├── grants.sql        Table permissions only (for databases created with the Part 1 schema)
    ├── part3.sql         Part 3 update: profiles.email + Realtime (for existing databases)
    ├── seed.sql          Demo data (adds rows; use reset-demo.sql to start clean)
    └── reset-demo.sql    Deletes products & batches and loads the clean demo set
```

**Why `store.js` matters:** every page calls `FT.store.*` functions (`listBatches`, `createBatch`, `applyDiscount`, …). In Part 1 these used demo data in the browser; in Part 2 only the inside of `store.js` changed to Supabase + Open Food Facts, and the pages stayed almost the same.

**Barcode lookup order (FR-03):** 1) our own `products` table → 2) Open Food Facts `GET /api/v2/product/{barcode}.json` (name, brand, image, category mapped to our 5 categories) → 3) not found → manual entry.

---

## Database (sql/schema.sql)

Tables from the proposal, plus a `profiles` table for roles:

- **profiles** — `id` (= auth user), `full_name`, `email`, `role` (`manager` | `staff`)
- **products** — `id`, `barcode` (unique, 8–14 digits), `name`, `brand`, `category`, `image_url`, `created_at`
- **stock_batches** — `id`, `product_id` (FK), `added_by` (FK), `aisle_code`, `quantity`, `expiry_date` (DATE), `status` (`active` | `discounted` | `disposed`), `discount_percent`, `disposed_at`, `disposal_reason`, `disposed_by`, `created_at`, `updated_at`

Security highlights:
- Roles are stored in `profiles`, not in user-editable sign-up data; a trigger always creates new users as **staff**.
- Users can only change their own `full_name`; roles change only through `set_user_role()` (managers only).
- Discounts and permanent deletes are manager-only (trigger + RLS).
- `category_waste_summary()` returns data only to managers.

Sold out: a batch with `quantity = 0` stays in the inventory as *Sold out* but no longer counts on the dashboard.

Realtime: `stock_batches` is published to Supabase Realtime; the dashboard and inventory reload automatically (RLS still applies to every listener).

Table permissions: only signed-in users can reach the tables through the API; visitors who are not signed in get nothing.

---

## Testing

**Automated (browser):** open `tests.html` (also linked on the sign-in page). 57 tests cover:
urgency tiers at every boundary (−1, 0, 3, 4, 7, 8 days), calendar-day date math, sold-out logic,
barcode / aisle / email validation, HTML escaping (XSS protection) and the Open Food Facts → category mapping.

**Database rules (PostgreSQL):** the RLS policies and triggers in `sql/schema.sql` were tested by acting as a
staff user and as a manager:

| Attempt | Staff | Manager |
|---|---|---|
| Add a batch / update quantity | allowed | allowed |
| Apply a discount | **rejected** by trigger | allowed |
| Delete a batch | **0 rows** (RLS) | allowed |
| Change own role to manager | **rejected** (column privilege) | — |
| Run `set_user_role()` | **rejected** | allowed (not on self) |
| Change a disposed batch | **rejected** by trigger | allowed |
| Read data without signing in (anon) | **permission denied** | — |

**End-to-end (manual, before the demo):** sign in as manager and as staff (second account in an incognito
window) and walk through: add batch by barcode → discount → dispose → waste report → team role change →
live refresh between the two windows. The step-by-step script is in `SUNUM_REHBERI.md`.

---

## Technologies

HTML5 · CSS3 · Bootstrap 5.3 (dark mode) · Bootstrap Icons · Google Fonts (Instrument Serif, Inter) · JavaScript (no framework) · Chart.js 4 · html5-qrcode (camera scan) · Supabase (Auth + PostgreSQL + RLS + Realtime) · Open Food Facts REST API
