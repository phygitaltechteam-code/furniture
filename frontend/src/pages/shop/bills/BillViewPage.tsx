import {BillDetailsBody, printBill} from '@/components/Bills/BillDetailsModal';
import BillFormModal from '@/components/Bills/BillFormModal';
import BillStatusBadge from '@/components/Bills/BillStatusBadge';
import RecordPaymentModal from '@/components/Bills/RecordPaymentModal';
import ShortcutHelp from '@/components/Bills/ShortcutHelp';
import NewReturnModal from '@/components/CreditNotes/NewReturnModal';
import {ConfirmDialog} from '@/components/ui';
import useShortcuts, {Shortcut} from '@/hooks/useShortcuts';
import {
  useBill,
  useCancelBill,
  useConfirmBill,
} from '@/lib/react-query/queriesAndMutations/bill';
import {BillKind} from '@/types/bill';
import {getErrorMessage} from '@/utils/axios';
import {inr} from '@/utils/money';
import {
  Link,
  useNavigate,
  useParams,
  useRouter,
  useSearch,
} from '@tanstack/react-router';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  IndianRupee,
  Keyboard,
  Pencil,
  Plus,
  Printer,
  Undo2,
} from 'lucide-react';
import {ReactNode, useEffect, useRef, useState} from 'react';

const Kbd = ({children}: {children: ReactNode}) => (
  <kbd className="border-current/30 font-mono ml-1.5 hidden rounded border px-1 text-[10px] opacity-70 sm:inline">
    {children}
  </kbd>
);

interface Props {
  /** shop-admin works on the bill; branch-admin only views and prints it */
  panel: 'shop-admin' | 'branch-admin';
  kind: BillKind;
}

/**
 * One bill, full screen without the sidebar (Phase 4). Opened by clicking a
 * bill anywhere: Sales / Purchase Bills, the shop dashboard, the branch list.
 */
