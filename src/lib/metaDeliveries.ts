// Per-Pixel delivery of an order's server events (Lead, Purchase).
//
// Each (order, event, Pixel) gets one MetaEventDelivery row. The row is the
// send claim: it moves NOT_SENT/FAILED/SKIPPED → SENDING atomically, so
// double-clicks or concurrent requests can never send the same event to the
// same Pixel twice, and a Pixel that already received it is never re-sent.
// The event_id and value are fixed when the row is created, so retries always
// resend the identical event.

import { db } from './db';
import { sendMetaEvent, type MetaEventParams } from './meta';
import { getMetaPixels } from './metaPixels';

export type OrderEventName = 'Lead' | 'Purchase';

export async function deliverOrderEvent(opts: {
  orderId: string;
  eventName: OrderEventName;
  eventId: string;
  value: number;
  pixelIds: string[];
  params: Omit<MetaEventParams, 'eventName' | 'eventId' | 'value'>;
  userId?: string | null;
  /** Also reclaim rows stuck in SENDING (crash between claim and result). */
  recoverStuck?: boolean;
}) {
  const configs = await getMetaPixels();
  const pixelIds = Array.from(new Set(opts.pixelIds.filter(Boolean)));

  for (const pixelId of pixelIds) {
    try {
      await db.metaEventDelivery.upsert({
        where: {
          orderId_eventName_pixelId: { orderId: opts.orderId, eventName: opts.eventName, pixelId },
        },
        create: {
          orderId: opts.orderId,
          eventName: opts.eventName,
          eventId: opts.eventId,
          pixelId,
          value: opts.value,
          currency: opts.params.currency ?? 'NGN',
        },
        update: {},
      });
    } catch (err: any) {
      // A concurrent request created the same row first — that's fine.
      if (err?.code !== 'P2002') throw err;
    }
  }

  const rows = await db.metaEventDelivery.findMany({
    where: { orderId: opts.orderId, eventName: opts.eventName, pixelId: { in: pixelIds } },
  });
  const claimable = opts.recoverStuck
    ? ['NOT_SENT', 'FAILED', 'SKIPPED', 'SENDING']
    : ['NOT_SENT', 'FAILED', 'SKIPPED'];

  await Promise.all(
    rows.map(async (row) => {
      const claim = await db.metaEventDelivery.updateMany({
        where: { id: row.id, status: { in: claimable } },
        data: { status: 'SENDING', attempts: { increment: 1 } },
      });
      if (claim.count === 0) return; // already sent, or being sent right now

      const config = configs.find((c) => c.pixelId === row.pixelId && c.enabled);
      const result = config
        ? await sendMetaEvent(config, {
            ...opts.params,
            eventName: opts.eventName,
            eventId: row.eventId,
            value: row.value ?? undefined,
            currency: row.currency,
          })
        : ({
            status: 'SKIPPED',
            reason: `Meta Pixel ${row.pixelId} is no longer configured or is switched off in Settings`,
          } as const);
      const label = config ? `${config.name} (${row.pixelId})` : row.pixelId;

      if (result.status === 'SENT') {
        await db.metaEventDelivery.update({
          where: { id: row.id },
          data: {
            status: 'SENT',
            sentAt: new Date(),
            detail: result.detail,
            error: null,
            pixelName: config?.name,
            testEventCode: config?.testEventCode || null,
          },
        });
      } else {
        await db.metaEventDelivery.update({
          where: { id: row.id },
          data: {
            status: result.status,
            error: result.status === 'SKIPPED' ? result.reason : result.error,
            pixelName: config?.name ?? row.pixelName,
          },
        });
      }

      const sent = result.status === 'SENT';
      await db.orderEvent.create({
        data: {
          orderId: opts.orderId,
          userId: opts.userId ?? null,
          type: `${opts.eventName.toUpperCase()}_EVENT_${sent ? 'SENT' : 'FAILED'}`,
          message: sent
            ? `Meta ${opts.eventName} event sent to ${label} — value ₦${(row.value ?? 0).toLocaleString('en-NG')} (event_id ${row.eventId}; ${result.detail})`
            : `Meta ${opts.eventName} event ${result.status.toLowerCase()} for ${label}: ${
                result.status === 'SKIPPED' ? result.reason : result.error
              }`,
        },
      });
    })
  );

  return db.metaEventDelivery.findMany({
    where: { orderId: opts.orderId, eventName: opts.eventName },
    orderBy: { createdAt: 'asc' },
  });
}
