export function formatNaira(value: number) {
  return `₦${value.toLocaleString('en-NG')}`;
}

export function parseJsonArray<T = string>(json: string | null | undefined): T[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Order reference like KZ-84213. Uniqueness is enforced by the DB. */
export function generateOrderRef() {
  const n = Math.floor(10000 + Math.random() * 90000);
  return `KZ-${n}`;
}

export function slugify(text: string) {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Derive a coarse traffic source from attribution parameters. */
export function deriveTrafficSource(a: {
  utmSource?: string | null;
  fbclid?: string | null;
  gclid?: string | null;
  referrer?: string | null;
}): string {
  const src = (a.utmSource || '').toLowerCase();
  if (src.includes('instagram') || src === 'ig') return 'instagram';
  if (src.includes('facebook') || src.includes('meta') || src === 'fb') return 'meta';
  if (src.includes('google')) return 'google';
  if (src) return src;
  if (a.fbclid) return 'meta';
  if (a.gclid) return 'google';
  const ref = (a.referrer || '').toLowerCase();
  if (ref.includes('instagram')) return 'instagram';
  if (ref.includes('facebook')) return 'meta';
  if (ref.includes('google')) return 'organic';
  if (ref) return 'referral';
  return 'direct';
}

export const ORDER_STATUSES = [
  'NEW',
  'CONFIRMED',
  'PAID',
  'NOT_BUYING',
  'NOT_REACHABLE',
  'FAILED_DELIVERY',
  'CANCELLED',
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STATUS_LABELS: Record<string, string> = {
  NEW: 'New Order',
  CONFIRMED: 'Confirmed',
  PAID: 'Paid',
  NOT_BUYING: 'Not Buying',
  NOT_REACHABLE: 'Not Reachable',
  FAILED_DELIVERY: 'Failed Delivery',
  CANCELLED: 'Cancelled',
};

export const STATUS_STYLES: Record<string, string> = {
  NEW: 'bg-blue-50 text-blue-800 border-blue-200',
  CONFIRMED: 'bg-green-50 text-green-800 border-green-200',
  PAID: 'bg-emerald-600 text-white border-emerald-700',
  NOT_BUYING: 'bg-gray-100 text-gray-700 border-gray-200',
  NOT_REACHABLE: 'bg-amber-50 text-amber-800 border-amber-200',
  FAILED_DELIVERY: 'bg-orange-50 text-orange-800 border-orange-200',
  CANCELLED: 'bg-red-50 text-red-700 border-red-200',
};

/**
 * Status workflow: which statuses Support can move an order to from each
 * status. Enforced server-side in the order actions; the order page shows
 * one button per allowed move. PAID is final — the Purchase event has been
 * reported to Meta.
 */
export const STATUS_TRANSITIONS: Record<string, OrderStatus[]> = {
  NEW: ['CONFIRMED', 'NOT_BUYING', 'NOT_REACHABLE', 'CANCELLED'],
  NOT_REACHABLE: ['CONFIRMED', 'NOT_BUYING', 'CANCELLED'],
  NOT_BUYING: ['CONFIRMED', 'NOT_REACHABLE', 'CANCELLED'],
  CONFIRMED: ['PAID', 'FAILED_DELIVERY', 'CANCELLED'],
  FAILED_DELIVERY: ['CONFIRMED', 'CANCELLED'], // re-confirm to re-attempt delivery
  CANCELLED: ['CONFIRMED'], // reopen
  PAID: [],
};

export function canTransition(from: string, to: string) {
  return (STATUS_TRANSITIONS[from] ?? []).includes(to as OrderStatus);
}

/** Follow-ups that are due now (dashboard box and orders-list filter). */
export const FOLLOW_UPS_DUE = () => ({
  followUpAt: { lte: new Date() },
  status: { in: ['NEW', 'NOT_REACHABLE'] },
});

/** Orders that passed Support confirmation (for confirmation-rate stats). */
export const REACHED_CONFIRMATION = ['CONFIRMED', 'PAID', 'FAILED_DELIVERY'];

export const PAYMENT_METHODS = [
  { id: 'CASH', label: 'Cash' },
  { id: 'BANK_TRANSFER', label: 'Bank Transfer' },
  { id: 'POS', label: 'POS' },
  { id: 'OTHER', label: 'Other' },
] as const;

export function paymentMethodLabel(id: string | null | undefined) {
  return PAYMENT_METHODS.find((m) => m.id === id)?.label ?? id ?? '—';
}

export const TEMPLATES = [
  { id: 'clean', name: 'Template A — Clean / Premium' },
  { id: 'bold', name: 'Template B — Bold / Conversion-focused' },
  { id: 'editorial', name: 'Template C — Editorial / Luxury' },
  { id: 'direct', name: 'Template D — Mobile-first / Direct-response' },
] as const;

/** What customers see on the "Track My Order" page for each status. */
export const CUSTOMER_STATUS: Record<string, { label: string; message: string; tone: string }> = {
  NEW: {
    label: 'Order Received',
    message: 'Our Customer Support team will call you shortly to confirm your order.',
    tone: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  NOT_REACHABLE: {
    label: 'We Tried to Reach You',
    message: 'We could not reach you on your phone number. Please call or WhatsApp us to confirm your order.',
    tone: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  CONFIRMED: {
    label: 'Confirmed — Preparing Delivery',
    message: 'Your order is confirmed. We will contact you to arrange delivery and installation.',
    tone: 'bg-green-50 text-green-800 border-green-200',
  },
  PAID: {
    label: 'Delivered & Paid',
    message: 'Your order has been delivered. Thank you for choosing Kanziy!',
    tone: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  FAILED_DELIVERY: {
    label: 'Delivery Not Completed',
    message: 'We could not complete your delivery. Please call or WhatsApp us to rearrange it.',
    tone: 'bg-orange-50 text-orange-800 border-orange-200',
  },
  NOT_BUYING: {
    label: 'Cancelled',
    message: 'This order was cancelled. Please contact us if you would still like it.',
    tone: 'bg-gray-100 text-gray-700 border-gray-200',
  },
  CANCELLED: {
    label: 'Cancelled',
    message: 'This order was cancelled. Please contact us if you would still like it.',
    tone: 'bg-gray-100 text-gray-700 border-gray-200',
  },
};

/** Last 10 digits of a phone number, for matching 0801…, +234801… and 234801… alike. */
export function phoneKey(phone: string) {
  return phone.replace(/\D/g, '').slice(-10);
}

/**
 * Delivery timing chosen on the order form: "ASAP", or a date "YYYY-MM-DD"
 * from today (Nigeria time) up to a year ahead. Returns null when nothing
 * valid was sent (e.g. a visitor still on an older version of the page).
 */
export function parseDeliveryPreference(value: unknown): string | null {
  if (value === 'ASAP') return 'ASAP';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return null;
  const todayLagos = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 10);
  const max = new Date(Date.now() + 400 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return value >= todayLagos && value <= max ? value : null;
}

/** "As soon as possible" or e.g. "Fri, 9 Jan 2027"; null when not recorded. */
export function deliveryPreferenceLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  if (value === 'ASAP') return 'As soon as possible';
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}
