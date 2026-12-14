import BillViewPage from '@/pages/shop/bills/BillViewPage';
import {createLazyFileRoute} from '@tanstack/react-router';

export const Route = createLazyFileRoute(
  '/_app/branch-admin/sales-bills/$billId',
)({
  component: () => <BillViewPage panel="branch-admin" kind="sales" />,
});
