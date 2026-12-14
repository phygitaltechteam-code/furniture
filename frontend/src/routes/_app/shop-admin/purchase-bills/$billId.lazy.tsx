import BillViewPage from '@/pages/shop/bills/BillViewPage';
import {createLazyFileRoute} from '@tanstack/react-router';

export const Route = createLazyFileRoute(
  '/_app/shop-admin/purchase-bills/$billId',
)({
  component: () => <BillViewPage panel="shop-admin" kind="purchase" />,
});
