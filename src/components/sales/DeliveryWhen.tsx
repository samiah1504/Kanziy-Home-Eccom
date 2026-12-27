'use client';

import { useState } from 'react';

function localDate(offsetDays: number) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Reads the customer's choice from the submitted form: "ASAP" or "YYYY-MM-DD". */
export function deliveryPreferenceFrom(form: FormData): string {
  return form.get('deliveryWhen') === 'date' ? String(form.get('deliveryDate') || '') : 'ASAP';
}

// "When do you want it delivered?" — As soon as possible (default) or a
// chosen date (from tomorrow; up to a year ahead).
export default function DeliveryWhen() {
  const [when, setWhen] = useState<'asap' | 'date'>('asap');
  const option = (value: 'asap' | 'date', label: string) => (
    <label
      className={`flex cursor-pointer items-center gap-2 rounded-md border-2 px-3 py-2.5 text-sm font-medium transition ${
        when === value ? 'border-gold bg-gold/10 text-navy' : 'border-gray-200 bg-white text-charcoal'
      }`}
    >
      <input
        type="radio"
        name="deliveryWhen"
        value={value}
        checked={when === value}
        onChange={() => setWhen(value)}
        className="h-4 w-4 accent-gold"
      />
      {label}
    </label>
  );

  return (
    <fieldset>
      <legend className="label">When do you want it delivered? *</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {option('asap', 'As soon as possible')}
        {option('date', 'Choose delivery date')}
      </div>
      {when === 'date' && (
        <div className="mt-2">
          <label className="sr-only" htmlFor="deliveryDate">Delivery date</label>
          <input
            className="input"
            id="deliveryDate"
            name="deliveryDate"
            type="date"
            required
            min={localDate(1)}
            max={localDate(365)}
          />
        </div>
      )}
    </fieldset>
  );
}
