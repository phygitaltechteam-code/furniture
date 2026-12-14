import BillViewPage from '@/pages/shop/bills/BillViewPage';
import {createLazyFileRoute} from '@tanstack/react-router';

export const Route = createLazyFileRoute(
  '/_app/shop-admin/sales-bills/$billId',
)({
  component: () => <BillViewPage panel="shop-admin" kind="sales" />,
});
