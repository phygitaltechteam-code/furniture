import httpStatus from 'http-status';
import {AccountStatus, BillStatus, Prisma, Role} from '@prisma/client';
import prisma from '../client';
import {ApiError} from '@utils/index';
import {Scope} from './account.service';

/*
 * Employee profile: pay terms, attendance, sales made as salesman, incentive,
 * overtime, payroll of a month and every payment. Also branch retention.
 *
 *   Salary earned  monthly salary less a day's pay for each day marked ABSENT
 *   Incentive      sales made as salesman (without GST) x incentive %
 *   Overtime       overtime entries of the month (hours x rate)
 *   Balance        earned - paid against that month (salary, incentive, OT, advance, bonus)
 */

export const PAYMENT_KINDS = ['SALARY', 'INCENTIVE', 'OVERTIME', 'ADVANCE', 'BONUS'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

const DAY_MS = 86_400_000;
const round2 = (v: number) => Math.round(v * 100) / 100;
const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const monthRange = (period: string) => {
    const [y, m] = period.split('-').map(Number);
    return {
        start: new Date(y, m - 1, 1),
        end: new Date(y, m, 1),
        days: new Date(y, m, 0).getDate(),
    };
};
const monthsBack = (n: number) => {
    const now = new Date();
    return Array.from({length: n}, (_, i) =>
        monthKey(new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1)),
    );
};
const tenureMonths = (from: Date | null, to: Date | null) => {
    if (!from) return null;
    const end = to ?? new Date();
    return Math.max(
        0,
        (end.getFullYear() - from.getFullYear()) * 12 +
            end.getMonth() -
            from.getMonth() -
            (end.getDate() < from.getDate() ? 1 : 0),
    );
};

const EMPLOYEE_SELECT = {
    id: true,
    fullname: true,
    phoneNumber: true,
    email: true,
    status: true,
    companyId: true,
    branchId: true,
    shopId: true,
    employeeCode: true,
    employeeRole: true,
    jobTitle: true,
    department: true,
    joiningDate: true,
    shift: true,
    monthlySalary: true,
    incentivePercent: true,
    otRatePerHour: true,
    exitDate: true,
    exitReason: true,
    createdAt: true,
    lastLoginAt: true,
    branch: {select: {id: true, name: true}},
    shop: {select: {id: true, name: true}},
} satisfies Prisma.UserSelect;

class EmployeeHrService {
    private scopeWhere(scope: Scope, id?: string): Prisma.UserWhereInput {
        return {
            ...(id ? {id} : {}),
            role: Role.EMPLOYEE,
            deletedAt: null,
            companyId: scope.companyId,
            ...(scope.branchId ? {branchId: scope.branchId} : {}),
            ...(scope.shopId ? {shopId: scope.shopId} : {}),
        };
    }

    /** 404 outside the caller's scope */
    private async employee(scope: Scope, id: string) {
        const e = await prisma.user.findFirst({
            where: this.scopeWhere(scope, id),
            select: EMPLOYEE_SELECT,
        });
        if (!e) throw new ApiError(httpStatus.NOT_FOUND, 'Employee not found');
        if (!e.companyId || !e.branchId)
            throw new ApiError(httpStatus.BAD_REQUEST, 'This employee is not linked to a branch');
        return e as typeof e & {companyId: string; branchId: string};
    }

