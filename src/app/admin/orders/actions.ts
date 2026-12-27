'use server';

// Customer Support order workflow. Every action re-checks authentication,
// role and sales-page access server-side, and every important action is
// written to the order's activity timeline.

import { revalidatePath } from 'next/cache';
import { requireRole, accessibleSalesPageIds } from '@/lib/auth';
import { db } from '@/lib/db';
import { newEventId } from '@/lib/meta';
import { deliverOrderEvent } from '@/lib/metaDeliveries';
import { getMetaPixels, isPixelActive } from '@/lib/metaPixels';
import {
  canTransition, formatNaira, parseJsonArray, PAYMENT_METHODS, paymentMethodLabel, STATUS_LABELS,
} from '@/lib/utils';

async function getAuthorizedOrder(orderId: string) {
  const user = await requireRole('SUPER_ADMIN', 'SUPPORT');
  const order = await db.order.findUnique({
    where: { id: orderId },
    include: { product: true },
  });
  if (!order) throw new Error('Order not found');
  const pageIds = await accessibleSalesPageIds(user);
  if (pageIds !== null && (!order.salesPageId || !pageIds.includes(order.salesPageId))) {
    throw new Error('You do not have access to this order');
  }
  return { user, order };
}

function refresh(orderId: string) {
  revalidatePath(`/admin/orders/${orderId}`);
  revalidatePath('/admin/orders');
  revalidatePath('/admin');
}

/**
 * Confirm an order (Support reached the customer and they still want it).
 * Confirming does NOT fire the Meta Purchase event — that happens only when
 * the order is marked PAID (see markOrderPaid). The status change is atomic,
 * so double-clicks record a single confirmation.
 */
export async function confirmOrder(orderId: string) {
  const { user, order } = await getAuthorizedOrder(orderId);
  if (order.status === 'CONFIRMED') return;
  if (!canTransition(order.status, 'CONFIRMED')) {
    throw new Error(`A ${STATUS_LABELS[order.status]} order cannot be confirmed`);
  }

  const claimed = await db.order.updateMany({
    where: { id: orderId, status: order.status },
    data: {
      status: 'CONFIRMED',
      confirmedById: user.id,
      confirmedAt: new Date(),
    },
  });
  if (claimed.count > 0) {
    await db.orderEvent.create({
      data: {
        orderId,
        userId: user.id,
        type: 'STATUS_CHANGED',
        message: `Order confirmed by ${user.name}`,
      },
    });
  }
  refresh(orderId);
}

/** Statuses "Confirm All" moves to Confirmed (customer not yet confirmed). */
const CONFIRM_ALL_FROM = ['NEW', 'NOT_REACHABLE'];

/**
 * Cart checkouts: confirm every product from the same checkout that is still
 * New or Not Reachable, in one click. Products marked Not Buying, Cancelled,
 * Failed Delivery or Paid are left exactly as they are, and only orders this
 * staff member has access to are touched. Each move is atomic (like
 * confirmOrder), so a double-click or two staff members can't double-confirm.
 * Like a single confirmation, this sends nothing to Meta.
 */
export async function confirmCartOrders(orderId: string) {
  const { user, order } = await getAuthorizedOrder(orderId);
  if (!order.checkoutGroup) throw new Error('This is not a cart order');
  const pageIds = await accessibleSalesPageIds(user);

  const group = await db.order.findMany({
    where: { checkoutGroup: order.checkoutGroup },
    select: { id: true, ref: true, status: true, salesPageId: true },
  });
  const eligible = group.filter(
    (o) =>
      CONFIRM_ALL_FROM.includes(o.status) &&
      (pageIds === null || (!!o.salesPageId && pageIds.includes(o.salesPageId)))
  );

  const confirmedRefs: string[] = [];
  for (const o of eligible) {
    const claimed = await db.order.updateMany({
      where: { id: o.id, status: o.status },
      data: { status: 'CONFIRMED', confirmedById: user.id, confirmedAt: new Date() },
    });
    if (claimed.count > 0) confirmedRefs.push(o.ref);
  }
  for (const o of eligible) {
    if (!confirmedRefs.includes(o.ref)) continue;
    const others = confirmedRefs.filter((r) => r !== o.ref);
    await db.orderEvent.create({
      data: {
        orderId: o.id,
        userId: user.id,
        type: 'STATUS_CHANGED',
        message: `Order confirmed by ${user.name} (Confirm All for this cart checkout${
          others.length ? `, together with ${others.join(', ')}` : ''
        })`,
      },
    });
    revalidatePath(`/admin/orders/${o.id}`);
  }
  refresh(orderId);
}

/**
 * Mark a confirmed order as PAID — the customer paid on delivery — and fire
 * the Meta Purchase event with the amount actually collected.
 *
 * The original order value (totalValue) is never changed; the collected
 * amount, payment method, time and staff member are stored separately. The
 * CONFIRMED → PAID move is atomic, so a second click (or a second staff
 * member) cannot record a second payment or trigger a second Purchase.
 */
