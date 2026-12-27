import Link from 'next/link';
import { notFound } from 'next/navigation';
import { requireRole } from '@/lib/auth';
import { db } from '@/lib/db';
import { getMetaPixels } from '@/lib/metaPixels';
import { parseJsonArray, TEMPLATES } from '@/lib/utils';
import type { Faq, Testimonial } from '@/components/sales/types';
import MediaUploader, { type MediaItem } from '@/components/admin/MediaUploader';
import { updateSalesPage } from '../actions';

export const dynamic = 'force-dynamic';

export default async function EditSalesPagePage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { error?: string };
}) {
  await requireRole('SUPER_ADMIN', 'CONTENT_ADMIN');
  const page = await db.salesPage.findUnique({
    where: { id: params.id },
    include: { product: { select: { id: true, name: true } } },
  });
  if (!page) notFound();
  const configuredPixels = (await getMetaPixels()).filter((p) => p.pixelId);

  const testimonials = parseJsonArray<Testimonial>(page.testimonials)
    .map((t) => [t.name, t.location ?? '', t.rating ?? 5, t.text].join(' | '))
    .join('\n');
  const faqs = parseJsonArray<Faq>(page.faqs)
    .map((f) => `${f.q} | ${f.a}`)
    .join('\n');

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <Link href="/admin/pages" className="text-sm text-gray-500 hover:text-gold">← Sales Pages</Link>
          <h1 className="text-2xl font-bold text-navy">Sales Page — {page.product.name}</h1>
        </div>
        <div className="flex gap-2">
          <a href={`/products/${page.slug}`} target="_blank" className="btn-outline py-2 text-xs">
            {page.status === 'PUBLISHED' ? 'View Live' : 'Preview (publish first)'}
          </a>
          <Link href={`/admin/products/${page.product.id}`} className="btn-navy py-2 text-xs">Edit Product</Link>
        </div>
      </div>

      {searchParams.error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{searchParams.error}</p>
      )}

      <form action={updateSalesPage.bind(null, page.id)} className="space-y-5">
        <div className="admin-card space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">Page Setup</h2>
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="label">URL Slug *</label>
              <input className="input" name="slug" required defaultValue={page.slug} />
              <p className="mt-1 text-xs text-gray-400">kanziy.com/products/…</p>
            </div>
            <div>
              <label className="label">Template</label>
              <select className="input" name="template" defaultValue={page.template}>
                {TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
              <p className="mt-1 text-xs text-gray-400">Switching template keeps the URL and all content.</p>
            </div>
            <div>
              <label className="label">Status</label>
              <select className="input" name="status" defaultValue={page.status}>
                <option value="DRAFT">Draft</option>
                <option value="PUBLISHED">Published</option>
                <option value="UNPUBLISHED">Unpublished</option>
              </select>
            </div>
          </div>
        </div>

        <div className="admin-card space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">How Customers Buy on This Page</h2>
          <input type="hidden" name="buyingSection" value="1" />
          <div className="space-y-2 text-sm">
            <label className="flex items-start gap-2">
              <input type="checkbox" name="orderFormEnabled" defaultChecked={page.orderFormEnabled} className="mt-0.5 h-4 w-4" />
              <span>
                <span className="font-semibold text-navy">Order Form</span>
                <span className="block text-xs text-gray-500">The customer fills the form and orders this product straight away. Best for pages you run ads to.</span>
              </span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" name="cartEnabled" defaultChecked={page.cartEnabled} className="mt-0.5 h-4 w-4" />
              <span>
                <span className="font-semibold text-navy">Add to Cart</span>
                <span className="block text-xs text-gray-500">
                  The customer can add this product to a cart and order it together with other products. Also shows an
                  Add to Cart button on this product&apos;s homepage card.
                </span>
              </span>
            </label>
          </div>
          <p className="text-xs text-gray-400">
            Keep at least one switched on. With only the Order Form on, the page has no cart button and shows no other
            products. With both on, Add to Cart appears as a smaller option under the order form.
          </p>
        </div>

        <div className="admin-card space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">Meta Pixels on This Page</h2>
          {configuredPixels.length === 0 ? (
            <p className="text-sm text-gray-500">No Meta Pixels are set up yet. Add them in Admin → Settings.</p>
          ) : (
            <>
              <input type="hidden" name="metaPixelsSection" value="1" />
              <div className="space-y-1.5 text-sm">
                {configuredPixels.map((p) => (
                  <label key={p.slot} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      name="metaPixelSlots"
                      value={p.slot}
                      defaultChecked={p.allSalesPages || p.salesPageIds.includes(page.id)}
                      disabled={p.allSalesPages}
                      className="h-4 w-4"
                    />
                    <span>
                      {p.name} <span className="text-xs text-gray-400">({p.pixelId})</span>
                      {p.allSalesPages && <span className="text-xs text-gray-500"> — on all sales pages (change in Settings)</span>}
                      {!p.enabled && <span className="text-xs text-amber-700"> — switched off in Settings</span>}
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-xs text-gray-400">
                Visitors to this page are tracked on the ticked Pixel(s). Orders from visitors who first landed here
                send their Lead and Purchase to these Pixel(s).
              </p>
            </>
          )}
        </div>

        <div className="admin-card space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">Conversion Copy</h2>
          <div>
            <label className="label">Headline (defaults to product name)</label>
            <input className="input" name="headline" defaultValue={page.headline ?? ''} placeholder="Premium Executive Seating for Your Workspace" />
          </div>
          <div>
            <label className="label">Subheadline</label>
            <input className="input" name="subheadline" defaultValue={page.subheadline ?? ''} />
          </div>
          <div>
            <label className="label">CTA Button Text</label>
            <input className="input" name="ctaText" defaultValue={page.ctaText ?? ''} placeholder="Order Now" />
          </div>
          <div>
            <label className="label">Selling Points (one per line — defaults to product features)</label>
            <textarea className="input" name="sellingPoints" rows={4} defaultValue={parseJsonArray<string>(page.sellingPoints).join('\n')} />
          </div>
        </div>

        <div className="admin-card space-y-5">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">Social Proof</h2>
          <MediaUploader
            name="deliveryPhotosJson"
            label="Previous Delivery Photos"
            kind="image"
            multiple
            watermark
            defaultValue={parseJsonArray<string>(page.deliveryPhotos).map((url) => ({ url }))}
            hint="Real Kanziy deliveries and installations — upload straight from your device."
          />
          <MediaUploader
            name="deliveryVideosJson"
            label="Previous Delivery / Project Videos"
            kind="video"
            multiple
            withPoster
            watermark
            defaultValue={parseJsonArray<MediaItem>(page.deliveryVideos).filter((v) => v?.url)}
            hint="Customer delivery and installation videos, shown in the social-proof section."
          />
          <div>
            <label className="label">Testimonials (Name | Location | Rating 1–5 | Text — one per line)</label>
            <textarea className="input" name="testimonials" rows={4} defaultValue={testimonials} placeholder="Mrs Adebayo | Lagos | 5 | Excellent chair, delivered and installed the same week." />
          </div>
        </div>

        <div className="admin-card space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wide text-gold">FAQ</h2>
          <div>
            <label className="label">FAQs (Question | Answer — one per line)</label>
            <textarea className="input" name="faqs" rows={5} defaultValue={faqs} placeholder="Is delivery free? | Yes, delivery is completely free nationwide." />
          </div>
        </div>

        <button type="submit" className="btn-gold">Save Sales Page</button>
      </form>
    </div>
  );
}
