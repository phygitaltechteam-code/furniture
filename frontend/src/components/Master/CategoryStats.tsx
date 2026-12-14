import {Column} from '@/components/Forms';
import {CategoryStat, getCategoryStats} from '@/lib/api/hr';
import {inr} from '@/utils/money';
import {useQuery} from '@tanstack/react-query';
import {useState} from 'react';

const ymd = (d: Date) => d.toLocaleDateString('en-CA');
const startOfRange = () => {
  const d = new Date();
  return ymd(new Date(d.getFullYear(), d.getMonth() - 2, 1));
};

/**
 * Stock, average aging, average purchase / sale price and profit for each
 * category or subcategory of the branch. Sales figures use the date range.
 */
export function useCategoryStats(by: 'categories' | 'subcategories') {
  const [from, setFrom] = useState(startOfRange());
  const [to, setTo] = useState(ymd(new Date()));
  const valid = !!from && !!to && to >= from;
  const {data, isFetching} = useQuery({
    queryKey: ['category-stats', by, from, to],
    queryFn: () => getCategoryStats(by, {from, to}).then((r) => r.data),
    enabled: valid,
    retry: false,
  });
  const byId = new Map((data?.items ?? []).map((s) => [s.id, s]));

  const rangePicker = (
    <div
      className="flex flex-wrap items-center gap-2 text-body-sm"
      title="Sales, avg sale price and profit are for these dates"
    >
      <span className="text-outline">Sales from</span>
      <input
        type="date"
        value={from}
        max={to}
        onChange={(e) => setFrom(e.target.value)}
        className="field-input w-auto py-1"
        aria-label="Sales from"
      />
      <span className="text-outline">to</span>
      <input
        type="date"
        value={to}
        min={from}
        max={ymd(new Date())}
        onChange={(e) => setTo(e.target.value)}
        className="field-input w-auto py-1"
        aria-label="Sales to"
      />
      {isFetching && (
        <span className="text-[11px] text-outline">Working out…</span>
      )}
    </div>
  );

  return {byId, rangePicker};
}

const dash = <span className="text-outline">–</span>;

export function statsColumns<T extends {id: string}>(
  byId: Map<string, CategoryStat>,
): Column<T>[] {
  const of = (row: T) => byId.get(row.id);
  return [
    {
      header: 'Stock',
      align: 'right',
      render: (r) => {
        const s = of(r);
        return s?.stockQty ? (
          <span className="whitespace-nowrap">
            {s.stockQty} pcs
            <span className="block text-[11px] text-outline">
              {inr(s.stockValue)}
            </span>
          </span>
        ) : (
          dash
        );
      },
    },
    {
      header: 'Avg aging',
      align: 'right',
      render: (r) => {
        const d = of(r)?.avgAgeDays;
        if (d === null || d === undefined) return dash;
        return (
          <span
            className={d > 180 ? 'text-error' : d > 90 ? 'text-[#8A5A12]' : ''}
          >
            {d} days
          </span>
        );
      },
    },
    {
      header: 'Avg purchase',
      align: 'right',
      render: (r) => {
        const v = of(r)?.avgPurchase;
        return v === null || v === undefined ? dash : inr(v);
      },
    },
    {
      header: 'Avg sale',
      align: 'right',
      render: (r) => {
        const s = of(r);
        return s?.avgSale ? (
          <span className="whitespace-nowrap">
            {inr(s.avgSale)}
            <span className="block text-[11px] text-outline">
              {s.soldQty} sold
            </span>
          </span>
        ) : (
          dash
        );
      },
    },
    {
      header: 'Profit / loss',
      align: 'right',
      render: (r) => {
        const s = of(r);
        if (!s || (!s.sales && !s.cost)) return dash;
        return (
          <span
            className={`whitespace-nowrap font-medium ${s.profit < 0 ? 'text-error' : 'text-green-700'}`}
          >
            {inr(s.profit)}
            <span className="block text-[11px] font-normal text-outline">
              {s.margin === null ? '' : `${s.margin}% of ${inr(s.sales)}`}
            </span>
          </span>
        );
      },
    },
  ];
}