export async function markOrderPaid(orderId: string, formData: FormData) {
  const { user, order } = await getAuthorizedOrder(orderId);

  const amount = Number(String(formData.get('paidAmount') ?? '').replace(/[^0-9]/g, ''));
  const method = String(formData.get('paymentMethod') ?? '');
  if (!Number.isInteger(amount) || amount < 1) {
    throw new Error('Enter the amount collected from the customer');
  }
  if (!PAYMENT_METHODS.some((m) => m.id === method)) {
    throw new Error('Choose a payment method');
  }
  if (order.status === 'PAID') return; // already recorded
  if (order.status !== 'CONFIRMED') {
    throw new Error('Only confirmed orders can be marked as paid');
  }

  const claimed = await db.order.updateMany({
    where: { id: orderId, status: 'CONFIRMED' },
    data: {
      status: 'PAID',
      paidAmount: amount,
      paymentMethod: method,
      paidAt: new Date(),
      paidById: user.id,
    },
  });
  if (claimed.count === 0) {
    refresh(orderId);
    return; // someone else marked it paid (or changed it) first
  }

  const difference =
    amount === order.totalValue
      ? ''
      : ` (order value ${formatNaira(order.totalValue)}; ${amount < order.totalValue ? 'less' : 'more'} by ${formatNaira(
          Math.abs(order.totalValue - amount)
        )})`;
  await db.orderEvent.create({
    data: {
      orderId,
      userId: user.id,
      type: 'STATUS_CHANGED',
      message: `Payment of ${formatNaira(amount)} by ${paymentMethodLabel(method)} confirmed — order marked Paid by ${user.name}${difference}`,
    },
  });

  await firePurchaseEvent(orderId, user.id);
  refresh(orderId);
}

/**
 * Retry the Purchase event for a PAID order — only to the Pixel(s) that have
 * not yet received it, with the same event ID and the same saved amount.
 * Also recovers sends stranded in SENDING (a crash between claim and result).
 */
export async function retryPurchaseEvent(orderId: string) {
  const { user, order } = await getAuthorizedOrder(orderId);
  if (order.status !== 'PAID') throw new Error('Purchase is only sent for paid orders');
  await firePurchaseEvent(orderId, user.id, { recoverStuck: true });
  refresh(orderId);
}

async function firePurchaseEvent(
  orderId: string,
  userId: string,
  opts: { recoverStuck?: boolean } = {}
) {
  const order = await db.order.findUniqueOrThrow({
    where: { id: orderId },
    include: { product: true, metaDeliveries: { where: { eventName: 'Purchase' } } },
  });
  if (order.status !== 'PAID' || order.paidAmount === null) return;

  // Orders confirmed under the previous workflow already had their Purchase
  // sent at confirmation. Never report the same sale to Meta twice.
  if (order.purchaseEventStatus === 'SENT' && order.metaDeliveries.length === 0) {
    await db.orderEvent.create({
      data: {
        orderId,
        userId,
        type: 'PURCHASE_EVENT_SKIPPED',
        message:
          'Meta Purchase not sent again — it was already sent when this order was confirmed under the previous workflow.',
      },
    });
    return;
  }

  // Stable event_id for the life of the order (dedup key at Meta), shared by
  // every Pixel.
  let eventId = order.purchaseEventId;
  if (!eventId) {
    eventId = newEventId();
    await db.order.update({ where: { id: orderId }, data: { purchaseEventId: eventId } });
  }

  // Pixel(s) credited with this order at submission. Orders placed before
  // multi-Pixel tracking have no snapshot; they came in under the single
  // original Pixel, which is Pixel 1.
  let pixelIds = parseJsonArray<string>(order.metaPixelIds);
  if (order.metaPixelIds === null) {
    const first = (await getMetaPixels()).find((c) => c.slot === 1);
    pixelIds = first && isPixelActive(first) ? [first.pixelId] : [];
  }
  // Pixels already holding a Purchase row stay targeted (for retries).
  pixelIds = Array.from(new Set([...order.metaDeliveries.map((d) => d.pixelId), ...pixelIds]));

  if (pixelIds.length === 0) {
    await db.order.update({
      where: { id: orderId },
      data: {
        purchaseEventStatus: 'SKIPPED',
        purchaseEventError: "No Meta Pixel is assigned to this order's original landing page",
      },
    });
    await db.orderEvent.create({
      data: {
        orderId,
        userId,
        type: 'PURCHASE_EVENT_FAILED',
        message: "Meta Purchase event skipped: no Meta Pixel is assigned to this order's original landing page",
      },
    });
    return;
  }

  const deliveries = await deliverOrderEvent({
    orderId,
    eventName: 'Purchase',
    eventId,
    value: order.paidAmount,
    pixelIds,
    userId,
    recoverStuck: opts.recoverStuck,
    params: {
      eventSourceUrl: order.landingUrl,
      currency: 'NGN',
      contentIds: [order.product.slug],
      contentName: order.productName,
      userData: {
        phone: order.phone,
        ip: order.ip,
        userAgent: order.userAgent,
        fbp: order.fbp,
        fbc: order.fbc,
      },
    },
  });

  // Order-level summary across Pixels (shown in lists; kept for reporting).
  const statuses = deliveries.map((d) => d.status);
  const summary = statuses.every((st) => st === 'SENT')
    ? 'SENT'
    : statuses.includes('SENDING')
      ? 'SENDING'
      : statuses.includes('FAILED')
        ? 'FAILED'
        : statuses.includes('SENT')
          ? 'FAILED' // partly sent — the rest need a retry
          : 'SKIPPED';
  const errors = deliveries
    .filter((d) => d.status !== 'SENT' && d.error)
    .map((d) => `${d.pixelName ?? d.pixelId}: ${d.error}`);
  const lastSent = deliveries
    .map((d) => d.sentAt)
    .filter((d): d is Date => !!d)
    .sort((a, b) => b.getTime() - a.getTime())[0];
  await db.order.update({
    where: { id: orderId },
    data: {
      purchaseEventStatus: summary,
      purchaseEventSentAt: summary === 'SENT' ? lastSent ?? new Date() : null,
      purchaseEventError: errors.length ? errors.join(' · ').slice(0, 2000) : null,
    },
  });
}

