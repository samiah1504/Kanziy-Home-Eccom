import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sendMetaEventToPixels, type MetaEventName } from '@/lib/meta';
import {
  getMetaPixels, pixelsForMainSite, pixelsForSalesPage, type MetaPixelConfig,
} from '@/lib/metaPixels';

export const runtime = 'nodejs';

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : undefined;

const qtyOf = (v: unknown) => {
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, 100) : 1;
};

function uniquePixels(lists: MetaPixelConfig[][]) {
  const seen = new Map<string, MetaPixelConfig>();
  for (const list of lists) for (const p of list) if (!seen.has(p.pixelId)) seen.set(p.pixelId, p);
  return Array.from(seen.values());
}

// Mirrors browser events to the Conversions API with the browser event's
// eventID for deduplication, sent only to the Pixel(s) of the page where the
// event happened:
// - ViewContent (default): sales page view — also counts the view.
// - InitiateCheckout: the visitor started filling in the order form. With
//   `cart`, it came from the cart checkout page: sent to the Pixels of the
//   sales pages of the products in the cart (main-site Pixels if none).
// - AddToCart: a product was added to the cart on its sales page (that
//   page's Pixels) or from the homepage (`context: 'home'`, main-site Pixels).
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { salesPageId, slug, eventId, url } = body ?? {};
    const eventName: MetaEventName =
      body?.event === 'InitiateCheckout'
        ? 'InitiateCheckout'
        : body?.event === 'AddToCart'
          ? 'AddToCart'
          : 'ViewContent';
    if (typeof eventId !== 'string') {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    const configs = await getMetaPixels();
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || undefined;
    const userData = {
      ip,
      userAgent: req.headers.get('user-agent'),
      fbp: str(body?.fbp),
      fbc: str(body?.fbc),
    };

    // Cart checkout page: InitiateCheckout for every product in the cart.
    if (eventName === 'InitiateCheckout' && Array.isArray(body?.cart)) {
      const lines = (body.cart as any[])
        .slice(0, 20)
        .filter((l) => typeof l?.salesPageId === 'string');
      const pages = await db.salesPage.findMany({
        where: { id: { in: lines.map((l) => l.salesPageId) } },
        include: { product: true },
      });
      if (pages.length === 0) return NextResponse.json({ ok: true });
      let pixels = uniquePixels(pages.map((p) => pixelsForSalesPage(configs, p.id)));
      if (pixels.length === 0) pixels = pixelsForMainSite(configs);
      const value = lines.reduce((sum, l) => {
        const page = pages.find((p) => p.id === l.salesPageId);
        return page ? sum + page.product.price * qtyOf(l.quantity) : sum;
      }, 0);
      if (pixels.length > 0) {
        await sendMetaEventToPixels(pixels, {
          eventName,
          eventId: eventId.slice(0, 100),
          eventSourceUrl: typeof url === 'string' ? url : '/cart',
          value,
          contentIds: pages.map((p) => p.product.slug),
          contentName: pages.map((p) => p.product.name).join(', ').slice(0, 200),
          numItems: lines.reduce((sum, l) => sum + qtyOf(l.quantity), 0),
          userData,
        });
      }
      return NextResponse.json({ ok: true });
    }

    if (typeof salesPageId !== 'string') {
      return NextResponse.json({ ok: false }, { status: 400 });
    }
    const page = await db.salesPage.findUnique({
      where: { id: salesPageId },
      include: { product: true },
    });
    if (!page) return NextResponse.json({ ok: false }, { status: 404 });

    if (eventName === 'ViewContent') {
      await db.salesPage.update({
        where: { id: page.id },
        data: { views: { increment: 1 } },
      });
    }

    const quantity = eventName === 'AddToCart' ? qtyOf(body?.quantity) : 1;
    const pixels =
      eventName === 'AddToCart' && body?.context === 'home'
        ? pixelsForMainSite(configs)
        : pixelsForSalesPage(configs, page.id);
    if (pixels.length > 0) {
      await sendMetaEventToPixels(pixels, {
        eventName,
        eventId: eventId.slice(0, 100),
        eventSourceUrl: typeof url === 'string' ? url : `/products/${slug ?? page.slug}`,
        value: page.product.price * quantity,
        contentIds: [page.product.slug],
        contentName: page.product.name,
        ...(eventName === 'AddToCart' ? { numItems: quantity } : {}),
        userData,
      });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
