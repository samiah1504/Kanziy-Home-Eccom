// Browser Meta Pixel helpers, shared by <MetaPixel/> and the order form.
//
// Each page loads only the Pixel(s) assigned to it, and every event is sent
// with trackSingle to exactly those Pixels. A plain fbq('track') would go to
// every Pixel initialised so far in the tab — after client-side navigation
// from one page to another that would leak events into the previous page's
// Pixel. Automatic events (autoConfig) are off for the same reason.

declare global {
  interface Window {
    fbq?: (...args: unknown[]) => void;
    _fbq?: unknown;
  }
}

const initialised = new Set<string>();
let pagePixelIds: string[] = [];

function loadScript() {
  if (window.fbq) return;
  const fbq: any = function (...args: unknown[]) {
    // eslint-disable-next-line prefer-spread
    fbq.callMethod ? fbq.callMethod.apply(fbq, args) : fbq.queue.push(args);
  };
  fbq.push = fbq;
  fbq.loaded = true;
  fbq.version = '2.0';
  fbq.queue = [];
  window.fbq = fbq;
  window._fbq = fbq;
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.appendChild(script);
}

/** Load and initialise this page's Pixels; later events go only to them. */
export function setPagePixels(pixelIds: string[]) {
  pagePixelIds = pixelIds;
  if (pixelIds.length === 0) return;
  loadScript();
  for (const id of pixelIds) {
    if (initialised.has(id)) continue;
    window.fbq?.('set', 'autoConfig', false, id);
    window.fbq?.('init', id);
    initialised.add(id);
  }
}

/** Pixel IDs loaded on the current page. */
export function currentPagePixelIds() {
  return pagePixelIds;
}

/**
 * Send a browser event to the current page's Pixels — or, with `onlyTo`, to
 * just those of them that are also in that list.
 */
export function trackPixelEvent(
  eventName: string,
  data?: Record<string, unknown>,
  eventId?: string,
  onlyTo?: string[]
) {
  const targets = onlyTo ? pagePixelIds.filter((id) => onlyTo.includes(id)) : pagePixelIds;
  for (const id of targets) {
    window.fbq?.('trackSingle', id, eventName, data ?? {}, eventId ? { eventID: eventId } : undefined);
  }
}
