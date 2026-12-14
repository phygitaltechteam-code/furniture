import {ApiResponse} from '@/types';
import {StockCount, StockCountLine, StockCountSummary} from '@/types/stock';
import {api} from '@/utils/axios';

type Res<T> = Promise<ApiResponse<T>>;
const BASE = '/shop-admin/stock-counts';

export const getStockCounts = (status?: 'DRAFT' | 'COMPLETED') =>
  api.get(BASE, {params: status ? {status} : {}}) as unknown as Res<
    StockCountSummary[]
  >;

export const getStockCount = (id: string) =>
  api.get(`${BASE}/${id}`) as unknown as Res<StockCount>;

export const createStockCount = (body: {title?: string; notes?: string}) =>
  api.post(BASE, body) as unknown as Res<StockCount>;

export const updateStockCount = (
  id: string,
  body: {title?: string; notes?: string},
) => api.patch(`${BASE}/${id}`, body) as unknown as Res<StockCount>;

export const scanStockCount = (
  id: string,
  body: {code: string; qty?: number},
) =>
  api.post(`${BASE}/${id}/scan`, body) as unknown as Res<{
    line: StockCountLine;
    count: StockCount;
  }>;

export const setStockCountLine = (
  id: string,
  body: {variantId: string; countedQty?: number; remove?: boolean},
) => api.post(`${BASE}/${id}/lines`, body) as unknown as Res<StockCount>;

export const discardStockCount = (id: string) =>
  api.delete(`${BASE}/${id}`) as unknown as Res<object>;

export const finalizeStockCount = (id: string) =>
  api.post(`${BASE}/${id}/finalize`) as unknown as Res<
    StockCount & {message: string}
  >;
