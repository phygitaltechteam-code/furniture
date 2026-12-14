import {ConfirmDialog} from '@/components/Forms';
import {PageHeader} from '@/components/ui';
import {
  ACCOUNT_TYPE_LABEL,
  ACCOUNT_TYPES,
  AccountInput,
  AccountType,
  createAccount,
  deleteAccount,
  getAccounts,
  HrPanel,
  MoneyAccount,
  updateAccount,
} from '@/lib/api/hr';
import {getErrorMessage} from '@/utils/axios';
import {inr} from '@/utils/money';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  CircleCheck,
  CirclePause,
  Download,
  Landmark,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {useState} from 'react';
import toast from 'react-hot-toast';
import {Overlay} from '@/components/ui';

const EMPTY: AccountInput = {
  name: '',
  type: 'BANK',
  bankName: '',
  accountNumber: '',
  ifsc: '',
  upiId: '',
  openingBalance: 0,
  notes: '',
};

/** Account master: cash, bank and UPI accounts that money is paid from or into */
export default function AccountMasterPage({
  panel = 'shop-admin',
}: {
  panel?: HrPanel;
}) {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [type, setType] = useState<AccountType | ''>('');
  const [editing, setEditing] = useState<MoneyAccount | 'new' | null>(null);
  const [toDelete, setToDelete] = useState<MoneyAccount | null>(null);

  const {data, isPending, isError, error, refetch} = useQuery({
    queryKey: ['money-accounts', 'list', panel],
    queryFn: () => getAccounts(panel).then((r) => r.data),
  });
  const refresh = () => qc.invalidateQueries({queryKey: ['money-accounts']});

  const toggle = useMutation({
    mutationFn: (a: MoneyAccount) =>
      updateAccount(panel, a.id, {isActive: !a.isActive}),
    onSuccess: (r) => {
      refresh();
      toast.success(r.data.isActive ? 'Account active' : 'Account deactivated');
    },
    onError: (e) =>
      toast.error(getErrorMessage(e, 'Could not change the account')),
  });
  const remove = useMutation({
    mutationFn: (a: MoneyAccount) => deleteAccount(panel, a.id),
    onSuccess: () => {
      refresh();
      toast.success('Account deleted');
    },
    onError: (e) =>
      toast.error(getErrorMessage(e, 'Could not delete the account')),
  });

  const needle = q.trim().toLowerCase();
  const items = (data?.items ?? []).filter(
    (a) =>
      (!type || a.type === type) &&
      (!needle ||
        [a.name, a.bankName, a.accountNumber, a.upiId, a.ifsc]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle)),
  );

  const exportCsv = () => {
    const head = [
      'Account',
      'Type',
      'Bank',
      'Account no.',
      'IFSC',
      'UPI',
      'Opening',
      'In',
      'Out',
      'Balance',
      'Status',
    ];
    const rows = items.map((a) => [
      a.name,
      a.type,
      a.bankName ?? '',
      a.accountNumber ?? '',
      a.ifsc ?? '',
      a.upiId ?? '',
      a.openingBalance,
      a.moneyIn,
      a.moneyOut,
      a.balance,
      a.isActive ? 'Active' : 'Inactive',
    ]);
    const body = [head, ...rows]
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(
      new Blob([body], {type: 'text/csv;charset=utf-8;'}),
    );
    link.download = 'accounts.csv';
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <>
      <PageHeader
        compact
        breadcrumbs={[{label: 'Accounts'}, {label: 'Account master'}]}
        title="Account master"
        subtitle="Cash, bank and UPI accounts. Pick them when paying suppliers, staff and expenses, or depositing cash."
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-ghost"
              onClick={exportCsv}
              disabled={!items.length}
            >
              <Download size={14} /> Export
            </button>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setEditing('new')}
            >
              <Plus size={14} /> Add account
            </button>
          </div>
        }
      />

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {[
          ['Active accounts', data ? String(data.summary.accounts) : '—'],
          ['Cash balance', data ? inr(data.summary.cash) : '—'],
          ['Bank & UPI balance', data ? inr(data.summary.bank) : '—'],
        ].map(([label, value]) => (
          <div key={label} className="panel p-4">
            <p className="text-label-caps uppercase text-outline">{label}</p>
            <p className="mt-1 font-serif text-headline-sm text-espresso">
              {value}
            </p>
          </div>
        ))}
      </div>

      <section className="panel">
        <div className="flex flex-col gap-2 border-b border-ivory-300 p-3 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="flex flex-wrap gap-1"
            role="group"
            aria-label="Account type"
          >
            {(['', ...ACCOUNT_TYPES] as const).map((t) => (
              <button
                key={t || 'all'}
                type="button"
                aria-pressed={type === t}
                onClick={() => setType(t)}
                className={`rounded-full border px-3 py-1 text-[12px] ${type === t ? 'border-burgundy bg-burgundy text-white' : 'border-ivory-300 text-on-surface-variant'}`}
              >
                {t ? ACCOUNT_TYPE_LABEL[t] : 'All'}
              </button>
            ))}
          </div>
          <div className="relative sm:w-72">
            <Search
              size={15}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-outline"
            />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name, bank, number, UPI"
              className="field-input pl-8"
            />
          </div>
        </div>

        {isPending ? (
          <p className="px-4 py-10 text-center text-outline">
            Loading accounts…
          </p>
        ) : isError ? (
          <div className="px-4 py-10 text-center text-error">
            {getErrorMessage(error, 'Could not load accounts')}{' '}
            <button
              type="button"
              className="btn-text"
              onClick={() => refetch()}
            >
              Retry
            </button>
          </div>
        ) : !items.length ? (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center text-outline">
            <Landmark size={22} strokeWidth={1.5} />
            No accounts match.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[56rem] text-left text-body-sm">
              <thead className="bg-ivory-100 text-label-caps uppercase text-outline">
                <tr>
                  <th className="whitespace-nowrap px-4 py-3">Account</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Details</th>
                  <th className="px-4 py-3 text-right">Opening</th>
                  <th className="px-4 py-3 text-right">Money in</th>
                  <th className="px-4 py-3 text-right">Money out</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="sticky right-0 bg-ivory-100 px-4 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200">
                {items.map((a, i) => (
                  <tr
                    key={a.id}
                    onClick={() => setEditing(a)}
                    className={`cursor-pointer hover:bg-blush/15 ${i % 2 ? 'bg-ivory-50' : 'bg-white'} ${a.isActive ? '' : 'opacity-60'}`}
                  >
                    <td className="px-4 py-3">
                      <p className="font-medium text-espresso">{a.name}</p>
                      {a.entries > 0 && (
                        <p className="text-[11px] text-outline">
                          {a.entries} entries
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">{ACCOUNT_TYPE_LABEL[a.type]}</td>
                    <td className="px-4 py-3 text-[12px] text-on-surface-variant">
                      {[
                        a.bankName,
                        a.accountNumber && `A/c ${a.accountNumber}`,
                        a.ifsc,
                        a.upiId,
                      ]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {inr(a.openingBalance)}
                    </td>
                    <td className="px-4 py-3 text-right text-green-700">
                      {a.moneyIn ? inr(a.moneyIn) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right text-[#B4532A]">
                      {a.moneyOut ? inr(a.moneyOut) : '—'}
                    </td>
                    <td
                      className={`px-4 py-3 text-right font-semibold ${a.balance < 0 ? 'text-error' : 'text-espresso'}`}
                    >
                      {inr(a.balance)}
                    </td>
                    <td className="px-4 py-3">
                      {a.isActive ? 'Active' : 'Inactive'}
                    </td>
                    <td
                      className={`sticky right-0 px-2 py-3 shadow-[-6px_0_8px_-6px_rgba(0,0,0,0.12)] ${i % 2 ? 'bg-ivory-50' : 'bg-white'}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          className="btn-icon"
                          title={a.isActive ? 'Deactivate' : 'Activate'}
                          aria-label={`${a.isActive ? 'Deactivate' : 'Activate'} ${a.name}`}
                          onClick={() => toggle.mutate(a)}
                        >
                          {a.isActive ? (
                            <CirclePause size={16} />
                          ) : (
                            <CircleCheck size={16} />
                          )}
                        </button>
                        <button
                          type="button"
                          className="btn-icon hover:text-error"
                          title="Delete"
                          aria-label={`Delete ${a.name}`}
                          onClick={() => setToDelete(a)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="border-t border-ivory-300 px-4 py-2 text-[11px] text-outline">
          Money in / out counts payments recorded in FurniPro that name this
          account: supplier and staff payments, expenses and bank deposits.
        </p>
      </section>

      {editing && (
        <AccountDialog
          panel={panel}
          account={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={refresh}
        />
      )}
      <ConfirmDialog
        open={!!toDelete}
        title={`Delete ${toDelete?.name ?? ''}?`}
        message="Only accounts not used on any payment can be deleted. Used accounts can be deactivated instead."
        confirmLabel="Delete account"
        tone="danger"
        onConfirm={() => {
          if (toDelete) remove.mutate(toDelete);
          setToDelete(null);
        }}
        onCancel={() => setToDelete(null)}
      />
    </>
  );
}

function AccountDialog({
  panel,
  account,
  onClose,
  onSaved,
}: {
  panel: HrPanel;
  account: MoneyAccount | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form, setForm] = useState<AccountInput>(
    account
      ? {
          name: account.name,
          type: account.type,
          bankName: account.bankName ?? '',
          accountNumber: account.accountNumber ?? '',
          ifsc: account.ifsc ?? '',
          upiId: account.upiId ?? '',
          openingBalance: account.openingBalance,
          notes: account.notes ?? '',
        }
      : EMPTY,
  );
  const [error, setError] = useState('');
  const set = (k: keyof AccountInput, v: string | number) =>
    setForm((f) => ({...f, [k]: v}));

  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...form,
        name: form.name.trim(),
        openingBalance: Number(form.openingBalance) || 0,
      };
      return account
        ? updateAccount(panel, account.id, body)
        : createAccount(panel, body);
    },
    onSuccess: (r) => {
      onSaved();
      toast.success(r.message || 'Account saved');
      onClose();
    },
    onError: (e) => setError(getErrorMessage(e, 'Could not save the account')),
  });

  const text = (
    k: keyof AccountInput,
    label: string,
    max: number,
    extra = '',
  ) => (
    <div className={extra}>
      <label className="field-label" htmlFor={`acc-${k}`}>
        {label}
      </label>
      <input
        id={`acc-${k}`}
        className="field-input"
        maxLength={max}
        value={String(form[k] ?? '')}
        onChange={(e) => set(k, e.target.value)}
      />
    </div>
  );

  return (
    <Overlay
      open
      onClose={onClose}
      label={account ? 'Edit account' : 'Add account'}
    >
      <form
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto border border-ivory-300 bg-white p-5"
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          if (form.name.trim().length < 2)
            return setError('Enter the account name.');
          save.mutate();
        }}
      >
        <h2 className="mb-4 font-serif text-headline-sm text-burgundy">
          {account ? `Edit ${account.name}` : 'Add account'}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {text('name', 'Account name *', 60, 'sm:col-span-2')}
          <div>
            <label className="field-label" htmlFor="acc-type">
              Type
            </label>
            <select
              id="acc-type"
              className="field-input"
              value={form.type}
              onChange={(e) => set('type', e.target.value)}
            >
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="acc-opening">
              Opening balance
            </label>
            <input
              id="acc-opening"
              type="number"
              step="0.01"
              className="field-input"
              value={form.openingBalance ?? 0}
              onChange={(e) => set('openingBalance', e.target.value)}
            />
          </div>
          {form.type === 'BANK' && (
            <>
              {text('bankName', 'Bank', 80)}
              {text('ifsc', 'IFSC', 15)}
              {text('accountNumber', 'Account number', 30, 'sm:col-span-2')}
            </>
          )}
          {(form.type === 'UPI' ||
            form.type === 'WALLET' ||
            form.type === 'BANK') &&
            text('upiId', 'UPI ID', 60)}
          {text('notes', 'Notes', 300, 'sm:col-span-2')}
        </div>
        {error && (
          <p role="alert" className="field-error mt-3">
            {error}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={save.isPending}
          >
            {save.isPending
              ? 'Saving…'
              : account
                ? 'Save changes'
                : 'Add account'}
          </button>
        </div>
      </form>
    </Overlay>
  );
}
