import { randomBytes } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { newEventId } from '@/lib/meta';
import { deliverOrderEvent } from '@/lib/metaDeliveries';
import {
  getMetaPixels, pixelIdsOf, pixelsForSalesPage, resolveAttributedPixels, type MetaPixelConfig,
} from '@/lib/metaPixels';
import { deriveTrafficSource, generateOrderRef, parseDeliveryPreference } from '@/lib/utils';

export const runtime = 'nodejs';

const MAX_LINES = 20;
const MAX_QTY = 100;

const toQty = (v: unknown) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  return Number.isInteger(n) && n >= 1 ? n : null;
};

const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

function groupCode() {
  // e.g. CART-7K3P9QX2 — links the orders of one checkout.
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return 'CART-' + Array.from(randomBytes(8), (b) => alphabet[b % alphabet.length]).join('');
}

// Cart checkout. Creates ONE ORDER PER PRODUCT — exactly like orders placed
// on a sales page's order form — all linked by a shared checkoutGroup, so the
// dashboard, statuses, Mark as Paid and per-order Meta Purchase all work as
// they already do. All orders are created together or not at all.
//
// Meta: one Lead for the whole checkout (recorded on the first order, value =
// checkout total), sent to the Pixel(s) credited with the visitor's original
// landing page. Every order in the group stores the same credited Pixels, so
// each order's Purchase (on Mark as Paid) goes to them too.
export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return bad('Invalid request');
  }

  const { items, customerName, phone, whatsapp, address, state, city, customerNote, deliveryPreference, attribution = {} } =
    body ?? {};

  if (
    typeof customerName !== 'string' || !customerName.trim() ||
    typeof phone !== 'string' || !phone.trim() ||
    typeof address !== 'string' || !address.trim() ||
    typeof state !== 'string' || !state.trim()
  ) {
    return bad('Please fill in all required fields.');
  }
  if (!Array.isArray(items) || items.length === 0) return bad('Your cart is empty.');
  if (items.length > MAX_LINES) return bad(`Please order at most ${MAX_LINES} different products at once.`);

  // Merge repeated products, validate quantities per colour.
  type Line = { salesPageId: string; quantity: number; colorSummary?: string };
  const merged = new Map<string, { colors: Map<string, number>; quantity: number }>();
  for (const raw of items) {
    const salesPageId = typeof raw?.salesPageId === 'string' ? raw.salesPageId : '';
    if (!salesPageId) return bad('Your cart has an invalid item. Please refresh the page.');
    const entry = merged.get(salesPageId) ?? { colors: new Map<string, number>(), quantity: 0 };
    if (Array.isArray(raw.colors) && raw.colors.length > 0) {
      for (const c of raw.colors.slice(0, 50)) {
        const name = typeof c?.name === 'string' ? c.name.trim().slice(0, 100) : '';
        const q = toQty(c?.quantity);
        if (!name || q === null) return bad('Please enter a quantity for each colour in your cart.');
        entry.colors.set(name, (entry.colors.get(name) ?? 0) + q);
      }
    } else {
      const q = toQty(raw.quantity);
      if (q === null) return bad('Please enter a quantity for each product in your cart.');
      entry.quantity += q;
    }
    merged.set(salesPageId, entry);
  }

  const lines: Line[] = [];
  for (const [salesPageId, entry] of Array.from(merged.entries())) {
    const colors = Array.from(entry.colors.entries());
    const quantity = colors.reduce((sum, [, q]) => sum + q, 0) + entry.quantity;
    const colorSummary =
      colors.length === 0
        ? undefined
        : colors.length === 1 && entry.quantity === 0
          ? colors[0][0]
          : colors.map(([name, q]) => `${name} (${q})`).join(', ');
    lines.push({ salesPageId, quantity, colorSummary });
  }

  const pages = await db.salesPage.findMany({
    where: { id: { in: lines.map((l) => l.salesPageId) } },
    include: { product: true },
  });
  for (const line of lines) {
    const page = pages.find((p) => p.id === line.salesPageId);
    if (!page || page.status !== 'PUBLISHED' || !page.product.active) {
      return bad(
        `${page?.product.name ?? 'A product in your cart'} is no longer available. Please remove it from your cart.`,
        409
      );
    }
    if (line.quantity > MAX_QTY) {
      return bad(
        `The maximum is ${MAX_QTY} of one product (${page.product.name}). Please call or WhatsApp us for larger orders.`
      );
    }
  }

  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || undefined;
  const userAgent = req.headers.get('user-agent') || undefined;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : undefined);
  const attr = {
    utmSource: str(attribution.utmSource),
    utmMedium: str(attribution.utmMedium),
    utmCampaign: str(attribution.utmCampaign),
    utmContent: str(attribution.utmContent),
    utmTerm: str(attribution.utmTerm),
    fbclid: str(attribution.fbclid),
    gclid: str(attribution.gclid),
    fbp: str(attribution.fbp),
    fbc: str(attribution.fbc),
    landingUrl: str(attribution.landingUrl),
    referrer: str(attribution.referrer),
  };

  // Credited Pixels: the visitor's original landing page; when that has none,
  // the Pixels of the cart products' own sales pages.
  let attributedPixelIds: string[] = [];
  try {
    const configs = await getMetaPixels();
    let pixels: MetaPixelConfig[] = await resolveAttributedPixels(configs, {
      landingUrl: attr.landingUrl,
      orderSalesPageId: lines[0].salesPageId,
    });
    if (pixels.length === 0) {
      pixels = lines.flatMap((l) => pixelsForSalesPage(configs, l.salesPageId));
    }
    attributedPixelIds = pixelIdsOf(pixels);
  } catch (err) {
    console.error('Meta Pixel attribution failed', err); // never block the order
  }

  const leadEventId = newEventId();
  const checkoutGroup = groupCode();
  const customer = {
    customerName: customerName.trim().slice(0, 200),
    phone: phone.trim().slice(0, 50),
    whatsapp: str(whatsapp),
    address: address.trim().slice(0, 500),
    state: state.trim().slice(0, 100),
    city: str(city),
    customerNote: str(customerNote),
    deliveryPreference: parseDeliveryPreference(deliveryPreference),
  };

  // All orders in one transaction; retry with fresh refs on a (rare) clash.
  let orders: Awaited<ReturnType<typeof db.order.create>>[] | null = null;
  for (let attempt = 0; attempt < 5 && !orders; attempt++) {
    const refs = new Set<string>();
    while (refs.size < lines.length) refs.add(generateOrderRef());
    const refList = Array.from(refs);
    try {
      orders = await db.$transaction(
        lines.map((line, i) => {
          const page = pages.find((p) => p.id === line.salesPageId)!;
          return db.order.create({
            data: {
              ref: refList[i],
              productId: page.productId,
              salesPageId: page.id,
              productName: page.product.name,
              unitPrice: page.product.price,
              quantity: line.quantity,
              totalValue: page.product.price * line.quantity,
              ...customer,
              selectedColor: line.colorSummary,
              trafficSource: deriveTrafficSource({ ...attr }),
              ...attr,
              userAgent,
              ip,
              leadEventId: i === 0 ? leadEventId : null,
              metaPixelIds: JSON.stringify(attributedPixelIds),
              checkoutGroup,
              events: {
                create: {
                  type: 'SUBMITTED',
                  message:
                    lines.length > 1
                      ? `Order submitted from cart checkout (item ${i + 1} of ${lines.length}, with ${refList
                          .filter((_, j) => j !== i)
                          .join(', ')})`
                      : 'Order submitted from cart checkout',
                },
              },
            },
          });
        })
      );
    } catch (err: any) {
      if (err?.code !== 'P2002') throw err;
    }
  }
  if (!orders) return bad('Could not create your order. Please try again.', 500);

  const total = orders.reduce((sum, o) => sum + o.totalValue, 0);

  // Tracking must never fail the customer's order (it is already saved).
  await deliverOrderEvent({
    orderId: orders[0].id,
    eventName: 'Lead',
    eventId: leadEventId,
    value: total,
    pixelIds: attributedPixelIds,
    params: {
      eventSourceUrl: attr.landingUrl,
      contentIds: orders.map((o) => pages.find((p) => p.id === o.salesPageId)!.product.slug),
      contentName: orders.map((o) => o.productName).join(', ').slice(0, 200),
      numItems: orders.reduce((sum, o) => sum + o.quantity, 0),
      userData: { phone: customer.phone, ip, userAgent, fbp: attr.fbp, fbc: attr.fbc },
    },
  }).catch((err) => console.error('Meta Lead delivery failed', err));

  return NextResponse.json({
    ok: true,
    ref: orders[0].ref,
    refs: orders.map((o) => o.ref),
    leadEventId,
    leadPixelIds: attributedPixelIds,
    value: total,
  });
}
