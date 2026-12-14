import {Overlay} from '@/components/ui';
import {getSupplierHistory, ReportPanel} from '@/lib/api/purchaseReport';
import {inr} from '@/utils/money';
import {useQuery} from '@tanstack/react-query';
import {Loader2, X} from 'lucide-react';
import {useState} from 'react';

const ymd = (d: Date) => d.toLocaleDateString('en-CA');
const yearAgo = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 1);
  return ymd(d);
};
const day = (s: string | null) =>
  s
    ? new Date(s).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';

type Tab = 'bills' | 'products' | 'payments' | 'returns';

/** Everything bought from one supplier: totals, past bills, products, payments and returns */
export default function SupplierHistoryDrawer({
  panel,
  supplierId,
  onClose,
}: {
  panel: ReportPanel;
  supplierId: string | null;
  onClose: () => void;
}) {
  const [from, setFrom] = useState(yearAgo());
  const [to, setTo] = useState(ymd(new Date()));
  const [tab, setTab] = useState<Tab>('bills');
  const valid = !!from && !!to && to >= from;

  const {data, isLoading, isError} = useQuery({
    queryKey: ['supplier-history', panel, supplierId, from, to],
    queryFn: () =>
      getSupplierHistory(panel, supplierId!, {from, to}).then((r) => r.data),
    enabled: !!supplierId && valid,
  });
  const s = data?.summary;

  return (
    <Overlay
      open={!!supplierId}
      onClose={onClose}
      placement="right"
      label="Supplier purchase history"
    >
      <div className="flex h-full w-full max-w-3xl flex-col overflow-hidden bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-3 border-b border-stone-200 px-5 py-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
              Purchase history
            </p>
            <h2 className="font-serif text-2xl font-bold text-[#3F271B]">
              {data?.supplier.name ?? '…'}
            </h2>
            {data && (
              <p className="text-xs text-stone-500">
                {[
                  data.supplier.contactPerson,
                  data.supplier.phone,
                  data.supplier.city,
                  data.supplier.gstin && `GSTIN ${data.supplier.gstin}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                {s?.supplierSince &&
                  ` · Supplier since ${day(s.supplierSince)}`}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-stone-500 hover:bg-stone-100"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-stone-100 px-5 py-2 text-xs">
          <label className="flex items-center gap-1.5">
            From
            <input
              type="date"
              value={from}
              max={to}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded border border-stone-300 px-2 py-1"
            />
          </label>
          <label className="flex items-center gap-1.5">
            To
            <input
              type="date"
              value={to}
              min={from}
              onChange={(e) => setTo(e.target.value)}
              className="rounded border border-stone-300 px-2 py-1"
            />
          </label>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">
          {isLoading ? (
            <p className="flex items-center gap-2 py-10 text-sm text-stone-500">
              <Loader2 size={15} className="animate-spin" /> Loading history…
            </p>
          ) : isError || !data || !s ? (
            <p className="py-10 text-center text-sm text-red-700">
              Could not load this supplier's history.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  [
                    'Purchased',
                    inr(s.total),
                    `${s.bills} bills · ${s.pieces} pcs`,
                  ],
                  ['Paid', inr(s.paid), `Avg bill ${inr(s.avgBill)}`],
                  [
                    'Due',
                    inr(s.due),
                    s.lastPurchase
                      ? `Last bill ${day(s.lastPurchase)}`
                      : 'No bills',
                  ],
                  [
                    'Returned',
                    inr(s.returns),
                    `${data.returns.length} returns`,
                  ],
                ].map(([label, value, hint]) => (
                  <div
                    key={label}
                    className="rounded-lg border border-stone-200 p-3"
                  >
                    <p className="text-[10px] font-bold uppercase tracking-wider text-stone-500">
                      {label}
                    </p>
                    <p className="font-serif text-xl font-bold text-stone-900">
                      {value}
                    </p>
                    <p className="text-[11px] text-stone-500">{hint}</p>
                  </div>
                ))}
              </div>

              <div
                className="mt-4 flex gap-4 border-b border-stone-200 text-xs font-semibold uppercase tracking-wider"
                role="tablist"
              >
                {(
                  [
                    ['bills', `Bills (${data.bills.length})`],
                    ['products', `Products (${data.products.length})`],
                    ['payments', `Payments (${data.payments.length})`],
                    ['returns', `Returns (${data.returns.length})`],
                  ] as [Tab, string][]
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    role="tab"
                    aria-selected={tab === k}
                    onClick={() => setTab(k)}
                    className={`pb-2 ${tab === k ? 'border-b-2 border-[#5B3A29] text-[#5B3A29]' : 'text-stone-500 hover:text-stone-800'}`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="mt-2 overflow-x-auto">
                <table className="w-full min-w-[34rem] text-left text-xs">
                  {tab === 'bills' && (
                    <>
                      <thead className="text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-2 py-2">Date</th>
                          <th className="px-2 py-2">Bill</th>
                          <th className="px-2 py-2 text-right">Pcs</th>
                          <th className="px-2 py-2 text-right">Total</th>
                          <th className="px-2 py-2 text-right">Due</th>
                          <th className="px-2 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {data.bills.map((b) => (
                          <tr key={b.id}>
                            <td className="whitespace-nowrap px-2 py-2">
                              {day(b.billDate)}
                            </td>
                            <td className="px-2 py-2">
                              <span className="font-mono">{b.billNumber}</span>
                              {b.supplierInvoiceNo && (
                                <span className="block text-[10px] text-stone-400">
                                  Inv {b.supplierInvoiceNo}
                                </span>
                              )}
                            </td>
                            <td className="font-mono px-2 py-2 text-right">
                              {b.qty}
                            </td>
                            <td className="font-mono px-2 py-2 text-right">
                              {inr(b.totalAmount)}
                            </td>
                            <td
                              className={`font-mono px-2 py-2 text-right ${b.balanceDue > 0 ? 'text-rose-700' : ''}`}
                            >
                              {b.balanceDue ? inr(b.balanceDue) : '—'}
                            </td>
                            <td className="px-2 py-2">{b.paymentStatus}</td>
                          </tr>
                        ))}
                      </tbody>
                    </>
                  )}
                  {tab === 'products' && (
                    <>
                      <thead className="text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-2 py-2">Product / size</th>
                          <th className="px-2 py-2 text-right">Qty</th>
                          <th className="px-2 py-2 text-right">Value</th>
                          <th className="px-2 py-2 text-right">Last rate</th>
                          <th className="px-2 py-2">Last bought</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {data.products.map((p) => (
                          <tr key={p.variantId}>
                            <td className="px-2 py-2">
                              {p.productName}
                              <span className="block text-[10px] text-stone-400">
                                {p.variantName} · {p.finish}
                              </span>
                            </td>
                            <td className="font-mono px-2 py-2 text-right">
                              {p.qty}
                            </td>
                            <td className="font-mono px-2 py-2 text-right">
                              {inr(p.value)}
                            </td>
                            <td className="font-mono px-2 py-2 text-right">
                              {inr(p.lastRate)}
                            </td>
                            <td className="whitespace-nowrap px-2 py-2">
                              {day(p.lastDate)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </>
                  )}
                  {tab === 'payments' && (
                    <>
                      <thead className="text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-2 py-2">Date</th>
                          <th className="px-2 py-2">Against</th>
                          <th className="px-2 py-2">Mode</th>
                          <th className="px-2 py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {data.payments.map((p) => (
                          <tr key={p.id}>
                            <td className="whitespace-nowrap px-2 py-2">
                              {day(p.date)}
                            </td>
                            <td className="font-mono px-2 py-2">{p.ref}</td>
                            <td className="px-2 py-2">{p.mode}</td>
                            <td className="font-mono px-2 py-2 text-right">
                              {inr(p.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </>
                  )}
                  {tab === 'returns' && (
                    <>
                      <thead className="text-[10px] uppercase tracking-wider text-stone-500">
                        <tr>
                          <th className="px-2 py-2">Date</th>
                          <th className="px-2 py-2">Return</th>
                          <th className="px-2 py-2">Settled as</th>
                          <th className="px-2 py-2 text-right">Amount</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100">
                        {data.returns.map((r) => (
                          <tr key={r.id}>
                            <td className="whitespace-nowrap px-2 py-2">
                              {day(r.date)}
                            </td>
                            <td className="font-mono px-2 py-2">
                              {r.returnNumber}
                            </td>
                            <td className="px-2 py-2">{r.settleAs}</td>
                            <td className="font-mono px-2 py-2 text-right">
                              {inr(r.amount)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </>
                  )}
                </table>
                {((tab === 'bills' && !data.bills.length) ||
                  (tab === 'products' && !data.products.length) ||
                  (tab === 'payments' && !data.payments.length) ||
                  (tab === 'returns' && !data.returns.length)) && (
                  <p className="py-8 text-center text-xs text-stone-400">
                    Nothing in this period.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </Overlay>
  );
}
