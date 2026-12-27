import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getMetaPixels, pixelIdsOf, pixelsForSalesPage } from '@/lib/metaPixels';
import { parseJsonArray } from '@/lib/utils';
import type { ColorVariant } from '@/components/sales/types';

export const runtime = 'nodejs';

// Current details for the products in a visitor's cart: live name, price,
// image and colours (the cart's stored copies are display-only), whether the
// product can still be ordered, and the Pixel(s) of each product's sales page
// (the checkout page tracks on those). Pixel IDs are public; tokens are never
// included.
export async function POST(req: NextRequest) {
  let ids: string[] = [];
  try {
    const body = await req.json();
    ids = Array.isArray(body?.salesPageIds)
      ? body.salesPageIds.filter((v: unknown) => typeof v === 'string').slice(0, 20)
      : [];
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  if (ids.length === 0) return NextResponse.json({ ok: true, items: [] });

  const [pages, configs] = await Promise.all([
    db.salesPage.findMany({ where: { id: { in: ids } }, include: { product: true } }),
    getMetaPixels(),
  ]);

  const items = ids.map((id) => {
    const page = pages.find((p) => p.id === id);
    if (!page) return { salesPageId: id, available: false };
    const p = page.product;
    const variants = parseJsonArray<ColorVariant>(p.colorVariants).filter((v) => v?.name);
    return {
      salesPageId: id,
      available: page.status === 'PUBLISHED' && p.active,
      slug: page.slug,
      productName: p.name,
      price: p.price,
      image: parseJsonArray<string>(p.images)[0],
      colors: (variants.length ? variants : parseJsonArray<string>(p.colors).map((name) => ({ name }))).map(
        (v) => v.name
      ),
      pixelIds: pixelIdsOf(pixelsForSalesPage(configs, id)),
    };
  });

  return NextResponse.json({ ok: true, items });
}
