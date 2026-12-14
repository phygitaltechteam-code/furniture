import { randomUUID } from 'crypto';
import prisma from '../client';
import ApiError from '../utils/ApiError';
import httpStatus from 'http-status';
import { MovementType, Prisma } from '@prisma/client';
import { dayKey, dayRange } from '../utils/day';
import accountService from './account.service';
import inventoryService, { LONG_ADJUST_TX, MAX_ADJUST_LINES } from './inventory.service';
import { financialYear } from '@utils/day';

const SLOW_DAYS = 60;
/** In stock and no sale for this long: dead stock */
const DEAD_DAYS = 180;
/** Fast: at least this many sold in the last 30 days, or a month's sales cover the stock */
const FAST_MIN_SOLD = 3;
const INBOUND: MovementType[] = [
  MovementType.PURCHASE_IN,
  MovementType.TRANSFER_IN,
  MovementType.PRODUCTION_IN,
  MovementType.RETURN_RESTOCK,
  MovementType.ADJUSTMENT_INCREASE,
];
export type Movement = 'FAST' | 'NORMAL' | 'SLOW' | 'DEAD';
const DAY_MS = 24 * 60 * 60 * 1000;

type FlowColumn = 'purchase' | 'sold' | 'salesReturn' | 'transfer' | 'adjust' | 'production';
/** Which column each movement lands in, and its sign there (sold counts sales out) */
const FLOW: Record<MovementType, [FlowColumn, 1 | -1]> = {
  PURCHASE_IN: ['purchase', 1],
  PURCHASE_REVERSAL: ['purchase', -1],
  SALE_OUT: ['sold', 1],
  SALE_REVERSAL: ['sold', -1],
  RETURN_RESTOCK: ['salesReturn', 1],
  TRANSFER_IN: ['transfer', 1],
  TRANSFER_OUT: ['transfer', -1],
  ADJUSTMENT_INCREASE: ['adjust', 1],
  ADJUSTMENT_DECREASE: ['adjust', -1],
  DAMAGE_WRITE_OFF: ['adjust', -1],
  // Manufacturing: raw material out to / back from work orders, finished goods in
  PRODUCTION_ISSUE: ['production', -1],
  PRODUCTION_RETURN: ['production', 1],
  PRODUCTION_IN: ['production', 1],
};

export type Scope = {
  companyId: string;
  branchId: string;
  shopId?: string;
};

export interface StockSummaryQuery {
  period?: 'today' | 'this-week' | 'this-month' | 'last-30-days' | 'all-time';
  tab?: 'STOCK_SUMMARY' | 'LOW_OUT' | 'DAMAGED' | 'SLOW_MOVING' | 'FAST_MOVING';
  search?: string;
  page?: number;
  limit?: number;
  /** FINISHED_GOOD (default view shows all), RAW_MATERIAL, HARDWARE */
  kind?: 'FINISHED_GOOD' | 'RAW_MATERIAL' | 'HARDWARE';
  line?: 'FURNITURE' | 'ELECTRONICS' | 'CROCKERY';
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

class StockService {
  /**
   * Helper to resolve branchId
   */
  private async resolveBranchId(scope: Scope): Promise<string> {
    if (scope.branchId) return scope.branchId;
    if (scope.shopId) {
      const shop = await prisma.shop.findUnique({
        where: { id: scope.shopId },
        select: { branchId: true },
      });
      if (shop?.branchId) return shop.branchId;
    }
    const firstBranch = await prisma.branch.findFirst({
      where: { companyId: scope.companyId },
      select: { id: true },
    });
    return firstBranch?.id || '';
  }

  /** A shop its own products; a branch its shops' and shop-less catalog ones */
  private ownProducts(scope: Scope, branchId: string): Prisma.ProductWhereInput {
    return scope.shopId ? { shopId: scope.shopId } : { OR: [{ shopId: null }, { shop: { branchId } }] };
  }

