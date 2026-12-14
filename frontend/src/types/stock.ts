export type StockTab = 'STOCK_SUMMARY' | 'LOW_OUT' | 'DAMAGED' | 'SLOW_MOVING' | 'FAST_MOVING';

/** FAST: sells quickly; SLOW: no sale in slowDays; DEAD: no sale in deadDays */
export type MovementClass = 'FAST' | 'NORMAL' | 'SLOW' | 'DEAD';

export type StockPeriod = 'today' | 'this-week' | 'this-month' | 'last-30-days' | 'all-time';

export interface StockMetrics {
  sellablePcs: number;
  sellableItemSizes: number;
  /** Closing x latest purchase cost, over items that have one */
  costValue: number;
  /** In-stock item-sizes with no purchase cost (left out of costValue) */
  withoutCost: number;
  mrpValue: number;
  damagedPcs: number;
  damagedItemSizes: number;
  lowCount: number;
  outCount: number;
  slowCount: number;
  slowDays: number;
  fastCount: number;
  deadCount: number;
  deadDays: number;
  /** Pieces on hand by days waited (first in, first out) */
  aging: {d0_30: number; d31_90: number; d91_180: number; d180plus: number};
  avgAgeDays: number | null;
}

export interface StockCounts {
  all: number;
  lowOut: number;
  damaged: number;
  slowMoving: number;
  fastMoving: number;
}

export interface StockItemRow {
  id: string;
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  finish?: string;
  barcode: string;
  opening: number;
  purchase: number;
  sold: number;
  salesReturn: number;
  transfer: number;
  adjust: number;
  /** Manufacturing: raw material issued (-) / returned (+), finished goods in (+) */
  production: number;
  closing: number;
  kind?: StockKind;
  businessLine?: StockLine;
  sourcing?: 'TRADED' | 'MANUFACTURED' | 'MADE_TO_ORDER';
  unit?: string | null;
  rackNo?: string | null;
  available: number;
  costPrice: number | null;
  mrp: number;
  sellingPrice: number;
  valueCost: number | null;
  threshold: number;
  damagedQty: number;
  isOutOfStock: boolean;
  isLowStock: boolean;
  isSlowMoving: boolean;
  daysWithoutSale: number | null;
  lastSaleAt: string | null;
  /** Sold in the last 30 days */
  sold30: number;
  /** Days the oldest piece on hand has waited */
  ageDays: number | null;
  movement: MovementClass | null;
}

// ---- Physical stock count (draft -> finalise) ----

export interface StockCountLine {
  variantId: string;
  productId: string;
  productName: string;
  variantName: string;
  finish: string;
  barcode: string;
  rackNo: string | null;
  /** Stock in the system when the size was first scanned */
  systemQty: number;
  countedQty: number;
  scannedAt: string;
  /** Live stock now (sales may have happened while counting) */
  currentQty: number | null;
  difference: number;
}

export interface StockCountSummary {
  id: string;
  auditNumber: string;
  title: string | null;
  status: 'DRAFT' | 'COMPLETED';
  createdAt: string;
  updatedAt: string;
  finalizedAt: string | null;
  conductedBy: string | null;
  sizesCounted: number;
  piecesCounted: number;
  discrepanciesCount: number;
}

export interface StockCount extends StockCountSummary {
  notes: string | null;
  finalizedBy: string | null;
  short: number;
  excess: number;
  lines: StockCountLine[];
}

export interface StockSummaryResponse {
  /** Local days, YYYY-MM-DD; from is null for all time */
  period: {from: string | null; to: string};
  metrics: StockMetrics;
  counts: StockCounts;
  items: StockItemRow[];
}

export interface AdjustStockPayload {
  variantId: string;
  type: 'INCREASE' | 'DECREASE' | 'CORRECTION' | 'DAMAGE';
  quantity: number;
  reason: string;
  notes?: string;
}

export interface PhysicalStockCountItem {
  variantId: string;
  systemQty: number;
  countedQty: number;
  reason?: string;
}

export interface PhysicalStockCountPayload {
  notes?: string;
  items: PhysicalStockCountItem[];
}


export type StockKind = 'FINISHED_GOOD' | 'RAW_MATERIAL' | 'HARDWARE';
export type StockLine = 'FURNITURE' | 'ELECTRONICS' | 'CROCKERY';
