'use client';

import { useFormStatus } from 'react-dom';

// Submit button for "Confirm All" on cart orders, with a check first so a
// stray tap can't confirm several orders by accident.
export default function ConfirmAllButton({ count, refs }: { count: number; refs: string[] }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(e) => {
        if (!window.confirm(`Confirm ${count} order${count === 1 ? '' : 's'} (${refs.join(', ')})? Only do this after the customer has confirmed they still want them.`)) {
          e.preventDefault();
        }
      }}
      className="btn-gold w-full py-2.5 text-sm disabled:opacity-60"
    >
      {pending ? 'Confirming…' : `Confirm All Pending (${count})`}
    </button>
  );
}
