import {ApiResponse} from '@/types';
import {ListResult} from '@/types/org';
import {BarcodePart, ProductSuggestion, ShopProduct, ShopProductParams} from '@/types/shopProduct';
import {api} from '@/utils/axios';

type Res<T> = Promise<ApiResponse<T>>;
type Body = Record<string, unknown>;

const BASE = '/shop-admin/products';

const clean = (params: ShopProductParams) =>
  Object.fromEntries(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== ''),
  );

export const getShopProducts = (params: ShopProductParams) =>
  api.get(BASE, {params: clean(params)}) as unknown as Res<
    ListResult<ShopProduct>
  >;

export const getShopProduct = (id: string) =>
  api.get(`${BASE}/${id}`) as unknown as Res<ShopProduct>;

/** A new product is sent as form data: its fields and photos in one request */
const toFormData = (body: Body, files: File[]) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined || value === null) continue;
    // Lists (variants, specifications, tags) go as JSON text; the server reads them back
    form.append(
      key,
      Array.isArray(value) ? JSON.stringify(value) : String(value),
    );
  }
  files.forEach((file) => form.append('images', file));
  return form;
};

export const saveShopProduct = ({
  id,
  files = [],
  ...body
}: Body & {id?: string; files?: File[]}) =>
  (id
    ? api.patch(`${BASE}/${id}`, body)
    : api.post(BASE, toFormData(body, files))) as unknown as Res<ShopProduct>;

/** Is "Fill from photo" set up on the server? */
export const getAiFillStatus = () =>
  api.get(`${BASE}/ai-fill`) as unknown as Res<{enabled: boolean}>;

/** One product photo -> suggested form fields (nothing is saved) */
export const aiFillFromPhoto = (file: File) => {
  const form = new FormData();
  form.append('image', file);
  return api.post(`${BASE}/ai-fill`, form, {timeout: 120_000}) as unknown as Res<ProductSuggestion>;
};

export const previewBarcodes = (body: {
  categoryId: string;
  subcategoryId?: string | null;
  parts: BarcodePart[];
  taken: string[];
  rows: {variantName: string; price?: number}[];
}) => api.post(`${BASE}/barcodes/preview`, body) as unknown as Res<string[]>;

export const deleteShopProduct = (id: string) =>
  api.delete(`${BASE}/${id}`) as unknown as Res<object>;

// ---- Images ----

export const uploadShopProductImages = (id: string, files: File[]) => {
  const form = new FormData();
  files.forEach((file) => form.append('images', file));
  return api.post(`${BASE}/${id}/images`, form) as unknown as Res<ShopProduct>;
};

export const updateShopProductImage = (
  id: string,
  imageId: string,
  body: {isMain?: boolean; altText?: string},
) =>
  api.patch(
    `${BASE}/${id}/images/${imageId}`,
    body,
  ) as unknown as Res<ShopProduct>;

export const deleteShopProductImage = (id: string, imageId: string) =>
  api.delete(`${BASE}/${id}/images/${imageId}`) as unknown as Res<ShopProduct>;
