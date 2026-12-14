import {ApiResponse} from '@/types';
import {api} from '@/utils/axios';

export type ReportPanel = 'branch-admin' | 'shop-admin';
type Res<T> = Promise<ApiResponse<T>>;

export type PurchaseBillRow = {
  id: string;
  billNumber: string;
  supplierName: string;
  supplierInvoiceNo: string | null;
  billDate: string;
  lines: number;
  qty: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  amountPaid: number;
  balanceDue: number;
  paymentStatus: string;
};

export type PurchaseProductRow = {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  finish: string;
  qty: number;
  value: number;
  lastRate: number;
  lastDate: string;
  bills: number;
};

export type PurchaseReport = {
  period: {from: string; to: string};
  summary: {
    bills: number;
    suppliers: number;
    pieces: number;
    subtotal: number;
    tax: number;
    total: number;
    paid: number;
    due: number;
    avgBill: number;
  };
  suppliers: Array<{
    supplierId: string | null;
    name: string;
    phone: string | null;
    city: string | null;
    bills: number;
    qty: number;
    total: number;
    paid: number;
    due: number;
    share: number;
    lastPurchase: string;
  }>;
  products: PurchaseProductRow[];
  bills: PurchaseBillRow[];
};

export type SupplierHistory = {
  supplier: {
    id: string;
    name: string;
    contactPerson: string | null;
    phone: string | null;
    gstin: string | null;
    city: string | null;
    paymentTerms: string | null;
  };
  period: {from: string; to: string};
  summary: {
    bills: number;
    pieces: number;
    total: number;
    paid: number;
    due: number;
    returns: number;
    avgBill: number;
    lastPurchase: string | null;
    supplierSince: string | null;
  };
  bills: PurchaseBillRow[];
  products: PurchaseProductRow[];
  payments: Array<{
    id: string;
    date: string;
    amount: number;
    mode: string;
    ref: string;
    note: string | null;
  }>;
  returns: Array<{
    id: string;
    returnNumber: string;
    date: string;
    amount: number;
    settleAs: string;
  }>;
};

export type MovementRow = {
  id: string;
  product: {id: string; name: string; sku: string};
  variant: {id: string; sku: string; variantName: string; finish: string};
  type: string;
  quantity: number;
  prevPhysical: number;
  newPhysical: number;
  reason: string | null;
  reference: string | null;
  createdAt: string;
  performedBy: {fullname: string} | null;
};

export const getPurchaseReport = (
  panel: ReportPanel,
  params: {from: string; to: string; supplier?: string},
) =>
  api.get(`/${panel}/reports/purchases`, {
    params,
  }) as unknown as Res<PurchaseReport>;

export const getSupplierHistory = (
  panel: ReportPanel,
  supplierId: string,
  params: {from: string; to: string},
) =>
  api.get(`/${panel}/suppliers/${supplierId}/history`, {
    params,
  }) as unknown as Res<SupplierHistory>;

export const getMovementReport = (
  panel: ReportPanel,
  params: {
    from: string;
    to: string;
    search?: string;
    action?: string;
    page: number;
    limit: number;
  },
) =>
  api.get(`/${panel}/inventory/movements`, {params}) as unknown as Res<{
    items: MovementRow[];
    pagination: {
      page: number;
      limit: number;
      total: number;
      totalPages: number;
    };
  }>;
