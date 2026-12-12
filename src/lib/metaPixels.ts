// Meta Pixel configuration — up to MAX_PIXELS independent Pixels, each with
// its own Conversions API token and test event code, assigned to the main
// website and/or individual sales pages.
//
// Stored as JSON under the "metaPixels" Setting. Until that is first saved,
// the single legacy Pixel (metaPixelId / metaCapiToken / metaTestEventCode
// settings, or their env vars) is served as Pixel 1 on every page, so
// tracking behaves exactly as before the multi-Pixel upgrade.
//
// Server-only: configs carry access tokens. Pages pass just Pixel IDs to the
// browser.

import { db } from './db';
import { getSettings, saveSettings } from './settings';
import { parseJsonArray } from './utils';

export const MAX_PIXELS = 4;
const SETTING_KEY = 'metaPixels';

export type MetaPixelConfig = {
  slot: number; // 1..MAX_PIXELS
  name: string;
  pixelId: string;
  accessToken: string;
  testEventCode: string;
  enabled: boolean;
  mainSite: boolean; // homepage and other non-sales pages
  allSalesPages: boolean; // every sales page, including ones created later
  salesPageIds: string[];
};

function emptySlot(slot: number): MetaPixelConfig {
  return {
    slot,
    name: `Pixel ${slot}`,
    pixelId: '',
    accessToken: '',
    testEventCode: '',
    enabled: true,
    mainSite: false,
    allSalesPages: false,
    salesPageIds: [],
  };
}

/** All Pixel slots (always MAX_PIXELS entries, empty slots included). */
export async function getMetaPixels(): Promise<MetaPixelConfig[]> {
  const row = await db.setting.findUnique({ where: { key: SETTING_KEY } });
  const slots = Array.from({ length: MAX_PIXELS }, (_, i) => emptySlot(i + 1));

  if (!row) {
    const legacy = await getSettings();
    slots[0] = {
      ...slots[0],
      pixelId: legacy.metaPixelId,
      accessToken: legacy.metaCapiToken,
      testEventCode: legacy.metaTestEventCode,
      mainSite: true,
      allSalesPages: true,
    };
    return slots;
  }

  for (const saved of parseJsonArray<Partial<MetaPixelConfig>>(row.value)) {
    const slot = Number(saved?.slot);
    if (!Number.isInteger(slot) || slot < 1 || slot > MAX_PIXELS) continue;
    slots[slot - 1] = {
      ...emptySlot(slot),
      ...saved,
      slot,
      salesPageIds: Array.isArray(saved.salesPageIds) ? saved.salesPageIds.filter((id) => typeof id === 'string') : [],
    };
  }
  return slots;
}

export async function saveMetaPixels(configs: MetaPixelConfig[]) {
  await db.setting.upsert({
    where: { key: SETTING_KEY },
    create: { key: SETTING_KEY, value: JSON.stringify(configs) },
    update: { value: JSON.stringify(configs) },
  });
  // Mirror Pixel 1 into the legacy single-Pixel settings, so rolling the
  // website back to the previous version keeps tracking with Pixel 1.
  const first = configs.find((c) => c.slot === 1);
  if (first) {
    await saveSettings({
      metaPixelId: first.enabled ? first.pixelId : '',
      metaCapiToken: first.accessToken,
      metaTestEventCode: first.testEventCode,
    });
  }
}

/** A Pixel that should load in browsers (it has an ID and is switched on). */
export function isPixelActive(c: MetaPixelConfig) {
  return c.enabled && !!c.pixelId;
}

export function pixelsForSalesPage(configs: MetaPixelConfig[], salesPageId: string) {
  return configs.filter(
    (c) => isPixelActive(c) && (c.allSalesPages || c.salesPageIds.includes(salesPageId))
  );
}

export function pixelsForMainSite(configs: MetaPixelConfig[]) {
  return configs.filter((c) => isPixelActive(c) && c.mainSite);
}

/** Unique Pixel IDs, in slot order. */
export function pixelIdsOf(configs: MetaPixelConfig[]) {
  return Array.from(new Set(configs.map((c) => c.pixelId)));
}

/**
 * Pixels credited with an order: those assigned to the page the visitor
 * originally landed on in this session (first-touch landingUrl), so a visitor
 * from Sales Page A's ad who later orders on Sales Page B is still credited to
 * Page A's Pixel(s). Falls back to the ordering page's Pixels when the landing
 * page is unknown or has none assigned.
 */
export async function resolveAttributedPixels(
  configs: MetaPixelConfig[],
  params: { landingUrl?: string | null; orderSalesPageId: string }
): Promise<MetaPixelConfig[]> {
  let attributed: MetaPixelConfig[] | null = null;
  if (params.landingUrl) {
    try {
      const path = new URL(params.landingUrl).pathname;
      const match = path.match(/^\/products\/([^/]+)\/?$/);
      if (match) {
        const page = await db.salesPage.findUnique({
          where: { slug: decodeURIComponent(match[1]) },
          select: { id: true },
        });
        if (page) attributed = pixelsForSalesPage(configs, page.id);
      } else {
        attributed = pixelsForMainSite(configs);
      }
    } catch {
      // unparseable landing URL — fall back to the ordering page
    }
  }
  if (!attributed || attributed.length === 0) {
    attributed = pixelsForSalesPage(configs, params.orderSalesPageId);
  }
  return attributed;
}
