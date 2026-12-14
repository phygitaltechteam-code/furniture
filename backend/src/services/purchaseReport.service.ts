import httpStatus from 'http-status';
import {BillStatus, Prisma} from '@prisma/client';
import prisma from '../client';
import ApiError from '../utils/ApiError';
import {dayRange, round2} from '../utils/day';
import {Scope} from './supplier.service';

/*
 * Purchase report of a branch (or one shop) for a date range, and the
 * purchase history of one supplier. Only confirmed purchase bills count.
 */

export type Range = {from: string; to: string};

const billWhere = (scope: Scope, range: Range, supplierName?: string): Prisma.PurchaseBillWhereInput => ({
    branchId: scope.branchId,
    companyId: scope.companyId,
    ...(scope.shopId ? {shopId: scope.shopId} : {}),
    status: BillStatus.CONFIRMED,
    deletedAt: null,
    billDate: {gte: dayRange(range.from).start, lt: dayRange(range.to).end},
    ...(supplierName ? {supplierName: {equals: supplierName.trim(), mode: 'insensitive'}} : {}),
});

type BillRow = Prisma.PurchaseBillGetPayload<{
    include: {items: {include: {product: {select: {name: true}}; variant: {select: {variantName: true; finish: true}}}}};
}>;

/** Product-wise totals of a set of bills: qty, value, last rate */
const productsOf = (bills: BillRow[]) => {
    const map = new Map<
        string,
        {variantId: string; productId: string; productName: string; variantName: string; finish: string; qty: number; value: number; lastRate: number; lastDate: Date; bills: Set<string>}
    >();
    for (const b of bills) {
        for (const i of b.items) {
            const row = map.get(i.variantId) ?? {
                variantId: i.variantId,
                productId: i.productId,
                productName: i.product.name,
                variantName: i.variant.variantName,
                finish: i.variant.finish,
                qty: 0,
                value: 0,
                lastRate: i.unitCost,
                lastDate: b.billDate,
                bills: new Set<string>(),
            };
            row.qty += i.quantity;
            row.value += i.totalCost;
            row.bills.add(b.id);
            if (b.billDate >= row.lastDate) {
                row.lastDate = b.billDate;
                row.lastRate = i.unitCost;
            }
            map.set(i.variantId, row);
        }
    }
    return [...map.values()]
        .map((r) => ({...r, value: round2(r.value), bills: r.bills.size}))
        .sort((a, b) => b.value - a.value);
};

const billOut = (b: BillRow) => ({
    id: b.id,
    billNumber: b.billNumber,
    supplierName: b.supplierName,
    supplierInvoiceNo: b.supplierInvoiceNo,
    billDate: b.billDate,
    lines: b.items.length,
    qty: b.items.reduce((s, i) => s + i.quantity, 0),
    subtotal: b.subtotal,
    taxAmount: b.taxAmount,
    totalAmount: b.totalAmount,
    amountPaid: b.amountPaid,
    balanceDue: b.balanceDue,
    paymentStatus: b.paymentStatus,
});

const INCLUDE = {
    items: {include: {product: {select: {name: true}}, variant: {select: {variantName: true, finish: true}}}},
} as const;

class PurchaseReportService {
    /** Purchases of the range: totals, every bill, supplier-wise and product-wise */
    public async report(scope: Scope, range: Range & {supplier?: string}) {
        const bills = await prisma.purchaseBill.findMany({
            where: billWhere(scope, range, range.supplier),
            include: INCLUDE,
            orderBy: {billDate: 'desc'},
        });
        const suppliers = await prisma.supplier.findMany({
            where: {branchId: scope.branchId},
            select: {id: true, name: true, phone: true, city: true},
        });
        const idOf = new Map(suppliers.map((s) => [s.name.trim().toLowerCase(), s]));

        const bySupplier = new Map<string, {name: string; bills: number; qty: number; total: number; paid: number; due: number; last: Date}>();
        for (const b of bills) {
            const key = b.supplierName.trim().toLowerCase();
            const row = bySupplier.get(key) ?? {name: b.supplierName, bills: 0, qty: 0, total: 0, paid: 0, due: 0, last: b.billDate};
            row.bills += 1;
            row.qty += b.items.reduce((s, i) => s + i.quantity, 0);
            row.total += b.totalAmount;
            row.paid += b.amountPaid;
            row.due += b.balanceDue;
            if (b.billDate > row.last) row.last = b.billDate;
            bySupplier.set(key, row);
        }
        const total = round2(bills.reduce((s, b) => s + b.totalAmount, 0));

        return {
            period: range,
            summary: {
                bills: bills.length,
                suppliers: bySupplier.size,
                pieces: bills.reduce((s, b) => s + b.items.reduce((t, i) => t + i.quantity, 0), 0),
                subtotal: round2(bills.reduce((s, b) => s + b.subtotal, 0)),
                tax: round2(bills.reduce((s, b) => s + b.taxAmount, 0)),
                total,
                paid: round2(bills.reduce((s, b) => s + b.amountPaid, 0)),
                due: round2(bills.reduce((s, b) => s + b.balanceDue, 0)),
                avgBill: bills.length ? round2(total / bills.length) : 0,
            },
            suppliers: [...bySupplier.entries()]
                .map(([key, r]) => ({
                    supplierId: idOf.get(key)?.id ?? null,
                    name: r.name,
                    phone: idOf.get(key)?.phone ?? null,
                    city: idOf.get(key)?.city ?? null,
                    bills: r.bills,
                    qty: r.qty,
                    total: round2(r.total),
                    paid: round2(r.paid),
                    due: round2(r.due),
                    share: total ? Math.round((r.total / total) * 1000) / 10 : 0,
                    lastPurchase: r.last,
                }))
                .sort((a, b) => b.total - a.total),
            products: productsOf(bills).slice(0, 100),
            bills: bills.map(billOut),
        };
    }

