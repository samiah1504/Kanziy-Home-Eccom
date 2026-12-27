import type { Metadata } from 'next';
import { getSettings } from '@/lib/settings';
import { getMetaPixels, pixelIdsOf, pixelsForMainSite } from '@/lib/metaPixels';
import SiteHeader from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import CartCheckout from '@/components/cart/CartCheckout';

export const revalidate = 60;

export const metadata: Metadata = {
  title: 'Your Cart',
  robots: { index: false },
};

export default async function CartPage() {
  const [settings, metaPixels] = await Promise.all([getSettings(), getMetaPixels()]);
  return (
    <>
      <SiteHeader phone={settings.phone} whatsapp={settings.whatsapp} cart="always" />
      <main className="min-h-[60vh] bg-cream">
        <div className="mx-auto max-w-6xl px-4 py-8">
          <h1 className="mb-6 text-2xl font-extrabold text-navy">Checkout</h1>
          <CartCheckout mainSitePixelIds={pixelIdsOf(pixelsForMainSite(metaPixels))} />
        </div>
      </main>
      <SiteFooter showTrackLink />
    </>
  );
}