export default function BillViewPage({panel, kind}: Props) {
  const {billId} = useParams({strict: false}) as {billId: string};
  const navigate = useNavigate();
  const router = useRouter();
  const isSales = kind === 'sales';
  const canWork = panel === 'shop-admin';
  const listPath = `/${panel}/${kind}-bills`;
  const label = isSales ? 'Sales bill' : 'Purchase bill';

  const {data: bill, isPending, isError, error} = useBill(panel, kind, billId);
  const confirm = useConfirmBill(panel, kind);
  const cancel = useCancelBill(panel, kind);

  // The list's Print action opens the bill with ?print=1: print it once loaded
  const {print} = useSearch({strict: false}) as {print?: number | string};
  const printed = useRef(false);
  useEffect(() => {
    if (
      print &&
      isSales &&
      bill?.status === 'CONFIRMED' &&
      bill.items &&
      !printed.current
    ) {
      printed.current = true;
      printBill(bill);
    }
  }, [print, bill, isSales]);

  const [returning, setReturning] = useState(false);
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const [toCancel, setToCancel] = useState(false);
  const [toConfirm, setToConfirm] = useState(false);
  const [help, setHelp] = useState(false);
  const dialogOpen =
    returning || paying || editing || toCancel || toConfirm || help;

  const confirmed = bill?.status === 'CONFIRMED';
  const draft = canWork && bill?.status === 'DRAFT';
  const live = canWork && !!bill && bill.status !== 'CANCELLED';
  const hasDue = canWork && confirmed && (bill?.balanceDue ?? 0) > 0;
  const canPrint = isSales && confirmed;
  const canReturn = canWork && isSales && confirmed;

  const back = () => {
    if (window.history.length > 1) router.history.back();
    else navigate({to: listPath as never});
  };

  const shortcuts: Shortcut[] = [
    {key: 'Escape', keys: 'Esc', label: 'Back', run: back, inInputs: false},
    {
      key: 'p',
      label: 'Print the bill',
      run: () => bill && printBill(bill),
      when: canPrint,
    },
    {
      key: 'r',
      label: 'Return items',
      run: () => setReturning(true),
      when: canReturn,
    },
    {
      key: 'd',
      label: isSales ? 'Collect the due' : 'Pay the supplier',
      run: () => setPaying(true),
      when: hasDue,
    },
    {
      key: 'e',
      label: 'Edit the draft',
      run: () => setEditing(true),
      when: draft,
    },
    {
      key: 'Enter',
      ctrl: true,
      label: 'Confirm the draft',
      run: () => setToConfirm(true),
      when: draft,
    },
    {
      key: 'Delete',
      label: 'Cancel the bill',
      run: () => setToCancel(true),
      when: live,
    },
    {
      key: 'n',
      label: 'New bill (POS)',
      run: () => navigate({to: '/shop-admin/new-bill'}),
      when: canWork && isSales,
      hidden: !(canWork && isSales),
    },
    {key: '?', label: 'Show these shortcuts', run: () => setHelp(true)},
  ];
  useShortcuts(shortcuts, !dialogOpen);

  const party = bill
    ? isSales
      ? bill.customerName || 'Walk-in customer'
      : bill.supplierName
    : '';

  return (
    <div className="flex h-screen flex-col bg-[#FAF8F5]">
      {/* Top bar */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ivory-300 bg-white px-4 py-2.5 md:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={back}
            className="inline-flex items-center gap-1.5 rounded-md border border-ivory-300 px-2.5 py-1.5 text-xs font-semibold text-espresso hover:bg-ivory-100"
            title="Back (Esc)"
          >
            <ArrowLeft size={14} /> Back
            <Kbd>Esc</Kbd>
          </button>
          <div className="min-w-0">
            <h1 className="flex flex-wrap items-center gap-2 font-serif text-xl font-bold text-burgundy">
              <span className="font-mono truncate">
                {bill?.billNumber ?? label}
              </span>
              {bill && <BillStatusBadge status={bill.status} />}
            </h1>
            {bill && (
              <p className="text-[11px] text-outline">
                {label} ·{' '}
                {new Date(bill.billDate).toLocaleString('en-IN', {
                  day: '2-digit',
                  month: 'short',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
                {' · '}
                {party}
                {' · '}
                <span className="font-semibold text-espresso">
                  {inr(bill.totalAmount)}
                </span>
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPrint && (
            <button
              type="button"
              onClick={() => printBill(bill!)}
              className="btn-primary"
            >
              <Printer size={15} /> Print <Kbd>P</Kbd>
            </button>
          )}
          {canReturn && (
            <button
              type="button"
              onClick={() => setReturning(true)}
              className="btn-ghost"
            >
              <Undo2 size={15} /> Return items <Kbd>R</Kbd>
            </button>
          )}
          {hasDue && (
            <button
              type="button"
              onClick={() => setPaying(true)}
              className="btn-ghost"
            >
              <IndianRupee size={15} />{' '}
              {isSales ? 'Collect due' : 'Pay supplier'} <Kbd>D</Kbd>
            </button>
          )}
          {draft && (
            <>
              <button
                type="button"
                onClick={() => setToConfirm(true)}
                className="btn-primary"
              >
                <CheckCircle2 size={15} /> Confirm <Kbd>Ctrl+Enter</Kbd>
              </button>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="btn-ghost"
              >
                <Pencil size={15} /> Edit <Kbd>E</Kbd>
              </button>
            </>
          )}
          {live && (
            <button
              type="button"
              onClick={() => setToCancel(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-rose-200 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <Ban size={15} /> Cancel bill <Kbd>Del</Kbd>
            </button>
          )}
          {canWork && isSales && (
            <Link
              to="/shop-admin/new-bill"
              className="btn-ghost"
              title="New bill (N)"
            >
              <Plus size={15} /> New bill
            </Link>
          )}
          <button
            type="button"
            onClick={() => setHelp(true)}
            className="rounded-md p-2 text-outline hover:bg-ivory-100 hover:text-espresso"
            title="Keyboard shortcuts (?)"
            aria-label="Keyboard shortcuts"
          >
            <Keyboard size={16} />
          </button>
        </div>
      </header>

      {/* The bill */}
      <main className="flex-1 overflow-y-auto p-4 md:p-6">
        <div className="mx-auto max-w-5xl rounded-xl border border-ivory-300 bg-white p-5 shadow-sm md:p-8">
          {isPending ? (
            <p className="py-16 text-center text-body-sm text-outline">
              Loading bill…
            </p>
          ) : isError || !bill ? (
            <div className="py-16 text-center">
              <p className="text-body-sm text-error">
                {getErrorMessage(error, 'Bill not found')}
              </p>
              <button type="button" onClick={back} className="btn-ghost mt-4">
                <ArrowLeft size={14} /> Back
              </button>
            </div>
          ) : (
            <>
              {bill.status === 'CANCELLED' && (
                <p className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-xs text-rose-800">
                  Cancelled
                  {bill.cancelledAt &&
                    ` on ${new Date(bill.cancelledAt).toLocaleString('en-IN')}`}
                  {bill.cancelReason && `: ${bill.cancelReason}`}.
                </p>
              )}
              <BillDetailsBody panel={panel} kind={kind} bill={bill} />
            </>
          )}
        </div>
      </main>

      {bill && canWork && (
        <>
          {isSales && (
            <NewReturnModal
              open={returning}
              billNumber={bill.billNumber}
              onClose={() => setReturning(false)}
            />
          )}
          {paying && (
            <RecordPaymentModal
              panel={panel}
              kind={kind}
              party={
                (isSales ? bill.customerName : bill.supplierName) ||
                bill.billNumber
              }
              bills={[
                {
                  id: bill.id,
                  billNumber: bill.billNumber,
                  balanceDue: bill.balanceDue,
                },
              ]}
              onClose={() => setPaying(false)}
            />
          )}
          {editing && (
            <BillFormModal
              panel={panel}
              kind={kind}
              bill={bill}
              onClose={() => setEditing(false)}
            />
          )}
          <ConfirmDialog
            open={toConfirm}
            title={`Confirm ${bill.billNumber}?`}
            message={`All quantities on this bill will be ${isSales ? 'deducted from' : 'added to'} stock now.`}
            confirmLabel="Confirm bill"
            isLoading={confirm.isPending}
            onConfirm={() =>
              confirm.mutate(bill.id, {onSettled: () => setToConfirm(false)})
            }
            onCancel={() => setToConfirm(false)}
          />
          <ConfirmDialog
            open={toCancel}
            tone="danger"
            title={`Cancel ${bill.billNumber}?`}
            message={
              confirmed
                ? `Its quantities will be ${isSales ? 'returned to' : 'removed from'} stock. The bill stays in the list as cancelled.`
                : 'This draft has not changed stock. It stays in the list as cancelled.'
            }
            confirmLabel="Cancel bill"
            requireReason
            reasonLabel="Why cancel it"
            isLoading={cancel.isPending}
            onConfirm={(reason) =>
              cancel.mutate(
                {id: bill.id, reason: reason ?? ''},
                {onSettled: () => setToCancel(false)},
              )
            }
            onCancel={() => setToCancel(false)}
          />
        </>
      )}
      <ShortcutHelp
        open={help}
        onClose={() => setHelp(false)}
        title="Bill shortcuts"
        shortcuts={shortcuts}
      />
    </div>
  );
}
