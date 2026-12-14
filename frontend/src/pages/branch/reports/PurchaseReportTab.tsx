import SupplierHistoryDrawer from '@/components/Supplier/SupplierHistoryDrawer';
import {getPurchaseReport, ReportPanel} from '@/lib/api/purchaseReport';
import {inr} from '@/utils/money';
import {useQuery} from '@tanstack/react-query';
import {Download, Search} from 'lucide-react';
import {useState} from 'react';

const ymd = (d: Date) => d.toLocaleDateString('en-CA');
const monthStart = () => {
  const d = new Date();
  return ymd(new Date(d.getFullYear(), d.getMonth(), 1));
};
const day = (s: string) =>
  new Date(s).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: '2-digit',
  });
const dateInput =
  'rounded border border-[#ded5ce] bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-[#5B3A29]';
const th =
  'px-3 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#7A6E66]';
const card =
  'overflow-hidden rounded-lg border border-[#efe9e3] bg-white shadow-sm';

type View = 'suppliers' | 'products' | 'bills';

const csv = (name: string, head: string[], rows: (string | number)[][]) => {
  const body = [head, ...rows]
    .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
    .join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    new Blob([body], {type: 'text/csv;charset=utf-8;'}),
  );
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
};

/** Purchases of a period: totals, supplier-wise (click → history), product-wise and every past bill */
export default function PurchaseReportTab({panel}: {panel: ReportPanel}) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(ymd(new Date()));
  const [view, setView] = useState<View>('suppliers');
  const [q, setQ] = useState('');
  const [historyId, setHistoryId] = useState<string | null>(null);
  const valid = !!from && !!to && to >= from;

  const {data, isLoading, isError} = useQuery({
    queryKey: ['purchase-report', panel, from, to],
    queryFn: () => getPurchaseReport(panel, {from, to}).then((r) => r.data),
    enabled: valid,
  });
  const s = data?.summary;
  const needle = q.trim().toLowerCase();
  const has = (...parts: (string | null | undefined)[]) =>
    !needle || parts.join(' ').toLowerCase().includes(needle);

  const suppliers = (data?.suppliers ?? []).filter((r) =>
    has(r.name, r.phone, r.city),
  );
  const products = (data?.products ?? []).filter((r) =>
    has(r.productName, r.variantName, r.finish),
  );
  const bills = (data?.bills ?? []).filter((r) =>
    has(r.billNumber, r.supplierName, r.supplierInvoiceNo),
  );

  const exportView = () => {
    if (!data) return;
    const name = `purchases_${view}_${from}_to_${to}.csv`;
    if (view === 'suppliers')
      csv(
        name,
        [
          'Supplier',
          'Phone',
          'Bills',
          'Pieces',
          'Total',
          'Paid',
          'Due',
          'Share %',
          'Last purchase',
        ],
        suppliers.map((r) => [
          r.name,
          r.phone ?? '',
          r.bills,
          r.qty,
          r.total,
          r.paid,
          r.due,
          r.share,
          day(r.lastPurchase),
        ]),
      );
    else if (view === 'products')
      csv(
        name,
        [
          'Product',
          'Size',
          'Finish',
          'Qty',
          'Value',
          'Last rate',
          'Last bought',
          'Bills',
        ],
        products.map((r) => [
          r.productName,
          r.variantName,
          r.finish,
          r.qty,
          r.value,
          r.lastRate,
          day(r.lastDate),
          r.bills,
        ]),
      );
    else
      csv(
        name,
        [
          'Date',
          'Bill',
          'Supplier',
          'Supplier invoice',
          'Pieces',
          'Subtotal',
          'GST',
          'Total',
          'Paid',
          'Due',
          'Status',
        ],
        bills.map((r) => [
          day(r.billDate),
          r.billNumber,
          r.supplierName,
          r.supplierInvoiceNo ?? '',
          r.qty,
          r.subtotal,
          r.taxAmount,
          r.totalAmount,
          r.amountPaid,
          r.balanceDue,
          r.paymentStatus,
        ]),
      );
  };

  return (
    <div className="space-y-4 text-[#1F1D1B]">
      <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="font-serif text-3xl tracking-tight">
            Purchase report
          </h1>
          <p className="mt-1 text-sm text-[#5F5A55]">
            What was bought, from whom, and what is still to be paid. Click a
            supplier for their full history.
          </p>
        </div>
        <button
          onClick={exportView}
          disabled={!data}
          className="inline-flex items-center gap-1.5 self-start rounded border border-[#5B3A29] px-3.5 py-1.5 text-xs font-semibold uppercase tracking-wider text-[#5B3A29] hover:bg-[#5B3A29]/5 disabled:opacity-40"
        >
          <Download className="h-3.5 w-3.5" /> Export CSV
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-2">
          From
          <input
            type="date"
            value={from}
            max={to}
            onChange={(e) => setFrom(e.target.value)}
            className={dateInput}
          />
        </label>
        <label className="flex items-center gap-2">
          To
          <input
            type="date"
            value={to}
            min={from}
            max={ymd(new Date())}
            onChange={(e) => setTo(e.target.value)}
            className={dateInput}
          />
        </label>
        {!valid && (
          <span className="text-red-700">"To" must be on or after "From".</span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          [
            'Purchased',
            s ? inr(s.total) : '—',
            s ? `${s.bills} bills · ${s.pieces} pcs` : '',
          ],
          [
            'GST paid',
            s ? inr(s.tax) : '—',
            s ? `Before GST ${inr(s.subtotal)}` : '',
          ],
          [
            'Paid',
            s ? inr(s.paid) : '—',
            s ? `Avg bill ${inr(s.avgBill)}` : '',
          ],
          [
            'Due to suppliers',
            s ? inr(s.due) : '—',
            s ? `${s.suppliers} suppliers` : '',
          ],
        ].map(([label, value, hint]) => (
          <div
            key={label}
            className="rounded-lg border border-[#efe9e3] bg-white p-4 shadow-sm"
          >
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#7A6E66]">
              {label}
            </p>
            <p className="mt-1 font-serif text-xl">{value}</p>
            <p className="text-[11px] text-[#5F5A55]">{hint}</p>
          </div>
        ))}
      </div>

      <div className={card}>
        <div className="flex flex-col gap-2 border-b border-[#f2ede7] px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="flex gap-4 text-xs font-semibold uppercase tracking-wider"
            role="tablist"
          >
            {(
              [
                ['suppliers', `Supplier-wise (${data?.suppliers.length ?? 0})`],
                ['products', `Product-wise (${data?.products.length ?? 0})`],
                ['bills', `Past bills (${data?.bills.length ?? 0})`],
              ] as [View, string][]
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={view === k}
                onClick={() => setView(k)}
                className={`whitespace-nowrap pb-1 ${view === k ? 'border-b-2 border-[#5B3A29] text-[#5B3A29]' : 'text-[#7A6E66] hover:text-[#1F1D1B]'}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="relative">
            <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A6E66]" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search"
              className="w-full rounded border border-[#ded5ce] py-1.5 pl-7 pr-2 text-xs sm:w-56"
            />
          </div>
        </div>

        {isLoading ? (
          <p className="px-5 py-10 text-center text-sm text-[#5F5A55]">
            Loading…
          </p>
        ) : isError ? (
          <p className="px-5 py-10 text-center text-sm text-red-700">
            Could not load the report.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse text-left text-xs">
              {view === 'suppliers' && (
                <>
                  <thead className="bg-[#faf7f4]">
                    <tr>
                      <th className={th}>Supplier</th>
                      <th className={`${th} text-right`}>Bills</th>
                      <th className={`${th} text-right`}>Pieces</th>
                      <th className={`${th} text-right`}>Purchased</th>
                      <th className={`${th} text-right`}>Paid</th>
                      <th className={`${th} text-right`}>Due</th>
                      <th className={`${th} text-right`}>Share</th>
                      <th className={th}>Last bill</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f7f2ed]">
                    {suppliers.map((r) => (
                      <tr
                        key={r.name}
                        onClick={() =>
                          r.supplierId && setHistoryId(r.supplierId)
                        }
                        className={
                          r.supplierId
                            ? 'cursor-pointer hover:bg-[#fdfbf9]'
                            : ''
                        }
                        title={
                          r.supplierId
                            ? 'Open purchase history'
                            : 'Not in the supplier master'
                        }
                      >
                        <td className="px-3 py-2.5">
                          <span
                            className={`font-medium ${r.supplierId ? 'text-[#5B3A29] underline-offset-2 hover:underline' : ''}`}
                          >
                            {r.name}
                          </span>
                          <span className="block text-[10px] text-[#7A6E66]">
                            {[r.phone, r.city].filter(Boolean).join(' · ')}
                          </span>
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {r.bills}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {r.qty}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {inr(r.total)}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {inr(r.paid)}
                        </td>
                        <td
                          className={`font-mono px-3 py-2.5 text-right ${r.due > 0 ? 'text-red-700' : ''}`}
                        >
                          {r.due ? inr(r.due) : '—'}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {r.share}%
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {day(r.lastPurchase)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {view === 'products' && (
                <>
                  <thead className="bg-[#faf7f4]">
                    <tr>
                      <th className={th}>Product / size</th>
                      <th className={`${th} text-right`}>Qty</th>
                      <th className={`${th} text-right`}>Value</th>
                      <th className={`${th} text-right`}>Last rate</th>
                      <th className={th}>Last bought</th>
                      <th className={`${th} text-right`}>Bills</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f7f2ed]">
                    {products.map((r) => (
                      <tr key={r.variantId}>
                        <td className="px-3 py-2.5">
                          {r.productName}
                          <span className="block text-[10px] text-[#7A6E66]">
                            {r.variantName} · {r.finish}
                          </span>
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {r.qty}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {inr(r.value)}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {inr(r.lastRate)}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {day(r.lastDate)}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {r.bills}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
              {view === 'bills' && (
                <>
                  <thead className="bg-[#faf7f4]">
                    <tr>
                      <th className={th}>Date</th>
                      <th className={th}>Bill</th>
                      <th className={th}>Supplier</th>
                      <th className={`${th} text-right`}>Pcs</th>
                      <th className={`${th} text-right`}>GST</th>
                      <th className={`${th} text-right`}>Total</th>
                      <th className={`${th} text-right`}>Due</th>
                      <th className={th}>Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#f7f2ed]">
                    {bills.map((r) => (
                      <tr key={r.id}>
                        <td className="whitespace-nowrap px-3 py-2.5">
                          {day(r.billDate)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="font-mono">{r.billNumber}</span>
                          {r.supplierInvoiceNo && (
                            <span className="block text-[10px] text-[#7A6E66]">
                              Inv {r.supplierInvoiceNo}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">{r.supplierName}</td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {r.qty}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {inr(r.taxAmount)}
                        </td>
                        <td className="font-mono px-3 py-2.5 text-right">
                          {inr(r.totalAmount)}
                        </td>
                        <td
                          className={`font-mono px-3 py-2.5 text-right ${r.balanceDue > 0 ? 'text-red-700' : ''}`}
                        >
                          {r.balanceDue ? inr(r.balanceDue) : '—'}
                        </td>
                        <td className="px-3 py-2.5">{r.paymentStatus}</td>
                      </tr>
                    ))}
                  </tbody>
                </>
              )}
            </table>
            {((view === 'suppliers' && !suppliers.length) ||
              (view === 'products' && !products.length) ||
              (view === 'bills' && !bills.length)) && (
              <p className="py-10 text-center text-xs text-[#7A6E66]">
                No purchases in this period.
              </p>
            )}
          </div>
        )}
      </div>

      <SupplierHistoryDrawer
        panel={panel}
        supplierId={historyId}
        onClose={() => setHistoryId(null)}
      />
    </div>
  );
}
