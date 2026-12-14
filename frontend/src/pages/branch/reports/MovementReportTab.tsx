import {getMovementReport, ReportPanel} from '@/lib/api/purchaseReport';
import {keepPreviousData, useQuery} from '@tanstack/react-query';
import {ChevronLeft, ChevronRight, Search} from 'lucide-react';
import {useEffect, useState} from 'react';

const ymd = (d: Date) => d.toLocaleDateString('en-CA');
const monthStart = () => {
  const d = new Date();
  return ymd(new Date(d.getFullYear(), d.getMonth(), 1));
};
const dateInput =
  'rounded border border-[#ded5ce] bg-white px-3 py-1.5 text-xs focus:outline-none focus:ring-1 focus:ring-[#5B3A29]';
const th =
  'px-3 py-2.5 text-[10px] font-semibold uppercase tracking-wider text-[#7A6E66]';
const LIMIT = 50;

const TYPE_LABEL: Record<string, string> = {
  PURCHASE_IN: 'Purchase',
  PURCHASE_REVERSAL: 'Purchase return',
  SALE_OUT: 'Sale',
  SALE_REVERSAL: 'Sale cancelled',
  RETURN_RESTOCK: 'Sales return',
  TRANSFER_IN: 'Transfer in',
  TRANSFER_OUT: 'Transfer out',
  ADJUSTMENT_INCREASE: 'Adjust +',
  ADJUSTMENT_DECREASE: 'Adjust −',
  DAMAGE_WRITE_OFF: 'Damaged',
};

/** Every stock movement of a period, as a table: date, item, type, qty, before → after, reference, by */
export default function MovementReportTab({panel}: {panel: ReportPanel}) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(ymd(new Date()));
  const [action, setAction] = useState<'ALL' | 'INWARD' | 'OUTWARD'>('ALL');
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const valid = !!from && !!to && to >= from;

  useEffect(() => {
    const t = setTimeout(() => setSearch(q.trim()), 350);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(1), [from, to, action, search]);

  const {data, isLoading, isError, isFetching} = useQuery({
    queryKey: ['movement-report', panel, from, to, action, search, page],
    queryFn: () =>
      getMovementReport(panel, {
        from,
        to,
        action,
        page,
        limit: LIMIT,
        ...(search ? {search} : {}),
      }).then((r) => r.data),
    enabled: valid,
    placeholderData: keepPreviousData,
  });
  const items = data?.items ?? [];
  const pg = data?.pagination;

  return (
    <div className="space-y-4 text-[#1F1D1B]">
      <div>
        <h1 className="font-serif text-3xl tracking-tight">Stock movement</h1>
        <p className="mt-1 text-sm text-[#5F5A55]">
          Every piece in and out: purchases, sales, returns, transfers and
          adjustments.
        </p>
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
        <div
          className="inline-flex rounded border border-[#ded5ce] bg-white p-0.5"
          role="group"
          aria-label="Direction"
        >
          {(['ALL', 'INWARD', 'OUTWARD'] as const).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={action === a}
              onClick={() => setAction(a)}
              className={`rounded px-3 py-1 font-semibold ${action === a ? 'bg-[#5B3A29] text-white' : 'text-[#5F5A55]'}`}
            >
              {a === 'ALL' ? 'All' : a === 'INWARD' ? 'In' : 'Out'}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#7A6E66]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Product, SKU, bill no."
            className="w-56 rounded border border-[#ded5ce] py-1.5 pl-7 pr-2 text-xs"
          />
        </div>
        {!valid && (
          <span className="text-red-700">"To" must be on or after "From".</span>
        )}
      </div>

      <div className="overflow-hidden rounded-lg border border-[#efe9e3] bg-white shadow-sm">
        {isLoading ? (
          <p className="px-5 py-10 text-center text-sm text-[#5F5A55]">
            Loading…
          </p>
        ) : isError ? (
          <p className="px-5 py-10 text-center text-sm text-red-700">
            Could not load stock movement.
          </p>
        ) : !items.length ? (
          <p className="px-5 py-10 text-center text-sm text-[#5F5A55]">
            No stock moved in this period.
          </p>
        ) : (
          <div className={`overflow-x-auto ${isFetching ? 'opacity-60' : ''}`}>
            <table className="w-full min-w-[48rem] border-collapse text-left text-xs">
              <thead className="bg-[#faf7f4]">
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Product / size</th>
                  <th className={th}>Type</th>
                  <th className={`${th} text-right`}>Qty</th>
                  <th className={`${th} text-right`}>Stock</th>
                  <th className={th}>Reference</th>
                  <th className={th}>By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f7f2ed]">
                {items.map((m) => {
                  const up = m.newPhysical >= m.prevPhysical;
                  return (
                    <tr key={m.id}>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {new Date(m.createdAt).toLocaleString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="px-3 py-2.5">
                        {m.product.name}
                        <span className="block text-[10px] text-[#7A6E66]">
                          {m.variant.variantName} · {m.variant.finish} ·{' '}
                          <span className="font-mono">{m.variant.sku}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {TYPE_LABEL[m.type] ?? m.type}
                      </td>
                      <td
                        className={`font-mono px-3 py-2.5 text-right font-semibold ${up ? 'text-emerald-700' : 'text-red-700'}`}
                      >
                        {up ? '+' : '−'}
                        {Math.abs(m.quantity)}
                      </td>
                      <td className="font-mono whitespace-nowrap px-3 py-2.5 text-right text-[#5F5A55]">
                        {m.prevPhysical} → {m.newPhysical}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono">{m.reference ?? '—'}</span>
                        {m.reason && (
                          <span className="block text-[10px] text-[#7A6E66]">
                            {m.reason}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {m.performedBy?.fullname ?? '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pg && pg.totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-[#f2ede7] px-4 py-2 text-xs text-[#5F5A55]">
            <span>
              {pg.total} movements · page {pg.page} of {pg.totalPages}
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="rounded border border-[#ded5ce] p-1 disabled:opacity-40"
                aria-label="Previous page"
              >
                <ChevronLeft size={14} />
              </button>
              <button
                type="button"
                disabled={page >= pg.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded border border-[#ded5ce] p-1 disabled:opacity-40"
                aria-label="Next page"
              >
                <ChevronRight size={14} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
