import StockCountPage from '@/pages/shop/stockCount/StockCountPage';
import {createLazyFileRoute} from '@tanstack/react-router';

export const Route = createLazyFileRoute('/_app/shop-admin/stock-count/$countId')({
  component: StockCountPage,
});
