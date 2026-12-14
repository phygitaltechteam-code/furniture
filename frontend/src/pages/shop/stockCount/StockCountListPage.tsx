import {PageHeader} from '@/components/ui';
import {createStockCount, getStockCounts} from '@/lib/api/stockCount';
import {getErrorMessage} from '@/utils/axios';
import {useMutation, useQuery} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import {ClipboardCheck, Loader2, Plus, ScanLine} from 'lucide-react';
import {useState} from 'react';
import toast from 'react-hot-toast';

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** /shop-admin/stock-count: drafts being counted, and finished counts */
export default function StockCountListPage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const {data: counts = [], isPending} = useQuery({
    queryKey: ['stock-counts'],
    queryFn: () => getStockCounts().then((r) => r.data),
  });
  const start = useMutation({
    mutationFn: () => createStockCount({title: title.trim() || undefined}),
    onSuccess: (res) =>
      navigate({
        to: '/shop-admin/stock-count/$countId',
        params: {countId: res.data.id},
      }),
    onError: (e) => toast.error(getErrorMessage(e, 'Could not start a count')),
  });
  const open = (id: string) =>
    navigate({to: '/shop-admin/stock-count/$countId', params: {countId: id}});
  const drafts = counts.filter((c) => c.status === 'DRAFT');
  const done = counts.filter((c) => c.status === 'COMPLETED');

  return (
    <>
      <PageHeader
        compact
        breadcrumbs={[
          {label: 'Stock', to: '/shop-admin/inventory'},
          {label: 'Stock count'},
        ]}
        title="Physical stock count"
        subtitle="Scan labels with a phone or scanner gun. The count stays a draft until you finalise it; only then is stock corrected."
      />

      <form
        className="panel mb-4 flex flex-col gap-2 p-4 sm:flex-row sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          start.mutate();
        }}
      >
        <label className="flex-1">
          <span className="field-label">What are you counting? (optional)</span>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={80}
            placeholder="e.g. Rack R-03, Godown, Full store"
            className="field-input"
          />
        </label>
        <button
          type="submit"
          className="btn-primary"
          disabled={start.isPending}
        >
          {start.isPending ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Plus size={15} />
          )}{' '}
          Start new count
        </button>
      </form>

      {isPending ? (
        <div className="flex items-center gap-2 py-10 text-on-surface-variant">
          <Loader2 size={16} className="animate-spin" /> Loading counts…
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="panel p-4">
            <h2 className="mb-3 flex items-center gap-2 font-serif text-subheading text-espresso">
              <ScanLine size={18} /> Drafts ({drafts.length})
            </h2>
            {!drafts.length && (
              <p className="text-sm text-outline">No count in progress.</p>
            )}
            <ul className="divide-y divide-ivory-200">
              {drafts.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => open(c.id)}
                    className="flex w-full items-center gap-3 py-3 text-left hover:bg-ivory-50"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold text-espresso">
                        {c.auditNumber} {c.title ? `· ${c.title}` : ''}
                      </span>
                      <span className="block text-xs text-outline">
                        Started {when(c.createdAt)}{' '}
                        {c.conductedBy ? `by ${c.conductedBy}` : ''} · last scan{' '}
                        {when(c.updatedAt)}
                      </span>
                    </span>
                    <span className="text-right text-sm">
                      <span className="block font-semibold tabular-nums">
                        {c.piecesCounted} pcs
                      </span>
                      <span className="block text-xs text-outline">
                        {c.sizesCounted} sizes
                      </span>
                    </span>
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                      Continue
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>

          <section className="panel p-4">
            <h2 className="mb-3 flex items-center gap-2 font-serif text-subheading text-espresso">
              <ClipboardCheck size={18} /> Finalised ({done.length})
            </h2>
            {!done.length && (
              <p className="text-sm text-outline">No finished count yet.</p>
            )}
            <div className="table-wrap">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-on-surface-variant">
                  <tr>
                    <th className="py-2">Count</th>
                    <th className="py-2">Finalised</th>
                    <th className="py-2 text-right">Sizes</th>
                    <th className="py-2 text-right">Corrected</th>
                  </tr>
                </thead>
                <tbody>
                  {done.map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => open(c.id)}
                      className="cursor-pointer border-t border-ivory-200 hover:bg-ivory-50"
                    >
                      <td className="py-2 font-medium">
                        {c.auditNumber}
                        {c.title && (
                          <span className="block text-xs text-outline">
                            {c.title}
                          </span>
                        )}
                      </td>
                      <td className="py-2 text-xs">
                        {c.finalizedAt
                          ? when(c.finalizedAt)
                          : when(c.createdAt)}
                      </td>
                      <td className="py-2 text-right tabular-nums">
                        {c.sizesCounted}
                      </td>
                      <td
                        className={`py-2 text-right tabular-nums ${c.discrepanciesCount ? 'font-semibold text-burgundy' : ''}`}
                      >
                        {c.discrepanciesCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </>
  );
}
