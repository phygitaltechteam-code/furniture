import httpStatus from 'http-status';
import {Prisma} from '@prisma/client';
import prisma from '../client';
import {ApiError} from '@utils/index';

export type BranchScope = {companyId: string; branchId: string; shopId?: string};

export const ACCOUNT_TYPES = ['CASH', 'BANK', 'UPI', 'WALLET', 'OTHER'] as const;

export type AccountInput = {
    name: string;
    type: (typeof ACCOUNT_TYPES)[number];
    bankName?: string | null;
    accountNumber?: string | null;
    ifsc?: string | null;
    upiId?: string | null;
    openingBalance?: number;
    notes?: string | null;
    isActive?: boolean;
};

const round2 = (v: number) => Math.round(v * 100) / 100;
const key = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** Ready-made accounts so the pickers are never empty on a new branch */
const STARTER: AccountInput[] = [
    {name: 'Cash in counter', type: 'CASH'},
    {name: 'Petty cash', type: 'CASH'},
    {name: 'Bank account', type: 'BANK'},
];

/**
 * Account master of a branch. Payments elsewhere store the account's name as
 * text (supplier paidFrom, bank deposit bank, expense paidBy, employee
 * payment accountName), so totals here are matched by name.
 */
class MoneyAccountService {
    private async ensureStarter(scope: BranchScope) {
        const count = await prisma.moneyAccount.count({where: {branchId: scope.branchId}});
        if (count) return;
        await prisma.moneyAccount.createMany({
            data: STARTER.map((a) => ({
                ...a,
                companyId: scope.companyId,
                branchId: scope.branchId,
            })),
            skipDuplicates: true,
        });
    }

    /** Light list for pickers */
    public async options(scope: BranchScope) {
        await this.ensureStarter(scope);
        return prisma.moneyAccount.findMany({
            where: {branchId: scope.branchId, isActive: true},
            select: {
                id: true,
                name: true,
                type: true,
                bankName: true,
                accountNumber: true,
                upiId: true,
            },
            orderBy: [{type: 'asc'}, {name: 'asc'}],
        });
    }

    /** Full master: every account with money in / out recorded against it */
    public async list(scope: BranchScope) {
        await this.ensureStarter(scope);
        const branchId = scope.branchId;
        const [accounts, supplierPaid, employeePaid, expenses, deposits, shopDeposits] =
            await Promise.all([
                prisma.moneyAccount.findMany({
                    where: {branchId},
                    orderBy: [{isActive: 'desc'}, {type: 'asc'}, {name: 'asc'}],
                }),
                prisma.supplierPayment.groupBy({
                    by: ['paidFrom'],
                    where: {branchId},
                    _sum: {amount: true},
                    _count: true,
                }),
                prisma.employeePayment.groupBy({
                    by: ['accountName'],
                    where: {branchId},
                    _sum: {amount: true},
                    _count: true,
                }),
                prisma.expense.groupBy({
                    by: ['paidBy'],
                    where: {branchId},
                    _sum: {amount: true},
                    _count: true,
                }),
                prisma.bankDeposit.groupBy({
                    by: ['bank'],
                    where: {branchId},
                    _sum: {amount: true},
                    _count: true,
                }),
                prisma.cashEntry.groupBy({
                    by: ['bankName'],
                    where: {type: 'BANK_DEPOSIT', shop: {branchId}},
                    _sum: {amount: true},
                    _count: true,
                }),
            ]);

        const tally = new Map<string, {in: number; out: number; entries: number}>();
        const add = (
            name: string | null,
            amount: number | null,
            count: number,
            dir: 'in' | 'out',
        ) => {
            const k = key(name);
            if (!k) return;
            const t = tally.get(k) ?? {in: 0, out: 0, entries: 0};
            t[dir] += amount ?? 0;
            t.entries += count;
            tally.set(k, t);
        };
        supplierPaid.forEach((r) => add(r.paidFrom, r._sum.amount, r._count, 'out'));
        employeePaid.forEach((r) => add(r.accountName, r._sum.amount, r._count, 'out'));
        expenses.forEach((r) => add(r.paidBy, r._sum.amount, r._count, 'out'));
        deposits.forEach((r) => add(r.bank, r._sum.amount, r._count, 'in'));
        shopDeposits.forEach((r) => add(r.bankName, r._sum.amount, r._count, 'in'));

        const items = accounts.map((a) => {
            const t = tally.get(key(a.name)) ?? {in: 0, out: 0, entries: 0};
            return {
                ...a,
                moneyIn: round2(t.in),
                moneyOut: round2(t.out),
                entries: t.entries,
                balance: round2(a.openingBalance + t.in - t.out),
            };
        });
        return {
            items,
            summary: {
                accounts: items.filter((a) => a.isActive).length,
                cash: round2(
                    items.filter((a) => a.type === 'CASH').reduce((s, a) => s + a.balance, 0),
                ),
                bank: round2(
                    items.filter((a) => a.type !== 'CASH').reduce((s, a) => s + a.balance, 0),
                ),
            },
        };
    }

    public async create(scope: BranchScope, actorId: string, data: AccountInput) {
        try {
            return await prisma.moneyAccount.create({
                data: {
                    ...data,
                    name: data.name.trim(),
                    companyId: scope.companyId,
                    branchId: scope.branchId,
                    createdById: actorId,
                },
            });
        } catch (e) {
            if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
                throw new ApiError(
                    httpStatus.CONFLICT,
                    `An account named "${data.name.trim()}" already exists`,
                );
            throw e;
        }
    }

    public async update(scope: BranchScope, id: string, data: Partial<AccountInput>) {
        const found = await prisma.moneyAccount.findFirst({where: {id, branchId: scope.branchId}});
        if (!found) throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
        // Past payments keep the name as text: a rename would orphan them
        if (data.name && key(data.name) !== key(found.name)) {
            const used = await this.usedCount(scope.branchId, found.name);
            if (used)
                throw new ApiError(
                    httpStatus.BAD_REQUEST,
                    `"${found.name}" is used on ${used} payments; it cannot be renamed. Add a new account instead.`,
                );
        }
        try {
            return await prisma.moneyAccount.update({
                where: {id},
                data: {...data, ...(data.name ? {name: data.name.trim()} : {})},
            });
        } catch (e) {
            if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002')
                throw new ApiError(httpStatus.CONFLICT, 'Another account already has this name');
            throw e;
        }
    }

    public async remove(scope: BranchScope, id: string) {
        const found = await prisma.moneyAccount.findFirst({where: {id, branchId: scope.branchId}});
        if (!found) throw new ApiError(httpStatus.NOT_FOUND, 'Account not found');
        const used = await this.usedCount(scope.branchId, found.name);
        if (used)
            throw new ApiError(
                httpStatus.BAD_REQUEST,
                `"${found.name}" is used on ${used} payments. Deactivate it instead.`,
            );
        await prisma.moneyAccount.delete({where: {id}});
        return {id};
    }

    private async usedCount(branchId: string, name: string) {
        const n = {equals: name, mode: 'insensitive' as const};
        const counts = await Promise.all([
            prisma.supplierPayment.count({where: {branchId, paidFrom: n}}),
            prisma.employeePayment.count({where: {branchId, accountName: n}}),
            prisma.expense.count({where: {branchId, paidBy: n}}),
            prisma.bankDeposit.count({where: {branchId, bank: n}}),
            prisma.cashEntry.count({where: {shop: {branchId}, bankName: n}}),
        ]);
        return counts.reduce((s, c) => s + c, 0);
    }
}

export default new MoneyAccountService();
