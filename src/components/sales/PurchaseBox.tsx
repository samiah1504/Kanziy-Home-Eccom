// What a sales page shows where the order form sits, based on the page's
// buying options (set in Admin → Sales Pages):
// - Order Form only (the default, and every page created before the cart):
//   exactly the original order form, nothing else.
// - Add to Cart only: the colour/quantity picker with an Add to Cart button.
//   It takes the order form's place (and its #order-form anchor), so the
//   page's existing buttons still scroll to it.
// - Both: the order form first, with a quiet "Add to Cart & Keep Shopping"
//   option underneath.

import OrderForm from './OrderForm';
import AddToCart from './AddToCart';
import type { SalesPageView } from './types';

export default function PurchaseBox({ view }: { view: SalesPageView }) {
  const { page, product } = view;
  const cartProps = {
    salesPageId: page.id,
    slug: page.slug,
    productName: product.name,
    price: product.price,
    image: product.images[0],
    colorVariants: product.colorVariants,
  };

  if (!page.orderFormEnabled) {
    return <AddToCart id="order-form" {...cartProps} />;
  }

  const form = (
    <OrderForm
      salesPageId={page.id}
      productName={product.name}
      price={product.price}
      ctaText={page.ctaText}
      colorVariants={product.colorVariants}
    />
  );
  if (!page.cartEnabled) return form;

  return (
    <>
      {form}
      <div className="mt-6 border-t border-gray-200 pt-5">
        <p className="mb-3 text-center text-xs text-gray-500">Want to order other products together with this one?</p>
        <AddToCart collapsible {...cartProps} />
      </div>
    </>
  );
}
