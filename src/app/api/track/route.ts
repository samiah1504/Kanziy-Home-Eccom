import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { sendMetaEventToPixels } from '@/lib/meta';
import { getMetaPixels, pixelsForSalesPage } from '@/lib/metaPixels';

export const runtime = 'nodejs';

const str = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, 500) : undefined;

// Mirrors sales-page browser events to the Conversions API with the browser
// event's eventID for deduplication, sent only to the Pixel(s) assigned to
// that page:
// - ViewContent (default): page view — also counts the view.
// - InitiateCheckout: the visitor started filling in the order form.
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { salesPageId, slug, eventId, url } = body ?? {};
    const eventName = body?.event === 'InitiateCheckout' ? 'InitiateCheckout' : 'ViewContent';
    if (typeof salesPageId !== 'string' || typeof eventId !== 'string') {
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

    const pixels = pixelsForSalesPage(await getMetaPixels(), page.id);
    if (pixels.length > 0) {
      const ip =
        req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || undefined;
      await sendMetaEventToPixels(pixels, {
        eventName,
        eventId: eventId.slice(0, 100),
        eventSourceUrl: typeof url === 'string' ? url : `/products/${slug}`,
        value: page.product.price,
        contentIds: [page.product.slug],
        contentName: page.product.name,
        userData: {
          ip,
          userAgent: req.headers.get('user-agent'),
          fbp: str(body?.fbp),
          fbc: str(body?.fbc),
        },
      });
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
