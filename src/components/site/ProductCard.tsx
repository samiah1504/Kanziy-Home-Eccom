import Link from 'next/link';
import { formatNaira, parseJsonArray } from '@/lib/utils';
import HomeAddToCart from '@/components/cart/HomeAddToCart';

export type ProductCardData = {
  id: string;
  name: string;
  price: number;
  images: string | null;
  colors: string | null;
  colorVariants: string | null;
  bestSeller: boolean;
  salesPage: { id: string; slug: string; cartEnabled: boolean } | null;
};

// Product card used on the homepage and category pages. Products whose sales
// page has Add to Cart switched on get an Add to Cart button under the card.
export default function ProductCard({ product: p }: { product: ProductCardData }) {
  const img = parseJsonArray<string>(p.images)[0];
  const card = (
    <Link
      href={`/products/${p.salesPage!.slug}`}
      className="group overflow-hidden rounded-lg border border-gray-200 bg-white transition hover:shadow-lg"
    >
      {img ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={img}
          alt={p.name}
          className="aspect-square w-full object-cover transition group-hover:scale-[1.02]"
          loading="lazy"
        />
      ) : (
        <div className="flex aspect-square items-center justify-center bg-warmgrey text-gray-400">Kanziy</div>
      )}
      <div className="p-4">
        {p.bestSeller && (
          <span className="mb-1 inline-block rounded bg-gold/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-gold">
            Best Seller
          </span>
        )}
        <h3 className="text-sm font-semibold text-navy">{p.name}</h3>
        <p className="mt-1 text-base font-bold text-navy">{formatNaira(p.price)}</p>
        <p className="mt-1 text-[11px] text-gray-500">Free Delivery • Free Installation</p>
        <span className="mt-3 inline-block text-xs font-semibold uppercase tracking-wide text-gold group-hover:text-gold-bright">
          View Product →
        </span>
      </div>
    </Link>
  );
  if (!p.salesPage!.cartEnabled) return card;
  return (
    <div className="flex flex-col gap-2">
      {card}
      <HomeAddToCart
        salesPageId={p.salesPage!.id}
        slug={p.salesPage!.slug}
        productName={p.name}
        price={p.price}
        image={img}
        hasColors={
          parseJsonArray<{ name?: string }>(p.colorVariants).some((v) => v?.name) ||
          parseJsonArray<string>(p.colors).length > 0
        }
      />
    </div>
  );
}

/** Category chips ("Shop by Category"), each opening its category page. */
export function CategoryChips({ categories, current }: { categories: string[]; current?: string }) {
  return (
    <div className="flex flex-wrap justify-center gap-3">
      {categories.map((c) => {
        const active = c === current;
        return (
          <Link
            key={c}
            href={`/category/${encodeURIComponent(categorySlug(c))}`}
            aria-current={active ? 'page' : undefined}
            className={`rounded-full border px-5 py-2 text-sm font-medium transition ${
              active
                ? 'border-gold bg-gold text-navy'
                : 'border-gold/40 bg-white text-navy hover:border-gold hover:bg-gold/10'
            }`}
          >
            {c}
          </Link>
        );
      })}
    </div>
  );
}

/** URL part for a category name, e.g. "Recliner Chairs" → "recliner-chairs". */
export function categorySlug(category: string) {
  const s = category
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return s || 'other';
}
