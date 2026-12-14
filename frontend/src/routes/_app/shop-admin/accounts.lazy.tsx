import AccountMasterPage from '@/pages/shop/accounts/AccountMasterPage';
import {createLazyFileRoute} from '@tanstack/react-router';

export const Route = createLazyFileRoute('/_app/shop-admin/accounts')({
  component: () => <AccountMasterPage panel="shop-admin" />,
});
