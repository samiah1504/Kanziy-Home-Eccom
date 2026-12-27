# Kanziy Sales Commerce Platform (V1)

A mobile-first, advertising-focused furniture commerce platform for
**Kanziy — Spaces That Work for You.**

V1 is a high-converting sales machine for individual furniture products:
dedicated product sales pages used as Meta/Google ad destinations, a
Pay-on-Delivery order form, a Customer Support confirmation workflow, Meta
Pixel + Conversions API tracking with duplicate-Purchase protection, and a
role-based admin — built on an architecture that can grow into the full
Kanziy e-commerce website without a rebuild.

## Stack

- **Next.js 14 (App Router) + React + TypeScript** — frontend and server
- **Tailwind CSS** — Kanziy brand system (Deep Blue `#011D48`, Gold `#B08D57`)
- **Prisma + Postgres** — data layer, configured for Supabase/Postgres
  (deploy-ready for Vercel). No provider-specific features are used, so the
  schema also runs on SQLite for offline local development (see below).
- Deployable to **Vercel** (or any Node host)

## Quick start

```bash
npm install
cp .env.example .env        # set DATABASE_URL (Postgres) and AUTH_SECRET
npx prisma db push          # create the tables
npm run db:seed             # demo products, pages and staff accounts
npm run dev                 # http://localhost:3000
```

For `DATABASE_URL`, a free Supabase project works for development too —
create one at supabase.com and copy the pooled connection string from
Settings → Database. If you'd rather develop fully offline, change the
datasource provider in `prisma/schema.prisma` from `postgresql` to `sqlite`
and set `DATABASE_URL="file:./dev.db"` (don't commit that change).

Seeded logins (**change these before going live**):

| Account | Role | Password |
|---|---|---|
| `admin@kanziy.com` | Super Admin | `admin12345` |
| `content@kanziy.com` | Technical / Content Admin | `content12345` |
| `support@kanziy.com` | Customer Support | `support12345` |

Staff portal: `/login` → `/admin`.

## What's in V1

**Public site**
- Showroom homepage (`/`) — hero, Why Kanziy, Best Sellers (admin-managed via
  product flags), categories, recent deliveries, CTA
- Dedicated sales pages at permanent SEO-friendly URLs (`/products/[slug]`)
- 4 reusable templates (Clean/Premium, Bold/Conversion, Editorial/Luxury,
  Mobile-first/Direct-response) — identical content support, different
  design; a page can switch templates without changing its URL or content
- Every template: product, price, gallery, video, selling points, specs,
  previous-delivery photos, testimonials, trust badges, How It Works
  (order → confirm → deliver & install → inspect → pay), per-product FAQs,
  order form, click-to-call, click-to-WhatsApp, sticky mobile CTA
- Order confirmation page with reference number (`/orders/received/[ref]`)
- SEO: per-product titles/descriptions, Open Graph, Product JSON-LD,
  canonical URLs, sitemap.xml, robots.txt

**Orders & Customer Support**
- Statuses: New Order → Confirmed / Not Buying / Not Reachable / Cancelled;
  Confirmed → Paid / Failed Delivery / Cancelled. Only valid moves are offered
  (and enforced server-side); Paid is final
- Mark as Paid opens a payment confirmation: the actual amount collected
  (editable, stored separately from the original order value), payment
  method (Cash / Bank Transfer / POS / Other), with the staff member and time
  recorded
- One-click contact (call / WhatsApp with prefilled message)
- Internal notes (never customer-visible), follow-up scheduling with a
  due list on the dashboard, automatic activity timeline on every order
- Copy-for-Operations-App handoff block (logged on the timeline)
- Search (ref, name, phone, product) and filtering (status, page, source)

**Tracking**
- Attribution captured per order: UTM set, `fbclid`, `gclid`, `_fbp`,
  `_fbc`, landing URL, referrer, user agent, IP, derived traffic source
- Up to **4 independent Meta Pixels** (Admin → Settings), each with its own
  Conversions API token and test event code, assigned to the main website
  and/or specific sales pages (also editable per page in the sales-page
  editor). Each page loads and fires only its assigned Pixel(s)
- Meta Pixel (browser) + Conversions API (server) with shared event IDs
  for deduplication: `PageView` + `ViewContent` on page load,
  `InitiateCheckout` when the visitor starts filling the order form, `Lead`
  on order submit
- First-touch attribution: the session's original landing page and ad
  parameters are kept through the journey; `Lead` and `Purchase` go to the
  Pixel(s) of that landing page, snapshotted on the order
- **`Purchase` fires only when Support marks an order Paid**, with the amount
  actually collected (NGN) — never on confirm, view, submit, not-reachable,
  not-buying, failed delivery or cancel
- Duplicate-Purchase protection: one delivery record per order per Pixel
  (`MetaEventDelivery`, unique), claimed atomically; the event ID and value
  are fixed once, and retries only go to Pixels that have not received it.
  Failures are recorded with a visible retry button (no silent duplicates,
  no silent losses)

**Admin**
- Role-based access enforced server-side (middleware + per-action checks):
  Super Admin, Customer Support (order processing only), Technical/Content
  Admin (products, pages, media, publishing)
- Staff are granted access per sales page — not per order
- Products CRUD with visibility flags (Active, Homepage, Featured, Best
  Seller); each product automatically gets a draft sales page
- Sales-page editor: slug, template, draft/published/unpublished, buying
  options (Order Form / Add to Cart), headline, selling points,
  testimonials, delivery photos, FAQs, CTA text
- Analytics: per-page views, orders, lead conversion, confirmation rate,
  status breakdown, confirmed value; staff performance
- Settings: phone, WhatsApp, up to 4 Meta Pixels (ID, CAPI token, test event
  code, page assignment)

## Configuration

| Env var | Purpose |
|---|---|
| `DATABASE_URL` | Postgres/Supabase connection string (pooled URL for serverless) |
| `AUTH_SECRET` | Session-cookie signing key (`openssl rand -hex 32`) |
| `META_PIXEL_ID`, `META_CAPI_ACCESS_TOKEN`, `META_TEST_EVENT_CODE` | Meta tracking (Admin → Settings overrides these) |
| `NEXT_PUBLIC_SITE_URL` | Canonical site URL for SEO/sitemap |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Enables direct image/video uploads from the admin (Supabase Storage `media` bucket — created by the setup/migration SQL). Without them, media can still be added by URL. |

**Media & colour variants**: products support direct image/video uploads
(browser → Supabase Storage via signed URLs, so large videos bypass Vercel's
request limits; images are downscaled client-side before upload), colour
variants with per-colour images that customers select at order time (saved
on the order for Customer Support), and separate delivery/project videos per
sales page. Existing URL-based media keeps working; `migration-media-and-colours.sql`
upgrades a pre-existing database.

**Paid status & multiple Meta Pixels**: `migration-paid-status-and-multi-pixel.sql`
upgrades a pre-existing database (adds payment/attribution columns to
`Order` and the `MetaEventDelivery` table; additive only). Run it in the
Supabase SQL Editor **before** deploying that version of the code. Until
Pixels are saved in the new Settings screen, the original single Pixel keeps
firing everywhere as Pixel 1.

**Add to Cart**: `migration-cart.sql` upgrades a pre-existing database
(adds `orderFormEnabled`/`cartEnabled` to `SalesPage` and `checkoutGroup` to
`Order`; additive only — every existing page stays Order Form only). Run it
**before** deploying that version of the code. Each sales page has two
switches (Order Form, Add to Cart; at least one on). Order-form-only pages
render exactly as before (no cart button; the header cart icon appears only
for visitors who already have items in their cart). The cart is kept in the
visitor's browser (no login); `/cart` lists the items and takes the delivery
details once (optionally remembered on the device); `/track` lets customers
check status with their order number + phone. A cart checkout creates one
order per product, linked by `checkoutGroup`, so statuses, Mark as Paid and
Purchase work per product. Meta: AddToCart goes to the Pixels of the page
it happened on (main-site Pixels from the homepage); the cart page tracks on
the cart products' page Pixels; one Lead per checkout (on its first order,
value = checkout total) goes to the Pixels credited with the visitor's
landing page, and every order in the checkout stores those Pixels for its
own Purchase.

