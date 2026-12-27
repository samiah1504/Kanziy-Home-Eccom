'use client';

import { useState } from 'react';
import { formatNaira } from '@/lib/utils';

type TrackedOrder = {
  ref: string;
  productName: string;
  selectedColor: string | null;
  quantity: number;
  totalValue: number;
  placedAt: string;
  status: string;
  message: string;
  tone: string;
};

export default function TrackOrder({
  initialRef,
  whatsappBase,
  phone,
}: {
  initialRef: string;
  /** wa.me link without a message (built on the server). */
  whatsappBase?: string;
  phone?: string;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ customerName: string; orders: TrackedOrder[] } | null>(null);

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setResult(null);
    setLoading(true);
    const form = new FormData(e.currentTarget);
    try {
      const res = await fetch('/api/orders/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref: form.get('ref'), phone: form.get('phone') }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) setError(data.error || 'Something went wrong. Please try again.');
      else setResult(data);
    } catch {
      setError('Network error. Please check your connection and try again.');
    }
    setLoading(false);
  }

  return (
    <div className="mt-6 space-y-6">
      <form onSubmit={handleSubmit} className="space-y-4 rounded-lg bg-white p-6 shadow-sm">
        <div>
          <label className="label" htmlFor="ref">Order Number *</label>
          <input className="input" id="ref" name="ref" required placeholder="e.g. KZ-12345" defaultValue={initialRef} />
        </div>
        <div>
          <label className="label" htmlFor="phone">Phone Number *</label>
          <input className="input" id="phone" name="phone" type="tel" required autoComplete="tel" placeholder="0801 234 5678" />
        </div>
        {error && <p className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <button type="submit" disabled={loading} className="btn-gold w-full py-3.5 disabled:opacity-60">
          {loading ? 'Checking…' : 'Track Order'}
        </button>
      </form>

      {result && (
        <div className="space-y-3">
          <p className="text-center text-sm text-gray-600">Hello {result.customerName}, here is your order{result.orders.length > 1 ? ' (all products from your checkout)' : ''}:</p>
          {result.orders.map((o) => (
            <div key={o.ref} className="rounded-lg bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-navy">{o.productName}</p>
                  <p className="text-sm text-gray-600">
                    {o.selectedColor ? `${o.selectedColor} · ` : ''}Qty {o.quantity} · {formatNaira(o.totalValue)}
                  </p>
                  <p className="mt-1 text-xs text-gray-400">
                    {o.ref} · placed {new Date(o.placedAt).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                </div>
                <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-semibold ${o.tone}`}>{o.status}</span>
              </div>
              <p className="mt-3 text-sm text-charcoal">{o.message}</p>
            </div>
          ))}
          <div className="flex flex-col gap-2 pt-2 sm:flex-row">
            {whatsappBase && (
              <a
                href={`${whatsappBase}?text=${encodeURIComponent(`Hello Kanziy, I would like to ask about my order ${result.orders.map((o) => o.ref).join(', ')}.`)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-navy flex-1"
              >
                WhatsApp Us
              </a>
            )}
            {phone && <a href={`tel:${phone}`} className="btn-outline flex-1">Call {phone}</a>}
          </div>
        </div>
      )}
    </div>
  );
}
