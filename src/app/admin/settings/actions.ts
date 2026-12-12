'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { db } from '@/lib/db';
import { saveSettings } from '@/lib/settings';
import { getMetaPixels, saveMetaPixels, type MetaPixelConfig } from '@/lib/metaPixels';

export async function updateSettings(formData: FormData) {
  await requireRole('SUPER_ADMIN');

  const current = await getMetaPixels();
  const pageIds = new Set((await db.salesPage.findMany({ select: { id: true } })).map((p) => p.id));
  const text = (name: string) => String(formData.get(name) || '').trim();

  const pixels: MetaPixelConfig[] = [];
  for (const existing of current) {
    const f = (field: string) => `pixel${existing.slot}_${field}`;
    const pixelId = text(f('pixelId')).replace(/\s/g, '');
    if (pixelId && !/^\d{5,20}$/.test(pixelId)) {
      redirect(`/admin/settings?error=${encodeURIComponent(`Pixel ${existing.slot}: a Meta Pixel ID is digits only.`)}`);
    }
    const newToken = text(f('token'));
    pixels.push({
      slot: existing.slot,
      name: text(f('name')).slice(0, 60) || `Pixel ${existing.slot}`,
      pixelId,
      // Saved tokens are never sent to the browser: an empty field keeps the
      // saved one unless "Remove saved token" is ticked.
      accessToken: formData.get(f('clearToken')) ? '' : newToken || existing.accessToken,
      testEventCode: text(f('test')).slice(0, 100),
      enabled: formData.get(f('enabled')) === 'on',
      mainSite: formData.get(f('mainSite')) === 'on',
      allSalesPages: formData.get(f('allPages')) === 'on',
      salesPageIds: formData.getAll(f('pages')).map(String).filter((id) => pageIds.has(id)),
    });
  }

  const ids = pixels.map((p) => p.pixelId).filter(Boolean);
  const duplicate = ids.find((id, i) => ids.indexOf(id) !== i);
  if (duplicate) {
    redirect(`/admin/settings?error=${encodeURIComponent(`Pixel ID ${duplicate} is entered in more than one slot.`)}`);
  }

  await saveSettings({
    phone: text('phone'),
    whatsapp: text('whatsapp'),
  });
  await saveMetaPixels(pixels);

  // Every public page renders its Pixel list — refresh them all.
  revalidatePath('/', 'layout');
  redirect('/admin/settings?saved=1');
}
