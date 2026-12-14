import {ConfirmDialog} from '@/components/Forms';
import CameraScanner, {scanFeedback} from '@/components/Scanner/CameraScanner';
import {PageHeader} from '@/components/ui';
import {
  discardStockCount,
  finalizeStockCount,
  getStockCount,
  scanStockCount,
  setStockCountLine,
  updateStockCount,
} from '@/lib/api/stockCount';
import {StockCount, StockCountLine} from '@/types/stock';
import {getErrorMessage} from '@/utils/axios';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {Link, useNavigate, useParams} from '@tanstack/react-router';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  Save,
  ScanLine,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import toast from 'react-hot-toast';

const diffClass = (d: number) =>
  d < 0 ? 'text-error' : d > 0 ? 'text-green-700' : 'text-outline';
const signed = (d: number) => (d > 0 ? `+${d}` : String(d));

/** Counted qty you can type over; saved when the box loses focus or on Enter */
function CountInput({
  line,
  onSave,
  disabled,
}: {
  line: StockCountLine;
  onSave: (qty: number) => void;
  disabled: boolean;
}) {
  const [value, setValue] = useState(String(line.countedQty));
  useEffect(() => setValue(String(line.countedQty)), [line.countedQty]);
  const save = () => {
    const n = Number(value);
    if (value === '' || !Number.isInteger(n) || n < 0)
      return setValue(String(line.countedQty));
    if (n !== line.countedQty) onSave(n);
  };
  return (
    <input
      value={value}
      disabled={disabled}
      onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
      onBlur={save}
      onKeyDown={(e) =>
        e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()
      }
      inputMode="numeric"
      aria-label={`Counted ${line.productName} ${line.variantName}`}
      className="field-input min-h-[34px] w-20 px-2 py-1 text-right text-sm font-semibold tabular-nums"
    />
  );
}

