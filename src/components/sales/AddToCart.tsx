'use client';

import Link from 'next/link';
import { useState } from 'react';
import { addToCart } from '@/components/cart/cart';
import { getAttribution } from '@/components/tracking/attribution';
import { trackPixelEvent } from '@/components/tracking/pixel';
import { formatNaira } from '@/lib/utils';
import { MAX_QUANTITY, parseQuantity, QuantityStepper } from './OrderForm';
import type { ColorVariant } from './types';

/** Meta AddToCart: browser event on this page's Pixels + server copy (same event ID). */
export function trackAddToCart(params: {
  salesPageId: string;
  slug: string;
  productName: string;
  value: number;
  quantity: number;
  context?: 'home';
}) {
  const eventId = crypto.randomUUID();
  trackPixelEvent(
    'AddToCart',
    {
      content_ids: [params.slug],
      content_name: params.productName,
      content_type: 'product',
      value: params.value,
      currency: 'NGN',
      num_items: params.quantity,
    },
    eventId
  );
  const { fbp, fbc } = getAttribution();
  fetch('/api/track', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      event: 'AddToCart',
      salesPageId: params.salesPageId,
      quantity: params.quantity,
      context: params.context,
      eventId,
      url: window.location.href,
      fbp,
      fbc,
    }),
    keepalive: true,
  }).catch(() => {});
}

// Choose colour(s) + quantity, then add the product to the cart. Used on
// sales pages that have Add to Cart switched on.
export default function AddToCart({
  id,
  salesPageId,
  slug,
  productName,
  price,
  image,
  colorVariants = [],
  collapsible = false,
}: {
  id?: string;
  salesPageId: string;
  slug: string;
  productName: string;
  price: number;
  image?: string;
  colorVariants?: ColorVariant[];
  /** Start as a single button that opens the picker (used under the order form). */
  collapsible?: boolean;
}) {
  const [open, setOpen] = useState(!collapsible);
  const [quantity, setQuantity] = useState('1');
  const [colorSelections, setColorSelections] = useState<{ name: string; quantity: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState(false);

  const hasColors = colorVariants.length > 0;
  const totalQuantity = hasColors
    ? colorSelections.reduce((sum, c) => sum + (parseQuantity(c.quantity) ?? 0), 0)
    : parseQuantity(quantity) ?? 0;

  function toggleColor(name: string) {
    setError(null);
    setAdded(false);
    setColorSelections((prev) =>
      prev.some((c) => c.name === name)
        ? prev.filter((c) => c.name !== name)
        : [...prev, { name, quantity: '1' }]
    );
  }

  function handleAdd() {
    setError(null);
    if (hasColors) {
      if (colorSelections.length === 0) {
        setError('Please select at least one colour.');
        return;
      }
      const missing = colorSelections.find((c) => parseQuantity(c.quantity) === null);
      if (missing) {
        setError(`Please enter the quantity you want for ${missing.name}.`);
        return;
      }
    } else if (parseQuantity(quantity) === null) {
      setError('Please enter the quantity you want.');
      return;
    }
    if (totalQuantity > MAX_QUANTITY) {
      setError(`The maximum is ${MAX_QUANTITY} of one product. Please call or WhatsApp us for larger orders.`);
      return;
    }
    const ok = addToCart({
      salesPageId,
      slug,
      productName,
      price,
      image,
      colors: hasColors
        ? colorSelections.map((c) => ({ name: c.name, quantity: parseQuantity(c.quantity)! }))
        : [],
      quantity: hasColors ? 1 : parseQuantity(quantity)!,
    });
    if (!ok) {
      setError('Your cart is full. Please check out the items in your cart first.');
      return;
    }
    trackAddToCart({ salesPageId, slug, productName, value: price * totalQuantity, quantity: totalQuantity });
    setAdded(true);
    setColorSelections([]);
    setQuantity('1');
  }

  if (!open) {
    return (
      <div id={id}>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="btn-outline w-full py-3 text-sm"
        >
          Add to Cart &amp; Keep Shopping
        </button>
      </div>
    );
  }

  return (
    <div id={id} className="space-y-4">
      {hasColors && (
        <fieldset>
          <legend className="label">Choose Your Colour(s) *</legend>
          <p className="-mt-1 mb-2 text-xs text-gray-500">Tap to select one or more colours. Tap again to remove.</p>
          <div className="flex flex-wrap gap-2">
            {colorVariants.map((v) => {
              const active = colorSelections.some((c) => c.name === v.name);
              return (
                <button
                  key={v.name}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleColor(v.name)}
                  className={`flex items-center gap-2 rounded-md border-2 px-2 py-1.5 text-sm font-medium transition ${
                    active
                      ? 'border-gold bg-gold/10 text-navy'
                      : 'border-gray-200 bg-white text-charcoal hover:border-gold/50'
                  }`}
                >
                  {v.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={v.image} alt="" className="h-9 w-9 rounded object-cover" />
                  ) : (
                    <span className="flex h-9 w-9 items-center justify-center rounded bg-cream text-gold" aria-hidden>◆</span>
                  )}
                  {v.name}
                  {active && <span className="text-gold" aria-hidden>✓</span>}
                </button>
              );
            })}
          </div>
          {colorSelections.length > 0 && (
            <div className="mt-3 space-y-2 rounded-md border border-gray-200 bg-white p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">Quantity per colour *</p>
              {colorSelections.map((c) => (
                <div key={c.name} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium text-navy">{c.name}</span>
                  <div className="w-36">
                    <QuantityStepper
                      id={`cart-quantity-${c.name}`}
                      label={`Quantity for ${c.name}`}
                      value={c.quantity}
                      onChange={(value) => {
                        setError(null);
                        setAdded(false);
                        setColorSelections((prev) =>
                          prev.map((x) => (x.name === c.name ? { ...x, quantity: value } : x))
                        );
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${c.name}`}
                    onClick={() => toggleColor(c.name)}
                    className="shrink-0 px-1 text-lg leading-none text-gray-400 hover:text-red-600"
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </fieldset>
      )}

      {!hasColors && (
        <div className="max-w-[12rem]">
          <label className="label" htmlFor="cart-quantity">Quantity *</label>
          <QuantityStepper
            id="cart-quantity"
            label="Quantity"
            value={quantity}
            onChange={(value) => {
              setError(null);
              setAdded(false);
              setQuantity(value);
            }}
          />
        </div>
      )}

      <div className="flex items-center justify-between rounded-md bg-cream px-4 py-3 text-sm">
        <span className="font-medium text-navy">{productName} × {totalQuantity}</span>
        <span className="text-lg font-bold text-navy">{formatNaira(price * totalQuantity)}</span>
      </div>

      {error && <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

      {added && (
        <div className="rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-green-800">
          <p className="font-semibold">✓ Added to your cart.</p>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <Link href="/cart" className="btn-gold py-2.5 text-sm">Go to Checkout</Link>
            <Link href="/#best-sellers" className="btn-outline py-2.5 text-sm">Continue Shopping</Link>
          </div>
        </div>
      )}

      <button type="button" onClick={handleAdd} className={`${collapsible ? 'btn-navy' : 'btn-gold'} w-full py-4 text-base`}>
        Add to Cart
      </button>
      <p className="text-center text-xs text-gray-500">
        Add other products too, then check out once. You pay after delivery, installation and inspection.
      </p>
    </div>
  );
}
