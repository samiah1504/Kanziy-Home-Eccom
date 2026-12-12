'use client';

// Loads this page's Meta Pixel(s), fires PageView (+ ViewContent on sales
// pages), and mirrors ViewContent to the server (/api/track) with the same
// eventID so the Conversions API copy deduplicates against the browser event.
// Also records the sales-page view count and captures ad attribution into
// sessionStorage.

import { useEffect } from 'react';
import { captureAttribution, getAttribution } from './attribution';
import { setPagePixels, trackPixelEvent } from './pixel';

export default function MetaPixel({
  pixelIds,
  product,
}: {
  pixelIds: string[];
  product?: {
    id: string;
    slug: string;
    salesPageId: string;
    price: number;
    name: string;
  };
}) {
  useEffect(() => {
    captureAttribution();
    setPagePixels(pixelIds);
    trackPixelEvent('PageView');

    if (product) {
      const eventId = crypto.randomUUID();
      trackPixelEvent(
        'ViewContent',
        {
          content_ids: [product.slug],
          content_name: product.name,
          content_type: 'product',
          value: product.price,
          currency: 'NGN',
        },
        eventId
      );
      // Server side: count the view + send CAPI ViewContent (same event id).
      const { fbp, fbc } = getAttribution();
      fetch('/api/track', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: 'ViewContent',
          salesPageId: product.salesPageId,
          slug: product.slug,
          eventId,
          url: window.location.href,
          fbp,
          fbc,
        }),
        keepalive: true,
      }).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
