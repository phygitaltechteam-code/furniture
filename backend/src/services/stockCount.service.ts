import httpStatus from 'http-status';
import {Prisma} from '@prisma/client';
import prisma from '../client';
import ApiError from '../utils/ApiError';
import {financialYear} from '@utils/day';
import accountService from './account.service';
import inventoryService, {LONG_ADJUST_TX, MAX_ADJUST_LINES} from './inventory.service';
import {Scope} from './stock.service';

/*
 * Physical stock count, in two steps:
 *   1. DRAFT: scan labels (USB scanner at the counter, or phone cameras on the
 *      floor; several phones can scan into the same count). Each scan adds one
 *      piece; counts can be corrected by hand. Nothing touches stock yet.
 *   2. FINALISE: every counted size is corrected to what was counted.
 *
 * The system qty is noted the first time a size is scanned. On finalise only
 * counted - noted is applied, so sales made while counting are not undone.
 * Sizes that were never scanned are left as they are.
 */

export type CountLine = {
    variantId: string;
    productId: string;
    productName: string;
    variantName: string;
    finish: string;
    barcode: string;
    rackNo: string | null;
    systemQty: number;
    countedQty: number;
    scannedAt: string;
};

type Tx = Prisma.TransactionClient;

const linesOf = (json: Prisma.JsonValue): CountLine[] =>
    Array.isArray(json) ? (json as unknown as CountLine[]) : [];

class StockCountService {
    private async branchOf(scope: Scope) {
        if (scope.branchId) return scope.branchId;
        if (scope.shopId) {
            const shop = await prisma.shop.findUnique({where: {id: scope.shopId}, select: {branchId: true}});
            if (shop) return shop.branchId;
        }
        throw new ApiError(httpStatus.BAD_REQUEST, 'No branch is linked to this account');
    }

    /** A shop counts its own products; a branch its shops' and catalog ones */
    private ownProducts(scope: Scope, branchId: string): Prisma.ProductWhereInput {
        return scope.shopId ? {shopId: scope.shopId} : {OR: [{shopId: null}, {shop: {branchId}}]};
    }

    private where(scope: Scope, branchId: string, id?: string): Prisma.PhysicalStockAuditWhereInput {
        return {
            ...(id ? {id} : {}),
            branchId,
            companyId: scope.companyId,
            ...(scope.shopId ? {shopId: scope.shopId} : {}),
        };
    }

    private async names(ids: (string | null)[]) {
        const list = [...new Set(ids.filter(Boolean))] as string[];
        const users = list.length
            ? await prisma.user.findMany({where: {id: {in: list}}, select: {id: true, fullname: true}})
            : [];
        return new Map(users.map((u) => [u.id, u.fullname]));
    }

    private present = async (
        a: Prisma.PhysicalStockAuditGetPayload<object>,
        live?: Map<string, number>,
    ) => {
        const lines = linesOf(a.auditItems);
        const names = await this.names([a.conductedById, a.finalizedById]);
        const withLive = lines
            .map((l) => ({
                ...l,
                currentQty: live?.get(l.variantId) ?? null,
                difference: l.countedQty - l.systemQty,
            }))
            .sort((x, y) => y.scannedAt.localeCompare(x.scannedAt));
        return {
            id: a.id,
            auditNumber: a.auditNumber,
            title: a.title,
            status: a.status as 'DRAFT' | 'COMPLETED',
            notes: a.notes,
            createdAt: a.createdAt,
            updatedAt: a.updatedAt,
            finalizedAt: a.finalizedAt,
            conductedBy: names.get(a.conductedById) ?? null,
            finalizedBy: a.finalizedById ? (names.get(a.finalizedById) ?? null) : null,
            sizesCounted: lines.length,
            piecesCounted: lines.reduce((s, l) => s + l.countedQty, 0),
            short: lines.reduce((s, l) => s + Math.max(0, l.systemQty - l.countedQty), 0),
            excess: lines.reduce((s, l) => s + Math.max(0, l.countedQty - l.systemQty), 0),
            discrepanciesCount: a.status === 'COMPLETED' ? a.discrepanciesCount : lines.filter((l) => l.countedQty !== l.systemQty).length,
            lines: withLive,
        };
    };

