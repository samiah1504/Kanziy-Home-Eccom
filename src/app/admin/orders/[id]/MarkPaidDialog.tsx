'use client';

import { useRef, useState } from 'react';
import { useFormStatus } from 'react-dom';
import { markOrderPaid } from '../actions';
import { formatNaira, PAYMENT_METHODS } from '@/lib/utils';

function ConfirmButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={disabled || pending}
      className="w-full rounded-md bg-emerald-600 px-4 py-3 text-sm font-bold uppercase tracking-wide text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {pending ? 'Recording payment…' : 'Confirm Payment'}
    </button>
  );
}

/**
 * "Mark as Paid" button + payment confirmation modal. The collected amount
 * starts at the order value and can be edited; it becomes the order's paid
 * amount and the value of the Meta Purchase event.
 */
export default function MarkPaidDialog({
  orderId,
  productName,
  orderValue,
}: {
  orderId: string;
  productName: string;
  orderValue: number;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [amount, setAmount] = useState(String(orderValue));
  const [method, setMethod] = useState('');

  const amountNumber = Number(amount.replace(/[^0-9]/g, ''));
  const amountValid = Number.isInteger(amountNumber) && amountNumber >= 1;
  const difference = amountValid ? amountNumber - orderValue : 0;

  function open() {
    setAmount(String(orderValue));
    setMethod('');
    dialogRef.current?.showModal();
  }

  return (
    <>
      <button
        type="button"
        onClick={open}
        className="w-full rounded-md bg-emerald-600 px-4 py-3 text-sm font-bold uppercase tracking-wide text-white hover:bg-emerald-700"
      >
        Mark as Paid
      </button>

      <dialog
        ref={dialogRef}
        className="w-[calc(100%-2rem)] max-w-md rounded-lg p-0 shadow-xl backdrop:bg-black/50"
        aria-labelledby="mark-paid-title"
      >
        <form action={markOrderPaid.bind(null, orderId)} className="space-y-4 p-5">
          <div className="flex items-start justify-between gap-4">
            <h2 id="mark-paid-title" className="text-lg font-bold text-navy">Confirm Payment</h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialogRef.current?.close()}
              className="text-2xl leading-none text-gray-400 hover:text-gray-700"
            >
              ×
            </button>
          </div>

          <dl className="space-y-1.5 rounded-md bg-cream p-3 text-sm">
            <div className="flex justify-between gap-4">
              <dt className="text-gray-600">Product</dt>
              <dd className="text-right font-semibold text-navy">{productName}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-gray-600">Original order value</dt>
              <dd className="font-semibold text-navy">{formatNaira(orderValue)}</dd>
            </div>
          </dl>

          <div>
            <label className="label" htmlFor="paidAmount">Actual amount collected (₦) *</label>
            <input
              className="input text-lg font-semibold"
              id="paidAmount"
              name="paidAmount"
              inputMode="numeric"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9,]/g, ''))}
            />
            {amountValid ? (
              difference !== 0 && (
                <p className="mt-1 text-xs text-amber-700">
                  {formatNaira(Math.abs(difference))} {difference < 0 ? 'less' : 'more'} than the order value.
                </p>
              )
            ) : (
              <p className="mt-1 text-xs text-red-600">Enter the amount collected.</p>
            )}
          </div>

          <div>
            <label className="label" htmlFor="paymentMethod">Payment method *</label>
            <select
              className="input"
              id="paymentMethod"
              name="paymentMethod"
              required
              value={method}
              onChange={(e) => setMethod(e.target.value)}
            >
              <option value="" disabled>Select payment method</option>
              {PAYMENT_METHODS.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
          </div>

          <p className="text-xs text-gray-500">
            This marks the order as <strong>Paid</strong> and reports a Purchase of{' '}
            <strong>{amountValid ? formatNaira(amountNumber) : '—'}</strong> (NGN) to Meta. It cannot be undone.
          </p>

          <ConfirmButton disabled={!amountValid || !method} />
        </form>
      </dialog>
    </>
  );
}
