import AccountSelect from '@/components/Accounts/AccountSelect';
import {ConfirmDialog} from '@/components/Forms';
import {EmployeeEditor} from '@/components/Org/Editors';
import {Overlay, PageHeader, StatusBadge} from '@/components/ui';
import type {Status} from '@/components/ui/StatusBadge';
import {
  addEmployeePayment,
  addOvertime,
  EmployeeProfile,
  getEmployeeProfile,
  HrPanel,
  PAY_MODES,
  PAYMENT_KIND_LABEL,
  PAYMENT_KINDS,
  PaymentKind,
  PayMode,
  removeEmployeePayment,
  removeOvertime,
  savePayTerms,
  setEmployeeExit,
} from '@/lib/api/hr';
import {Panel} from '@/types/org';
import {getErrorMessage} from '@/utils/axios';
import {inr} from '@/utils/money';
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {Link, useParams, useSearch} from '@tanstack/react-router';
import {
  Clock,
  IndianRupee,
  Loader2,
  LogOut,
  Pencil,
  Trash2,
  UserCheck,
} from 'lucide-react';
import {ReactNode, useEffect, useState} from 'react';
import toast from 'react-hot-toast';

export const PROFILE_TABS = [
  'overview',
  'sales',
  'incentive',
  'payroll',
  'overtime',
  'payments',
] as const;
export type ProfileTab = (typeof PROFILE_TABS)[number];
const TAB_LABEL: Record<ProfileTab, string> = {
  overview: 'Overview',
  sales: 'Sales',
  incentive: 'Incentive',
  payroll: 'Payroll',
  overtime: 'Overtime',
  payments: 'Payments',
};

const pad = (n: number) => String(n).padStart(2, '0');
const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};
const todayKey = () => new Date().toLocaleDateString('en-CA');
const monthLabel = (p: string) => {
  const [y, m] = p.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', {
    month: 'short',
    year: 'numeric',
  });
};
const dateOf = (s: string | null) =>
  s
    ? new Date(s).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';
const timeOf = (s: string | null) =>
  s
    ? new Date(s).toLocaleTimeString('en-IN', {
        hour: 'numeric',
        minute: '2-digit',
      })
    : '—';
const tenure = (m: number | null) =>
  m === null
    ? '—'
    : m < 12
      ? `${m} mo`
      : `${Math.floor(m / 12)} yr ${m % 12} mo`;

const th =
  'whitespace-nowrap px-3 py-2.5 text-label-caps uppercase text-outline';
const td = 'px-3 py-2.5';