    /** Everything on the profile, with the payroll of one month (YYYY-MM) */
    public async profile(scope: Scope, id: string, period: string) {
        const e = await this.employee(scope, id);
        const {start, end, days} = monthRange(period);
        const months = monthsBack(12);
        const yearStart = monthRange(months[0]).start;

        const [attendance, bills, overtime, payments] = await Promise.all([
            prisma.attendance.findMany({
                where: {userId: id, date: {gte: start, lt: end}},
                select: {date: true, status: true, inAt: true, outAt: true, note: true},
                orderBy: {date: 'asc'},
            }),
            prisma.salesBill.findMany({
                where: {
                    salesmanId: id,
                    status: BillStatus.CONFIRMED,
                    deletedAt: null,
                    billDate: {gte: yearStart},
                },
                select: {
                    id: true,
                    billNumber: true,
                    billDate: true,
                    customerName: true,
                    totalAmount: true,
                    taxAmount: true,
                    shop: {select: {name: true}},
                },
                orderBy: {billDate: 'desc'},
            }),
            prisma.employeeOvertime.findMany({
                where: {userId: id},
                orderBy: {date: 'desc'},
                take: 200,
            }),
            prisma.employeePayment.findMany({
                where: {userId: id},
                orderBy: {paidAt: 'desc'},
                take: 300,
            }),
        ]);

        // Sales and incentive by month (last 12 months)
        const pct = e.incentivePercent ?? 0;
        const byMonth = new Map(months.map((m) => [m, {bills: 0, sales: 0}]));
        for (const b of bills) {
            const row = byMonth.get(monthKey(b.billDate));
            if (!row) continue;
            row.bills += 1;
            row.sales += b.totalAmount - b.taxAmount;
        }
        const paidFor = (p: string, kinds: PaymentKind[]) =>
            round2(
                payments
                    .filter((x) => x.period === p && kinds.includes(x.kind as PaymentKind))
                    .reduce((s, x) => s + x.amount, 0),
            );
        const salesByMonth = months.map((m) => {
            const r = byMonth.get(m)!;
            const incentive = round2((r.sales * pct) / 100);
            return {
                period: m,
                bills: r.bills,
                sales: round2(r.sales),
                incentive,
                incentivePaid: paidFor(m, ['INCENTIVE']),
            };
        });

        // Attendance of the month
        const count = (s: string) => attendance.filter((a) => a.status === s).length;
        const present = attendance.filter((a) => a.status === 'IN' || a.status === 'OUT').length;
        const hours = attendance.reduce(
            (s, a) =>
                a.inAt && a.outAt ? s + (a.outAt.getTime() - a.inAt.getTime()) / 3_600_000 : s,
            0,
        );

        // Payroll of the month
        const salary = e.monthlySalary ?? 0;
        const absent = count('ABSENT');
        const salaryEarned = round2(Math.max(0, salary - (salary / days) * absent));
        const monthOt = overtime.filter((o) => o.date >= start && o.date < end);
        const otEarned = round2(monthOt.reduce((s, o) => s + o.amount, 0));
        const monthSales = round2(
            bills
                .filter((b) => b.billDate >= start && b.billDate < end)
                .reduce((s, b) => s + b.totalAmount - b.taxAmount, 0),
        );
        const incentiveEarned = round2((monthSales * pct) / 100);
        const earned = round2(salaryEarned + otEarned + incentiveEarned);
        const paidByKind = Object.fromEntries(
            PAYMENT_KINDS.map((k) => [k, paidFor(period, [k])]),
        ) as Record<PaymentKind, number>;
        const paid = round2(Object.values(paidByKind).reduce((s, v) => s + v, 0));

        return {
            employee: {
                ...e,
                tenureMonths: tenureMonths(e.joiningDate, e.exitDate),
            },
            period,
            attendance: {
                days,
                present,
                leave: count('LEAVE'),
                absent,
                unmarked: Math.max(
                    0,
                    Math.min(
                        days,
                        Math.ceil((Math.min(Date.now(), end.getTime()) - start.getTime()) / DAY_MS),
                    ) - attendance.length,
                ),
                hours: round2(hours),
                rows: attendance,
            },
            payroll: {
                monthlySalary: salary,
                salaryEarned,
                absentDeduction: round2(salary - salaryEarned),
                overtimeHours: round2(monthOt.reduce((s, o) => s + o.hours, 0)),
                otEarned,
                monthSales,
                incentivePercent: pct,
                incentiveEarned,
                earned,
                paidByKind,
                paid,
                balance: round2(earned - paid),
            },
            sales: {
                byMonth: salesByMonth,
                total12: round2(salesByMonth.reduce((s, m) => s + m.sales, 0)),
                bills12: bills.length,
                recent: bills.slice(0, 50).map((b) => ({
                    id: b.id,
                    billNumber: b.billNumber,
                    billDate: b.billDate,
                    customerName: b.customerName,
                    shop: b.shop.name,
                    net: round2(b.totalAmount - b.taxAmount),
                    total: b.totalAmount,
                })),
            },
            overtime,
            payments,
        };
    }

    public async setTerms(
        scope: Scope,
        id: string,
        data: {
            monthlySalary?: number | null;
            incentivePercent?: number | null;
            otRatePerHour?: number | null;
        },
    ) {
        await this.employee(scope, id);
        return prisma.user.update({where: {id}, data, select: EMPLOYEE_SELECT});
    }

    public async addOvertime(
        scope: Scope,
        actorId: string,
        id: string,
        data: {date: string; hours: number; rate?: number; note?: string},
    ) {
        const e = await this.employee(scope, id);
        const rate = data.rate ?? e.otRatePerHour ?? 0;
        if (rate <= 0)
            throw new ApiError(
                httpStatus.BAD_REQUEST,
                'Set an overtime rate per hour first, or enter a rate',
            );
        return prisma.employeeOvertime.create({
            data: {
                companyId: e.companyId,
                branchId: e.branchId,
                userId: id,
                date: new Date(`${data.date}T00:00:00Z`),
                hours: data.hours,
                rate,
                amount: round2(data.hours * rate),
                note: data.note || null,
                createdById: actorId,
            },
        });
    }

