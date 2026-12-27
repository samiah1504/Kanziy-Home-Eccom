import type { Metadata } from 'next';
import { getSettings, whatsappLink } from '@/lib/settings';
import SiteHeader from '@/components/site/SiteHeader';
import SiteFooter from '@/components/site/SiteFooter';
import TrackOrder from './TrackOrder';

export const revalidate = 60;

export const metadata: Metadata = {
  title: 'Track My Order',
  robots: { index: false },
};

export default async function TrackPage({ searchParams }: { searchParams: { ref?: string } }) {
  const settings = await getSettings();
  return (
    <>
      <SiteHeader phone={settings.phone} whatsapp={settings.whatsapp} cart="always" />
      <main className="min-h-[60vh] bg-cream">
        <div className="mx-auto max-w-lg px-4 py-10">
          <h1 className="text-center text-2xl font-extrabold text-navy">Track My Order</h1>
          <p className="mt-2 text-center text-sm text-gray-600">
            Enter your order number and the phone number you ordered with.
          </p>
          <TrackOrder initialRef={typeof searchParams.ref === 'string' ? searchParams.ref.slice(0, 20) : ''} whatsappBase={settings.whatsapp ? whatsappLink(settings.whatsapp) : undefined} phone={settings.phone} />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
