import {Request, Response} from 'express';
import httpStatus from 'http-status';
import {Role} from '@prisma/client';
import stockCountService from '../services/stockCount.service';
import {Scope} from '../services/stock.service';
import {
    createStockCountSchema,
    scanSchema,
    setLineSchema,
    stockCountIdSchema,
    stockCountListSchema,
    updateStockCountSchema,
} from '../validations/stockCount.validation';
import {catchAsync, ApiError, ApiResponse} from '../utils';

const scopeOf = (req: Request): Scope => {
    const {role, companyId, branchId, shopId} = req.user;
    if (!companyId && role !== Role.SUPER_ADMIN) {
        throw new ApiError(httpStatus.FORBIDDEN, 'No company is linked to this account');
    }
    return {companyId: companyId || '', branchId: branchId || '', shopId: shopId || undefined};
};

const ok = (res: Response, data: unknown, message: string, status: number = httpStatus.OK) =>
    res.status(status).json(new ApiResponse(status, data, message));

const idOf = (req: Request) => stockCountIdSchema.parse(req.params).id;

export default {
    list: catchAsync(async (req, res) =>
        ok(res, await stockCountService.list(scopeOf(req), stockCountListSchema.parse(req.query)), 'Stock counts'),
    ),
    create: catchAsync(async (req, res) =>
        ok(
            res,
            await stockCountService.create(scopeOf(req), req.user.id, createStockCountSchema.parse(req.body ?? {})),
            'Stock count started',
            httpStatus.CREATED,
        ),
    ),
    get: catchAsync(async (req, res) => ok(res, await stockCountService.get(scopeOf(req), idOf(req)), 'Stock count')),
    update: catchAsync(async (req, res) =>
        ok(res, await stockCountService.update(scopeOf(req), idOf(req), updateStockCountSchema.parse(req.body)), 'Saved'),
    ),
    scan: catchAsync(async (req, res) =>
        ok(res, await stockCountService.scan(scopeOf(req), idOf(req), scanSchema.parse(req.body)), 'Counted'),
    ),
    setLine: catchAsync(async (req, res) =>
        ok(res, await stockCountService.setLine(scopeOf(req), idOf(req), setLineSchema.parse(req.body)), 'Saved'),
    ),
    discard: catchAsync(async (req: Request, res: Response) =>
        ok(res, await stockCountService.discard(scopeOf(req), idOf(req)), 'Draft discarded'),
    ),
    finalize: catchAsync(async (req, res) => {
        const result = await stockCountService.finalize(scopeOf(req), req.user.id, idOf(req));
        return ok(res, result, result.message);
    }),
};
