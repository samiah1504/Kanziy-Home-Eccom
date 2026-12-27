import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { cache } from 'react';
import { db } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { getMetaPixels, pixelIdsOf, pixelsForMainSite } from '@/lib/metaPixels';
import SiteHeader from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import MetaPixel from '@/components/tracking/MetaPixel';
import MediaProtection from '@/components/site/MediaProtection';
import ProductCard, { CategoryChips, categorySlug } from '@/components/site/ProductCard';

// Category page: every live product in the category (products whose sales
// page is published), opened from "Shop by Category" on the homepage.
// Cached like the homepage; regenerated at most once per minute.
export const revalidate = 60;

const loadCatalogue = cache(async () =>
  db.product.findMany({
    where: { active: true, salesPage: { status: 'PUBLISHED' } },
    include: { salesPage: { select: { id: true, slug: true, cartEnabled: true } } },
    orderBy: [{ featured: 'desc' }, { bestSeller: 'desc' }, { updatedAt: 'desc' }],
  })
);

async function loadCategory(slug: string) {
  const products = await loadCatalogue();
  const inCategory = products.filter((p) => p.category && categorySlug(p.category) === slug);
  if (inCategory.length === 0) return null;
  return { name: inCategory[0].category!, products: inCategory };
}

export async function generateMetadata({ params }: { params: { slug: string } }): Promise<Metadata> {
  const category = await loadCategory(decodeURIComponent(params.slug));
  if (!category) return { title: 'Category not found' };
  return {
    title: `${category.name} — Kanziy`,
    description: `Shop ${category.name} from Kanziy — free delivery, free installation, pay after inspection.`,
    alternates: { canonical: `/category/${categorySlug(category.name)}` },
  };
}

export default async function CategoryPage({ params }: { params: { slug: string } }) {
  const [category, settings, metaPixels, homepageProducts] = await Promise.all([
    loadCategory(decodeURIComponent(params.slug)),
    getSettings(),
    getMetaPixels(),
    // Same category list as the homepage's "Shop by Category".
    db.product.findMany({
      where: { active: true, onHomepage: true, salesPage: { status: 'PUBLISHED' } },
      select: { category: true },
      orderBy: [{ featured: 'desc' }, { updatedAt: 'desc' }],
    }),
  ]);
  if (!category) notFound();

  const categories = Array.from(
    new Set(homepageProducts.map((p) => p.category).filter(Boolean))
  ) as string[];

  return (
    <>
      <MetaPixel pixelIds={pixelIdsOf(pixelsForMainSite(metaPixels))} />
      <MediaProtection />
      <SiteHeader phone={settings.phone} whatsapp={settings.whatsapp} cart="always" />
      <main>
        <section className="mx-auto max-w-6xl px-4 py-10">
          <Link href="/#best-sellers" className="text-sm text-gray-500 hover:text-gold">← All products</Link>
          <div className="mb-8 mt-2 text-center">
            <h1 className="font-serif text-3xl text-navy">{category.name}</h1>
            <div className="mx-auto mt-3 h-px w-16 bg-gold" />
            <p className="mt-3 text-sm text-gray-500">
              {category.products.length} product{category.products.length === 1 ? '' : 's'} · Free Delivery • Free Installation • Pay After Inspection
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
            {category.products.map((p) => (
              <ProductCard key={p.id} product={p} />
            ))}
          </div>
        </section>

        {categories.length > 1 && (
          <section className="bg-warmgrey">
            <div className="mx-auto max-w-6xl px-4 py-10">
              <h2 className="mb-6 text-center font-serif text-2xl text-navy">Shop by Category</h2>
              <CategoryChips categories={categories} current={category.name} />
            </div>
          </section>
        )}
      </main>
      <SiteFooter showTrackLink />
    </>
  );
}
