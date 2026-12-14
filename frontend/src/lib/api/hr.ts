import {ApiResponse} from '@/types';
import {api} from '@/utils/axios';

type Res<T> = Promise<ApiResponse<T>>;
export type HrPanel = 'shop-admin' | 'branch-admin' | 'company-admin';

// ---------------------------------------------------------------- accounts

export const ACCOUNT_TYPES = [
  'CASH',
  'BANK',
  'UPI',
  'WALLET',
  'OTHER',
] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  CASH: 'Cash',
  BANK: 'Bank',
  UPI: 'UPI',
  WALLET: 'Wallet',
  OTHER: 'Other',
};

export type AccountOption = {
  id: string;
  name: string;
  type: AccountType;
  bankName: string | null;
  accountNumber: string | null;
  upiId: string | null;
};

export type MoneyAccount = AccountOption & {
  ifsc: string | null;
  openingBalance: number;
  notes: string | null;
  isActive: boolean;
  createdAt: string;
  moneyIn: number;
  moneyOut: number;
  entries: number;
  balance: number;
};

export type AccountInput = {
  name: string;
  type: AccountType;
  bankName?: string | null;
  accountNumber?: string | null;
  ifsc?: string | null;
  upiId?: string | null;
  openingBalance?: number;
  notes?: string | null;
  isActive?: boolean;
};

const accountsBase = (panel: HrPanel) =>
  `/${panel === 'company-admin' ? 'shop-admin' : panel}/money-accounts`;

export const getAccountOptions = (panel: HrPanel) =>
  api.get(`${accountsBase(panel)}/options`) as unknown as Res<AccountOption[]>;
export const getAccounts = (panel: HrPanel) =>
  api.get(accountsBase(panel)) as unknown as Res<{
    items: MoneyAccount[];
    summary: {accounts: number; cash: number; bank: number};
  }>;
export const createAccount = (panel: HrPanel, body: AccountInput) =>
  api.post(accountsBase(panel), body) as unknown as Res<MoneyAccount>;
export const updateAccount = (
  panel: HrPanel,
  id: string,
  body: Partial<AccountInput>,
) =>
  api.patch(
    `${accountsBase(panel)}/${id}`,
    body,
  ) as unknown as Res<MoneyAccount>;
export const deleteAccount = (panel: HrPanel, id: string) =>
  api.delete(`${accountsBase(panel)}/${id}`) as unknown as Res<{id: string}>;

// ---------------------------------------------------------------- employee HR

export const PAYMENT_KINDS = [
  'SALARY',
  'INCENTIVE',
  'OVERTIME',
  'ADVANCE',
  'BONUS',
] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];
export const PAYMENT_KIND_LABEL: Record<PaymentKind, string> = {
  SALARY: 'Salary',
  INCENTIVE: 'Incentive',
  OVERTIME: 'Overtime',
  ADVANCE: 'Advance',
  BONUS: 'Bonus',
};
export const PAY_MODES = ['CASH', 'BANK', 'UPI', 'CHEQUE'] as const;
export type PayMode = (typeof PAY_MODES)[number];

export type EmployeePayment = {
  id: string;
  kind: PaymentKind;
  period: string;
  amount: number;
  mode: PayMode;
  accountName: string | null;
  reference: string | null;
  note: string | null;
  paidAt: string;
};

export type OvertimeEntry = {
  id: string;
  date: string;
  hours: number;
  rate: number;
  amount: number;
  note: string | null;
};

