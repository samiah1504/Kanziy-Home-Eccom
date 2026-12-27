import { notFound } from 'next/navigation';
import Link from 'next/link';
import { requireRole, accessibleSalesPageIds } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings, whatsappLink } from '@/lib/settings';
import { getMetaPixels } from '@/lib/metaPixels';
import {
  deliveryPreferenceLabel, formatNaira, parseJsonArray, paymentMethodLabel, STATUS_LABELS, STATUS_STYLES, STATUS_TRANSITIONS,
} from '@/lib/utils';
import {
  addOrderNote, clearFollowUp, confirmCartOrders, confirmOrder, retryPurchaseEvent,
  setFollowUp, setOrderStatus,
} from '../actions';
import CopyForOps from './CopyForOps';
import MarkPaidDialog from './MarkPaidDialog';
import ConfirmAllButton from './ConfirmAllButton';

// Secondary status buttons (Confirmed and Mark as Paid have their own).
const STATUS_BUTTONS: Record<string, { label: string; className: string }> = {
  NOT_BUYING: { label: 'Not Buying', className: 'border-gray-300 text-gray-700 hover:bg-gray-100' },
  NOT_REACHABLE: { label: 'Not Reachable', className: 'border-amber-300 text-amber-800 hover:bg-amber-50' },
  FAILED_DELIVERY: { label: 'Failed Delivery', className: 'border-orange-300 text-orange-800 hover:bg-orange-50' },
  CANCELLED: { label: 'Cancelled', className: 'border-red-300 text-red-700 hover:bg-red-50' },
};

const DELIVERY_STYLES: Record<string, string> = {
  SENT: 'text-green-700',
  FAILED: 'text-red-700',
  SENDING: 'text-amber-700',
};

export const dynamic = 'force-dynamic';

