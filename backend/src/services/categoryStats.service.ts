import {BillStatus, MovementType} from '@prisma/client';
import prisma from '../client';
import {BranchScope} from './moneyAccount.service';

/*
 * Category / subcategory figures for one branch (and a date range for sales):
 *
 *   Stock        pieces on hand now, and their value at average purchase cost
 *   Avg aging    days the stock on hand has waited, weighted by pieces (first in, first out)
 *   Avg purchase average purchase cost per piece over every confirmed purchase bill
 *   Avg sale     average selling price per piece in the period (without GST)
 *   Profit       sales without GST - pieces sold x average purchase cost
 */

const DAY_MS = 86_400_000;
const INBOUND: MovementType[] = [
    MovementType.PURCHASE_IN,
    MovementType.ADJUSTMENT_INCREASE,
    MovementType.RETURN_RESTOCK,
    MovementType.TRANSFER_IN,
    MovementType.PRODUCTION_IN,
];
const round2 = (v: number) => Math.round(v * 100) / 100;
const day = (s: string) => new Date(`${s}T00:00:00`);

export type CategoryStat = {
    id: string;
    products: number;
    stockQty: number;
    stockValue: number;
    avgAgeDays: number | null;
    avgPurchase: number | null;
    avgSale: number | null;
    soldQty: number;
    sales: number;
    cost: number;
    profit: number;
    margin: number | null;
};