/**
 * Move an order along the status workflow (see STATUS_TRANSITIONS): Not
 * Buying, Not Reachable, Failed Delivery or Cancelled. None of these fire a
 * Meta event. Confirming and marking paid have their own actions above.
 */
export async function setOrderStatus(orderId: string, status: string) {
  if (!['NOT_BUYING', 'NOT_REACHABLE', 'FAILED_DELIVERY', 'CANCELLED'].includes(status)) {
    throw new Error('Invalid status');
  }
  const { user, order } = await getAuthorizedOrder(orderId);
  if (order.status === status) return;
  if (!canTransition(order.status, status)) {
    throw new Error(`A ${STATUS_LABELS[order.status]} order cannot be moved to ${STATUS_LABELS[status]}`);
  }
  const moved = await db.order.updateMany({
    where: { id: orderId, status: order.status },
    data: { status },
  });
  if (moved.count === 0) {
    refresh(orderId);
    return; // the order changed in the meantime
  }
  await db.orderEvent.create({
    data: {
      orderId,
      userId: user.id,
      type: 'STATUS_CHANGED',
      message: `Status changed from ${STATUS_LABELS[order.status]} to ${STATUS_LABELS[status]} by ${user.name}`,
    },
  });
  refresh(orderId);
}

export async function addOrderNote(orderId: string, formData: FormData) {
  const { user } = await getAuthorizedOrder(orderId);
  const text = String(formData.get('text') || '').trim();
  if (!text) return;
  await db.orderNote.create({
    data: { orderId, userId: user.id, text: text.slice(0, 2000) },
  });
  await db.orderEvent.create({
    data: {
      orderId,
      userId: user.id,
      type: 'NOTE_ADDED',
      message: `Internal note added by ${user.name}`,
    },
  });
  refresh(orderId);
}

export async function setFollowUp(orderId: string, formData: FormData) {
  const { user } = await getAuthorizedOrder(orderId);
  const dateStr = String(formData.get('date') || '');
  const note = String(formData.get('note') || '').trim();
  const date = new Date(dateStr);
  if (isNaN(date.getTime())) return;
  await db.order.update({
    where: { id: orderId },
    data: { followUpAt: date, followUpNote: note || null },
  });
  await db.orderEvent.create({
    data: {
      orderId,
      userId: user.id,
      type: 'FOLLOW_UP_SET',
      message: `Follow-up set for ${date.toLocaleDateString('en-NG')} by ${user.name}${note ? ` — ${note}` : ''}`,
    },
  });
  refresh(orderId);
}

export async function clearFollowUp(orderId: string) {
  const { user } = await getAuthorizedOrder(orderId);
  await db.order.update({
    where: { id: orderId },
    data: { followUpAt: null, followUpNote: null },
  });
  await db.orderEvent.create({
    data: {
      orderId,
      userId: user.id,
      type: 'FOLLOW_UP_CLEARED',
      message: `Follow-up completed/cleared by ${user.name}`,
    },
  });
  refresh(orderId);
}

/** Log that the order details were copied for entry into the Operations App. */
export async function logCopiedForOps(orderId: string) {
  const { user } = await getAuthorizedOrder(orderId);
  await db.orderEvent.create({
    data: {
      orderId,
      userId: user.id,
      type: 'COPIED_FOR_OPS',
      message: `Order copied for Operations App entry by ${user.name}`,
    },
  });
  refresh(orderId);
}

/** Record that a staff member viewed the order (first view per user). */
export async function logOrderViewed(orderId: string) {
  const user = await requireRole('SUPER_ADMIN', 'SUPPORT');
  const existing = await db.orderEvent.findFirst({
    where: { orderId, userId: user.id, type: 'VIEWED' },
  });
  if (existing) return;
  await db.orderEvent.create({
    data: {
      orderId,
      userId: user.id,
      type: 'VIEWED',
      message: `Order viewed by ${user.name}`,
    },
  });
}
