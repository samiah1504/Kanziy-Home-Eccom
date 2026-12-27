'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { captureAttribution, getAttribution } from '@/components/tracking/attribution';
import { setPagePixels, trackPixelEvent } from '@/components/tracking/pixel';
import { NIGERIAN_STATES, QuantityStepper, parseQuantity } from '@/components/sales/OrderForm';
import { formatNaira } from '@/lib/utils';
import DeliveryWhen, { deliveryPreferenceFrom } from '@/components/sales/DeliveryWhen';
import {
  clearCart, colorSummary, forgetCustomer, getSavedCustomer, itemQuantity, saveCart, saveCustomer,
  useCart, MAX_LINE_QUANTITY, type CartItem, type SavedCustomer,
} from './cart';

type LiveInfo = {
  salesPageId: string;
  available: boolean;
  slug?: string;
  productName?: string;
  price?: number;
  image?: string;
  colors?: string[];
  pixelIds?: string[];
};

// Cart + checkout in one page: the products the customer added are listed
// automatically (quantities editable), followed by the normal order form.
// One "Place Order" creates one order per product, linked together.
export default function CartCheckout({ mainSitePixelIds }: { mainSitePixelIds: string[] }) {
  const router = useRouter();
  const cart = useCart();
  const [mounted, setMounted] = useState(false);
  const [info, setInfo] = useState<Record<string, LiveInfo>>({});
  const [loadingInfo, setLoadingInfo] = useState(true);
  const [saved, setSaved] = useState<SavedCustomer | null>(null);
  const [remember, setRemember] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const pixelsReady = useRef(false);
  const checkoutStarted = useRef(false);

  // Raw quantity text per line/colour so customers can clear and retype.
  const [qtyText, setQtyText] = useState<Record<string, string>>({});
  const qKey = (item: CartItem, color?: string) => `${item.salesPageId}::${color ?? ''}`;

  useEffect(() => {
    setMounted(true);
    captureAttribution();
    setSaved(getSavedCustomer());
  }, []);

  // Refresh live product details (and Pixels) for what's in the cart.
  const idsKey = cart.map((i) => i.salesPageId).sort().join(',');
  useEffect(() => {
    if (!mounted) return;
    const ids = cart.map((i) => i.salesPageId);
    let cancelled = false;
    (async () => {
      let items: LiveInfo[] = [];
      if (ids.length > 0) {
        try {
          const res = await fetch('/api/cart/info', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ salesPageIds: ids }),
          });
          const data = await res.json();
          items = Array.isArray(data.items) ? data.items : [];
        } catch {
          // offline — keep showing stored details
        }
      }
      if (cancelled) return;
      const map: Record<string, LiveInfo> = {};
      for (const it of items) map[it.salesPageId] = it;
      setInfo(map);
      setLoadingInfo(false);

      // Keep stored display details in step with the live product.
      const current = cart;
      let changed = false;
      const updated = current.map((c) => {
        const live = map[c.salesPageId];
        if (!live?.available || live.price === undefined) return c;
        if (live.price !== c.price || live.productName !== c.productName || live.image !== c.image) {
          changed = true;
          return { ...c, price: live.price, productName: live.productName!, image: live.image, slug: live.slug! };
        }
        return c;
      });
      if (changed) saveCart(updated);

      // Load Pixels once: those of the cart products' sales pages, or the
      // main-site Pixels when none are assigned.
      if (!pixelsReady.current) {
        pixelsReady.current = true;
        const ids2 = Array.from(new Set(items.flatMap((it) => it.pixelIds ?? [])));
        setPagePixels(ids2.length > 0 ? ids2 : mainSitePixelIds);
        trackPixelEvent('PageView');
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mounted, idsKey]);

  const unavailable = cart.filter((i) => !loadingInfo && info[i.salesPageId] && !info[i.salesPageId].available);
  const total = cart.reduce((sum, i) => sum + i.price * itemQuantity(i), 0);
  const count = cart.reduce((sum, i) => sum + itemQuantity(i), 0);

  function startCheckout() {
    if (checkoutStarted.current || cart.length === 0) return;
    checkoutStarted.current = true;
    const eventId = crypto.randomUUID();
    trackPixelEvent(
      'InitiateCheckout',
      {
        content_ids: cart.map((i) => i.slug),
        content_type: 'product',
        value: total,
        currency: 'NGN',
        num_items: count,
      },
      eventId
    );
    const { fbp, fbc } = getAttribution();
    fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'InitiateCheckout',
        cart: cart.map((i) => ({ salesPageId: i.salesPageId, quantity: itemQuantity(i) })),
        eventId,
        url: window.location.href,
        fbp,
        fbc,
      }),
      keepalive: true,
    }).catch(() => {});
  }

  function updateItem(salesPageId: string, fn: (item: CartItem) => CartItem | null) {
    setError(null);
    const next: CartItem[] = [];
    for (const item of cart) {
      if (item.salesPageId !== salesPageId) next.push(item);
      else {
        const r = fn({ ...item, colors: item.colors.map((c) => ({ ...c })) });
        if (r) next.push(r);
      }
    }
    saveCart(next);
  }

  function setQty(item: CartItem, value: string, color?: string) {
    setQtyText((prev) => ({ ...prev, [qKey(item, color)]: value }));
    const n = parseQuantity(value);
    if (n === null) return; // keep the typed text; validated on submit
    const q = Math.min(MAX_LINE_QUANTITY, n);
    updateItem(item.salesPageId, (it) => {
      if (color) it.colors = it.colors.map((c) => (c.name === color ? { ...c, quantity: q } : c));
      else it.quantity = q;
      return it;
    });
  }

  function removeColor(item: CartItem, color: string) {
    updateItem(item.salesPageId, (it) => {
      it.colors = it.colors.filter((c) => c.name !== color);
      return it.colors.length > 0 ? it : null;
    });
  }

  function qtyValue(item: CartItem, color?: string) {
    const typed = qtyText[qKey(item, color)];
    if (typed !== undefined) return typed;
    return String(color ? item.colors.find((c) => c.name === color)?.quantity ?? 1 : item.quantity);
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    if (cart.length === 0) {
      setError('Your cart is empty.');
      return;
    }
    if (unavailable.length > 0) {
      setError(`Please remove ${unavailable.map((i) => i.productName).join(', ')} — no longer available.`);
      return;
    }
    // Any box left empty?
    for (const item of cart) {
      const keys = item.colors.length > 0 ? item.colors.map((c) => qKey(item, c.name)) : [qKey(item)];
      if (keys.some((k) => qtyText[k] !== undefined && parseQuantity(qtyText[k]) === null)) {
        setError(`Please enter the quantity you want for ${item.productName}.`);
        return;
      }
      if (itemQuantity(item) > MAX_LINE_QUANTITY) {
        setError(`The maximum is ${MAX_LINE_QUANTITY} of one product (${item.productName}). Please call or WhatsApp us for larger orders.`);
        return;
      }
    }

    const form = new FormData(e.currentTarget);
    const details: SavedCustomer = {
      customerName: String(form.get('customerName') || ''),
      phone: String(form.get('phone') || ''),
      whatsapp: String(form.get('whatsapp') || ''),
      address: String(form.get('address') || ''),
      state: String(form.get('state') || ''),
      city: String(form.get('city') || ''),
    };

    setSubmitting(true);
    try {
      const res = await fetch('/api/orders/cart', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...details,
          customerNote: form.get('customerNote'),
          deliveryPreference: deliveryPreferenceFrom(form),
          items: cart.map((i) => ({
            salesPageId: i.salesPageId,
            colors: i.colors,
            quantity: i.quantity,
          })),
          attribution: getAttribution(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setError(data.error || 'Something went wrong. Please try again.');
        setSubmitting(false);
        return;
      }
      if (remember) saveCustomer(details);
      else forgetCustomer();
      trackPixelEvent(
        'Lead',
        {
          content_ids: cart.map((i) => i.slug),
          content_type: 'product',
          value: data.value,
          currency: 'NGN',
          num_items: count,
        },
        data.leadEventId,
        Array.isArray(data.leadPixelIds) ? data.leadPixelIds : []
      );
      router.push(`/orders/received/${data.ref}`);
      clearCart();
    } catch {
      setError('Network error. Please check your connection and try again.');
      setSubmitting(false);
    }
  }

  if (!mounted) {
    return <p className="py-16 text-center text-gray-500">Loading your cart…</p>;
  }

  if (cart.length === 0 && !submitting) {
    return (
      <div className="rounded-lg bg-white p-8 text-center shadow-sm">
        <p className="text-lg font-bold text-navy">Your cart is empty</p>
        <p className="mt-2 text-sm text-gray-600">Browse our furniture and add the products you like.</p>
        <Link href="/#best-sellers" className="btn-gold mt-6">Shop Products</Link>
        <p className="mt-6 text-sm">
          <Link href="/track" className="font-medium text-gold hover:text-gold-bright">Track an existing order →</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-5">
      {/* Cart items */}
      <section className="space-y-3 lg:col-span-2">
        <h2 className="text-lg font-extrabold text-navy">Your Cart ({count} item{count === 1 ? '' : 's'})</h2>
        {cart.map((item) => {
          const live = info[item.salesPageId];
          const gone = live && !live.available;
          return (
            <div key={item.salesPageId} className={`rounded-lg border bg-white p-4 ${gone ? 'border-red-200' : 'border-gray-200'}`}>
              <div className="flex gap-3">
                {item.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.image} alt="" className="h-16 w-16 shrink-0 rounded object-cover" />
                ) : (
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded bg-cream text-gold">◆</div>
                )}
                <div className="min-w-0 flex-1">
                  <Link href={`/products/${item.slug}`} className="font-semibold text-navy hover:text-gold">{item.productName}</Link>
                  <p className="text-sm text-gray-600">{formatNaira(item.price)} each</p>
                  {gone && <p className="mt-1 text-xs font-semibold text-red-700">No longer available — please remove it.</p>}
                </div>
                <button
                  type="button"
                  onClick={() => updateItem(item.salesPageId, () => null)}
                  className="self-start text-xs font-medium text-gray-400 hover:text-red-600"
                >
                  Remove
                </button>
              </div>

              {!gone && (
                <div className="mt-3 space-y-2">
                  {item.colors.length > 0 ? (
                    item.colors.map((c) => (
                      <div key={c.name} className="flex items-center gap-3">
                        <span className="min-w-0 flex-1 truncate text-sm text-navy">{c.name}</span>
                        <div className="w-32">
                          <QuantityStepper
                            id={`q-${item.salesPageId}-${c.name}`}
                            label={`Quantity of ${item.productName} in ${c.name}`}
                            value={qtyValue(item, c.name)}
                            onChange={(v) => setQty(item, v, c.name)}
                          />
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${c.name}`}
                          onClick={() => removeColor(item, c.name)}
                          className="px-1 text-lg leading-none text-gray-400 hover:text-red-600"
                        >
                          ×
                        </button>
                      </div>
                    ))
                  ) : (
                    <div className="flex items-center gap-3">
                      <span className="flex-1 text-sm text-gray-600">Quantity</span>
                      <div className="w-32">
                        <QuantityStepper
                          id={`q-${item.salesPageId}`}
                          label={`Quantity of ${item.productName}`}
                          value={qtyValue(item)}
                          onChange={(v) => setQty(item, v)}
                        />
                      </div>
                    </div>
                  )}
                  <p className="text-right text-sm font-bold text-navy">{formatNaira(item.price * itemQuantity(item))}</p>
                </div>
              )}
            </div>
          );
        })}
        <Link href="/#best-sellers" className="block text-center text-sm font-medium text-gold hover:text-gold-bright">
          + Add more products
        </Link>
      </section>

      {/* Order form */}
      <section className="lg:col-span-3">
        <div className="rounded-lg border-2 border-gold bg-white p-5">
          <h2 className="mb-1 text-xl font-extrabold text-navy">Delivery Details</h2>
          <p className="mb-5 text-xs text-gray-500">Pay on delivery — our team calls to confirm every order before delivery.</p>

          {saved && (
            <p className="mb-4 flex items-center justify-between rounded-md bg-cream px-3 py-2 text-xs text-navy">
              <span>We filled in your saved details.</span>
              <button
                type="button"
                className="font-semibold underline hover:text-gold"
                onClick={() => {
                  forgetCustomer();
                  setSaved(null);
                  setRemember(false);
                  setFormKey((k) => k + 1);
                }}
              >
                Not you? Clear
              </button>
            </p>
          )}

          <form key={formKey} onSubmit={handleSubmit} onInput={startCheckout} className="space-y-4">
            <div>
              <label className="label" htmlFor="customerName">Full Name *</label>
              <input className="input" id="customerName" name="customerName" required autoComplete="name" placeholder="Your full name" defaultValue={saved?.customerName ?? ''} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="phone">Phone Number *</label>
                <input className="input" id="phone" name="phone" type="tel" required autoComplete="tel" placeholder="0801 234 5678" defaultValue={saved?.phone ?? ''} />
              </div>
              <div>
                <label className="label" htmlFor="whatsapp">WhatsApp Number</label>
                <input className="input" id="whatsapp" name="whatsapp" type="tel" placeholder="If different from phone" defaultValue={saved?.whatsapp ?? ''} />
              </div>
            </div>
            <div>
              <label className="label" htmlFor="address">Delivery Address *</label>
              <input className="input" id="address" name="address" required autoComplete="street-address" placeholder="Street address for delivery" defaultValue={saved?.address ?? ''} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="label" htmlFor="state">State *</label>
                <select className="input" id="state" name="state" required defaultValue={saved?.state && NIGERIAN_STATES.includes(saved.state) ? saved.state : ''}>
                  <option value="" disabled>Select state</option>
                  {NIGERIAN_STATES.map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="city">City</label>
                <input className="input" id="city" name="city" placeholder="City / area" defaultValue={saved?.city ?? ''} />
              </div>
            </div>
            <DeliveryWhen />
            <div>
              <label className="label" htmlFor="customerNote">Additional Information</label>
              <textarea className="input" id="customerNote" name="customerNote" rows={2} placeholder="Questions or special instructions…" />
            </div>

            <label className="flex items-center gap-2 text-sm text-gray-700">
              <input type="checkbox" className="h-4 w-4" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              Remember my details on this device
            </label>

            <div className="space-y-1 rounded-md bg-cream px-4 py-3 text-sm">
              {cart.map((i) => (
                <div key={i.salesPageId} className="flex justify-between gap-3 text-navy">
                  <span className="min-w-0">
                    {i.productName}
                    {i.colors.length > 0 ? ` — ${colorSummary(i.colors)}` : ''} × {itemQuantity(i)}
                  </span>
                  <span className="shrink-0">{formatNaira(i.price * itemQuantity(i))}</span>
                </div>
              ))}
              <div className="flex justify-between border-t border-gray-200 pt-2 font-bold text-navy">
                <span>Total</span>
                <span className="text-lg">{formatNaira(total)}</span>
              </div>
            </div>

            {error && <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}

            <button type="submit" disabled={submitting} className="btn-gold w-full py-4 text-base disabled:opacity-60">
              {submitting ? 'Placing your order…' : 'Place Order'}
            </button>
            <p className="text-center text-xs text-gray-500">
              No payment now — you pay after delivery, installation and inspection.
            </p>
          </form>
        </div>
      </section>
    </div>
  );
}
