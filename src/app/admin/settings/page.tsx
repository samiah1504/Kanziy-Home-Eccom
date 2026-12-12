import { requireRole } from '@/lib/auth';
import { db } from '@/lib/db';
import { getSettings } from '@/lib/settings';
import { getMetaPixels } from '@/lib/metaPixels';
import { updateSettings } from './actions';

export const dynamic = 'force-dynamic';

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: { saved?: string; error?: string };
}) {
  await requireRole('SUPER_ADMIN');
  const [settings, pixels, pages] = await Promise.all([
    getSettings(),
    getMetaPixels(),
    db.salesPage.findMany({
      select: { id: true, slug: true, status: true, product: { select: { name: true } } },
      orderBy: { createdAt: 'asc' },
    }),
  ]);

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <h1 className="text-2xl font-bold text-navy">Settings</h1>

      {searchParams.saved && (
        <p className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">Settings saved.</p>
      )}
      {searchParams.error && (
        <p className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          Not saved: {searchParams.error}
        </p>
      )}

      <form action={updateSettings} className="space-y-5">
        <div className="admin-card space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">Customer Contact</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label">Phone Number</label>
              <input className="input" name="phone" defaultValue={settings.phone} placeholder="+234 801 234 5678" />
              <p className="mt-1 text-xs text-gray-400">Used for click-to-call across the site.</p>
            </div>
            <div>
              <label className="label">WhatsApp Number</label>
              <input className="input" name="whatsapp" defaultValue={settings.whatsapp} placeholder="2348012345678" />
              <p className="mt-1 text-xs text-gray-400">International format, digits only.</p>
            </div>
          </div>
        </div>

        <div className="admin-card space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">Meta Pixels</h2>
          <p className="text-sm text-gray-600">
            Up to {pixels.length} independent Pixels, each with its own Conversions API token. Each page loads only
            the Pixel(s) assigned to it below. Lead and Purchase go to the Pixel(s) of the page the customer first
            landed on from the ad. Purchase is sent only when an order is marked Paid.
          </p>
        </div>

        {pixels.map((p) => {
          const f = (field: string) => `pixel${p.slot}_${field}`;
          return (
            <div key={p.slot} className="admin-card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-sm font-bold text-navy">Pixel {p.slot}</h2>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name={f('enabled')} defaultChecked={p.enabled} className="h-4 w-4" />
                  Switched on
                </label>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div>
                  <label className="label" htmlFor={f('name')}>Name (for your reference)</label>
                  <input className="input" id={f('name')} name={f('name')} defaultValue={p.name} placeholder={`Pixel ${p.slot}`} />
                </div>
                <div>
                  <label className="label" htmlFor={f('pixelId')}>Meta Pixel ID</label>
                  <input
                    className="input"
                    id={f('pixelId')}
                    name={f('pixelId')}
                    inputMode="numeric"
                    defaultValue={p.pixelId}
                    placeholder="e.g. 1234567890123456"
                  />
                  <p className="mt-1 text-xs text-gray-400">Leave empty to leave this slot unused.</p>
                </div>
              </div>
              <div>
                <label className="label" htmlFor={f('token')}>Conversions API Access Token</label>
                <input
                  className="input"
                  id={f('token')}
                  name={f('token')}
                  type="password"
                  autoComplete="off"
                  placeholder={p.accessToken ? 'Saved — type a new token to replace it' : 'Paste the access token'}
                />
                {p.accessToken ? (
                  <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-green-700">✓ Token saved (ends in …{p.accessToken.slice(-4)})</span>
                    <label className="flex items-center gap-1.5 text-gray-500">
                      <input type="checkbox" name={f('clearToken')} className="h-3.5 w-3.5" />
                      Remove saved token
                    </label>
                  </div>
                ) : (
                  <p className="mt-1 text-xs text-gray-400">Without a token, this Pixel gets browser events only.</p>
                )}
              </div>
              <div>
                <label className="label" htmlFor={f('test')}>Test Event Code (optional)</label>
                <input className="input" id={f('test')} name={f('test')} defaultValue={p.testEventCode} />
                {p.testEventCode ? (
                  <p className="mt-1 rounded border border-amber-300 bg-amber-50 p-2 text-xs text-amber-800">
                    ⚠ <strong>Currently ACTIVE.</strong> This Pixel&apos;s server events go only to the Test Events
                    tab in Events Manager and are NOT counted as real conversions. Clear this field and save to go live.
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-gray-400">Set while testing in Meta Events Manager; clear for live traffic.</p>
                )}
              </div>
              <fieldset>
                <legend className="label">Fires on</legend>
                <div className="space-y-1.5 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={f('mainSite')} defaultChecked={p.mainSite} className="h-4 w-4" />
                    Main website (homepage)
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name={f('allPages')} defaultChecked={p.allSalesPages} className="h-4 w-4" />
                    All sales pages, including ones added later
                  </label>
                  <p className="pt-1 text-xs text-gray-500">…or only these sales pages:</p>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {pages.map((page) => (
                      <label key={page.id} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          name={f('pages')}
                          value={page.id}
                          defaultChecked={p.salesPageIds.includes(page.id)}
                          className="h-4 w-4"
                        />
                        <span>
                          {page.product.name}
                          <span className="text-xs text-gray-400"> /{page.slug}{page.status !== 'PUBLISHED' ? ' (not live)' : ''}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              </fieldset>
            </div>
          );
        })}

        <button type="submit" className="btn-gold">Save Settings</button>
      </form>
    </div>
  );
}
