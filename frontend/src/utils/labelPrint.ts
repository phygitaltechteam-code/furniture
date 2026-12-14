import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';

/*
 * Price tags with real, scannable codes: a QR code (phones and 2D scanners)
 * and a CODE128 barcode (laser scanners). Both carry the variant's barcode,
 * which is what the POS, stock count and search look up.
 */

export interface LabelItem {
  productName: string;
  variantName: string;
  barcode: string;
  mrp?: number | string | null;
  price?: number | string | null;
  rackNo?: string | null;
  /** How many copies of this label */
  count: number;
}

export interface LabelOptions {
  shopName?: string;
  showShopName?: boolean;
  showItemName?: boolean;
  showMrp?: boolean;
  showSalePrice?: boolean;
  showQr?: boolean;
  showBarcode?: boolean;
  showRack?: boolean;
  title?: string;
}

const escapeHtml = (s: unknown) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[
        c
      ]!,
  );

const rupees = (v: number | string | null | undefined) =>
  v === null || v === undefined || v === ''
    ? ''
    : `₹${Number(v).toLocaleString('en-IN', {maximumFractionDigits: 2})}`;

/** CODE128 barcode as SVG markup (no text under it; the label prints the code itself) */
export const barcodeSvg = (value: string, height = 40) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  try {
    JsBarcode(svg, value, {
      format: 'CODE128',
      displayValue: false,
      height,
      margin: 0,
      width: 1.4,
    });
  } catch {
    return '';
  }
  return svg.outerHTML;
};

/** QR code as SVG markup */
export const qrSvg = (value: string) =>
  QRCode.toString(value, {type: 'svg', margin: 0, errorCorrectionLevel: 'M'});

/**
 * Open a print window with one 50 x 30 mm label per copy. The window opens
 * right away (browsers block pop-ups opened after a wait), then fills in.
 */
export const printLabels = async (items: LabelItem[], o: LabelOptions = {}) => {
  const opts = {
    showShopName: true,
    showItemName: true,
    showMrp: true,
    showSalePrice: true,
    showQr: true,
    showBarcode: true,
    showRack: false,
    ...o,
  };
  const win = window.open('', '_blank', 'width=820,height=640');
  if (!win) throw new Error('Allow pop-ups for this site to print labels');
  win.document.write('<p style="font-family:sans-serif">Preparing labels…</p>');

  const unique = [...new Set(items.map((i) => i.barcode))];
  const qrs = new Map<string, string>();
  if (opts.showQr) {
    await Promise.all(
      unique.map(async (code) => qrs.set(code, await qrSvg(code))),
    );
  }

  const label = (item: LabelItem) => `
    <div class="label">
      ${opts.showQr ? `<div class="qr">${qrs.get(item.barcode) ?? ''}</div>` : ''}
      <div class="info">
        ${opts.showShopName && opts.shopName ? `<div class="shop">${escapeHtml(opts.shopName)}</div>` : ''}
        ${opts.showItemName ? `<div class="item">${escapeHtml(item.productName)}</div><div class="variant">${escapeHtml(item.variantName)}</div>` : ''}
        ${opts.showBarcode ? `<div class="bars">${barcodeSvg(item.barcode)}</div>` : ''}
        <div class="code">${escapeHtml(item.barcode)}${opts.showRack && item.rackNo ? ` · ${escapeHtml(item.rackNo)}` : ''}</div>
        <div class="prices">
          ${opts.showMrp && item.mrp ? `<span class="mrp">MRP ${rupees(item.mrp)}</span>` : '<span></span>'}
          ${opts.showSalePrice && item.price ? `<span class="price">${rupees(item.price)}</span>` : ''}
        </div>
      </div>
    </div>`;

  const body = items
    .flatMap((item) =>
      Array.from({length: Math.max(0, item.count)}, () => label(item)),
    )
    .join('');

  win.document.open();
  win.document
    .write(`<!DOCTYPE html><html><head><title>${escapeHtml(opts.title ?? 'Labels')}</title>
<style>
  @page { size: 50mm 30mm; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #000; }
  .label { width: 50mm; height: 30mm; padding: 1.5mm 2mm; display: flex; gap: 1.5mm; align-items: center;
           page-break-after: always; overflow: hidden; }
  .qr { width: 17mm; height: 17mm; flex: none; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .info { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.4mm; }
  .shop { font-size: 6.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: .3px; }
  .item, .variant { font-size: 6.5pt; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .variant { font-weight: 500; }
  .bars svg { width: 100%; height: 6mm; display: block; }
  .code { font-family: monospace; font-size: 6pt; font-weight: 700; letter-spacing: .4px; white-space: nowrap; overflow: hidden; }
  .prices { display: flex; justify-content: space-between; align-items: baseline; border-top: .4px solid #000; padding-top: .4mm; }
  .mrp { font-size: 6pt; } .price { font-size: 8.5pt; font-weight: 800; }
  @media screen { body { background: #eee; padding: 8px; } .label { background: #fff; margin: 0 0 6px; outline: 1px dashed #bbb; } }
</style></head><body>${body}
<script>window.onload = function () { window.focus(); window.print(); };</script>
</body></html>`);
  win.document.close();
};
