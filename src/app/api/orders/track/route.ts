import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { CUSTOMER_STATUS, phoneKey } from '@/lib/utils';

export const runtime = 'nodejs';

// "Track My Order": the customer enters their order reference and the phone
// number they ordered with. Both must match. Returns only what the customer
// needs (no address or internal details). For cart checkouts, every order
// from the same checkout is returned.
export async function POST(req: NextRequest) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request' }, { status: 400 });
  }
  const rawRef = typeof body?.ref === 'string' ? body.ref.trim().toUpperCase().replace(/\s+/g, '') : '';
  const phone = typeof body?.phone === 'string' ? body.phone : '';
  const ref = /^\d{5}$/.test(rawRef) ? `KZ-${rawRef}` : rawRef.replace(/^KZ(\d)/, 'KZ-$1');
  const key = phoneKey(phone);
  if (!ref || key.length < 7) {
    return NextResponse.json(
      { ok: false, error: 'Please enter your order number and phone number.' },
      { status: 400 }
    );
  }

  const notFound = NextResponse.json(
    {
      ok: false,
      error:
        'We could not find an order with that order number and phone number. Please check them and try again, or contact us.',
    },
    { status: 404 }
  );

  const order = await db.order.findUnique({ where: { ref } });
  if (!order || phoneKey(order.phone) !== key) return notFound;

  const orders = order.checkoutGroup
    ? await db.order.findMany({
        where: { checkoutGroup: order.checkoutGroup },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    : [order];

  return NextResponse.json({
    ok: true,
    customerName: order.customerName.split(' ')[0],
    orders: orders.map((o) => ({
      ref: o.ref,
      productName: o.productName,
      selectedColor: o.selectedColor,
      quantity: o.quantity,
      totalValue: o.totalValue,
      placedAt: o.createdAt.toISOString(),
      status: CUSTOMER_STATUS[o.status]?.label ?? o.status,
      message: CUSTOMER_STATUS[o.status]?.message ?? '',
      tone: CUSTOMER_STATUS[o.status]?.tone ?? 'bg-gray-100 text-gray-700 border-gray-200',
    })),
  });
}
