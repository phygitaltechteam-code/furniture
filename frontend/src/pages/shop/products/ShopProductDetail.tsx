import {BUSINESS_LINE_LABEL, SOURCING_LABEL} from '@/types/manufacturing';
import {ConfirmDialog} from '@/components/Forms';
import ProductHistoryModal from '@/components/Inventory/ProductHistoryModal';
import StockAdjustModal, {StockAdjustTarget} from '@/components/Inventory/StockAdjustModal';
import useCurrentUser from '@/hooks/useCurrentUser';
import {useOwnerShop} from '@/lib/ownerShop';
import {ShopProduct, ShopVariant} from '@/types/shopProduct';
import {printLabels} from '@/utils/labelPrint';
import toast from 'react-hot-toast';
import {ShopProductImages} from '@/components/ShopProduct/ShopProductImages';
import BomEditor from '@/components/ShopProduct/BomEditor';
import {PageHeader} from '@/components/ui';
import {FormGroup} from '@/components/ui/FormLayout';
import {useDeleteShopProduct, useShopProduct} from '@/lib/react-query/queriesAndMutations/shopProduct';
import ProductStatusBadge from '@/pages/catalog/ProductStatusBadge';
import {PRODUCT_KIND_LABEL} from '@/types/catalog';
import {getErrorMessage} from '@/utils/axios';
import {rateLabel} from '@/lib/api/gst';
import {useGstRule} from '@/lib/react-query/queriesAndMutations/gst';
import {Link, useNavigate, useParams} from '@tanstack/react-router';
import {ArrowLeftRight, Check, History, Loader2, Pencil, Printer, SlidersHorizontal, Trash2, X} from 'lucide-react';
import {ReactNode, useState} from 'react';
import {StockBadge} from './ShopProductList';

const money = (n: number | null | undefined) =>
  n === null || n === undefined ? null : `₹${n.toLocaleString('en-IN', {maximumFractionDigits: 2})}`;

const Detail = ({label, children, wide}: {label: string; children: ReactNode; wide?: boolean}) => (
  <div className={wide ? 'sm:col-span-2 lg:col-span-4' : ''}>
    <dt className="text-xs font-semibold text-outline">{label}</dt>
    <dd className="mt-1 whitespace-pre-line text-sm text-espresso">
      {children || children === 0 ? children : <span className="text-outline">—</span>}
    </dd>
  </div>
);