    /** Everything bought from one supplier: totals, bills, products, payments and returns */
    public async supplierHistory(scope: Scope, supplierId: string, range: Range) {
        const supplier = await prisma.supplier.findFirst({where: {id: supplierId, branchId: scope.branchId}});
        if (!supplier) throw new ApiError(httpStatus.NOT_FOUND, 'Supplier not found');
        const [bills, returns, onAccount, firstEver] = await Promise.all([
            prisma.purchaseBill.findMany({
                where: billWhere(scope, range, supplier.name),
                include: {...INCLUDE, payments: {orderBy: {paidAt: 'asc'}}},
                orderBy: {billDate: 'desc'},
            }),
            prisma.purchaseReturn.findMany({
                where: {
                    branchId: scope.branchId,
                    ...(scope.shopId ? {shopId: scope.shopId} : {}),
                    supplierName: {equals: supplier.name, mode: 'insensitive'},
                    status: 'CONFIRMED',
                    returnDate: {gte: dayRange(range.from).start, lt: dayRange(range.to).end},
                },
                orderBy: {returnDate: 'desc'},
            }),
            prisma.supplierPayment.findMany({
                where: {
                    supplierId: supplier.id,
                    billId: null,
                    paymentDate: {gte: dayRange(range.from).start, lt: dayRange(range.to).end},
                },
                orderBy: {paymentDate: 'desc'},
            }),
            prisma.purchaseBill.findFirst({
                where: {...billWhere(scope, {from: '2000-01-01', to: range.to}, supplier.name)},
                orderBy: {billDate: 'asc'},
                select: {billDate: true},
            }),
        ]);
        const total = round2(bills.reduce((s, b) => s + b.totalAmount, 0));
        const payments = [
            ...bills.flatMap((b) =>
                b.payments.map((p) => ({id: p.id, date: p.paidAt, amount: p.amount, mode: p.mode, ref: b.billNumber, note: p.note})),
            ),
            ...onAccount.map((p) => ({id: p.id, date: p.paymentDate, amount: p.amount, mode: p.paymentMode, ref: p.receiptNumber, note: null})),
        ].sort((a, b) => b.date.getTime() - a.date.getTime());

        return {
            supplier: {
                id: supplier.id,
                name: supplier.name,
                contactPerson: supplier.contactPerson,
                phone: supplier.phone,
                gstin: supplier.gstin,
                city: supplier.city,
                paymentTerms: supplier.paymentTerms,
            },
            period: range,
            summary: {
                bills: bills.length,
                pieces: bills.reduce((s, b) => s + b.items.reduce((t, i) => t + i.quantity, 0), 0),
                total,
                paid: round2(payments.reduce((s, p) => s + p.amount, 0)),
                due: round2(bills.reduce((s, b) => s + b.balanceDue, 0)),
                returns: round2(returns.reduce((s, r) => s + r.totalAmount, 0)),
                avgBill: bills.length ? round2(total / bills.length) : 0,
                lastPurchase: bills[0]?.billDate ?? null,
                supplierSince: firstEver?.billDate ?? null,
            },
            bills: bills.map(billOut),
            products: productsOf(bills),
            payments,
            returns: returns.map((r) => ({id: r.id, returnNumber: r.returnNumber, date: r.returnDate, amount: r.totalAmount, settleAs: r.settleAs})),
        };
    }
}

export default new PurchaseReportService();