export type EmployeeProfile = {
  employee: {
    id: string;
    fullname: string;
    phoneNumber: string;
    email: string | null;
    status: string;
    employeeCode: string | null;
    employeeRole: string | null;
    jobTitle: string | null;
    department: string | null;
    joiningDate: string | null;
    shift: string | null;
    monthlySalary: number | null;
    incentivePercent: number | null;
    otRatePerHour: number | null;
    exitDate: string | null;
    exitReason: string | null;
    lastLoginAt: string | null;
    tenureMonths: number | null;
    branch: {id: string; name: string} | null;
    shop: {id: string; name: string} | null;
  };
  period: string;
  attendance: {
    days: number;
    present: number;
    leave: number;
    absent: number;
    unmarked: number;
    hours: number;
    rows: Array<{
      date: string;
      status: string;
      inAt: string | null;
      outAt: string | null;
      note: string | null;
    }>;
  };
  payroll: {
    monthlySalary: number;
    salaryEarned: number;
    absentDeduction: number;
    overtimeHours: number;
    otEarned: number;
    monthSales: number;
    incentivePercent: number;
    incentiveEarned: number;
    earned: number;
    paidByKind: Record<PaymentKind, number>;
    paid: number;
    balance: number;
  };
  sales: {
    byMonth: Array<{
      period: string;
      bills: number;
      sales: number;
      incentive: number;
      incentivePaid: number;
    }>;
    total12: number;
    bills12: number;
    recent: Array<{
      id: string;
      billNumber: string;
      billDate: string;
      customerName: string | null;
      shop: string;
      net: number;
      total: number;
    }>;
  };
  overtime: OvertimeEntry[];
  payments: EmployeePayment[];
};

export type Retention = {
  active: number;
  joined12: number;
  left12: number;
  retentionRate: number | null;
  avgTenureMonths: number | null;
  exitReasons: Array<{reason: string; count: number}>;
};

const emp = (panel: HrPanel, id = '') =>
  `/${panel}/employees${id ? `/${id}` : ''}`;

export const getRetention = (panel: HrPanel) =>
  api.get(`${emp(panel)}/retention`) as unknown as Res<Retention>;
export const getEmployeeProfile = (
  panel: HrPanel,
  id: string,
  period: string,
) =>
  api.get(`${emp(panel, id)}/profile`, {
    params: {period},
  }) as unknown as Res<EmployeeProfile>;
export const savePayTerms = (
  panel: HrPanel,
  id: string,
  body: {
    monthlySalary: number | null;
    incentivePercent: number | null;
    otRatePerHour: number | null;
  },
) => api.patch(`${emp(panel, id)}/pay-terms`, body) as unknown as Res<unknown>;
export const addOvertime = (
  panel: HrPanel,
  id: string,
  body: {date: string; hours: number; rate?: number; note?: string},
) =>
  api.post(`${emp(panel, id)}/overtime`, body) as unknown as Res<OvertimeEntry>;
export const removeOvertime = (panel: HrPanel, id: string, entryId: string) =>
  api.delete(
    `${emp(panel, id)}/overtime/${entryId}`,
  ) as unknown as Res<unknown>;
export const addEmployeePayment = (
  panel: HrPanel,
  id: string,
  body: {
    kind: PaymentKind;
    period: string;
    amount: number;
    mode: PayMode;
    accountName?: string;
    reference?: string;
    note?: string;
    paidAt?: string;
  },
) =>
  api.post(
    `${emp(panel, id)}/payments`,
    body,
  ) as unknown as Res<EmployeePayment>;
export const removeEmployeePayment = (
  panel: HrPanel,
  id: string,
  entryId: string,
) =>
  api.delete(
    `${emp(panel, id)}/payments/${entryId}`,
  ) as unknown as Res<unknown>;
export const setEmployeeExit = (
  panel: HrPanel,
  id: string,
  body: {exitDate: string | null; reason?: string},
) => api.post(`${emp(panel, id)}/exit`, body) as unknown as Res<unknown>;

// ---------------------------------------------------------------- category figures

export type CategoryStat = {
  id: string;
  products: number;
  stockQty: number;
  stockValue: number;
  avgAgeDays: number | null;
  avgPurchase: number | null;
  avgSale: number | null;
  soldQty: number;
  sales: number;
  cost: number;
  profit: number;
  margin: number | null;
};

export const getCategoryStats = (
  by: 'categories' | 'subcategories',
  range: {from: string; to: string},
) =>
  api.get(`/shop-admin/${by}/stats`, {params: range}) as unknown as Res<{
    range: {from: string; to: string};
    items: CategoryStat[];
  }>;
