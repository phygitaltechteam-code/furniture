import {Request} from 'express';
import httpStatus from 'http-status';
import {Role} from '@prisma/client';
import {catchAsync, ApiError, ApiResponse} from '@utils/index';
import {auditService} from '@services/index';
import prisma from '../client';
import {Scope} from '../services/account.service';
import moneyAccountService, {BranchScope} from '../services/moneyAccount.service';
import employeeHrService from '../services/employeeHr.service';
import categoryStatsService from '../services/categoryStats.service';
import * as v from '../validations/hr.validation';

/*
 * Phase 3 masters: Account master, employee profile (pay, incentive, OT,
 * payments, exit) with retention, and category / subcategory figures.
 */

type Res = Parameters<Parameters<typeof catchAsync>[0]>[1];
const ok = (res: Res, data: unknown, message: string, status = 200) =>
    res.status(status).json(new ApiResponse(status, data, message));

/** Same scope as the employees master: company, branch or shop */
const orgScope = (req: Request): Scope => {
    const {role, companyId, branchId, shopId} = req.user;
    if (role === Role.SUPER_ADMIN) return {};
    if (!companyId)
        throw new ApiError(httpStatus.FORBIDDEN, 'No company is linked to this account');
    if (role === Role.ADMIN) return {companyId};
    if (!branchId) throw new ApiError(httpStatus.FORBIDDEN, 'No branch is linked to this account');
    if (role !== Role.BRANCH_MANAGER) return {companyId, branchId};
    if (!shopId) throw new ApiError(httpStatus.FORBIDDEN, 'No shop is linked to this account');
    return {companyId, branchId, shopId};
};

/** The branch whose accounts / stock are used: a shop's branch, or the branch admin's */
const branchScope = async (req: Request): Promise<BranchScope> => {
    const {companyId, branchId, shopId} = req.user;
    if (companyId && shopId) {
        const shop = await prisma.shop.findFirst({
            where: {id: shopId, companyId},
            select: {branchId: true},
        });
        if (shop) return {companyId, branchId: shop.branchId, shopId};
    }
    if (companyId && branchId) return {companyId, branchId};
    throw new ApiError(httpStatus.FORBIDDEN, 'No branch or shop is linked to this account');
};

// ---- Account master

const accountOptions = catchAsync(async (req, res) =>
    ok(res, await moneyAccountService.options(await branchScope(req)), 'Accounts fetched'),
);

const listAccounts = catchAsync(async (req, res) =>
    ok(res, await moneyAccountService.list(await branchScope(req)), 'Accounts fetched'),
);

const createAccount = catchAsync(async (req, res) => {
    const data = v.accountSchema.parse(req.body);
    const account = await moneyAccountService.create(await branchScope(req), req.user.id, data);
    return ok(res, account, `Account "${account.name}" added`, httpStatus.CREATED);
});

const updateAccount = catchAsync(async (req, res) => {
    const {id} = v.idParam.parse(req.params);
    const data = v.accountUpdateSchema.parse(req.body);
    return ok(
        res,
        await moneyAccountService.update(await branchScope(req), id, data),
        'Account saved',
    );
});

const removeAccount = catchAsync(async (req, res) => {
    const {id} = v.idParam.parse(req.params);
    return ok(res, await moneyAccountService.remove(await branchScope(req), id), 'Account deleted');
});

// ---- Employee profile

const thisMonth = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

const retention = catchAsync(async (req, res) =>
    ok(res, await employeeHrService.retention(orgScope(req)), 'Retention fetched'),
);

const profile = catchAsync(async (req, res) => {
    const {id} = v.idParam.parse(req.params);
    const {period} = v.profileQuery.parse(req.query);
    return ok(
        res,
        await employeeHrService.profile(orgScope(req), id, period ?? thisMonth()),
        'Employee profile fetched',
    );
});

const setTerms = catchAsync(async (req, res) => {
    const {id} = v.idParam.parse(req.params);
    const data = v.termsSchema.parse(req.body);
    const {after} = await auditService.track(
        req,
        {action: 'employee.pay_terms', module: 'employees', targetId: id},
        async () => ({
            after: await employeeHrService.setTerms(orgScope(req), id, data),
        }),
    );
    return ok(res, after, 'Pay terms saved');
});

const addOvertime = catchAsync(async (req, res) => {
    const {id} = v.idParam.parse(req.params);
    const data = v.overtimeSchema.parse(req.body);
    return ok(
        res,
        await employeeHrService.addOvertime(orgScope(req), req.user.id, id, data),
        'Overtime added',
        httpStatus.CREATED,
    );
});

const removeOvertime = catchAsync(async (req, res) => {
    const {id, entryId} = v.entryParam.parse(req.params);
    return ok(
        res,
        await employeeHrService.removeOvertime(orgScope(req), id, entryId),
        'Overtime entry removed',
    );
});

const addPayment = catchAsync(async (req, res) => {
    const {id} = v.idParam.parse(req.params);
    const data = v.paymentSchema.parse(req.body);
    const {after} = await auditService.track(
        req,
        {action: 'employee.payment', module: 'employees', targetId: id},
        async () => ({
            after: await employeeHrService.addPayment(orgScope(req), req.user.id, id, data),
        }),
    );
    return ok(res, after, 'Payment recorded', httpStatus.CREATED);
});

const removePayment = catchAsync(async (req, res) => {
    const {id, entryId} = v.entryParam.parse(req.params);
    const {after} = await auditService.track(
        req,
        {action: 'employee.payment_delete', module: 'employees', targetId: id},
        async () => ({
            after: await employeeHrService.removePayment(orgScope(req), id, entryId),
        }),
    );
    return ok(res, after, 'Payment deleted');
});

const setExit = catchAsync(async (req, res) => {
    const {id} = v.idParam.parse(req.params);
    const data = v.exitSchema.parse(req.body);
    const {after} = await auditService.track(
        req,
        {
            action: data.exitDate ? 'employee.exit' : 'employee.rejoin',
            module: 'employees',
            targetId: id,
            reason: data.reason,
        },
        async () => ({after: await employeeHrService.setExit(orgScope(req), id, data)}),
    );
    return ok(
        res,
        after,
        data.exitDate ? 'Marked as left; their login is closed' : 'Back at work; login reopened',
    );
});

// ---- Category / subcategory figures

const categoryStats = catchAsync(async (req, res) =>
    ok(
        res,
        await categoryStatsService.stats(
            await branchScope(req),
            'category',
            v.statsQuery.parse(req.query),
        ),
        'Category figures fetched',
    ),
);
const subcategoryStats = catchAsync(async (req, res) =>
    ok(
        res,
        await categoryStatsService.stats(
            await branchScope(req),
            'subcategory',
            v.statsQuery.parse(req.query),
        ),
        'Subcategory figures fetched',
    ),
);

export default {
    accountOptions,
    listAccounts,
    createAccount,
    updateAccount,
    removeAccount,
    retention,
    profile,
    setTerms,
    addOvertime,
    removeOvertime,
    addPayment,
    removePayment,
    setExit,
    categoryStats,
    subcategoryStats,
};
