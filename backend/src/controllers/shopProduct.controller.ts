import fs from 'fs/promises';
import {Request} from 'express';
import httpStatus from 'http-status';
import {auditService, shopProductService} from '@services/index';
import productAiService from '../services/productAi.service';
import {catchAsync, ApiError, ApiResponse} from '@utils/index';
import {shopProductValidation as v} from '@validations/index';
import {storeUpload} from '../utils/fileStore';
import {ShopScope} from '../services/shopProduct.service';

/*
 * Branch products. Products belong to the signed-in user's branch; the
 * scope is never taken from the request.
 */
const shopOf = (req: Request): ShopScope => {
    const {companyId, shopId} = req.user;
    if (!companyId || !shopId) {
        throw new ApiError(httpStatus.FORBIDDEN, 'No branch is linked to this account');
    }
    return {companyId, shopId};
};

const ok = (
    res: Parameters<Parameters<typeof catchAsync>[0]>[1],
    data: unknown,
    message: string,
    status = 200,
) => res.status(status).json(new ApiResponse(status, data, message));

const listProducts = catchAsync(async (req, res) => {
    const query = v.shopProductListSchema.parse(req.query);
    return ok(
        res,
        await shopProductService.list(shopOf(req), query),
        'Products fetched successfully',
    );
});

const getProduct = catchAsync(async (req, res) => {
    const {id} = v.idSchema.parse(req.params);
    return ok(res, await shopProductService.get(shopOf(req), id), 'Product fetched successfully');
});

/**
 * Form data sends every field as text: list fields (variants, specifications,
 * tags) come as JSON arrays or repeated keys, switches as "true"/"false".
 * JSON bodies pass through unchanged.
 */
const LIST_FIELDS = ['variants', 'specifications', 'tags', 'barcodeParts'];
const BOOL_FIELDS = ['assemblyRequired', 'installationAvailable', 'isCustomizable'];
const fromForm = (body: Record<string, unknown>) => {
    const out: Record<string, unknown> = {...body};
    for (const key of BOOL_FIELDS) {
        if (out[key] === 'true') out[key] = true;
        else if (out[key] === 'false') out[key] = false;
    }
    for (const key of LIST_FIELDS) {
        const value = out[key];
        if (typeof value === 'string') {
            try {
                const parsed = JSON.parse(value);
                out[key] = Array.isArray(parsed) ? parsed : [value];
            } catch {
                out[key] = value ? [value] : [];
            }
        }
    }
    return out;
};

const createProduct = catchAsync(async (req, res) => {
    const scope = shopOf(req);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    // Check the fields before keeping any photo; a rejected form leaves no files behind
    const parsed = v.createShopProductSchema.safeParse(fromForm(req.body ?? {}));
    if (!parsed.success) {
        await Promise.all(files.map((f) => fs.unlink(f.path).catch(() => undefined)));
        throw parsed.error;
    }
    const data = parsed.data;
    const {after} = await auditService.track(
        req,
        {action: 'product.create', module: 'catalog'},
        async () => {
            const created = await shopProductService.create(scope, req.user.id, data);
            if (!files.length) return {after: created};
            const urls = await Promise.all(files.map((file) => storeUpload(req, file, 'products')));
            return {after: await shopProductService.addImages(scope, created.id, urls)};
        },
    );
    return ok(
        res,
        after,
        files.length ? `Product created with ${files.length} photo${files.length > 1 ? 's' : ''}` : 'Product created successfully',
        httpStatus.CREATED,
    );
});

const updateProduct = catchAsync(async (req, res) => {
    const scope = shopOf(req);
    const {id} = v.idSchema.parse(req.params);
    const data = v.updateShopProductSchema.parse(req.body);
    const {after} = await auditService.track(
        req,
        {action: 'product.update', module: 'catalog', targetId: id},
        () => shopProductService.update(scope, id, data, req.user.id),
    );
    return ok(res, after, 'Product updated successfully');
});

const deleteProduct = catchAsync(async (req, res) => {
    const scope = shopOf(req);
    const {id} = v.idSchema.parse(req.params);
    await auditService.track(req, {action: 'product.delete', module: 'catalog', targetId: id}, () =>
        shopProductService.delete(scope, id),
    );
    return ok(res, {}, 'Product deleted successfully');
});

// ---- AI fill and barcodes ----

/** Whether "Fill from photo" can be offered (the API key is set) */
const aiFillStatus = catchAsync(async (_req, res) => ok(res, {enabled: productAiService.enabled}, 'AI fill status'));

/** One product photo -> suggested form fields (nothing is saved) */
const aiFill = catchAsync(async (req, res) => {
    const {companyId} = shopOf(req);
    if (!req.file) throw new ApiError(httpStatus.BAD_REQUEST, 'Choose a product photo');
    return ok(res, await productAiService.fromPhoto(companyId, req.file), 'Details read from the photo');
});

const previewBarcodes = catchAsync(async (req, res) => {
    const data = v.barcodePreviewSchema.parse(req.body);
    return ok(res, await shopProductService.previewBarcodes(shopOf(req), data), 'Barcodes ready');
});

// ---- Images ----

const uploadImages = catchAsync(async (req, res) => {
    const scope = shopOf(req);
    const {id} = v.idSchema.parse(req.params);
    const files = (req.files as Express.Multer.File[] | undefined) ?? [];
    if (!files.length) throw new ApiError(httpStatus.BAD_REQUEST, 'Choose at least one image');
    // Check the product first so files are not stored for nothing
    await shopProductService.get(scope, id);
    const urls = await Promise.all(files.map((file) => storeUpload(req, file, 'products')));
    return ok(
        res,
        await shopProductService.addImages(scope, id, urls),
        `${files.length} image(s) added`,
    );
});

const updateImage = catchAsync(async (req, res) => {
    const {id, imageId} = v.imageIdSchema.parse(req.params);
    const data = v.imageUpdateSchema.parse(req.body);
    return ok(
        res,
        await shopProductService.updateImage(shopOf(req), id, imageId, data),
        'Image updated',
    );
});

const deleteImage = catchAsync(async (req, res) => {
    const {id, imageId} = v.imageIdSchema.parse(req.params);
    return ok(res, await shopProductService.deleteImage(shopOf(req), id, imageId), 'Image removed');
});

export default {
    listProducts,
    getProduct,
    createProduct,
    updateProduct,
    deleteProduct,
    aiFillStatus,
    aiFill,
    previewBarcodes,
    uploadImages,
    updateImage,
    deleteImage,
};
