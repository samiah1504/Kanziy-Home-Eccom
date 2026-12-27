'use client';

// The shopping cart lives in this device's browser storage (no login), so it
// survives closing the browser. Prices stored here are for display only —
// the server always re-prices every item from the database at checkout.
//
// Also remembers the customer's delivery details on this device (only when
// they tick "Remember my details"), to pre-fill their next checkout.

import { useSyncExternalStore } from 'react';

export type CartColor = { name: string; quantity: number };

export type CartItem = {
  salesPageId: string;
  slug: string;
  productName: string;
  price: number;
  image?: string;
  /** Colour lines when the product has colours; empty otherwise. */
  colors: CartColor[];
  /** Quantity for products without colours (ignored when colors is set). */
  quantity: number;
};

export type SavedCustomer = {
  customerName?: string;
  phone?: string;
  whatsapp?: string;
  address?: string;
  state?: string;
  city?: string;
};

const CART_KEY = 'kanziy_cart';
const CUSTOMER_KEY = 'kanziy_customer';
const CHANGE_EVENT = 'kanziy-cart-change';
export const MAX_CART_LINES = 20;
export const MAX_LINE_QUANTITY = 100;

export function itemQuantity(item: CartItem) {
  return item.colors.length > 0
    ? item.colors.reduce((sum, c) => sum + c.quantity, 0)
    : item.quantity;
}

export function colorSummary(colors: CartColor[]) {
  if (colors.length === 0) return '';
  if (colors.length === 1) return colors[0].name;
  return colors.map((c) => `${c.name} (${c.quantity})`).join(', ');
}

function readCart(): CartItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (i) => i && typeof i.salesPageId === 'string' && typeof i.productName === 'string'
    ).map((i) => ({
      ...i,
      colors: Array.isArray(i.colors) ? i.colors : [],
      quantity: Number(i.quantity) || 1,
    }));
  } catch {
    return [];
  }
}

// Cached snapshot so useSyncExternalStore gets a stable reference.
let snapshot: CartItem[] | null = null;
const EMPTY: CartItem[] = [];

function getSnapshot() {
  if (snapshot === null) snapshot = readCart();
  return snapshot;
}

function subscribe(onChange: () => void) {
  const handler = () => {
    snapshot = null;
    onChange();
  };
  window.addEventListener(CHANGE_EVENT, handler);
  window.addEventListener('storage', handler); // other tabs
  return () => {
    window.removeEventListener(CHANGE_EVENT, handler);
    window.removeEventListener('storage', handler);
  };
}

/** Live cart contents (empty on the server and before hydration). */
export function useCart(): CartItem[] {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY);
}

export function getCart(): CartItem[] {
  return readCart();
}

export function saveCart(items: CartItem[]) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(items.slice(0, MAX_CART_LINES)));
  } catch {
    // storage full/unavailable — the cart is best-effort
  }
  snapshot = null;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * Add a product to the cart. Adding a product that is already in the cart
 * adds to its quantities (per colour). Returns false when the cart is full.
 */
export function addToCart(item: CartItem): boolean {
  const cart = readCart();
  const existing = cart.find((i) => i.salesPageId === item.salesPageId);
  if (!existing) {
    if (cart.length >= MAX_CART_LINES) return false;
    saveCart([...cart, item]);
    return true;
  }
  // Refresh display details, merge quantities.
  existing.productName = item.productName;
  existing.price = item.price;
  existing.image = item.image;
  existing.slug = item.slug;
  if (item.colors.length > 0) {
    for (const c of item.colors) {
      const line = existing.colors.find((x) => x.name === c.name);
      if (line) line.quantity = Math.min(MAX_LINE_QUANTITY, line.quantity + c.quantity);
      else existing.colors.push({ ...c });
    }
  } else {
    existing.quantity = Math.min(MAX_LINE_QUANTITY, existing.quantity + item.quantity);
  }
  saveCart(cart);
  return true;
}

export function clearCart() {
  saveCart([]);
}

export function getSavedCustomer(): SavedCustomer | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(CUSTOMER_KEY) || 'null');
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function saveCustomer(details: SavedCustomer) {
  try {
    localStorage.setItem(CUSTOMER_KEY, JSON.stringify(details));
  } catch {
    // ignore
  }
}

export function forgetCustomer() {
  try {
    localStorage.removeItem(CUSTOMER_KEY);
  } catch {
    // ignore
  }
}
