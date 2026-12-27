import type { MetadataRoute } from 'next';
import { db } from '@/lib/db';
import { categorySlug } from '@/components/site/ProductCard';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = process.env.NEXT_PUBLIC_SITE_URL || 'https://kanziy.com';
  const pages = await db.salesPage.findMany({
    where: { status: 'PUBLISHED', product: { active: true } },
    select: { slug: true, updatedAt: true, product: { select: { category: true } } },
  });
  const categories = Array.from(
    new Set(pages.map((p) => p.product.category).filter(Boolean).map((c) => categorySlug(c!)))
  );
  return [
    { url: base, changeFrequency: 'weekly', priority: 1 },
    ...pages.map((p) => ({
      url: `${base}/products/${p.slug}`,
      lastModified: p.updatedAt,
      changeFrequency: 'weekly' as const,
      priority: 0.8,
    })),
    ...categories.map((slug) => ({
      url: `${base}/category/${slug}`,
      changeFrequency: 'weekly' as const,
      priority: 0.6,
    })),
  ];
}
