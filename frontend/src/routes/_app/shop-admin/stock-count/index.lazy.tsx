import StockCountListPage from '@/pages/shop/stockCount/StockCountListPage';
import {createLazyFileRoute} from '@tanstack/react-router';

export const Route = createLazyFileRoute('/_app/shop-admin/stock-count/')({
  component: StockCountListPage,
});