const YesNo = ({on, label}: {on: boolean; label: string}) => (
  <span
    className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
      on ? 'bg-secondary-container text-on-secondary-container' : 'bg-ivory-200 text-on-surface-variant'
    }`}
  >
    {on ? <Check size={13} /> : <X size={13} />} {label}
  </span>
);

/** /shop-admin/products/:productId */
const ShopProductDetail = () => {
  const {productId} = useParams({strict: false}) as {productId: string};
  const navigate = useNavigate();
  const {data: p, isPending, isError, error, refetch} = useShopProduct(productId);
  const {data: me} = useCurrentUser();
  const ownerShop = useOwnerShop(me?.id);
  const [selected, setSelected] = useState<string[]>([]);
  const [labelCounts, setLabelCounts] = useState<Record<string, string>>({});
  const [adjusting, setAdjusting] = useState<StockAdjustTarget | null>(null);
  const [showHistory, setShowHistory] = useState(false);

  const toTarget = (prod: ShopProduct, v: ShopVariant): StockAdjustTarget => ({
    variantId: v.id,
    productName: prod.name,
    productSku: prod.sku,
    variantSku: v.variantSku,
    variantName: v.variantName,
    finish: v.finish,
    image: prod.mainImage,
    currentPhysical: v.physicalQty ?? 0,
    currentReserved: v.reservedQty ?? 0,
    currentAvailable: v.stock ?? 0,
    threshold: v.threshold ?? 0,
    branchId: prod.branchId ?? undefined,
  });
  /** Ticked sizes, or every size when none is ticked */
  const chosen = (prod: ShopProduct) => (selected.length ? prod.variants.filter((v) => selected.includes(v.id)) : prod.variants);
  const labelsFor = (v: ShopVariant) => labelCounts[v.id] ?? String(Math.max(v.stock ?? 0, 1));

  const adjust = (prod: ShopProduct) => {
    const list = chosen(prod);
    if (list.length !== 1) return toast('Tick one size in the table to adjust its stock');
    setAdjusting(toTarget(prod, list[0]));
  };
  const print = async (prod: ShopProduct) => {
    const items = chosen(prod)
      .map((v) => ({
        productName: prod.name,
        variantName: `${v.variantName} · ${v.finish}`,
        barcode: v.barcode ?? v.variantSku,
        mrp: v.mrp ?? prod.mrp,
        price: v.sellingPrice ?? prod.sellingPrice,
        rackNo: v.rackNo,
        count: Math.min(Number(labelsFor(v)) || 0, 500),
      }))
      .filter((i) => i.count > 0);
    if (!items.length) return toast('Set how many labels to print');
    try {
      await printLabels(items, {title: `Labels - ${prod.name}`, shopName: me?.shop?.name ?? ownerShop?.name ?? me?.company?.name ?? ''});
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not open the print window');
    }
  };
  const remove = useDeleteShopProduct();
  const {data: gstRule} = useGstRule();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const dims = p && [p.lengthCm, p.widthCm, p.heightCm].every(Boolean) ? `${p.lengthCm} × ${p.widthCm} × ${p.heightCm} cm (L × W × H)` : null;

  return (
    <>
      <PageHeader
        compact
        breadcrumbs={[{label: 'Products', to: '/shop-admin/products'}, {label: p?.sku ?? '…'}]}
        title={p?.name ?? 'Product'}
        actions={
          p && (
            <div className="flex flex-wrap items-center gap-2">
              <ProductStatusBadge status={p.status} />
              {/* Stock work on this product, without leaving the page */}
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-ivory-300 bg-white p-0.5">
                <button type="button" className="btn-text !px-2.5 !py-1.5 text-sm" onClick={() => adjust(p)} title="Correct the stock of a size">
                  <SlidersHorizontal size={14} /> Adjust
                </button>
                <button
                  type="button"
                  className="btn-text !px-2.5 !py-1.5 text-sm"
                  title="Request this product from another branch"
                  onClick={() => navigate({to: '/shop-admin/stock-transfer', search: {q: p.sku} as never})}
                >
                  <ArrowLeftRight size={14} /> Transfer
                </button>
                <button type="button" className="btn-text !px-2.5 !py-1.5 text-sm" onClick={() => setShowHistory(true)} title="Every stock in and out">
                  <History size={14} /> Movement
                </button>
                <button type="button" className="btn-text !px-2.5 !py-1.5 text-sm" onClick={() => print(p)} title="QR + barcode labels of the ticked sizes">
                  <Printer size={14} /> Labels
                </button>
              </div>
              <button type="button" className="btn-ghost" onClick={() => setConfirmDelete(true)}>
                <Trash2 size={14} /> Delete
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => navigate({to: '/shop-admin/products/edit/$productId', params: {productId: p.id}})}
              >
                <Pencil size={14} /> Edit
              </button>
            </div>
          )
        }
      />

      {isPending ? (
        <div className="flex items-center gap-2 py-16 text-on-surface-variant">
          <Loader2 size={16} className="animate-spin" /> Loading product…
        </div>
      ) : isError ? (
        <div className="panel px-6 py-12 text-center">
          <p className="font-serif text-headline-sm text-walnut">Product not available</p>
          <p className="mt-1 text-body-sm text-on-surface-variant">{getErrorMessage(error, 'It may have been removed.')}</p>
          <Link to="/shop-admin/products" className="btn-ghost mt-4">
            Back to products
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
          <section className="panel space-y-6 p-4 md:p-6">
            <FormGroup title="Details">
              <dl className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                <Detail label="SKU">{p.sku}</Detail>
                <Detail label="Kind">{PRODUCT_KIND_LABEL[p.productKind]}</Detail>
                <Detail label="Business line">{BUSINESS_LINE_LABEL[p.businessLine]}</Detail>
                <Detail label="Sourcing">{SOURCING_LABEL[p.sourcing]}</Detail>
                <Detail label="Category">{p.category.name}</Detail>
                <Detail label="Subcategory">{p.subcategory?.name}</Detail>
                <Detail label="Brand">{p.brand?.name}</Detail>
                <Detail label="Product Type">{p.productType}</Detail>
                <Detail label="Room">{p.roomType}</Detail>
                <Detail label="Material">{p.material}</Detail>
                <Detail label="Finish">{p.finish}</Detail>
                <Detail label="Colour">{p.colour}</Detail>
                <Detail label="Unit">{p.unit}</Detail>
                <Detail label="Stock">
                  <StockBadge qty={p.stock} />
                </Detail>
                <Detail label="Description" wide>
                  {p.detailedDesc}
                </Detail>
              </dl>
            </FormGroup>

            <FormGroup title="Prices & tax">
              <dl className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                <Detail label="MRP">{money(p.mrp)}</Detail>
                <Detail label="Selling Price">
                  {money(p.sellingPrice)}
                  {p.sellingPrice < p.mrp ? ` (${Math.round((1 - p.sellingPrice / p.mrp) * 100)}% off)` : ''}
                </Detail>
                <Detail label="Purchase Price">{p.purchasePrice ? money(p.purchasePrice) : null}</Detail>
                <Detail label="Franchise Price">{p.franchisePrice ? money(p.franchisePrice) : null}</Detail>
                <Detail label="Wholesale Price">{p.wholesalePrice ? money(p.wholesalePrice) : null}</Detail>
                <Detail label="GST">{rateLabel(p.taxRate, gstRule)}</Detail>
                <Detail label="HSN Code">{p.hsnCode}</Detail>
                <Detail label="Margin">
                  {p.purchasePrice ? `${Math.round(((p.sellingPrice / (1 + (p.taxRate ?? 18) / 100) - p.purchasePrice) / p.sellingPrice) * 100)}%` : null}
                </Detail>
              </dl>
            </FormGroup>

            <FormGroup title={`Sizes & stock (${p.variants.length})`}>
              <p className="-mt-1 mb-2 text-xs text-outline">Tick sizes to adjust or print labels; nothing ticked prints every size.</p>
              <div className="table-wrap rounded-lg border border-ivory-300">
                <table className="w-full min-w-[52rem] text-left text-sm">
                  <thead className="bg-ivory-100 text-xs font-semibold text-on-surface-variant">
                    <tr>
                      <th className="w-8 px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label="Tick every size"
                          checked={selected.length === p.variants.length && p.variants.length > 0}
                          onChange={(e) => setSelected(e.target.checked ? p.variants.map((v) => v.id) : [])}
                        />
                      </th>
                      <th className="px-3 py-2">Size</th>
                      <th className="px-3 py-2">Finish</th>
                      <th className="px-3 py-2">Barcode</th>
                      <th className="px-3 py-2 text-right">MRP</th>
                      <th className="px-3 py-2 text-right">Price</th>
                      <th className="px-3 py-2 text-right">Franchise</th>
                      <th className="px-3 py-2 text-right">Stock</th>
                      <th className="px-3 py-2">Rack</th>
                      <th className="px-3 py-2">Labels</th>
                      <th className="px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {p.variants.map((v) => (
                      <tr key={v.id} className="border-t border-ivory-200">
                        <td className="px-3 py-2">
                          <input
                            type="checkbox"
                            aria-label={`Tick ${v.variantName} ${v.finish}`}
                            checked={selected.includes(v.id)}
                            onChange={(e) => setSelected((cur) => (e.target.checked ? [...cur, v.id] : cur.filter((id) => id !== v.id)))}
                          />
                        </td>
                        <td className="px-3 py-2 font-medium">{v.variantName}</td>
                        <td className="px-3 py-2">{v.finish}</td>
                        <td className="px-3 py-2 font-mono text-xs text-on-surface-variant">{v.barcode ?? v.variantSku}</td>
                        <td className="px-3 py-2 text-right">{money(v.mrp ?? p.mrp)}</td>
                        <td className="px-3 py-2 text-right">{money(v.sellingPrice ?? p.sellingPrice)}</td>
                        <td className="px-3 py-2 text-right">{money(v.franchisePrice ?? (p.franchisePrice || null)) ?? '—'}</td>
                        <td className="px-3 py-2 text-right font-semibold tabular-nums">{v.stock ?? 0}</td>
                        <td className="px-3 py-2">{v.rackNo || <span className="text-outline">—</span>}</td>
                        <td className="w-20 px-2 py-1.5">
                          <input
                            value={labelsFor(v)}
                            onChange={(e) => setLabelCounts((c) => ({...c, [v.id]: e.target.value.replace(/\D/g, '')}))}
                            inputMode="numeric"
                            aria-label={`Labels for ${v.variantName} ${v.finish}`}
                            className="field-input min-h-[32px] w-16 px-2 py-1 text-sm"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <button type="button" className="btn-icon" title="Adjust stock" aria-label={`Adjust stock of ${v.variantName}`} onClick={() => setAdjusting(toTarget(p, v))}>
                            <SlidersHorizontal size={15} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </FormGroup>

            <FormGroup title="Dimensions, specifications & warranty">
              <dl className="grid gap-x-4 gap-y-4 sm:grid-cols-2 lg:grid-cols-4">
                <Detail label="Dimensions" wide>
                  {dims}
                </Detail>
                {p.specifications.map((s) => (
                  <Detail key={s.key} label={s.key}>
                    {s.value}
                  </Detail>
                ))}
                <Detail label="Warranty">{p.warrantyMonths ? `${p.warrantyMonths} months` : null}</Detail>
                <Detail label="Warranty Terms" wide>
                  {p.warrantyTerms}
                </Detail>
                <Detail label="Care Instructions" wide>
                  {p.careInstructions}
                </Detail>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <YesNo on={p.assemblyRequired} label="Needs assembly" />
                <YesNo on={p.installationAvailable} label="Installation by us" />
                <YesNo on={p.isCustomizable} label="Made to measure" />
              </div>
            </FormGroup>

            {p.productKind === 'FINISHED_GOOD' && p.sourcing && p.sourcing !== 'TRADED' && (
              <FormGroup title="Bill of materials">
                <BomEditor productId={p.id} />
              </FormGroup>
            )}
          </section>

          <aside className="panel h-fit space-y-4 p-4 md:p-5">
            <FormGroup title="Photos">
              <ShopProductImages product={p} />
            </FormGroup>
            <p className="text-xs text-outline">
              Added {new Date(p.createdAt).toLocaleDateString('en-IN')}
              {p.createdBy ? ` by ${p.createdBy.fullname}` : ''}
              {p.tags.length ? ` · Tags: ${p.tags.join(', ')}` : ''}
            </p>
          </aside>
        </div>
      )}

      <StockAdjustModal target={adjusting} panel="shop-admin" onClose={() => setAdjusting(null)} onSuccess={() => refetch()} />
      <ProductHistoryModal isOpen={showHistory} product={p ? {id: p.id, name: p.name, sku: p.sku} : null} panel="shop-admin" onClose={() => setShowHistory(false)} />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete Product?"
        message={`"${p?.name}" will be archived and removed from your product list. Bill and order history is kept.`}
        confirmLabel="Delete Product"
        tone="danger"
        onConfirm={async () => {
          if (!p) return;
          try {
            await remove.mutateAsync(p.id);
            navigate({to: '/shop-admin/products'});
          } catch {
            // Error is handled by React Query toast
          }
        }}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
};

export default ShopProductDetail;