  /** Start of the period (local day); null for all time */
  private periodStart(period: StockSummaryQuery['period'], now: Date): Date | null {
    const daysAgo = (n: number) =>
      dayRange(dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - n))).start;
    switch (period) {
      case 'today':
        return daysAgo(0);
      case 'this-week':
        return daysAgo((now.getDay() + 6) % 7); // back to Monday
      case 'last-30-days':
        return daysAgo(29);
      case 'all-time':
        return null;
      default:
        return daysAgo(now.getDate() - 1); // 1st of this month
    }
  }

  /**
   * Stock by item and variant: today's count from Inventory, the period's movements by kind,
   * and the opening worked back from them
   */
  public async getStockSummary(scope: Scope, query: StockSummaryQuery) {
    const branchId = await this.resolveBranchId(scope);
    if (!branchId) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'Branch not found');
    }

    const now = new Date();
    const from = this.periodStart(query.period, now);
    const search = (query.search || '').trim().toLowerCase();
    const tab = query.tab || 'STOCK_SUMMARY';

    const product: Prisma.ProductWhereInput = {
      companyId: scope.companyId,
      deletedAt: null,
      ...this.ownProducts(scope, branchId),
      ...(query.kind && ['FINISHED_GOOD', 'RAW_MATERIAL', 'HARDWARE'].includes(query.kind) ? { productKind: query.kind } : {}),
      ...(query.line && ['FURNITURE', 'ELECTRONICS', 'CROCKERY'].includes(query.line) ? { businessLine: query.line } : {}),
    };
    // Turned-off variants still show while they hold stock
    const variants = await prisma.productVariant.findMany({
      where: {
        product,
        OR: [
          { isActive: true },
          { inventories: { some: { branchId, OR: [{ physicalQty: { gt: 0 } }, { damagedQty: { gt: 0 } }] } } },
        ],
      },
      select: {
        id: true,
        productId: true,
        variantSku: true,
        barcode: true,
        variantName: true,
        finish: true,
        mrp: true,
        sellingPrice: true,
        product: { select: { name: true, mrp: true, sellingPrice: true, productKind: true, businessLine: true, sourcing: true, unit: true } },
        inventories: {
          where: { branchId },
          select: { physicalQty: true, reservedQty: true, damagedQty: true, threshold: true, rackNo: true },
        },
      },
      orderBy: [{ product: { name: 'asc' } }, { variantName: 'asc' }],
    });
    const ids = variants.map((v) => v.id);

    const [periodMoves, allTimeMoves, costs] = await Promise.all([
      prisma.stockMovement.groupBy({
        by: ['variantId', 'type'],
        where: { branchId, variant: { product }, ...(from ? { createdAt: { gte: from } } : {}) },
        _sum: { quantity: true },
      }),
      prisma.stockMovement.groupBy({
        by: ['variantId', 'type'],
        where: { branchId, variant: { product } },
        _min: { createdAt: true },
        _max: { createdAt: true },
      }),
      // Cost is the unit cost (before GST) on the variant's latest confirmed purchase bill
      prisma.$queryRaw<{ variantId: string; unitCost: number }[]>`
        SELECT DISTINCT ON (bi."variantId") bi."variantId", bi."unitCost"
        FROM "PurchaseBillItem" bi
        JOIN "PurchaseBill" b ON b."id" = bi."billId"
        WHERE bi."variantId" = ANY(${ids})
          AND b."status" = 'CONFIRMED' AND b."deletedAt" IS NULL
        ORDER BY bi."variantId", b."billDate" DESC, b."createdAt" DESC`,
    ]);

    const flows = new Map<string, Record<FlowColumn, number>>();
    for (const m of periodMoves) {
      const f = flows.get(m.variantId) ?? { purchase: 0, sold: 0, salesReturn: 0, transfer: 0, adjust: 0, production: 0 };
      const [column, sign] = FLOW[m.type];
      f[column] += sign * (m._sum.quantity ?? 0);
      flows.set(m.variantId, f);
    }
    const lastSale = new Map<string, Date>();
    const firstMove = new Map<string, Date>();
    for (const m of allTimeMoves) {
      if (m.type === MovementType.SALE_OUT && m._max.createdAt) lastSale.set(m.variantId, m._max.createdAt);
      const first = firstMove.get(m.variantId);
      if (m._min.createdAt && (!first || m._min.createdAt < first)) firstMove.set(m.variantId, m._min.createdAt);
    }
    const costOf = new Map(costs.map((c) => [c.variantId, Number(c.unitCost)]));
    const slowSince = new Date(now.getTime() - SLOW_DAYS * DAY_MS);
    const deadSince = new Date(now.getTime() - DEAD_DAYS * DAY_MS);

    // Sold in the last 30 days (sales less cancelled sales)
    const since30 = new Date(now.getTime() - 30 * DAY_MS);
    const sold30Rows = await prisma.stockMovement.groupBy({
      by: ['variantId', 'type'],
      where: { branchId, variantId: { in: ids }, type: { in: [MovementType.SALE_OUT, MovementType.SALE_REVERSAL] }, createdAt: { gte: since30 } },
      _sum: { quantity: true },
    });
    const sold30 = new Map<string, number>();
    for (const r of sold30Rows) {
      const q = (r._sum.quantity ?? 0) * (r.type === MovementType.SALE_OUT ? 1 : -1);
      sold30.set(r.variantId, (sold30.get(r.variantId) ?? 0) + q);
    }

    // Age of the stock on hand, first in first out: walk back through stock-ins until
    // they cover today's count; the date reached is when the oldest piece came in
    const stocked = variants.filter((v) => (v.inventories[0]?.physicalQty ?? 0) > 0).map((v) => v.id);
    const inbound = stocked.length
      ? await prisma.stockMovement.findMany({
          where: { branchId, variantId: { in: stocked }, type: { in: INBOUND } },
          select: { variantId: true, quantity: true, createdAt: true },
          orderBy: { createdAt: 'desc' },
        })
      : [];
    const oldestIn = new Map<string, Date>();
    const covered = new Map<string, number>();
    const closingOf = new Map(variants.map((v) => [v.id, v.inventories[0]?.physicalQty ?? 0]));
    for (const m of inbound) {
      const need = closingOf.get(m.variantId) ?? 0;
      const have = covered.get(m.variantId) ?? 0;
      if (have >= need) continue;
      covered.set(m.variantId, have + Math.abs(m.quantity));
      oldestIn.set(m.variantId, m.createdAt);
    }

    const allItems = variants.map((v) => {
      const inv = v.inventories[0];
      const closing = inv?.physicalQty ?? 0;
      const available = closing - (inv?.reservedQty ?? 0);
      const threshold = inv?.threshold ?? 5;
      const damagedQty = inv?.damagedQty ?? 0;
      const f = flows.get(v.id) ?? { purchase: 0, sold: 0, salesReturn: 0, transfer: 0, adjust: 0, production: 0 };
      // Worked back from today's count, so it also carries any change made without a movement
      const opening = closing - f.purchase + f.sold - f.salesReturn - f.transfer - f.adjust - f.production;
      const costPrice = costOf.get(v.id) ?? null;
      const sale = lastSale.get(v.id) ?? null;
      // Slow: in stock and no sale in SLOW_DAYS days (never sold: first stocked over SLOW_DAYS ago)
      const since = sale ?? firstMove.get(v.id) ?? null;

      return {
        id: v.id,
        variantId: v.id,
        productId: v.productId,
        productName: v.product.name,
        variantName: v.variantName,
        finish: v.finish,
        barcode: v.barcode ?? v.variantSku,
        kind: v.product.productKind,
        businessLine: v.product.businessLine,
        sourcing: v.product.sourcing,
        unit: v.product.unit,
        rackNo: inv?.rackNo ?? null,
        opening,
        ...f,
        closing,
        available,
        costPrice,
        mrp: v.mrp ?? v.product.mrp,
        sellingPrice: v.sellingPrice ?? v.product.sellingPrice,
        valueCost: costPrice === null ? null : Math.round(closing * costPrice),
        threshold,
        damagedQty,
        isOutOfStock: available <= 0,
        isLowStock: available > 0 && available <= threshold,
        isSlowMoving: closing > 0 && (!since || since < slowSince),
        daysWithoutSale: sale ? Math.floor((now.getTime() - sale.getTime()) / DAY_MS) : null,
        lastSaleAt: sale,
        sold30: sold30.get(v.id) ?? 0,
        // Days the oldest piece on hand has waited (no stock-in record: since it was first seen)
        ageDays:
          closing > 0
            ? Math.floor((now.getTime() - (oldestIn.get(v.id) ?? firstMove.get(v.id) ?? now).getTime()) / DAY_MS)
            : null,
        movement: ((): Movement | null => {
          const s30 = sold30.get(v.id) ?? 0;
          if (s30 > 0 && (s30 >= FAST_MIN_SOLD || s30 >= closing)) return 'FAST';
          if (closing <= 0) return s30 > 0 ? 'NORMAL' : null;
          if (!since || since < deadSince) return 'DEAD';
          if (since < slowSince) return 'SLOW';
          return 'NORMAL';
        })(),
      };
    });

    const inStockItems = allItems.filter((i) => i.available > 0);
    const lowOutItems = allItems.filter((i) => i.isLowStock || i.isOutOfStock);
    const damagedItems = allItems.filter((i) => i.damagedQty > 0);
    const slowMovingItems = allItems.filter((i) => i.isSlowMoving);
    const fastMovingItems = allItems.filter((i) => i.movement === 'FAST');
    const aged = allItems.filter((i) => i.ageDays !== null && i.closing > 0);
    const bucket = (lo: number, hi: number) =>
      aged.filter((i) => i.ageDays! >= lo && i.ageDays! <= hi).reduce((t, i) => t + i.closing, 0);
    const sum = (list: typeof allItems, value: (i: (typeof allItems)[number]) => number) =>
      list.reduce((t, i) => t + value(i), 0);

    // Filter items based on active Tab
    let filteredItems = allItems;
    if (tab === 'LOW_OUT') {
      filteredItems = lowOutItems;
    } else if (tab === 'DAMAGED') {
      filteredItems = damagedItems;
    } else if (tab === 'SLOW_MOVING') {
      filteredItems = slowMovingItems;
    } else if (tab === 'FAST_MOVING') {
      filteredItems = [...fastMovingItems].sort((a, b) => b.sold30 - a.sold30);
    }

    // Filter by search
    if (search) {
      filteredItems = filteredItems.filter(
        (i) =>
          i.productName.toLowerCase().includes(search) ||
          i.barcode.toLowerCase().includes(search) ||
          (i.rackNo ?? "").toLowerCase().includes(search) ||
          i.variantName.toLowerCase().includes(search)
      );
    }

    return {
      period: { from: from ? dayKey(from) : null, to: dayKey(now) },
      metrics: {
        sellablePcs: sum(inStockItems, (i) => i.available),
        sellableItemSizes: inStockItems.length,
        costValue: sum(allItems, (i) => i.valueCost ?? 0),
        // In-stock item-sizes with no confirmed purchase bill, left out of costValue
        withoutCost: allItems.filter((i) => i.closing > 0 && i.costPrice === null).length,
        mrpValue: Math.round(sum(allItems, (i) => i.closing * i.mrp)),
        damagedPcs: sum(damagedItems, (i) => i.damagedQty),
        damagedItemSizes: damagedItems.length,
        lowCount: allItems.filter((i) => i.isLowStock).length,
        outCount: allItems.filter((i) => i.isOutOfStock).length,
        slowCount: slowMovingItems.length,
        slowDays: SLOW_DAYS,
        fastCount: fastMovingItems.length,
        deadCount: allItems.filter((i) => i.movement === 'DEAD').length,
        deadDays: DEAD_DAYS,
        // Pieces on hand by how long they have waited (first in, first out)
        aging: { d0_30: bucket(0, 30), d31_90: bucket(31, 90), d91_180: bucket(91, 180), d180plus: bucket(181, 1e9) },
        avgAgeDays: aged.length
          ? Math.round(aged.reduce((t, i) => t + i.ageDays! * i.closing, 0) / aged.reduce((t, i) => t + i.closing, 0))
          : null,
      },
      counts: {
        all: allItems.length,
        lowOut: lowOutItems.length,
        damaged: damagedItems.length,
        slowMoving: slowMovingItems.length,
        fastMoving: fastMovingItems.length,
      },
      items: filteredItems,
    };
  }

  /**
   * Adjust Physical Stock for a Variant (through the one manual-adjust path)
   */
  public async adjustStock(scope: Scope, actorId: string, payload: AdjustStockPayload) {
    const branchId = await this.resolveBranchId(scope);
    if (!branchId) throw new ApiError(httpStatus.BAD_REQUEST, 'Branch not found');

    // Only the caller's own products
    const variant = await prisma.productVariant.findFirst({
      where: {
        id: payload.variantId,
        product: { companyId: scope.companyId, deletedAt: null, ...this.ownProducts(scope, branchId) },
      },
      include: { product: true },
    });
    if (!variant) throw new ApiError(httpStatus.NOT_FOUND, 'Product variant not found');

    const { previousQty, newQty } = await prisma.$transaction(async (tx) => {
      const [done] = await inventoryService.recordAdjustments(tx, {
        branchId,
        shopId: scope.shopId,
        companyId: scope.companyId,
        reason: payload.reason,
        notes: payload.notes || null,
        performedById: actorId,
        lines: [
          {
            variantId: payload.variantId,
            productId: variant.productId,
            label: `"${variant.product.name}" (${variant.variantName})`,
            type: payload.type === 'DAMAGE' ? 'MARK_DAMAGED' : payload.type,
            quantity: payload.quantity,
          },
        ],
      });
      if (done) return { previousQty: done.availableBefore, newQty: done.availableAfter };
      // A count that matches the system changes nothing
      const inv = await tx.inventory.findUnique({
        where: { branchId_variantId: { branchId, variantId: payload.variantId } },
      });
      return { previousQty: inv?.physicalQty ?? 0, newQty: inv?.physicalQty ?? 0 };
    });

    return {
      success: true,
      variantId: payload.variantId,
      previousQty,
      newQty,
      message: `Stock adjusted successfully for ${variant.product.name} (${variant.variantName}). New stock: ${newQty}`,
    };
  }

  /**
   * Record Physical Stock Count / Audit: every counted line in one transaction
   */
  public async recordPhysicalStockCount(scope: Scope, actorId: string, payload: PhysicalStockCountPayload) {
    const branchId = await this.resolveBranchId(scope);
    if (!branchId) throw new ApiError(httpStatus.BAD_REQUEST, 'Branch not found');

    if (payload.items.length > MAX_ADJUST_LINES) {
      throw new ApiError(httpStatus.BAD_REQUEST, `Count at most ${MAX_ADJUST_LINES} items at a time`);
    }
    // Only the caller's own products, checked for every line before anything changes
    const ids = [...new Set(payload.items.map((i) => i.variantId))];
    if (ids.length !== payload.items.length) {
      throw new ApiError(httpStatus.BAD_REQUEST, 'An item appears twice in this count');
    }
    const variants = await prisma.productVariant.findMany({
      where: {
        id: { in: ids },
        product: { companyId: scope.companyId, deletedAt: null, ...this.ownProducts(scope, branchId) },
      },
      select: { id: true, productId: true, variantName: true, product: { select: { name: true } } },
    });
    if (variants.length !== ids.length) throw new ApiError(httpStatus.NOT_FOUND, 'Product variant not found');
    const byId = new Map(variants.map((v) => [v.id, v]));

    return prisma.$transaction(async (tx) => {
      // One count at a time per branch, so two saves can't take the same audit number
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'stock-audit:' + branchId}))`;
      const auditNumber = await accountService.nextCode(tx, `AUD-${financialYear()}/`, 4, async (prefix) =>
        (
          await tx.physicalStockAudit.findMany({
            where: { branchId, auditNumber: { startsWith: prefix } },
            select: { auditNumber: true },
          })
        ).map((a) => a.auditNumber),
      );

      // A line that matches what the screen showed changes nothing (uncounted rows come in that way).
      // A counted line applies counted − shown, so sales made after the count was opened still count.
      const done = await inventoryService.recordAdjustments(tx, {
        branchId,
        shopId: scope.shopId,
        companyId: scope.companyId,
        reason: `Physical audit reconciliation (${auditNumber})`,
        notes: payload.notes || null,
        performedById: actorId,
        lines: payload.items
          .filter((i) => i.countedQty !== i.systemQty)
          .map((item) => {
            const v = byId.get(item.variantId)!;
            return {
              variantId: v.id,
              productId: v.productId,
              label: `"${v.product.name}" (${v.variantName})`,
              type: 'CORRECTION' as const,
              quantity: item.countedQty,
              expected: item.systemQty,
              reason: item.reason,
            };
          }),
      });
      const discrepanciesCount = done.length;
      const totalItemsCounted = payload.items.length;

      await tx.$executeRawUnsafe(`
        INSERT INTO "PhysicalStockAudit" (
          "id", "auditNumber", "shopId", "branchId", "companyId", "conductedById",
          "status", "totalItemsCounted", "discrepanciesCount", "notes", "auditItems", "createdAt"
        ) VALUES (
          $1, $2, $3, $4, $5, $6, 'COMPLETED', $7, $8, $9, $10::jsonb, CURRENT_TIMESTAMP
        )
      `, randomUUID(), auditNumber, scope.shopId || null, branchId, scope.companyId, actorId,
         totalItemsCounted, discrepanciesCount, payload.notes || null, JSON.stringify(payload.items));

      return {
        success: true,
        auditNumber,
        totalItemsCounted,
        discrepanciesCount,
        message: `Physical stock count ${auditNumber} completed. ${totalItemsCounted} items audited, ${discrepanciesCount} variances reconciled.`,
      };
    }, LONG_ADJUST_TX);
  }
}

export default new StockService();
