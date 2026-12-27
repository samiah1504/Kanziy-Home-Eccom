'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { itemQuantity, useCart } from './cart';

// Header cart icon. "always" on shop pages; "ifNotEmpty" (the default) keeps
// order-form-only sales pages exactly as before for fresh visitors — the icon
// only appears for someone who already has items in their cart.
export default function CartButton({ mode = 'ifNotEmpty' }: { mode?: 'always' | 'ifNotEmpty' }) {
  const cart = useCart();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const count = cart.reduce((sum, i) => sum + itemQuantity(i), 0);
  if (mode === 'ifNotEmpty' && (!mounted || count === 0)) return null;

  return (
    <Link
      href="/cart"
      aria-label={count > 0 ? `Cart, ${count} item${count === 1 ? '' : 's'}` : 'Cart'}
      className="relative flex h-9 w-9 items-center justify-center rounded-md border border-white/30 text-white hover:bg-white/10"
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="h-5 w-5" aria-hidden>
        <path strokeLinecap="round" strokeLinejoin="round" d="M3 3h2l2.4 12.2a2 2 0 0 0 2 1.6h8.2a2 2 0 0 0 2-1.5L21 8H6" />
        <circle cx="10" cy="20" r="1.4" />
        <circle cx="18" cy="20" r="1.4" />
      </svg>
      {mounted && count > 0 && (
        <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-gold px-1 text-[11px] font-bold text-navy">
          {count > 99 ? '99+' : count}
        </span>
      )}
    </Link>
  );
}