Until a Pixel ID + CAPI token are configured, Purchase events are recorded
as **SKIPPED** on each order (with a retry button) instead of being silently
dropped.

## Production notes (Vercel + Supabase)

1. Create a Supabase project and set up its database **either** way:
   - **No terminal**: open Supabase → SQL Editor, paste the contents of
     [`database-setup.sql`](./database-setup.sql), and click Run (once, on
     the fresh project). This creates all tables plus the starter accounts,
     settings and demo products.
   - **Terminal**: set `DATABASE_URL` to the Supabase connection string and
     run `npx prisma db push && npm run db:seed`.

   Then import the repo on Vercel with `DATABASE_URL` (the pooled
   connection string), `AUTH_SECRET` and `NEXT_PUBLIC_SITE_URL` set as
   environment variables.
2. Set a strong `AUTH_SECRET`; replace all seeded passwords.
3. Configure phone/WhatsApp and Meta tracking in Admin → Settings.
4. Replace `/public/demo/*.svg` placeholder imagery with real Kanziy
   product/delivery photography (Products → Image URLs; host on Supabase
   Storage or any CDN).

## V1 scope boundaries

Fulfilment, inventory, delivery tracking, payments, customer accounts and
cart/checkout are intentionally **not** built — confirmed orders are handed
off to the existing Operations App. The product/sales-page/order/attribution
schema is designed so categories, search, cart, checkout and online payment
can be added later on the same database and URLs.