    public async removeOvertime(scope: Scope, id: string, entryId: string) {
        await this.employee(scope, id);
        const {count} = await prisma.employeeOvertime.deleteMany({
            where: {id: entryId, userId: id},
        });
        if (!count) throw new ApiError(httpStatus.NOT_FOUND, 'Overtime entry not found');
        return {id: entryId};
    }

    public async addPayment(
        scope: Scope,
        actorId: string,
        id: string,
        data: {
            kind: PaymentKind;
            period: string;
            amount: number;
            mode: string;
            accountName?: string;
            reference?: string;
            note?: string;
            paidAt?: string;
        },
    ) {
        const e = await this.employee(scope, id);
        return prisma.employeePayment.create({
            data: {
                companyId: e.companyId,
                branchId: e.branchId,
                userId: id,
                kind: data.kind,
                period: data.period,
                amount: data.amount,
                mode: data.mode,
                accountName: data.accountName || null,
                reference: data.reference || null,
                note: data.note || null,
                ...(data.paidAt ? {paidAt: new Date(`${data.paidAt}T12:00:00`)} : {}),
                createdById: actorId,
            },
        });
    }

    public async removePayment(scope: Scope, id: string, paymentId: string) {
        await this.employee(scope, id);
        const {count} = await prisma.employeePayment.deleteMany({
            where: {id: paymentId, userId: id},
        });
        if (!count) throw new ApiError(httpStatus.NOT_FOUND, 'Payment not found');
        return {id: paymentId};
    }

    /** Mark as left (exitDate) or, with null, back at work. Leaving also closes the login. */
    public async setExit(
        scope: Scope,
        id: string,
        data: {exitDate: string | null; reason?: string},
    ) {
        await this.employee(scope, id);
        if (data.exitDate === null) {
            return prisma.user.update({
                where: {id},
                data: {exitDate: null, exitReason: null, status: AccountStatus.ACTIVE},
                select: EMPLOYEE_SELECT,
            });
        }
        return prisma.user.update({
            where: {id},
            data: {
                exitDate: new Date(`${data.exitDate}T00:00:00Z`),
                exitReason: data.reason || null,
                status: AccountStatus.INACTIVE,
                sessionsRevokedAt: new Date(),
                refreshToken: null,
            },
            select: EMPLOYEE_SELECT,
        });
    }

    /**
     * Retention over the last 12 months:
     *   rate = employees there 12 months ago who are still here / employees there 12 months ago
     */
    public async retention(scope: Scope) {
        const yearAgo = new Date(Date.now() - 365 * DAY_MS);
        const all = await prisma.user.findMany({
            where: {
                role: Role.EMPLOYEE,
                companyId: scope.companyId,
                ...(scope.branchId ? {branchId: scope.branchId} : {}),
                ...(scope.shopId ? {shopId: scope.shopId} : {}),
                OR: [{deletedAt: null}, {exitDate: {not: null}}],
            },
            select: {
                id: true,
                joiningDate: true,
                createdAt: true,
                exitDate: true,
                deletedAt: true,
                exitReason: true,
            },
        });
        const joined = (u: (typeof all)[number]) => u.joiningDate ?? u.createdAt;
        const left = (u: (typeof all)[number]) => u.exitDate ?? u.deletedAt;
        const active = all.filter((u) => !left(u));
        const atStart = all.filter((u) => joined(u) <= yearAgo && (!left(u) || left(u)! > yearAgo));
        const stayed = atStart.filter((u) => !left(u));
        const leftYear = all.filter((u) => left(u) && left(u)! > yearAgo);
        const tenures = active.map((u) => tenureMonths(joined(u), null) ?? 0);
        const reasons = new Map<string, number>();
        for (const u of leftYear) {
            const r = u.exitReason?.trim() || 'Not given';
            reasons.set(r, (reasons.get(r) ?? 0) + 1);
        }
        return {
            active: active.length,
            joined12: all.filter((u) => joined(u) > yearAgo).length,
            left12: leftYear.length,
            retentionRate: atStart.length
                ? Math.round((stayed.length / atStart.length) * 1000) / 10
                : null,
            avgTenureMonths: tenures.length
                ? Math.round((tenures.reduce((s, t) => s + t, 0) / tenures.length) * 10) / 10
                : null,
            exitReasons: [...reasons.entries()]
                .map(([reason, count]) => ({reason, count}))
                .sort((a, b) => b.count - a.count),
        };
    }
}

export default new EmployeeHrService();