export default async function OrderDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const user = await requireRole('SUPER_ADMIN', 'SUPPORT');
  const order = await db.order.findUnique({
    where: { id: params.id },
    include: {
      product: true,
      salesPage: { select: { slug: true } },
      confirmedBy: { select: { name: true } },
      paidBy: { select: { name: true } },
      metaDeliveries: { orderBy: [{ eventName: 'asc' }, { createdAt: 'asc' }] },
      notes: { include: { user: { select: { name: true } } }, orderBy: { createdAt: 'desc' } },
    },
  });
  if (!order) notFound();

  const pageIds = await accessibleSalesPageIds(user);
  if (pageIds !== null && (!order.salesPageId || !pageIds.includes(order.salesPageId))) {
    notFound();
  }

  // Automatic timeline: record first view by this staff member (before the
  // events query so it appears on this very render).
  const viewed = await db.orderEvent.findFirst({
    where: { orderId: order.id, userId: user.id, type: 'VIEWED' },
  });
  if (!viewed) {
    await db.orderEvent.create({
      data: {
        orderId: order.id,
        userId: user.id,
        type: 'VIEWED',
        message: `Order viewed by ${user.name}`,
      },
    });
  }

  const [events, settings, metaPixels, groupOrders] = await Promise.all([
    db.orderEvent.findMany({
      where: { orderId: order.id },
      orderBy: { createdAt: 'asc' },
    }),
    getSettings(),
    getMetaPixels(),
    // Cart checkout: every order from the same checkout (one per product).
    order.checkoutGroup
      ? db.order.findMany({
          where: { checkoutGroup: order.checkoutGroup },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
          select: {
            id: true, ref: true, productName: true, selectedColor: true, quantity: true,
            totalValue: true, status: true, salesPageId: true, leadEventId: true,
          },
        })
      : Promise.resolve([]),
  ]);
  const isCartOrder = groupOrders.length > 0;
  const groupPosition = groupOrders.findIndex((o) => o.id === order.id) + 1;
  const canOpen = (salesPageId: string | null) =>
    pageIds === null || (!!salesPageId && pageIds.includes(salesPageId));
  // Products the customer still wants (cancelled ones left out of the message).
  const activeGroupOrders = groupOrders.filter((o) => !['CANCELLED', 'NOT_BUYING'].includes(o.status));
  const leadOrder = groupOrders.find((o) => o.leadEventId);
  // "Confirm All": products still awaiting confirmation that this staff member can open.
  const pendingGroupOrders = groupOrders.filter(
    (o) => ['NEW', 'NOT_REACHABLE'].includes(o.status) && canOpen(o.salesPageId)
  );

  const nextStatuses = STATUS_TRANSITIONS[order.status] ?? [];
  const purchaseDeliveries = order.metaDeliveries.filter((d) => d.eventName === 'Purchase');
  const leadDeliveries = order.metaDeliveries.filter((d) => d.eventName === 'Lead');
  const creditedPixelIds = parseJsonArray<string>(order.metaPixelIds);
  const pixelName = (id: string) => metaPixels.find((c) => c.pixelId === id)?.name ?? 'Pixel';
  const testModePixels = metaPixels.filter(
    (c) => c.testEventCode && (creditedPixelIds.includes(c.pixelId) || (order.metaPixelIds === null && c.slot === 1))
  );

  const deliveryLabel = deliveryPreferenceLabel(order.deliveryPreference);
  const deliveryLine =
    order.deliveryPreference && order.deliveryPreference !== 'ASAP'
      ? `You asked for delivery on ${deliveryLabel}.`
      : null;

  // Pre-filled confirmation message for the "WhatsApp Customer" button.
  // Cart orders with several products get one message listing all of them.
  const customerWhatsappMessage = isCartOrder && activeGroupOrders.length > 1
    ? [
        `Hello ${order.customerName.trim()},`,
        '',
        `You recently placed an order through ${settings.siteName} for:`,
        ...activeGroupOrders.map(
          (o) => `• ${o.quantity > 1 ? `${o.quantity} × ` : ''}${o.productName}${o.selectedColor ? ` (Colour: ${o.selectedColor})` : ''}`
        ),
        '',
        `Please confirm that you are still ready to receive the products and pay ${formatNaira(
          activeGroupOrders.reduce((sum, o) => sum + o.totalValue, 0)
        )} on delivery.`,
        ...(deliveryLine ? ['', deliveryLine] : []),
      ].join('\n')
    : [
    `Hello ${order.customerName.trim()},`,
    '',
    `You recently placed an order for ${order.quantity > 1 ? `${order.quantity} × ` : ''}${order.productName}${
      order.selectedColor ? ` (Colour: ${order.selectedColor})` : ''
    } through ${settings.siteName}.`,
    '',
    `Please confirm that you are still ready to receive the product and pay ${formatNaira(order.totalValue)} on delivery.`,
    ...(deliveryLine ? ['', deliveryLine] : []),
  ].join('\n');

  const opsText = [
    `KANZIY ORDER — ${order.ref}`,
    isCartOrder
      ? `Cart checkout (${groupPosition} of ${groupOrders.length}) — deliver together with: ${groupOrders
          .filter((o) => o.id !== order.id)
          .map((o) => `${o.ref} ${o.productName}`)
          .join('; ')}`
      : null,
    `Product: ${order.productName}`,
    order.selectedColor ? `Colour: ${order.selectedColor}` : null,
    `Quantity: ${order.quantity}`,
    `Unit Price: ${formatNaira(order.unitPrice)}`,
    `Order Value: ${formatNaira(order.totalValue)}`,
    `Customer: ${order.customerName}`,
    `Phone: ${order.phone}`,
    order.whatsapp ? `WhatsApp: ${order.whatsapp}` : null,
    `Address: ${order.address}${order.city ? `, ${order.city}` : ''}, ${order.state}`,
    deliveryLabel ? `Delivery Wanted: ${deliveryLabel}` : null,
    order.customerNote ? `Customer Note: ${order.customerNote}` : null,
    order.confirmedAt ? `Confirmed: ${order.confirmedAt.toLocaleString('en-NG')}` : null,
    order.paidAt && order.paidAmount !== null
      ? `Paid: ${formatNaira(order.paidAmount)} by ${paymentMethodLabel(order.paymentMethod)} (${order.paidAt.toLocaleString('en-NG')})`
      : null,
  ].filter(Boolean).join('\n');

  const fmt = (d: Date) =>
    d.toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/admin/orders" className="text-sm text-gray-500 hover:text-gold">← Orders</Link>
          <h1 className="text-2xl font-bold text-navy">
            {order.ref}
            <span className={`ml-3 rounded-full border px-3 py-1 align-middle text-sm font-medium ${STATUS_STYLES[order.status]}`}>
              {STATUS_LABELS[order.status]}
            </span>
            {isCartOrder && (
              <span className="ml-2 rounded-full border border-navy/20 bg-navy/5 px-3 py-1 align-middle text-sm font-medium text-navy">
                Cart order · {groupPosition} of {groupOrders.length}
              </span>
            )}
          </h1>
        </div>
        <p className="text-sm text-gray-500">Submitted {fmt(order.createdAt)}</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left: customer + order + source */}
        <div className="space-y-6 lg:col-span-2">
          {isCartOrder && (
            <div className="admin-card border-navy/20">
              <h2 className="mb-1 text-xs font-bold uppercase tracking-wide text-gold">Cart Checkout — {groupOrders.length} Products</h2>
              <p className="mb-3 text-xs text-gray-500">
                The customer ordered these together in one checkout. Each product is its own order with its own status
                and payment, so confirm and mark each one paid separately. One call can confirm them all.
              </p>
              <table className="w-full text-sm">
                <tbody>
                  {groupOrders.map((o) => (
                    <tr key={o.id} className={`border-t border-gray-100 ${o.id === order.id ? 'bg-cream/70' : ''}`}>
                      <td className="py-2 pr-3 font-semibold">
                        {o.id === order.id ? (
                          <span className="text-navy">{o.ref} (this order)</span>
                        ) : canOpen(o.salesPageId) ? (
                          <Link href={`/admin/orders/${o.id}`} className="text-navy underline hover:text-gold">{o.ref}</Link>
                        ) : (
                          <span className="text-gray-500">{o.ref}</span>
                        )}
                      </td>
                      <td className="py-2 pr-3">
                        {o.productName}
                        {o.selectedColor ? <span className="text-gold"> — {o.selectedColor}</span> : ''} × {o.quantity}
                      </td>
                      <td className="py-2 pr-3 font-medium">{formatNaira(o.totalValue)}</td>
                      <td className="py-2 text-right">
                        <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[o.status]}`}>
                          {STATUS_LABELS[o.status]}
                        </span>
                      </td>
                    </tr>
                  ))}
                  <tr className="border-t border-gray-200">
                    <td colSpan={2} className="py-2 text-right text-xs uppercase text-gray-500">Checkout total</td>
                    <td colSpan={2} className="py-2 font-bold text-navy">{formatNaira(groupOrders.reduce((sum, o) => sum + o.totalValue, 0))}</td>
                  </tr>
                </tbody>
              </table>
              {pendingGroupOrders.length > 0 && groupOrders.length > 1 && (
                <form action={confirmCartOrders.bind(null, order.id)} className="mt-4 border-t border-gray-100 pt-4">
                  <ConfirmAllButton count={pendingGroupOrders.length} refs={pendingGroupOrders.map((o) => o.ref)} />
                  <p className="mt-2 text-xs text-gray-500">
                    Confirms every product above that is still New Order or Not Reachable. Products marked Not Buying,
                    Cancelled, Failed Delivery or Paid are left as they are. Mark each one paid separately on delivery.
                  </p>
                </form>
              )}
            </div>
          )}
          <div className="grid gap-6 md:grid-cols-2">
            <div className="admin-card">
              <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gold">Customer</h2>
              <dl className="space-y-1.5 text-sm">
                <div><dt className="inline text-gray-500">Name: </dt><dd className="inline font-semibold text-navy">{order.customerName}</dd></div>
                <div><dt className="inline text-gray-500">Phone: </dt><dd className="inline font-medium">{order.phone}</dd></div>
                {order.whatsapp && <div><dt className="inline text-gray-500">WhatsApp: </dt><dd className="inline">{order.whatsapp}</dd></div>}
                <div><dt className="inline text-gray-500">Address: </dt><dd className="inline">{order.address}{order.city ? `, ${order.city}` : ''}, {order.state}</dd></div>
                {order.customerNote && <div><dt className="inline text-gray-500">Customer note: </dt><dd className="inline">{order.customerNote}</dd></div>}
              </dl>
              <div className="mt-4 flex gap-2">
                <a href={`tel:${order.phone}`} className="btn-navy flex-1 py-2 text-xs">Call Customer</a>
                <a
                  href={whatsappLink(order.whatsapp || order.phone, customerWhatsappMessage)}
                  target="_blank" rel="noopener noreferrer"
                  className="btn-gold flex-1 py-2 text-xs"
                >
                  WhatsApp Customer
                </a>
              </div>
            </div>

            <div className="admin-card">
              <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gold">Order</h2>
              <dl className="space-y-1.5 text-sm">
                <div><dt className="inline text-gray-500">Product: </dt><dd className="inline font-semibold text-navy">{order.productName}</dd></div>
                {order.selectedColor && (
                  <div>
                    <dt className="inline text-gray-500">Selected colour: </dt>
                    <dd className="inline rounded bg-gold/15 px-2 py-0.5 font-semibold text-navy">{order.selectedColor}</dd>
                  </div>
                )}
                <div><dt className="inline text-gray-500">Quantity: </dt><dd className="inline">{order.quantity}</dd></div>
                {deliveryLabel && (
                  <div>
                    <dt className="inline text-gray-500">Delivery wanted: </dt>
                    <dd className={`inline font-semibold ${order.deliveryPreference === 'ASAP' ? 'text-navy' : 'rounded bg-gold/15 px-2 py-0.5 text-navy'}`}>
                      {deliveryLabel}
                    </dd>
                  </div>
                )}
                <div><dt className="inline text-gray-500">Unit price: </dt><dd className="inline">{formatNaira(order.unitPrice)}</dd></div>
                <div><dt className="inline text-gray-500">Total: </dt><dd className="inline text-lg font-bold text-navy">{formatNaira(order.totalValue)}</dd></div>
                {order.confirmedBy && (
                  <div><dt className="inline text-gray-500">Confirmed by: </dt><dd className="inline">{order.confirmedBy.name} · {order.confirmedAt ? fmt(order.confirmedAt) : ''}</dd></div>
                )}
              </dl>
              {order.paidAmount !== null && (
                <>
                  <h2 className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-gold">Payment</h2>
                  <dl className="space-y-1.5 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm">
                    <div><dt className="inline text-gray-600">Amount collected: </dt><dd className="inline text-lg font-bold text-emerald-800">{formatNaira(order.paidAmount)}</dd></div>
                    <div><dt className="inline text-gray-600">Original order value: </dt><dd className="inline">{formatNaira(order.totalValue)}</dd></div>
                    {order.paidAmount !== order.totalValue && (
                      <div>
                        <dt className="inline text-gray-600">Difference: </dt>
                        <dd className="inline text-amber-800">
                          {order.paidAmount < order.totalValue ? '−' : '+'}{formatNaira(Math.abs(order.totalValue - order.paidAmount))}
                        </dd>
                      </div>
                    )}
                    <div><dt className="inline text-gray-600">Payment method: </dt><dd className="inline">{paymentMethodLabel(order.paymentMethod)}</dd></div>
                    <div>
                      <dt className="inline text-gray-600">Confirmed by: </dt>
                      <dd className="inline">{order.paidBy?.name ?? 'Staff'}{order.paidAt ? ` · ${fmt(order.paidAt)}` : ''}</dd>
                    </div>
                  </dl>
                </>
              )}
              <h2 className="mb-2 mt-4 text-xs font-bold uppercase tracking-wide text-gold">Source</h2>
              <dl className="space-y-1.5 text-sm">
                <div><dt className="inline text-gray-500">Sales page: </dt>
                  <dd className="inline">
                    {order.salesPage ? (
                      <a href={`/products/${order.salesPage.slug}`} target="_blank" className="text-navy underline hover:text-gold">/products/{order.salesPage.slug}</a>
                    ) : '—'}
                  </dd>
                </div>
                <div><dt className="inline text-gray-500">Traffic source: </dt><dd className="inline capitalize">{order.trafficSource ?? '—'}</dd></div>
                {order.utmCampaign && <div><dt className="inline text-gray-500">Campaign: </dt><dd className="inline">{order.utmCampaign}</dd></div>}
                {order.utmMedium && <div><dt className="inline text-gray-500">Medium: </dt><dd className="inline">{order.utmMedium}</dd></div>}
                {order.utmContent && <div><dt className="inline text-gray-500">Ad content: </dt><dd className="inline">{order.utmContent}</dd></div>}
              </dl>
            </div>
          </div>

          {/* Internal notes */}
          <div className="admin-card">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gold">Internal Notes</h2>
            <form action={addOrderNote.bind(null, order.id)} className="mb-4 flex gap-2">
              <input className="input" name="text" placeholder="Add an internal note (never shown to the customer)…" required />
              <button type="submit" className="btn-navy whitespace-nowrap py-2">Add Note</button>
            </form>
            {order.notes.length === 0 ? (
              <p className="text-sm text-gray-500">No notes yet.</p>
            ) : (
              <ul className="space-y-3">
                {order.notes.map((n) => (
                  <li key={n.id} className="rounded-md bg-cream p-3 text-sm">
                    <p className="text-charcoal">{n.text}</p>
                    <p className="mt-1 text-xs text-gray-500">{n.user?.name ?? 'Staff'} · {fmt(n.createdAt)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Activity timeline */}
          <div className="admin-card">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gold">Activity Timeline</h2>
            <ol className="space-y-2 border-l-2 border-gray-100 pl-4">
              {events.map((e) => (
                <li key={e.id} className="relative text-sm">
                  <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-gold" aria-hidden />
                  <span className="text-gray-500">{fmt(e.createdAt)}</span>
                  {' — '}
                  <span className="text-charcoal">{e.message}</span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Right: actions */}
        <div className="space-y-6">
          <div className="admin-card">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gold">Actions</h2>
            <div className="space-y-2">
              {nextStatuses.length === 0 && (
                <p className="rounded-md bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
                  ✓ Paid — this order is complete.
                </p>
              )}
              {nextStatuses.includes('CONFIRMED') && (
                <form action={confirmOrder.bind(null, order.id)}>
                  <button
                    type="submit"
                    className="w-full rounded-md bg-green-600 px-4 py-3 text-sm font-bold uppercase tracking-wide text-white hover:bg-green-700"
                  >
                    Confirmed
                  </button>
                </form>
              )}
              {nextStatuses.includes('PAID') && (
                <MarkPaidDialog orderId={order.id} productName={order.productName} orderValue={order.totalValue} />
              )}
              {nextStatuses
                .filter((st) => STATUS_BUTTONS[st])
                .map((st) => (
                  <form key={st} action={setOrderStatus.bind(null, order.id, st)}>
                    <button
                      type="submit"
                      className={`w-full rounded-md border px-4 py-2.5 text-sm font-semibold ${STATUS_BUTTONS[st].className}`}
                    >
                      {STATUS_BUTTONS[st].label}
                    </button>
                  </form>
                ))}
            </div>
            {order.status === 'CONFIRMED' && (
              <p className="mt-3 text-xs text-gray-400">
                Mark as Paid once the customer has paid. Only that sends the Purchase event to Meta.
              </p>
            )}
          </div>

          {/* Meta events state */}
          <div className="admin-card">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gold">Meta Purchase Event</h2>
            {testModePixels.length > 0 && (
              <p className="mb-3 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
                ⚠ <strong>Test Event Code is active</strong> for {testModePixels.map((c) => c.name).join(', ')} in
                Settings. Their server events (including Purchase) go only to the Test Events tab in Events Manager
                and are NOT counted as real conversions.
              </p>
            )}
            {order.status !== 'PAID' ? (
              <p className="text-sm text-gray-600">
                {order.purchaseEventStatus === 'SENT'
                  ? 'Already sent when this order was confirmed (previous workflow).'
                  : 'Not sent — Purchase is sent only when the order is marked Paid.'}
              </p>
            ) : purchaseDeliveries.length === 0 ? (
              <p className="text-sm">
                Status:{' '}
                <span className={`font-semibold ${DELIVERY_STYLES[order.purchaseEventStatus] ?? 'text-gray-600'}`}>
                  {order.purchaseEventStatus.replace('_', ' ')}
                </span>
                {order.purchaseEventSentAt && (
                  <span className="block text-xs text-gray-500">Sent {fmt(order.purchaseEventSentAt)}</span>
                )}
              </p>
            ) : (
              <ul className="space-y-2">
                {purchaseDeliveries.map((d) => (
                  <li key={d.id} className="rounded-md bg-gray-50 p-2 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-navy">{d.pixelName ?? pixelName(d.pixelId)}</span>
                      <span className={`text-xs font-semibold ${DELIVERY_STYLES[d.status] ?? 'text-gray-600'}`}>
                        {d.status.replace('_', ' ')}
                      </span>
                    </div>
                    <p className="text-xs text-gray-500">
                      Pixel {d.pixelId} · {formatNaira(d.value ?? 0)} {d.currency}
                      {d.sentAt ? ` · sent ${fmt(d.sentAt)}` : ''}
                    </p>
                    {d.status !== 'SENT' && d.error && (
                      <p className="mt-1 rounded bg-red-50 p-1.5 text-xs text-red-700">{d.error}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {order.status === 'PAID' && purchaseDeliveries.length === 0 && order.purchaseEventError && (
              <p className="mt-2 rounded bg-red-50 p-2 text-xs text-red-700">{order.purchaseEventError}</p>
            )}
            {order.status === 'PAID' &&
              ['FAILED', 'SKIPPED', 'SENDING', 'NOT_SENT'].includes(order.purchaseEventStatus) && (
                <form action={retryPurchaseEvent.bind(null, order.id)} className="mt-3">
                  <button type="submit" className="btn-navy w-full py-2 text-xs">
                    {order.purchaseEventStatus === 'SENDING' ? 'Resend Purchase Event' : 'Retry Purchase Event'}
                  </button>
                </form>
              )}
            <p className="mt-3 text-xs text-gray-400">
              Purchase is sent only when the order is marked Paid, with the amount collected, once per Pixel.
              A retry only goes to Pixels that have not received it.
            </p>
            {isCartOrder && leadDeliveries.length === 0 && leadOrder && leadOrder.id !== order.id && (
              <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">
                Lead: one Lead was sent for the whole cart checkout, recorded on order {leadOrder.ref}.
              </p>
            )}
            {leadDeliveries.length > 0 && (
              <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-500">
                Lead:{' '}
                {leadDeliveries
                  .map((d) => `${d.pixelName ?? pixelName(d.pixelId)} — ${d.status.toLowerCase().replace('_', ' ')}`)
                  .join(' · ')}
              </p>
            )}
          </div>

          {/* Follow-up */}
          <div className="admin-card">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gold">Follow-Up</h2>
            {order.followUpAt ? (
              <div className="space-y-2 text-sm">
                <p>
                  Due{' '}
                  <span className="font-semibold text-navy">
                    {order.followUpAt.toLocaleDateString('en-NG', { weekday: 'short', day: 'numeric', month: 'short' })}
                  </span>
                  {order.followUpNote ? ` — ${order.followUpNote}` : ''}
                </p>
                <form action={clearFollowUp.bind(null, order.id)}>
                  <button type="submit" className="btn-outline w-full py-2 text-xs">Mark Follow-Up Done</button>
                </form>
              </div>
            ) : (
              <form action={setFollowUp.bind(null, order.id)} className="space-y-2">
                <input className="input" type="date" name="date" required />
                <input className="input" name="note" placeholder="Reason (optional)" />
                <button type="submit" className="btn-navy w-full py-2 text-xs">Set Follow-Up</button>
              </form>
            )}
          </div>

          {/* Operations handoff */}
          <div className="admin-card">
            <h2 className="mb-3 text-xs font-bold uppercase tracking-wide text-gold">Operations App Handoff</h2>
            <pre className="mb-3 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-gray-50 p-3 text-xs text-charcoal">{opsText}</pre>
            <CopyForOps orderId={order.id} text={opsText} />
          </div>
        </div>
      </div>
    </div>
  );
}