    public async list(scope: Scope, query: {status?: 'DRAFT' | 'COMPLETED'; limit?: number}) {
        const branchId = await this.branchOf(scope);
        const rows = await prisma.physicalStockAudit.findMany({
            where: {...this.where(scope, branchId), ...(query.status ? {status: query.status} : {})},
            orderBy: [{status: 'desc'}, {createdAt: 'desc'}],
            take: query.limit ?? 50,
        });
        const names = await this.names(rows.map((r) => r.conductedById));
        return rows.map((r) => {
            const lines = linesOf(r.auditItems);
            return {
                id: r.id,
                auditNumber: r.auditNumber,
                title: r.title,
                status: r.status,
                createdAt: r.createdAt,
                updatedAt: r.updatedAt,
                finalizedAt: r.finalizedAt,
                conductedBy: names.get(r.conductedById) ?? null,
                sizesCounted: r.status === 'COMPLETED' ? r.totalItemsCounted : lines.length,
                piecesCounted: lines.reduce((s, l) => s + (Number(l.countedQty) || 0), 0),
                discrepanciesCount:
                    r.status === 'COMPLETED'
                        ? r.discrepanciesCount
                        : lines.filter((l) => l.countedQty !== l.systemQty).length,
            };
        });
    }

    public async create(scope: Scope, actorId: string, data: {title?: string; notes?: string}) {
        const branchId = await this.branchOf(scope);
        const audit = await prisma.$transaction(async (tx) => {
            await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'stock-audit:' + branchId}))`;
            const auditNumber = await accountService.nextCode(tx, `AUD-${financialYear()}/`, 4, async (prefix) =>
                (
                    await tx.physicalStockAudit.findMany({
                        where: {branchId, auditNumber: {startsWith: prefix}},
                        select: {auditNumber: true},
                    })
                ).map((a) => a.auditNumber),
            );
            return tx.physicalStockAudit.create({
                data: {
                    auditNumber,
                    branchId,
                    companyId: scope.companyId,
                    shopId: scope.shopId ?? null,
                    conductedById: actorId,
                    status: 'DRAFT',
                    title: data.title || null,
                    notes: data.notes || null,
                    auditItems: [],
                },
            });
        });
        return this.present(audit);
    }

    /** One count, with today's live stock of each counted size */
    public async get(scope: Scope, id: string) {
        const branchId = await this.branchOf(scope);
        const audit = await prisma.physicalStockAudit.findFirst({where: this.where(scope, branchId, id)});
        if (!audit) throw new ApiError(httpStatus.NOT_FOUND, 'Stock count not found');
        const ids = linesOf(audit.auditItems).map((l) => l.variantId);
        const inv = ids.length
            ? await prisma.inventory.findMany({
                  where: {branchId, variantId: {in: ids}},
                  select: {variantId: true, physicalQty: true},
              })
            : [];
        return this.present(audit, new Map(inv.map((i) => [i.variantId, i.physicalQty])));
    }

    /** Lock a draft for a change: two phones scanning at once must not lose a scan */
    private async draftForUpdate(tx: Tx, scope: Scope, branchId: string, id: string) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'stock-count:' + id}))`;
        const audit = await tx.physicalStockAudit.findFirst({where: this.where(scope, branchId, id)});
        if (!audit) throw new ApiError(httpStatus.NOT_FOUND, 'Stock count not found');
        if (audit.status !== 'DRAFT') {
            throw new ApiError(httpStatus.CONFLICT, 'This count is already finalised. Start a new count.');
        }
        return audit;
    }

    /** The size a scanned label belongs to: its barcode, variant SKU, or the SKU of a one-size product */
    private async findByCode(tx: Tx, scope: Scope, branchId: string, raw: string) {
        const code = raw.trim().toUpperCase();
        const product = {companyId: scope.companyId, deletedAt: null, ...this.ownProducts(scope, branchId)};
        const select = {
            id: true,
            productId: true,
            variantName: true,
            finish: true,
            barcode: true,
            variantSku: true,
            product: {select: {name: true}},
        } as const;
        const variant =
            (await tx.productVariant.findFirst({
                where: {product, OR: [{barcode: code}, {variantSku: code}, {barcode: raw.trim()}]},
                select,
            })) ??
            (await tx.productVariant
                .findMany({where: {product: {...product, sku: code}, isActive: true}, select, take: 2})
                .then((list) => (list.length === 1 ? list[0] : null)));
        if (!variant) {
            throw new ApiError(httpStatus.NOT_FOUND, `No product of this branch has the code ${raw.trim()}`, [
                {field: 'code', message: 'Unknown code'},
            ]);
        }
        return variant;
    }

    /** One scan: +qty to that size (the first scan notes the system qty) */
    public async scan(scope: Scope, id: string, data: {code: string; qty: number}) {
        const branchId = await this.branchOf(scope);
        const result = await prisma.$transaction(async (tx) => {
            const audit = await this.draftForUpdate(tx, scope, branchId, id);
            const v = await this.findByCode(tx, scope, branchId, data.code);
            const lines = linesOf(audit.auditItems);
            let line = lines.find((l) => l.variantId === v.id);
            if (!line) {
                if (lines.length >= MAX_ADJUST_LINES) {
                    throw new ApiError(httpStatus.BAD_REQUEST, `A count can hold ${MAX_ADJUST_LINES} sizes. Finalise it and start another.`);
                }
                const inv = await tx.inventory.findUnique({
                    where: {branchId_variantId: {branchId, variantId: v.id}},
                    select: {physicalQty: true, rackNo: true},
                });
                line = {
                    variantId: v.id,
                    productId: v.productId,
                    productName: v.product.name,
                    variantName: v.variantName,
                    finish: v.finish,
                    barcode: v.barcode ?? v.variantSku,
                    rackNo: inv?.rackNo ?? null,
                    systemQty: inv?.physicalQty ?? 0,
                    countedQty: 0,
                    scannedAt: new Date().toISOString(),
                };
                lines.push(line);
            }
            line.countedQty += data.qty;
            line.scannedAt = new Date().toISOString();
            await tx.physicalStockAudit.update({
                where: {id: audit.id},
                data: {auditItems: lines as unknown as Prisma.InputJsonValue, totalItemsCounted: lines.length},
            });
            return line;
        });
        return {line: result, count: await this.get(scope, id)};
    }

    /** Set a counted qty by hand (0 = counted, none found); remove = take the size out of this count */
    public async setLine(scope: Scope, id: string, data: {variantId: string; countedQty?: number; remove?: boolean}) {
        const branchId = await this.branchOf(scope);
        await prisma.$transaction(async (tx) => {
            const audit = await this.draftForUpdate(tx, scope, branchId, id);
            const lines = linesOf(audit.auditItems);
            const line = lines.find((l) => l.variantId === data.variantId);
            if (!line) throw new ApiError(httpStatus.NOT_FOUND, 'This size is not in the count');
            const next = data.remove ? lines.filter((l) => l !== line) : lines;
            if (!data.remove && data.countedQty !== undefined) line.countedQty = data.countedQty;
            await tx.physicalStockAudit.update({
                where: {id: audit.id},
                data: {auditItems: next as unknown as Prisma.InputJsonValue, totalItemsCounted: next.length},
            });
        });
        return this.get(scope, id);
    }

    public async update(scope: Scope, id: string, data: {title?: string; notes?: string}) {
        const branchId = await this.branchOf(scope);
        await prisma.$transaction(async (tx) => {
            const audit = await this.draftForUpdate(tx, scope, branchId, id);
            await tx.physicalStockAudit.update({
                where: {id: audit.id},
                data: {
                    ...(data.title !== undefined ? {title: data.title || null} : {}),
                    ...(data.notes !== undefined ? {notes: data.notes || null} : {}),
                },
            });
        });
        return this.get(scope, id);
    }

    /** Throw away a draft (nothing was posted) */
    public async discard(scope: Scope, id: string) {
        const branchId = await this.branchOf(scope);
        await prisma.$transaction(async (tx) => {
            const audit = await this.draftForUpdate(tx, scope, branchId, id);
            await tx.physicalStockAudit.delete({where: {id: audit.id}});
        });
        return {success: true};
    }

    /** Correct every counted size to its count, and close the count */
    public async finalize(scope: Scope, actorId: string, id: string) {
        const branchId = await this.branchOf(scope);
        const done = await prisma.$transaction(async (tx) => {
            const audit = await this.draftForUpdate(tx, scope, branchId, id);
            const lines = linesOf(audit.auditItems);
            if (!lines.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Scan at least one label before finalising');
            const adjusted = await inventoryService.recordAdjustments(tx, {
                branchId,
                shopId: scope.shopId,
                companyId: scope.companyId,
                reason: `Physical stock count (${audit.auditNumber})`,
                notes: audit.notes,
                performedById: actorId,
                lines: lines
                    .filter((l) => l.countedQty !== l.systemQty)
                    .map((l) => ({
                        variantId: l.variantId,
                        productId: l.productId,
                        label: `"${l.productName}" (${l.variantName})`,
                        type: 'CORRECTION' as const,
                        quantity: l.countedQty,
                        expected: l.systemQty,
                    })),
            });
            return tx.physicalStockAudit.update({
                where: {id: audit.id},
                data: {
                    status: 'COMPLETED',
                    totalItemsCounted: lines.length,
                    discrepanciesCount: adjusted.length,
                    finalizedAt: new Date(),
                    finalizedById: actorId,
                },
            });
        }, LONG_ADJUST_TX);
        return {
            ...(await this.get(scope, id)),
            message: `${done.auditNumber} finalised: ${done.totalItemsCounted} sizes counted, ${done.discrepanciesCount} corrected`,
        };
    }
}

export default new StockCountService();
