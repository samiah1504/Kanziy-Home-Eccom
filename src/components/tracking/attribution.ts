// Client-side attribution capture.
//
// On landing we persist UTM/click IDs in sessionStorage so they survive
// navigation to the order form and are attached to the resulting order.

export type Attribution = {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  fbclid?: string;
  gclid?: string;
  fbp?: string;
  fbc?: string;
  landingUrl?: string;
  referrer?: string;
};

const KEY = 'kanziy_attribution';

function readCookie(name: string): string | undefined {
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : undefined;
}

const AD_KEYS = ['utmSource', 'utmMedium', 'utmCampaign', 'utmContent', 'utmTerm', 'fbclid', 'gclid'] as const;

function hasAdParams(a: Attribution) {
  return AD_KEYS.some((k) => !!a[k]);
}

/**
 * First-touch attribution for the session: the first page visited (and its
 * ad parameters) is kept for the whole order journey, so later page visits
 * never overwrite it. The one exception is a session that began without any
 * ad parameters and then arrives from an ad: that ad click becomes the
 * attribution, since it is the visitor's first advertising touch.
 */
export function captureAttribution() {
  try {
    const params = new URLSearchParams(window.location.search);
    const existing: Attribution = JSON.parse(
      sessionStorage.getItem(KEY) || '{}'
    );
    const incoming: Attribution = {
      utmSource: params.get('utm_source') || undefined,
      utmMedium: params.get('utm_medium') || undefined,
      utmCampaign: params.get('utm_campaign') || undefined,
      utmContent: params.get('utm_content') || undefined,
      utmTerm: params.get('utm_term') || undefined,
      fbclid: params.get('fbclid') || undefined,
      gclid: params.get('gclid') || undefined,
      landingUrl: window.location.href,
      referrer: document.referrer || undefined,
    };
    const firstVisit = !existing.landingUrl;
    if (firstVisit || (!hasAdParams(existing) && hasAdParams(incoming))) {
      sessionStorage.setItem(KEY, JSON.stringify(incoming));
    }
  } catch {
    // storage unavailable — attribution is best-effort
  }
}

export function getAttribution(): Attribution {
  let stored: Attribution = {};
  try {
    stored = JSON.parse(sessionStorage.getItem(KEY) || '{}');
  } catch {
    // ignore
  }
  // _fbp/_fbc cookies are set by the Meta Pixel — read live at submit time.
  try {
    stored.fbp = readCookie('_fbp') || stored.fbp;
    stored.fbc = readCookie('_fbc') || stored.fbc;
    if (!stored.fbc && stored.fbclid) {
      stored.fbc = `fb.1.${Date.now()}.${stored.fbclid}`;
    }
  } catch {
    // ignore
  }
  return stored;
}
