// Meta Conversions API (server-side events).
//
// Browser Pixel events fire from <MetaPixel/> with an eventID; the matching
// server event is sent here with the same event_id so Meta deduplicates the
// pair. Each call goes to one Pixel with that Pixel's own token and test
// event code (see lib/metaPixels). Purchase has no browser counterpart — it
// fires server-side only, when Support marks an order PAID (see markOrderPaid
// in order actions), guarded per Pixel so it can never be sent twice.

import { createHash, randomUUID } from 'crypto';
import type { MetaPixelConfig } from './metaPixels';

const GRAPH_URL = process.env.META_GRAPH_URL || 'https://graph.facebook.com/v19.0';
// Customers wait on Lead during order submission — never let a slow Meta
// response hold them up for long. A timed-out send is recorded as FAILED.
const SEND_TIMEOUT_MS = 8000;

export type MetaEventName = 'ViewContent' | 'AddToCart' | 'InitiateCheckout' | 'Lead' | 'Purchase';

export type CapiUserData = {
  phone?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
};

export type CapiResult =
  | { status: 'SENT'; detail: string }
  | { status: 'SKIPPED'; reason: string }
  | { status: 'FAILED'; error: string };

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

/** Normalize a Nigerian phone number to E.164 digits before hashing. */
function normalizePhone(phone: string) {
  let digits = phone.replace(/[^0-9]/g, '');
  if (digits.startsWith('0')) digits = '234' + digits.slice(1);
  return digits;
}

export function newEventId() {
  return randomUUID();
}

export type MetaEventParams = {
  eventName: MetaEventName;
  eventId: string;
  eventSourceUrl?: string | null;
  value?: number;
  currency?: string;
  contentIds?: string[];
  contentName?: string;
  numItems?: number;
  userData?: CapiUserData;
};

/** Send one server event to one Pixel. */
export async function sendMetaEvent(
  pixel: Pick<MetaPixelConfig, 'pixelId' | 'accessToken' | 'testEventCode'>,
  params: MetaEventParams
): Promise<CapiResult> {
  if (!pixel.pixelId || !pixel.accessToken) {
    return {
      status: 'SKIPPED',
      reason: `Meta Pixel ${pixel.pixelId || '(no ID)'}: Conversions API access token not configured`,
    };
  }

  const u = params.userData ?? {};
  const user_data: Record<string, unknown> = {};
  if (u.phone) user_data.ph = [sha256(normalizePhone(u.phone))];
  if (u.ip) user_data.client_ip_address = u.ip;
  if (u.userAgent) user_data.client_user_agent = u.userAgent;
  if (u.fbp) user_data.fbp = u.fbp;
  if (u.fbc) user_data.fbc = u.fbc;

  const event: Record<string, unknown> = {
    event_name: params.eventName,
    event_time: Math.floor(Date.now() / 1000),
    event_id: params.eventId,
    action_source: 'website',
    user_data,
  };
  if (params.eventSourceUrl) event.event_source_url = params.eventSourceUrl;

  const custom_data: Record<string, unknown> = {};
  if (params.value !== undefined) custom_data.value = params.value;
  custom_data.currency = params.currency ?? 'NGN';
  if (params.contentIds) {
    custom_data.content_ids = params.contentIds;
    custom_data.content_type = 'product';
  }
  if (params.contentName) custom_data.content_name = params.contentName;
  if (params.numItems !== undefined) custom_data.num_items = params.numItems;
  event.custom_data = custom_data;

  const body: Record<string, unknown> = { data: [event] };
  if (pixel.testEventCode) {
    body.test_event_code = pixel.testEventCode;
  }

  try {
    const res = await fetch(
      `${GRAPH_URL}/${encodeURIComponent(pixel.pixelId)}/events?access_token=${encodeURIComponent(pixel.accessToken)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      }
    );
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return {
        status: 'FAILED',
        error: `Meta API ${res.status}: ${text.slice(0, 500)}`,
      };
    }

    // Capture Meta's receipt: events_received proves the event was recorded,
    // and fbtrace_id is Meta's own reference for this delivery (their support
    // can look it up). Both go into the order timeline.
    const receipt = (await res.json().catch(() => ({}))) as {
      events_received?: number;
      fbtrace_id?: string;
    };
    if (receipt.events_received !== undefined && receipt.events_received < 1) {
      return {
        status: 'FAILED',
        error: `Meta accepted the request but recorded 0 events (fbtrace_id ${receipt.fbtrace_id ?? 'n/a'})`,
      };
    }
    const testWarning = pixel.testEventCode
      ? ` — TEST MODE (test_event_code "${pixel.testEventCode}"): visible ONLY in Events Manager → Test Events tab, NOT counted as a real conversion. Clear this Pixel's Test Event Code in Admin → Settings for live tracking.`
      : '';
    return {
      status: 'SENT',
      detail: `events_received=${receipt.events_received ?? 'n/a'}, fbtrace_id=${receipt.fbtrace_id ?? 'n/a'}${testWarning}`,
    };
  } catch (err) {
    return { status: 'FAILED', error: String(err).slice(0, 500) };
  }
}

/** Send the same event (same event_id) to several Pixels in parallel. */
export async function sendMetaEventToPixels(
  pixels: Pick<MetaPixelConfig, 'pixelId' | 'accessToken' | 'testEventCode'>[],
  params: MetaEventParams
) {
  return Promise.all(
    pixels.map(async (pixel) => ({ pixel, result: await sendMetaEvent(pixel, params) }))
  );
}
