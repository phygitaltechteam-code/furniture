import {Overlay} from '@/components/ui';
import {
  ACCOUNT_TYPE_LABEL,
  ACCOUNT_TYPES,
  AccountType,
  createAccount,
  getAccountOptions,
  HrPanel,
} from '@/lib/api/hr';
import {getErrorMessage} from '@/utils/axios';
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {Loader2, Plus} from 'lucide-react';
import {useState} from 'react';
import {createPortal} from 'react-dom';
import toast from 'react-hot-toast';

export const ACCOUNT_KEYS = {
  options: (panel: HrPanel) => ['money-accounts', 'options', panel] as const,
};

const NEW = '__new__';

/**
 * Pick an account from the Account master, or add one on the spot.
 * The value is the account name (payments keep it as text). Falls back to
 * a text box when the master cannot be loaded (e.g. head office view).
 */
export default function AccountSelect({
  panel,
  value,
  onChange,
  id,
  className = 'field-input',
  types,
  placeholder = 'Select account',
}: {
  panel: HrPanel;
  value: string;
  onChange: (name: string) => void;
  id?: string;
  className?: string;
  /** Only show accounts of these types (e.g. bank accounts for a deposit) */
  types?: AccountType[];
  placeholder?: string;
}) {
  const [adding, setAdding] = useState(false);
  const {data, isError, isPending} = useQuery({
    queryKey: ACCOUNT_KEYS.options(panel),
    queryFn: () => getAccountOptions(panel).then((r) => r.data),
    staleTime: 60_000,
    retry: false,
  });

  if (isError) {
    return (
      <input
        id={id}
        className={className}
        maxLength={60}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Account name"
      />
    );
  }

  const list = (data ?? []).filter((a) => !types || types.includes(a.type));
  const known =
    !value || list.some((a) => a.name.toLowerCase() === value.toLowerCase());

  return (
    <>
      <select
        id={id}
        className={className}
        value={value}
        disabled={isPending}
        onChange={(e) =>
          e.target.value === NEW ? setAdding(true) : onChange(e.target.value)
        }
      >
        <option value="">{isPending ? 'Loading…' : placeholder}</option>
        {list.map((a) => (
          <option key={a.id} value={a.name}>
            {a.name}
            {a.type !== 'CASH' && (a.bankName || a.upiId)
              ? ` · ${a.bankName ?? a.upiId}`
              : ''}
            {a.accountNumber ? ` ··${a.accountNumber.slice(-4)}` : ''}
          </option>
        ))}
        {/* An older payment may name an account that is not in the master */}
        {!known && <option value={value}>{value}</option>}
        <option value={NEW}>+ Add new account…</option>
      </select>
      {adding && (
        <QuickAddAccount
          panel={panel}
          defaultType={types?.[0] ?? 'BANK'}
          onClose={() => setAdding(false)}
          onAdded={(name) => {
            onChange(name);
            setAdding(false);
          }}
        />
      )}
    </>
  );
}

function QuickAddAccount({
  panel,
  defaultType,
  onClose,
  onAdded,
}: {
  panel: HrPanel;
  defaultType: AccountType;
  onClose: () => void;
  onAdded: (name: string) => void;
}) {
  const qc = useQueryClient();
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>(defaultType);
  const [bankName, setBankName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [upiId, setUpiId] = useState('');
  const [error, setError] = useState('');

  const save = useMutation({
    mutationFn: () =>
      createAccount(panel, {
        name: name.trim(),
        type,
        bankName: bankName.trim() || null,
        accountNumber: accountNumber.trim() || null,
        upiId: upiId.trim() || null,
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({queryKey: ['money-accounts']});
      toast.success(res.message || 'Account added');
      onAdded(res.data.name);
    },
    onError: (e) => setError(getErrorMessage(e, 'Could not add the account')),
  });

  // Portal: this opens from inside other forms, and forms cannot nest
  return createPortal(
    <Overlay open onClose={onClose} label="Add account">
      <form
        className="w-full max-w-md border border-ivory-300 bg-white p-5"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setError('');
          if (name.trim().length < 2)
            return setError('Enter the account name.');
          save.mutate();
        }}
      >
        <h2 className="mb-3 font-serif text-headline-sm text-burgundy">
          Add account
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="qa-name">
              Account name *
            </label>
            <input
              id="qa-name"
              autoFocus
              className="field-input"
              maxLength={60}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. HDFC current"
            />
          </div>
          <div>
            <label className="field-label" htmlFor="qa-type">
              Type
            </label>
            <select
              id="qa-type"
              className="field-input"
              value={type}
              onChange={(e) => setType(e.target.value as AccountType)}
            >
              {ACCOUNT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {ACCOUNT_TYPE_LABEL[t]}
                </option>
              ))}
            </select>
          </div>
          {type === 'BANK' && (
            <>
              <div>
                <label className="field-label" htmlFor="qa-bank">
                  Bank
                </label>
                <input
                  id="qa-bank"
                  className="field-input"
                  maxLength={80}
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="qa-no">
                  Account number
                </label>
                <input
                  id="qa-no"
                  className="field-input"
                  maxLength={30}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                />
              </div>
            </>
          )}
          {(type === 'UPI' || type === 'WALLET') && (
            <div>
              <label className="field-label" htmlFor="qa-upi">
                UPI ID
              </label>
              <input
                id="qa-upi"
                className="field-input"
                maxLength={60}
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
              />
            </div>
          )}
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
            {save.isPending ? (
              <Loader2 size={14} className="animate-spin" />
            ) : (
              <Plus size={14} />
            )}{' '}
            Add account
          </button>
        </div>
      </form>
    </Overlay>,
    document.body,
  );
}
