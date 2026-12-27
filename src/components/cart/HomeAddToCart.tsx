'use client';

import Link from 'next/link';
import { useState } from 'react';
import { addToCart } from './cart';
import { trackAddToCart } from '@/components/sales/AddToCart';

// Homepage product card button (only for products whose sales page has Add
// to Cart switched on). Products with colours open their page to choose a
// colour; others are added straight away (quantity 1).
export default function HomeAddToCart({
  salesPageId,
  slug,
  productName,
  price,
  image,
  hasColors,
}: {
  salesPageId: string;
  slug: string;
  productName: string;
  price: number;
  image?: string;
  hasColors: boolean;
}) {
  const [state, setState] = useState<'idle' | 'added' | 'full'>('idle');

  if (hasColors) {
    return (
      <Link href={`/products/${slug}#order-form`} className="btn-navy w-full py-2 text-xs">
        Choose Colour &amp; Add to Cart
      </Link>
    );
  }
  if (state === 'added') {
    return (
      <Link href="/cart" className="btn-gold w-full py-2 text-xs">
        ✓ Added — View Cart
      </Link>
    );
  }
  return (
    <button
      type="button"
      className="btn-navy w-full py-2 text-xs"
      onClick={() => {
        const ok = addToCart({ salesPageId, slug, productName, price, image, colors: [], quantity: 1 });
        if (!ok) {
          setState('full');
          return;
        }
        trackAddToCart({ salesPageId, slug, productName, value: price, quantity: 1, context: 'home' });
        setState('added');
      }}
    >
      {state === 'full' ? 'Cart full — check out first' : 'Add to Cart'}
    </button>
  );
}