class CategoryStatsService {
    public async stats(
        scope: BranchScope,
        by: 'category' | 'subcategory',
        range: {from: string; to: string},
    ) {
        const {companyId, branchId} = scope;
        const gte = day(range.from);
        const lt = new Date(day(range.to).getTime() + DAY_MS);

        const variants = await prisma.productVariant.findMany({
            where: {product: {companyId, deletedAt: null}},
            select: {
                id: true,
                product: {
                    select: {id: true, categoryId: true, subcategoryId: true, purchasePrice: true},
                },
                inventories: {where: {branchId}, select: {physicalQty: true}},
            },
        });
        const groupOf = new Map<string, string>();
        const productOf = new Map<string, string>();
        const fallbackCost = new Map<string, number>();
        for (const v of variants) {
            const g = by === 'category' ? v.product.categoryId : v.product.subcategoryId;
            if (!g) continue;
            groupOf.set(v.id, g);
            productOf.set(v.id, v.product.id);
            if (v.product.purchasePrice > 0) fallbackCost.set(v.id, v.product.purchasePrice);
        }
        const ids = [...groupOf.keys()];
        if (!ids.length) return {range, items: [] as CategoryStat[]};

        const [purchases, sales, returns, inbound] = await Promise.all([
            prisma.purchaseBillItem.findMany({
                where: {
                    variantId: {in: ids},
                    bill: {branchId, status: BillStatus.CONFIRMED, deletedAt: null},
                },
                select: {variantId: true, quantity: true, unitCost: true},
            }),
            prisma.salesBillItem.findMany({
                where: {
                    variantId: {in: ids},
                    bill: {
                        branchId,
                        ...(scope.shopId ? {shopId: scope.shopId} : {}),
                        status: BillStatus.CONFIRMED,
                        deletedAt: null,
                        billDate: {gte, lt},
                    },
                },
                select: {
                    variantId: true,
                    quantity: true,
                    totalPrice: true,
                    taxRate: true,
                    bill: {select: {pricesIncludeTax: true}},
                },
            }),
            prisma.creditNoteItem.findMany({
                where: {
                    variantId: {in: ids},
                    creditNote: {
                        branchId,
                        ...(scope.shopId ? {shopId: scope.shopId} : {}),
                        status: 'APPROVED',
                        createdAt: {gte, lt},
                    },
                },
                select: {variantId: true, quantity: true, taxableAmount: true},
            }),
            prisma.stockMovement.findMany({
                where: {branchId, variantId: {in: ids}, type: {in: INBOUND}},
                select: {variantId: true, quantity: true, createdAt: true},
                orderBy: {createdAt: 'desc'},
            }),
        ]);

        // Average purchase cost of each size
        const bought = new Map<string, {qty: number; value: number}>();
        for (const p of purchases) {
            const b = bought.get(p.variantId) ?? {qty: 0, value: 0};
            b.qty += p.quantity;
            b.value += p.quantity * p.unitCost;
            bought.set(p.variantId, b);
        }
        const costOf = (variantId: string) => {
            const b = bought.get(variantId);
            return b?.qty ? b.value / b.qty : (fallbackCost.get(variantId) ?? null);
        };

        type Acc = {
            products: Set<string>;
            stockQty: number;
            stockValue: number;
            ageWeighted: number;
            agedQty: number;
            boughtQty: number;
            boughtValue: number;
            soldQty: number;
            sales: number;
            cost: number;
        };
        const acc = new Map<string, Acc>();
        const of = (g: string) => {
            let a = acc.get(g);
            if (!a) {
                a = {
                    products: new Set(),
                    stockQty: 0,
                    stockValue: 0,
                    ageWeighted: 0,
                    agedQty: 0,
                    boughtQty: 0,
                    boughtValue: 0,
                    soldQty: 0,
                    sales: 0,
                    cost: 0,
                };
                acc.set(g, a);
            }
            return a;
        };

        // Stock on hand and its age: walk stock-ins newest first until they cover the count
        const onHand = new Map(variants.map((v) => [v.id, v.inventories[0]?.physicalQty ?? 0]));
        const ins = new Map<string, {quantity: number; createdAt: Date}[]>();
        for (const m of inbound) {
            const list = ins.get(m.variantId) ?? [];
            list.push(m);
            ins.set(m.variantId, list);
        }
        const now = Date.now();
        for (const id of ids) {
            const g = groupOf.get(id)!;
            const a = of(g);
            a.products.add(productOf.get(id)!);
            const qty = onHand.get(id) ?? 0;
            if (qty <= 0) continue;
            a.stockQty += qty;
            a.stockValue += qty * (costOf(id) ?? 0);
            let left = qty;
            for (const m of ins.get(id) ?? []) {
                if (left <= 0) break;
                const take = Math.min(left, Math.abs(m.quantity));
                a.ageWeighted += take * ((now - m.createdAt.getTime()) / DAY_MS);
                a.agedQty += take;
                left -= take;
            }
        }
        for (const [variantId, b] of bought) {
            const g = groupOf.get(variantId);
            if (!g) continue;
            const a = of(g);
            a.boughtQty += b.qty;
            a.boughtValue += b.value;
        }
        for (const s of sales) {
            const g = groupOf.get(s.variantId)!;
            const a = of(g);
            // Line totals include GST when the bill's prices did; take it out for profit
            const net = s.bill.pricesIncludeTax
                ? s.totalPrice / (1 + s.taxRate / 100)
                : s.totalPrice;
            a.soldQty += s.quantity;
            a.sales += net;
            a.cost += s.quantity * (costOf(s.variantId) ?? 0);
        }
        for (const r of returns) {
            const g = groupOf.get(r.variantId)!;
            const a = of(g);
            a.soldQty -= r.quantity;
            a.sales -= r.taxableAmount;
            a.cost -= r.quantity * (costOf(r.variantId) ?? 0);
        }

        const items: CategoryStat[] = [...acc.entries()].map(([id, a]) => {
            const profit = a.sales - a.cost;
            return {
                id,
                products: a.products.size,
                stockQty: a.stockQty,
                stockValue: round2(a.stockValue),
                avgAgeDays: a.agedQty ? Math.round(a.ageWeighted / a.agedQty) : null,
                avgPurchase: a.boughtQty ? round2(a.boughtValue / a.boughtQty) : null,
                avgSale: a.soldQty > 0 ? round2(a.sales / a.soldQty) : null,
                soldQty: a.soldQty,
                sales: round2(a.sales),
                cost: round2(a.cost),
                profit: round2(profit),
                margin: a.sales > 0 ? Math.round((profit / a.sales) * 1000) / 10 : null,
            };
        });
        return {range, items};
    }
}

export default new CategoryStatsService();