/** /shop-admin/stock-count/:countId — scan, correct, save as draft, finalise */
export default function StockCountPage() {
  const {countId} = useParams({strict: false}) as {countId: string};
  const navigate = useNavigate();
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [qty, setQty] = useState('1');
  const [camera, setCamera] = useState(false);
  const [filter, setFilter] = useState('');
  const [lastScan, setLastScan] = useState<{
    line: StockCountLine;
    at: number;
  } | null>(null);
  const [confirm, setConfirm] = useState<'finalize' | 'discard' | null>(null);

  const key = ['stock-count', countId];
  const {
    data: count,
    isPending,
    isError,
    error,
  } = useQuery({
    queryKey: key,
    queryFn: () => getStockCount(countId).then((r) => r.data),
    // Other phones may be scanning into the same draft
    refetchInterval: (q) => (q.state.data?.status === 'DRAFT' ? 5000 : false),
  });
  const draft = count?.status === 'DRAFT';
  const put = (c: StockCount) => qc.setQueryData(key, c);

  const scan = useMutation({
    mutationFn: (c: string) =>
      scanStockCount(countId, {code: c, qty: Math.max(1, Number(qty) || 1)}),
    onSuccess: (res) => {
      put(res.data.count);
      setLastScan({line: res.data.line, at: Date.now()});
      scanFeedback(true);
    },
    onError: (e) => {
      scanFeedback(false);
      toast.error(getErrorMessage(e, 'Could not count this label'));
    },
  });
  const setLine = useMutation({
    mutationFn: (body: {
      variantId: string;
      countedQty?: number;
      remove?: boolean;
    }) => setStockCountLine(countId, body),
    onSuccess: (res) => put(res.data),
    onError: (e) => toast.error(getErrorMessage(e, 'Could not save')),
  });
  const rename = useMutation({
    mutationFn: (title: string) => updateStockCount(countId, {title}),
    onSuccess: (res) => put(res.data),
  });
  const finalize = useMutation({
    mutationFn: () => finalizeStockCount(countId),
    onSuccess: (res) => {
      put(res.data);
      qc.invalidateQueries({queryKey: ['stock-counts']});
      qc.invalidateQueries({queryKey: ['stock']});
      toast.success(res.data.message);
    },
    onError: (e) =>
      toast.error(getErrorMessage(e, 'Could not finalise the count')),
  });
  const discard = useMutation({
    mutationFn: () => discardStockCount(countId),
    onSuccess: () => {
      qc.invalidateQueries({queryKey: ['stock-counts']});
      toast.success('Draft discarded');
      navigate({to: '/shop-admin/stock-count'});
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not discard')),
  });

  const submit = (raw: string) => {
    const c = raw.trim();
    if (!c || !draft) return;
    scan.mutate(c);
    setCode('');
    inputRef.current?.focus();
  };

  const lines = (count?.lines ?? []).filter((l) => {
    const q = filter.trim().toLowerCase();
    return (
      !q ||
      `${l.productName} ${l.variantName} ${l.finish} ${l.barcode} ${l.rackNo ?? ''}`
        .toLowerCase()
        .includes(q)
    );
  });

  if (isPending) {
    return (
      <div className="flex items-center gap-2 py-16 text-on-surface-variant">
        <Loader2 size={16} className="animate-spin" /> Loading count…
      </div>
    );
  }
  if (isError || !count) {
    return (
      <div className="panel px-6 py-12 text-center">
        <p className="font-serif text-headline-sm text-walnut">
          Count not available
        </p>
        <p className="mt-1 text-body-sm text-on-surface-variant">
          {getErrorMessage(error, 'It may have been discarded.')}
        </p>
        <Link to="/shop-admin/stock-count" className="btn-ghost mt-4">
          Back to counts
        </Link>
      </div>
    );
  }

  return (
    <>
      <PageHeader
        compact
        breadcrumbs={[
          {label: 'Stock count', to: '/shop-admin/stock-count'},
          {label: count.auditNumber},
        ]}
        title={`${count.auditNumber}${count.title ? ` · ${count.title}` : ''}`}
        subtitle={
          draft
            ? 'Draft: every scan is saved straight away. Stock changes only when you finalise.'
            : `Finalised ${count.finalizedAt ? new Date(count.finalizedAt).toLocaleString('en-IN') : ''}${count.finalizedBy ? ` by ${count.finalizedBy}` : ''}. Stock was corrected for ${count.discrepanciesCount} sizes.`
        }
        actions={
          draft ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setConfirm('discard')}
              >
                <Trash2 size={14} /> Discard
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  toast.success(
                    'Saved as draft. Continue any time from Stock count.',
                  );
                  navigate({to: '/shop-admin/stock-count'});
                }}
              >
                <Save size={14} /> Save draft
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={!count.lines.length || finalize.isPending}
                onClick={() => setConfirm('finalize')}
              >
                {finalize.isPending ? (
                  <Loader2 size={14} className="animate-spin" />
                ) : (
                  <CheckCircle2 size={14} />
                )}{' '}
                Finalise
              </button>
            </div>
          ) : (
            <span className="rounded-full bg-secondary-container px-3 py-1 text-xs font-semibold text-on-secondary-container">
              Finalised
            </span>
          )
        }
      />

      <div className="grid gap-4 lg:grid-cols-[22rem_1fr]">
        {/* Scanning */}
        <aside className="space-y-3">
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              ['Sizes', count.sizesCounted],
              ['Pieces', count.piecesCounted],
              ['Short', count.short],
              ['Excess', count.excess],
            ].map(([label, n]) => (
              <div key={label} className="panel px-2 py-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-outline">
                  {label}
                </p>
                <p className="font-serif text-xl tabular-nums text-espresso">
                  {n}
                </p>
              </div>
            ))}
          </div>

          {draft && (
            <div className="panel space-y-3 p-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submit(code);
                }}
                className="flex gap-2"
              >
                <div className="relative flex-1">
                  <ScanLine
                    size={16}
                    className="absolute left-2.5 top-1/2 -translate-y-1/2 text-outline"
                  />
                  <input
                    ref={inputRef}
                    autoFocus
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="Scan or type barcode"
                    aria-label="Barcode"
                    autoComplete="off"
                    className="field-input font-mono pl-8"
                  />
                </div>
                <input
                  value={qty}
                  onChange={(e) => setQty(e.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  aria-label="Pieces per scan"
                  title="Pieces per scan (e.g. a box of 4)"
                  className="field-input w-14 text-center"
                />
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={!code.trim() || scan.isPending}
                >
                  Add
                </button>
              </form>
              <button
                type="button"
                className={camera ? 'btn-ghost w-full' : 'btn-primary w-full'}
                onClick={() => setCamera((c) => !c)}
              >
                {camera ? <CameraOff size={15} /> : <Camera size={15} />}{' '}
                {camera ? 'Close camera' : 'Scan with camera'}
              </button>
              {camera && (
                <CameraScanner onCode={submit} paused={scan.isPending} />
              )}
              <p className="text-xs text-outline">
                Each scan adds {Math.max(1, Number(qty) || 1)} piece
                {Number(qty) > 1 ? 's' : ''}. Scan every piece, or set pieces
                per scan for boxes.
              </p>
            </div>
          )}

          {lastScan && (
            <div
              key={lastScan.at}
              className="panel animate-[pulse_0.6s_ease-out_1] border-brass p-3"
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-brass">
                Last scanned
              </p>
              <p className="font-semibold text-espresso">
                {lastScan.line.productName}
              </p>
              <p className="text-sm text-on-surface-variant">
                {lastScan.line.variantName} · {lastScan.line.finish}
              </p>
              <p className="mt-1 text-sm">
                Counted{' '}
                <span className="text-lg font-bold tabular-nums">
                  {lastScan.line.countedQty}
                </span>
                <span className="text-outline">
                  {' '}
                  / system {lastScan.line.systemQty}
                </span>
              </p>
            </div>
          )}
        </aside>

        {/* Counted sizes */}
        <section className="panel p-3 md:p-4">
          <div className="mb-3 flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                size={15}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 text-outline"
              />
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Find in this count"
                className="field-input pl-8"
              />
            </div>
            {setLine.isPending && (
              <Loader2 size={15} className="animate-spin text-outline" />
            )}
          </div>
          {!count.lines.length ? (
            <p className="py-10 text-center text-sm text-outline">
              Nothing counted yet. Scan the first label.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="w-full min-w-[40rem] text-left text-sm">
                <thead className="bg-ivory-100 text-xs font-semibold text-on-surface-variant">
                  <tr>
                    <th className="px-3 py-2">Product / size</th>
                    <th className="px-3 py-2">Rack</th>
                    <th className="px-3 py-2 text-right">System</th>
                    <th className="px-3 py-2 text-right">Counted</th>
                    <th className="px-3 py-2 text-right">Diff</th>
                    {draft && <th className="px-2 py-2" />}
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l) => (
                    <tr key={l.variantId} className="border-t border-ivory-200">
                      <td className="px-3 py-2">
                        <span className="block font-medium text-espresso">
                          {l.productName}
                        </span>
                        <span className="block text-xs text-outline">
                          {l.variantName} · {l.finish} ·{' '}
                          <span className="font-mono">{l.barcode}</span>
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs">{l.rackNo || '—'}</td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {l.systemQty}
                        {draft &&
                          l.currentQty !== null &&
                          l.currentQty !== l.systemQty && (
                            <span
                              className="block text-[10px] text-outline"
                              title="Stock changed (sale or purchase) since this size was first scanned"
                            >
                              now {l.currentQty}
                            </span>
                          )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {draft ? (
                          <CountInput
                            line={l}
                            disabled={setLine.isPending}
                            onSave={(n) =>
                              setLine.mutate({
                                variantId: l.variantId,
                                countedQty: n,
                              })
                            }
                          />
                        ) : (
                          <span className="font-semibold tabular-nums">
                            {l.countedQty}
                          </span>
                        )}
                      </td>
                      <td
                        className={`px-3 py-2 text-right font-semibold tabular-nums ${diffClass(l.difference)}`}
                      >
                        {signed(l.difference)}
                      </td>
                      {draft && (
                        <td className="px-2 py-2">
                          <button
                            type="button"
                            className="btn-icon hover:text-error"
                            aria-label={`Remove ${l.productName} from this count`}
                            onClick={() =>
                              setLine.mutate({
                                variantId: l.variantId,
                                remove: true,
                              })
                            }
                          >
                            <X size={15} />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {draft && (
            <div className="mt-3">
              <label className="field-label" htmlFor="count-title">
                Title
              </label>
              <input
                id="count-title"
                defaultValue={count.title ?? ''}
                maxLength={80}
                placeholder="e.g. Rack R-03"
                onBlur={(e) =>
                  e.target.value !== (count.title ?? '') &&
                  rename.mutate(e.target.value)
                }
                className="field-input max-w-sm"
              />
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={confirm === 'finalize'}
        title="Finalise this count?"
        message={`${count.sizesCounted} sizes counted: ${count.short} pieces short, ${count.excess} extra. Stock of every counted size will be corrected to the count. Sizes you did not scan stay as they are. This cannot be undone.`}
        confirmLabel="Finalise & correct stock"
        onConfirm={() => {
          setConfirm(null);
          finalize.mutate();
        }}
        onCancel={() => setConfirm(null)}
      />
      <ConfirmDialog
        open={confirm === 'discard'}
        title="Discard this draft?"
        message="All scans in this count are thrown away. Stock has not been changed."
        confirmLabel="Discard draft"
        tone="danger"
        onConfirm={() => {
          setConfirm(null);
          discard.mutate();
        }}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