function Card({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="flex items-center justify-between gap-2 border-b border-ivory-300 px-4 py-3">
        <h2 className="font-serif text-headline-sm text-burgundy">{title}</h2>
        {actions}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

function Kpi({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="panel p-4">
      <p className="text-label-caps uppercase text-outline">{label}</p>
      <p className="mt-1 font-serif text-headline-sm text-espresso">{value}</p>
      {note && <p className="text-[11px] text-outline">{note}</p>}
    </div>
  );
}

type PayDraft = {kind: PaymentKind; amount: number};

/** /…/employees/:employeeId — one employee: details, sales, incentive, payroll, OT and payments */
export default function EmployeeProfilePage({panel}: {panel: HrPanel & Panel}) {
  const {employeeId} = useParams({strict: false}) as {employeeId: string};
  const search = useSearch({strict: false}) as {tab?: string};
  const qc = useQueryClient();
  const [tab, setTab] = useState<ProfileTab>(
    PROFILE_TABS.includes(search.tab as ProfileTab)
      ? (search.tab as ProfileTab)
      : 'overview',
  );
  const [period, setPeriod] = useState(thisMonth());
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState<PayDraft | null>(null);
  const [exiting, setExiting] = useState(false);
  const [toRemove, setToRemove] = useState<{
    kind: 'payment' | 'overtime';
    id: string;
    label: string;
  } | null>(null);

  const key = ['employee-profile', panel, employeeId, period];
  const {data, isPending, isError, error, isFetching} = useQuery({
    queryKey: key,
    queryFn: () =>
      getEmployeeProfile(panel, employeeId, period).then((r) => r.data),
    placeholderData: keepPreviousData,
  });
  const refresh = () =>
    qc.invalidateQueries({queryKey: ['employee-profile', panel, employeeId]});

  const remove = useMutation({
    mutationFn: (r: {kind: 'payment' | 'overtime'; id: string}) =>
      r.kind === 'payment'
        ? removeEmployeePayment(panel, employeeId, r.id)
        : removeOvertime(panel, employeeId, r.id),
    onSuccess: (res) => {
      refresh();
      toast.success(res.message || 'Removed');
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not remove')),
  });
  const rejoin = useMutation({
    mutationFn: () => setEmployeeExit(panel, employeeId, {exitDate: null}),
    onSuccess: (res) => {
      refresh();
      qc.invalidateQueries({queryKey: ['employees']});
      toast.success(res.message);
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not update')),
  });

  const listTo =
    panel === 'company-admin'
      ? '/company-admin/employees'
      : '/shop-admin/employees';

  if (isPending) {
    return (
      <p className="flex items-center gap-2 py-16 text-on-surface-variant">
        <Loader2 size={16} className="animate-spin" /> Loading employee…
      </p>
    );
  }
  if (isError || !data) {
    return (
      <div className="panel px-6 py-12 text-center">
        <p className="font-serif text-headline-sm text-burgundy">
          Employee not available
        </p>
        <p className="mt-1 text-body-sm text-on-surface-variant">
          {getErrorMessage(error, 'Something went wrong.')}
        </p>
        <Link to={listTo} className="btn-ghost mt-4">
          Back to employees
        </Link>
      </div>
    );
  }

  const e = data.employee;
  const p = data.payroll;
  const left = !!e.exitDate;

  return (
    <>
      <PageHeader
        compact
        breadcrumbs={[
          {label: 'Employees', to: listTo},
          {label: e.employeeCode ?? e.fullname},
        ]}
        title={e.fullname}
        subtitle={[
          e.employeeCode,
          e.jobTitle ?? e.employeeRole,
          e.shop?.name,
          left ? `Left ${dateOf(e.exitDate)}` : null,
        ]
          .filter(Boolean)
          .join(' · ')}
        actions={
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setEditing((v) => !v)}
            >
              <Pencil size={14} /> {editing ? 'Close edit' : 'Edit details'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setTab('overtime')}
            >
              <Clock size={14} /> Add OT
            </button>
            {left ? (
              <button
                type="button"
                className="btn-ghost"
                disabled={rejoin.isPending}
                onClick={() => rejoin.mutate()}
              >
                <UserCheck size={14} /> Rejoined
              </button>
            ) : (
              <button
                type="button"
                className="btn-ghost"
                onClick={() => setExiting(true)}
              >
                <LogOut size={14} /> Mark as left
              </button>
            )}
            <button
              type="button"
              className="btn-primary"
              onClick={() =>
                setPaying({kind: 'SALARY', amount: Math.max(0, p.balance)})
              }
            >
              <IndianRupee size={14} /> Pay
            </button>
          </div>
        }
      />

      {editing && (
        <div className="mb-4">
          <EmployeeEditor
            panel={panel}
            id={employeeId}
            onDone={() => {
              setEditing(false);
              refresh();
            }}
          />
        </div>
      )}

      <div className="mb-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div
          className="flex gap-1 overflow-x-auto rounded border border-ivory-300 bg-white p-1"
          role="tablist"
        >
          {PROFILE_TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={tab === t}
              onClick={() => setTab(t)}
              className={`whitespace-nowrap rounded px-3 py-1.5 text-body-sm ${tab === t ? 'bg-burgundy text-white' : 'text-on-surface-variant hover:bg-ivory-50'}`}
            >
              {TAB_LABEL[t]}
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 text-body-sm">
          Month
          <input
            type="month"
            value={period}
            max={thisMonth()}
            onChange={(ev) => ev.target.value && setPeriod(ev.target.value)}
            className="field-input w-auto py-1.5"
          />
          {isFetching && (
            <Loader2 size={14} className="animate-spin text-outline" />
          )}
        </label>
      </div>

      {tab === 'overview' && (
        <Overview
          data={data}
          panel={panel}
          employeeId={employeeId}
          onSaved={refresh}
        />
      )}
      {tab === 'sales' && <SalesTab data={data} />}
      {tab === 'incentive' && (
        <IncentiveTab
          data={data}
          onPay={(amount, per) => {
            setPeriod(per);
            setPaying({kind: 'INCENTIVE', amount});
          }}
        />
      )}
      {tab === 'payroll' && (
        <PayrollTab
          data={data}
          onPay={(kind, amount) => setPaying({kind, amount})}
        />
      )}
      {tab === 'overtime' && (
        <OvertimeTab
          data={data}
          panel={panel}
          employeeId={employeeId}
          onSaved={refresh}
          onRemove={(id, label) => setToRemove({kind: 'overtime', id, label})}
        />
      )}
      {tab === 'payments' && (
        <PaymentsTab
          data={data}
          onNew={() =>
            setPaying({kind: 'SALARY', amount: Math.max(0, p.balance)})
          }
          onRemove={(id, label) => setToRemove({kind: 'payment', id, label})}
        />
      )}

      {paying && (
        <PaymentDialog
          panel={panel}
          employeeId={employeeId}
          name={e.fullname}
          period={period}
          draft={paying}
          onClose={() => setPaying(null)}
          onSaved={() => {
            setPaying(null);
            refresh();
          }}
        />
      )}
      {exiting && (
        <ExitDialog
          panel={panel}
          employeeId={employeeId}
          name={e.fullname}
          onClose={() => setExiting(false)}
          onSaved={() => {
            setExiting(false);
            refresh();
            qc.invalidateQueries({queryKey: ['employees']});
          }}
        />
      )}
      <ConfirmDialog
        open={!!toRemove}
        title={
          toRemove?.kind === 'payment'
            ? 'Delete this payment?'
            : 'Remove this overtime entry?'
        }
        message={toRemove?.label ?? ''}
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => {
          if (toRemove) remove.mutate(toRemove);
          setToRemove(null);
        }}
        onCancel={() => setToRemove(null)}
      />
    </>
  );
}

// ---------------------------------------------------------------- overview

function Overview({
  data,
  panel,
  employeeId,
  onSaved,
}: {
  data: EmployeeProfile;
  panel: HrPanel;
  employeeId: string;
  onSaved: () => void;
}) {
  const e = data.employee;
  const a = data.attendance;
  const [salary, setSalary] = useState(String(e.monthlySalary ?? ''));
  const [pct, setPct] = useState(String(e.incentivePercent ?? ''));
  const [ot, setOt] = useState(String(e.otRatePerHour ?? ''));
  useEffect(() => {
    setSalary(String(e.monthlySalary ?? ''));
    setPct(String(e.incentivePercent ?? ''));
    setOt(String(e.otRatePerHour ?? ''));
  }, [e.monthlySalary, e.incentivePercent, e.otRatePerHour]);

  const save = useMutation({
    mutationFn: () =>
      savePayTerms(panel, employeeId, {
        monthlySalary: salary === '' ? null : Number(salary),
        incentivePercent: pct === '' ? null : Number(pct),
        otRatePerHour: ot === '' ? null : Number(ot),
      }),
    onSuccess: (r) => {
      onSaved();
      toast.success(r.message || 'Saved');
    },
    onError: (err) =>
      toast.error(getErrorMessage(err, 'Could not save pay terms')),
  });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          label="With you"
          value={tenure(e.tenureMonths)}
          note={`Joined ${dateOf(e.joiningDate)}`}
        />
        <Kpi
          label={`Attendance · ${monthLabel(data.period)}`}
          value={`${a.present} days`}
          note={`${a.leave} leave · ${a.absent} absent · ${a.hours} h`}
        />
        <Kpi
          label="Sales, 12 months"
          value={inr(data.sales.total12)}
          note={`${data.sales.bills12} bills as salesman`}
        />
        <Kpi
          label={`To pay · ${monthLabel(data.period)}`}
          value={inr(data.payroll.balance)}
          note={`Earned ${inr(data.payroll.earned)} · paid ${inr(data.payroll.paid)}`}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Pay terms">
          <form
            className="grid gap-3 sm:grid-cols-3"
            onSubmit={(ev) => {
              ev.preventDefault();
              save.mutate();
            }}
          >
            <div>
              <label className="field-label" htmlFor="pt-salary">
                Monthly salary (₹)
              </label>
              <input
                id="pt-salary"
                type="number"
                min={0}
                className="field-input"
                value={salary}
                onChange={(ev) => setSalary(ev.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="pt-pct">
                Incentive (% of sales)
              </label>
              <input
                id="pt-pct"
                type="number"
                min={0}
                max={100}
                step="0.1"
                className="field-input"
                value={pct}
                onChange={(ev) => setPct(ev.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="pt-ot">
                OT rate (₹ / hour)
              </label>
              <input
                id="pt-ot"
                type="number"
                min={0}
                className="field-input"
                value={ot}
                onChange={(ev) => setOt(ev.target.value)}
              />
            </div>
            <div className="flex items-center justify-between gap-2 sm:col-span-3">
              <p className="text-[11px] text-outline">
                Incentive is worked out on sales without GST made with this
                employee as salesman.
              </p>
              <button
                type="submit"
                className="btn-primary"
                disabled={save.isPending}
              >
                {save.isPending ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        </Card>

        <Card title="Details">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-body-sm">
            {[
              ['Status', <StatusBadge key="s" status={e.status as Status} />],
              ['Phone', `+91 ${e.phoneNumber}`],
              ['Email', e.email || '—'],
              ['Branch', e.shop?.name ?? e.branch?.name ?? '—'],
              [
                'Role',
                [e.employeeRole, e.jobTitle, e.department]
                  .filter(Boolean)
                  .join(' · ') || '—',
              ],
              ['Shift', e.shift ?? '—'],
              ['Joined', dateOf(e.joiningDate)],
              [
                'Last login',
                e.lastLoginAt
                  ? `${dateOf(e.lastLoginAt)} ${timeOf(e.lastLoginAt)}`
                  : 'Never',
              ],
              ...(e.exitDate
                ? [
                    [
                      'Left',
                      `${dateOf(e.exitDate)}${e.exitReason ? ` · ${e.exitReason}` : ''}`,
                    ],
                  ]
                : []),
            ].map(([k, v]) => (
              <div key={String(k)} className="contents">
                <dt className="text-outline">{k}</dt>
                <dd className="text-espresso">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <Card title={`Attendance · ${monthLabel(data.period)}`}>
        {!a.rows.length ? (
          <p className="text-body-sm text-outline">
            No attendance marked this month.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-body-sm">
              <thead className="bg-ivory-100">
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Status</th>
                  <th className={th}>In</th>
                  <th className={th}>Out</th>
                  <th className={th}>Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200">
                {a.rows.map((r) => (
                  <tr key={r.date}>
                    <td className={td}>{dateOf(r.date)}</td>
                    <td
                      className={`${td} ${r.status === 'ABSENT' ? 'text-error' : ''}`}
                    >
                      {r.status}
                    </td>
                    <td className={td}>{timeOf(r.inAt)}</td>
                    <td className={td}>{timeOf(r.outAt)}</td>
                    <td className={`${td} text-outline`}>{r.note ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- sales & incentive

function SalesTab({data}: {data: EmployeeProfile}) {
  const s = data.sales;
  return (
    <div className="space-y-4">
      <Card title="Sales by month (without GST)">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[28rem] text-left text-body-sm">
            <thead className="bg-ivory-100">
              <tr>
                <th className={th}>Month</th>
                <th className={`${th} text-right`}>Bills</th>
                <th className={`${th} text-right`}>Sales</th>
                <th className={`${th} text-right`}>Avg bill</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-200">
              {[...s.byMonth].reverse().map((m) => (
                <tr key={m.period}>
                  <td className={td}>{monthLabel(m.period)}</td>
                  <td className={`${td} text-right`}>{m.bills || '—'}</td>
                  <td className={`${td} text-right`}>
                    {m.sales ? inr(m.sales) : '—'}
                  </td>
                  <td className={`${td} text-right`}>
                    {m.bills ? inr(Math.round(m.sales / m.bills)) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Recent bills">
        {!s.recent.length ? (
          <p className="text-body-sm text-outline">
            No bills with this employee as salesman in the last 12 months.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[36rem] text-left text-body-sm">
              <thead className="bg-ivory-100">
                <tr>
                  <th className={th}>Date</th>
                  <th className={th}>Bill</th>
                  <th className={th}>Customer</th>
                  <th className={th}>Branch</th>
                  <th className={`${th} text-right`}>Without GST</th>
                  <th className={`${th} text-right`}>Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200">
                {s.recent.map((b) => (
                  <tr key={b.id}>
                    <td className={td}>{dateOf(b.billDate)}</td>
                    <td className={`${td} font-mono`}>{b.billNumber}</td>
                    <td className={td}>{b.customerName || 'Walk-in'}</td>
                    <td className={td}>{b.shop}</td>
                    <td className={`${td} text-right`}>{inr(b.net)}</td>
                    <td className={`${td} text-right`}>{inr(b.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

function IncentiveTab({
  data,
  onPay,
}: {
  data: EmployeeProfile;
  onPay: (amount: number, period: string) => void;
}) {
  const pct = data.employee.incentivePercent ?? 0;
  return (
    <Card title={`Incentive · ${pct}% of sales`}>
      {!pct && (
        <p className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-body-sm text-amber-900">
          Set the incentive % under Overview → Pay terms.
        </p>
      )}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[36rem] text-left text-body-sm">
          <thead className="bg-ivory-100">
            <tr>
              <th className={th}>Month</th>
              <th className={`${th} text-right`}>Sales</th>
              <th className={`${th} text-right`}>Incentive</th>
              <th className={`${th} text-right`}>Paid</th>
              <th className={`${th} text-right`}>Due</th>
              <th className={th} />
            </tr>
          </thead>
          <tbody className="divide-y divide-ivory-200">
            {[...data.sales.byMonth].reverse().map((m) => {
              const due =
                Math.round((m.incentive - m.incentivePaid) * 100) / 100;
              return (
                <tr key={m.period}>
                  <td className={td}>{monthLabel(m.period)}</td>
                  <td className={`${td} text-right`}>
                    {m.sales ? inr(m.sales) : '—'}
                  </td>
                  <td className={`${td} text-right`}>
                    {m.incentive ? inr(m.incentive) : '—'}
                  </td>
                  <td className={`${td} text-right`}>
                    {m.incentivePaid ? inr(m.incentivePaid) : '—'}
                  </td>
                  <td
                    className={`${td} text-right font-semibold ${due > 0 ? 'text-[#B4532A]' : ''}`}
                  >
                    {due ? inr(due) : '—'}
                  </td>
                  <td className={`${td} text-right`}>
                    {due > 0 && (
                      <button
                        type="button"
                        className="btn-text"
                        onClick={() => onPay(due, m.period)}
                      >
                        Pay
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- payroll

function PayrollTab({
  data,
  onPay,
}: {
  data: EmployeeProfile;
  onPay: (kind: PaymentKind, amount: number) => void;
}) {
  const p = data.payroll;
  const a = data.attendance;
  const lines: [string, string, number, PaymentKind | null][] = [
    ['Monthly salary', `${a.days} days`, p.monthlySalary, null],
    ['Less absent days', `${a.absent} absent`, -p.absentDeduction, null],
    ['Salary earned', '', p.salaryEarned, 'SALARY'],
    ['Overtime', `${p.overtimeHours} h`, p.otEarned, 'OVERTIME'],
    [
      'Incentive',
      `${p.incentivePercent}% of ${inr(p.monthSales)}`,
      p.incentiveEarned,
      'INCENTIVE',
    ],
  ];
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
      <Card title={`Payroll · ${monthLabel(data.period)}`}>
        {!p.monthlySalary && (
          <p className="mb-3 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-body-sm text-amber-900">
            Set the monthly salary under Overview → Pay terms.
          </p>
        )}
        <table className="w-full text-left text-body-sm">
          <tbody className="divide-y divide-ivory-200">
            {lines.map(([label, sub, amount, kind]) => (
              <tr
                key={label}
                className={label === 'Salary earned' ? 'font-semibold' : ''}
              >
                <td className={td}>
                  {label}
                  {sub && (
                    <span className="block text-[11px] font-normal text-outline">
                      {sub}
                    </span>
                  )}
                </td>
                <td
                  className={`${td} text-right ${amount < 0 ? 'text-error' : ''}`}
                >
                  {inr(amount)}
                </td>
                <td className={`${td} w-16 text-right`}>
                  {kind && amount > 0 && p.paidByKind[kind] < amount && (
                    <button
                      type="button"
                      className="btn-text"
                      onClick={() =>
                        onPay(
                          kind,
                          Math.round((amount - p.paidByKind[kind]) * 100) / 100,
                        )
                      }
                    >
                      Pay
                    </button>
                  )}
                </td>
              </tr>
            ))}
            <tr className="border-t-2 border-ivory-300 font-semibold">
              <td className={td}>Total earned</td>
              <td className={`${td} text-right`}>{inr(p.earned)}</td>
              <td />
            </tr>
          </tbody>
        </table>
      </Card>
      <Card title="Paid for this month">
        <dl className="space-y-1.5 text-body-sm">
          {PAYMENT_KINDS.map((k) => (
            <div key={k} className="flex justify-between">
              <dt className="text-on-surface-variant">
                {PAYMENT_KIND_LABEL[k]}
              </dt>
              <dd>{p.paidByKind[k] ? inr(p.paidByKind[k]) : '—'}</dd>
            </div>
          ))}
          <div className="flex justify-between border-t border-ivory-300 pt-2 font-semibold">
            <dt>Total paid</dt>
            <dd>{inr(p.paid)}</dd>
          </div>
          <div
            className={`flex justify-between font-serif text-headline-sm ${p.balance > 0 ? 'text-[#B4532A]' : 'text-green-700'}`}
          >
            <dt>{p.balance >= 0 ? 'Balance to pay' : 'Paid extra'}</dt>
            <dd>{inr(Math.abs(p.balance))}</dd>
          </div>
        </dl>
        {p.balance > 0 && (
          <button
            type="button"
            className="btn-primary mt-4 w-full"
            onClick={() => onPay('SALARY', p.balance)}
          >
            Pay balance
          </button>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- overtime

function OvertimeTab({
  data,
  panel,
  employeeId,
  onSaved,
  onRemove,
}: {
  data: EmployeeProfile;
  panel: HrPanel;
  employeeId: string;
  onSaved: () => void;
  onRemove: (id: string, label: string) => void;
}) {
  const [date, setDate] = useState(todayKey());
  const [hours, setHours] = useState('');
  const [rate, setRate] = useState(String(data.employee.otRatePerHour ?? ''));
  const [note, setNote] = useState('');
  const add = useMutation({
    mutationFn: () =>
      addOvertime(panel, employeeId, {
        date,
        hours: Number(hours),
        rate: rate ? Number(rate) : undefined,
        note: note.trim() || undefined,
      }),
    onSuccess: (r) => {
      setHours('');
      setNote('');
      onSaved();
      toast.success(r.message || 'Overtime added');
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not add overtime')),
  });

  return (
    <div className="space-y-4">
      <Card title="Add overtime">
        <form
          className="grid gap-3 sm:grid-cols-[10rem_7rem_8rem_1fr_auto] sm:items-end"
          onSubmit={(ev) => {
            ev.preventDefault();
            if (!(Number(hours) > 0)) return toast.error('Enter the hours');
            add.mutate();
          }}
        >
          <div>
            <label className="field-label" htmlFor="ot-date">
              Date
            </label>
            <input
              id="ot-date"
              type="date"
              max={todayKey()}
              className="field-input"
              value={date}
              onChange={(ev) => setDate(ev.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="ot-hours">
              Hours
            </label>
            <input
              id="ot-hours"
              type="number"
              min={0.25}
              max={24}
              step="0.25"
              className="field-input"
              value={hours}
              onChange={(ev) => setHours(ev.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="ot-rate">
              ₹ / hour
            </label>
            <input
              id="ot-rate"
              type="number"
              min={0}
              className="field-input"
              value={rate}
              onChange={(ev) => setRate(ev.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="ot-note">
              Note
            </label>
            <input
              id="ot-note"
              className="field-input"
              maxLength={200}
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
              placeholder="e.g. Sale day, stock count"
            />
          </div>
          <button
            type="submit"
            className="btn-primary"
            disabled={add.isPending}
          >
            {add.isPending
              ? 'Adding…'
              : `Add${hours && rate ? ` ${inr(Number(hours) * Number(rate))}` : ''}`}
          </button>
        </form>
      </Card>
      <Card title="Overtime entries">
        {!data.overtime.length ? (
          <p className="text-body-sm text-outline">No overtime recorded.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[32rem] text-left text-body-sm">
              <thead className="bg-ivory-100">
                <tr>
                  <th className={th}>Date</th>
                  <th className={`${th} text-right`}>Hours</th>
                  <th className={`${th} text-right`}>Rate</th>
                  <th className={`${th} text-right`}>Amount</th>
                  <th className={th}>Note</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody className="divide-y divide-ivory-200">
                {data.overtime.map((o) => (
                  <tr key={o.id}>
                    <td className={td}>{dateOf(o.date)}</td>
                    <td className={`${td} text-right`}>{o.hours}</td>
                    <td className={`${td} text-right`}>{inr(o.rate)}</td>
                    <td className={`${td} text-right font-semibold`}>
                      {inr(o.amount)}
                    </td>
                    <td className={`${td} text-outline`}>{o.note ?? ''}</td>
                    <td className={`${td} text-right`}>
                      <button
                        type="button"
                        className="btn-icon hover:text-error"
                        aria-label="Remove"
                        onClick={() =>
                          onRemove(
                            o.id,
                            `${o.hours} h on ${dateOf(o.date)} (${inr(o.amount)})`,
                          )
                        }
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// ---------------------------------------------------------------- payments

function PaymentsTab({
  data,
  onNew,
  onRemove,
}: {
  data: EmployeeProfile;
  onNew: () => void;
  onRemove: (id: string, label: string) => void;
}) {
  return (
    <Card
      title="Payments"
      actions={
        <button type="button" className="btn-primary" onClick={onNew}>
          <IndianRupee size={14} /> Record payment
        </button>
      }
    >
      {!data.payments.length ? (
        <p className="text-body-sm text-outline">No payments recorded yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[44rem] text-left text-body-sm">
            <thead className="bg-ivory-100">
              <tr>
                <th className={th}>Paid on</th>
                <th className={th}>For</th>
                <th className={th}>Type</th>
                <th className={th}>Mode / account</th>
                <th className={th}>Reference</th>
                <th className={`${th} text-right`}>Amount</th>
                <th className={th} />
              </tr>
            </thead>
            <tbody className="divide-y divide-ivory-200">
              {data.payments.map((x) => (
                <tr key={x.id}>
                  <td className={td}>{dateOf(x.paidAt)}</td>
                  <td className={td}>{monthLabel(x.period)}</td>
                  <td className={td}>{PAYMENT_KIND_LABEL[x.kind] ?? x.kind}</td>
                  <td className={td}>
                    {x.mode}
                    {x.accountName && (
                      <span className="block text-[11px] text-outline">
                        {x.accountName}
                      </span>
                    )}
                  </td>
                  <td className={`${td} text-outline`}>
                    {x.reference ?? ''}
                    {x.note && (
                      <span className="block text-[11px]">{x.note}</span>
                    )}
                  </td>
                  <td className={`${td} text-right font-semibold`}>
                    {inr(x.amount)}
                  </td>
                  <td className={`${td} text-right`}>
                    <button
                      type="button"
                      className="btn-icon hover:text-error"
                      aria-label="Delete payment"
                      onClick={() =>
                        onRemove(
                          x.id,
                          `${PAYMENT_KIND_LABEL[x.kind] ?? x.kind} of ${inr(x.amount)} for ${monthLabel(x.period)}`,
                        )
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function PaymentDialog({
  panel,
  employeeId,
  name,
  period,
  draft,
  onClose,
  onSaved,
}: {
  panel: HrPanel;
  employeeId: string;
  name: string;
  period: string;
  draft: PayDraft;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [kind, setKind] = useState<PaymentKind>(draft.kind);
  const [per, setPer] = useState(period);
  const [amount, setAmount] = useState(
    draft.amount ? String(draft.amount) : '',
  );
  const [mode, setMode] = useState<PayMode>('CASH');
  const [account, setAccount] = useState('');
  const [reference, setReference] = useState('');
  const [paidAt, setPaidAt] = useState(todayKey());
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  const save = useMutation({
    mutationFn: () =>
      addEmployeePayment(panel, employeeId, {
        kind,
        period: per,
        amount: Number(amount),
        mode,
        accountName: account || undefined,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
        paidAt,
      }),
    onSuccess: (r) => {
      toast.success(r.message || 'Payment recorded');
      onSaved();
    },
    onError: (e) =>
      setError(getErrorMessage(e, 'Could not record the payment')),
  });

  return (
    <Overlay open onClose={onClose} label="Record payment">
      <form
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto border border-ivory-300 bg-white p-5"
        onSubmit={(ev) => {
          ev.preventDefault();
          setError('');
          if (!(Number(amount) > 0)) return setError('Enter the amount.');
          save.mutate();
        }}
      >
        <h2 className="mb-4 font-serif text-headline-sm text-burgundy">
          Pay {name}
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="field-label" htmlFor="pay-kind">
              Type
            </label>
            <select
              id="pay-kind"
              className="field-input"
              value={kind}
              onChange={(ev) => setKind(ev.target.value as PaymentKind)}
            >
              {PAYMENT_KINDS.map((k) => (
                <option key={k} value={k}>
                  {PAYMENT_KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="pay-period">
              For month
            </label>
            <input
              id="pay-period"
              type="month"
              className="field-input"
              value={per}
              onChange={(ev) => ev.target.value && setPer(ev.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="pay-amount">
              Amount (₹) *
            </label>
            <input
              id="pay-amount"
              type="number"
              min={0}
              step="0.01"
              autoFocus
              className="field-input"
              value={amount}
              onChange={(ev) => setAmount(ev.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="pay-date">
              Paid on
            </label>
            <input
              id="pay-date"
              type="date"
              max={todayKey()}
              className="field-input"
              value={paidAt}
              onChange={(ev) => setPaidAt(ev.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="pay-mode">
              Mode
            </label>
            <select
              id="pay-mode"
              className="field-input"
              value={mode}
              onChange={(ev) => setMode(ev.target.value as PayMode)}
            >
              {PAY_MODES.map((m) => (
                <option key={m} value={m}>
                  {m === 'BANK'
                    ? 'Bank transfer'
                    : m.charAt(0) + m.slice(1).toLowerCase()}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="pay-account">
              Paid from
            </label>
            <AccountSelect
              id="pay-account"
              panel={panel}
              value={account}
              onChange={setAccount}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="pay-ref">
              Reference / UTR
            </label>
            <input
              id="pay-ref"
              className="field-input"
              maxLength={60}
              value={reference}
              onChange={(ev) => setReference(ev.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="pay-note">
              Note
            </label>
            <input
              id="pay-note"
              className="field-input"
              maxLength={200}
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
            />
          </div>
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
              : `Record ${amount ? inr(Number(amount)) : 'payment'}`}
          </button>
        </div>
      </form>
    </Overlay>
  );
}

function ExitDialog({
  panel,
  employeeId,
  name,
  onClose,
  onSaved,
}: {
  panel: HrPanel;
  employeeId: string;
  name: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [date, setDate] = useState(todayKey());
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () =>
      setEmployeeExit(panel, employeeId, {
        exitDate: date,
        reason: reason.trim() || undefined,
      }),
    onSuccess: (r) => {
      toast.success(r.message);
      onSaved();
    },
    onError: (e) => toast.error(getErrorMessage(e, 'Could not update')),
  });
  return (
    <Overlay open onClose={onClose} label="Mark as left">
      <form
        className="w-full max-w-md border border-ivory-300 bg-white p-5"
        onSubmit={(ev) => {
          ev.preventDefault();
          save.mutate();
        }}
      >
        <h2 className="mb-1 font-serif text-headline-sm text-burgundy">
          {name} has left?
        </h2>
        <p className="mb-4 text-body-sm text-on-surface-variant">
          Their login is closed. Their sales, attendance and payments stay on
          record and count in retention.
        </p>
        <div className="grid gap-3">
          <div>
            <label className="field-label" htmlFor="exit-date">
              Last working day
            </label>
            <input
              id="exit-date"
              type="date"
              max={todayKey()}
              className="field-input"
              value={date}
              onChange={(ev) => setDate(ev.target.value)}
            />
          </div>
          <div>
            <label className="field-label" htmlFor="exit-reason">
              Reason
            </label>
            <input
              id="exit-reason"
              className="field-input"
              maxLength={200}
              list="exit-reasons"
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
              placeholder="e.g. Better salary elsewhere"
            />
            <datalist id="exit-reasons">
              <option value="Better salary elsewhere" />
              <option value="Moved / relocated" />
              <option value="Personal reasons" />
              <option value="Studies" />
              <option value="Let go: performance" />
              <option value="Let go: conduct" />
            </datalist>
          </div>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            className="btn-primary"
            disabled={save.isPending}
          >
            {save.isPending ? 'Saving…' : 'Mark as left'}
          </button>
        </div>
      </form>
    </Overlay>
  );
}
