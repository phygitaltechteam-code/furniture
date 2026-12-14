import {formatDate} from '@/components/Company';
import {Column, GenericTable} from '@/components/Forms';
import {EmployeeEditor} from '@/components/Org/Editors';
import ListToolbar, {FilterSelect} from '@/components/Org/ListToolbar';
import useAccountActions from '@/components/Org/useAccountActions';
import {PageHeader, StatusBadge} from '@/components/ui';
import useInlineEditor from '@/hooks/useInlineEditor';
import useListState from '@/hooks/useListState';
import {
  useBranchOptions,
  useEmployees,
  useShopOptions,
} from '@/lib/react-query/queriesAndMutations/org';
import {Account, Panel} from '@/types/org';
import {getErrorMessage} from '@/utils/axios';
import {SHOP_MODULES, levelOf} from '@/lib/shopModules';
import {getRetention, HrPanel} from '@/lib/api/hr';
import {useQuery} from '@tanstack/react-query';
import {useNavigate, useSearch} from '@tanstack/react-router';
import {Contact, IndianRupee, Pencil, Plus, Users, Wallet} from 'lucide-react';
import {useEffect} from 'react';

const STATUS_TABS = [
  {label: 'All', value: undefined},
  {label: 'Active', value: 'ACTIVE'},
  {label: 'Inactive', value: 'INACTIVE'},
  {label: 'Blocked', value: 'BLOCKED'},
];

/**
 * Employees master on one page: the add / edit form (with password) opens
 * above the list. Shop login: own shop. Branch admin: own branch. Company
 * admin: the whole company.
 */
const EmployeeList = ({panel}: {panel: Panel}) => {
  const companyWide = panel === 'company-admin';
  const ownShop = panel === 'shop-admin';
  const editor = useInlineEditor();
  // Opened from a shop's "Employees" action: start filtered to that shop
  const {shopId} = useSearch({strict: false}) as {shopId?: string};
  const list = useListState({shopId});
  const {data, isPending, isError, error, refetch, isFetching} = useEmployees(
    panel,
    list.params,
  );
  const branches = useBranchOptions(companyWide);
  const shops = useShopOptions(
    panel,
    companyWide ? list.filters.branchId : undefined,
    !ownShop,
  );
  const account = useAccountActions(panel);

  const openEdit = (e: Account) => editor.openEdit(e.id);
  const navigate = useNavigate();
  // Profile (sales, incentive, payroll, OT, payments) for the shop and head office panels
  const hasProfile = panel === 'shop-admin' || panel === 'company-admin';
  const openProfile = (e: Account, tab?: string) =>
    navigate({to: `/${panel}/employees/${e.id}` as never, search: (tab ? {tab} : {}) as never});
  const retention = useQuery({
    queryKey: ['employees', panel, 'retention'],
    queryFn: () => getRetention(panel as HrPanel).then((r) => r.data),
    enabled: hasProfile,
  });
  const tenureOf = (e: Account) => {
    if (!e.joiningDate) return null;
    const from = new Date(e.joiningDate);
    const to = e.exitDate ? new Date(e.exitDate) : new Date();
    const m = Math.max(0, (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth());
    return m < 12 ? `${m} mo` : `${Math.floor(m / 12)} yr ${m % 12} mo`;
  };

  const columns: Column<Account>[] = [
    {
      header: 'Employee',
      key: 'fullname',
      sortable: true,
      render: (e) => (
        <>
          <p className="text-body-md font-medium text-espresso">{e.fullname}</p>
          {hasProfile ? (
            <button
              type="button"
              onClick={(ev) => {
                ev.stopPropagation();
                openProfile(e);
              }}
              className="text-technical-data uppercase text-burgundy underline-offset-2 hover:underline"
              title="Open profile"
            >
              {e.employeeCode ?? 'Profile'}
            </button>
          ) : (
            <p className="text-technical-data uppercase text-outline">{e.employeeCode}</p>
          )}
        </>
      ),
    },
    {
      header: 'Contact',
      render: (e) => (
        <>
          <p className="truncate text-espresso">{e.email}</p>
          <p className="text-technical-data text-outline">
            +91 {e.phoneNumber}
          </p>
        </>
      ),
    },
    ...(companyWide
      ? [
          {
            header: 'Branch',
            hideBelow: 'lg',
            render: (e: Account) => e.branch?.name ?? '–',
          } as Column<Account>,
        ]
      : []),
    ...(ownShop
      ? []
      : [
          {
            header: 'Branch',
            hideBelow: 'lg',
            render: (e: Account) =>
              e.shop ? (
                e.shop.name
              ) : (
                <span className="text-outline">Not assigned</span>
              ),
          } as Column<Account>,
        ]),
    {header: 'Job Title', key: 'jobTitle', hideBelow: 'xl'},
    {
      header: 'Tenure',
      key: 'joiningDate',
      sortable: true,
      render: (e) => (
        <span className="whitespace-nowrap">
          {tenureOf(e) ?? '–'}
          {e.exitDate && <span className="block text-[11px] text-error">Left</span>}
        </span>
      ),
    },
    {
      header: 'Access',
      hideBelow: 'md',
      render: (e) => {
        const given = SHOP_MODULES.map((m) => ({m, level: levelOf(e.permissions, m.key)})).filter(
          (x) => x.level !== 'none',
        );
        return given.length ? (
          <div className="flex max-w-xs flex-wrap gap-1">
            {given.map(({m, level}) => (
              <span
                key={m.key}
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  level === 'edit' ? 'bg-burgundy-deep/10 text-burgundy-deep' : 'bg-ivory-200 text-on-surface-variant'
                }`}
                title={level === 'edit' ? 'View and edit' : 'View only'}
              >
                {m.label}
                {level === 'view' ? ' · view' : ''}
              </span>
            ))}
          </div>
        ) : (
          <span className="text-outline">No access yet</span>
        );
      },
    },
    {
      header: 'Status',
      key: 'status',
      render: (e) => <StatusBadge status={e.status} />,
    },
    {
      header: 'Last Login',
      key: 'lastLoginAt',
      hideBelow: 'xl',
      render: (e) => (
        <span className="text-technical-data text-outline">
          {e.lastLoginAt ? formatDate(e.lastLoginAt) : 'Never'}
        </span>
      ),
    },
  ];

  const addButton = (
    <button type="button" onClick={editor.openNew} className="btn-primary">
      <Plus size={14} /> Add Employee
    </button>
  );

  return (
    <>
      <PageHeader
        compact
        breadcrumbs={[{label: 'Employees'}]}
        title="Employees"
        actions={!editor.editing && addButton}
      />

      {editor.editing && (
        <EmployeeEditor
          key={editor.editing}
          panel={panel}
          id={editor.editId}
          onDone={editor.close}
        />
      )}

      {hasProfile && retention.data && (
        <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-5">
          {[
            ['Working now', String(retention.data.active), ''],
            ['Joined, 12 months', String(retention.data.joined12), ''],
            ['Left, 12 months', String(retention.data.left12), retention.data.exitReasons[0] ? `Top reason: ${retention.data.exitReasons[0].reason}` : ''],
            ['Retention', retention.data.retentionRate === null ? '–' : `${retention.data.retentionRate}%`, 'Of staff here a year ago, still here'],
            ['Avg tenure', retention.data.avgTenureMonths === null ? '–' : `${retention.data.avgTenureMonths} mo`, 'Staff working now'],
          ].map(([label, value, note]) => (
            <div key={label} className="panel p-3">
              <p className="text-label-caps uppercase text-outline">{label}</p>
              <p className="mt-1 font-serif text-headline-sm text-espresso">{value}</p>
              {note && <p className="truncate text-[11px] text-outline" title={note}>{note}</p>}
            </div>
          ))}
        </div>
      )}

      <GenericTable
        caption="Employees"
        columns={columns}
        data={data?.items}
        loading={isPending}
        fetching={isFetching}
        error={isError ? error : undefined}
        errorTitle="Employees could not be loaded"
        errorMessage={getErrorMessage(error, 'Something went wrong.')}
        onRetry={() => refetch()}
        emptyIcon={<Users size={22} strokeWidth={1.5} />}
        emptyTitle={
          list.hasFilters ? 'No matching employees' : 'No employees yet'
        }
        emptyAction={
          list.hasFilters ? (
            <button type="button" onClick={list.clear} className="btn-ghost">
              Clear filters
            </button>
          ) : (
            !editor.editing && addButton
          )
        }
        onRowClick={hasProfile ? (e) => openProfile(e) : openEdit}
        rowActions={(e) => [
          ...(hasProfile
            ? [
                {label: 'Profile', icon: <Contact size={16} />, onClick: () => openProfile(e)},
                {label: 'Payroll', icon: <Wallet size={16} />, onClick: () => openProfile(e, 'payroll')},
                {label: 'Payments', icon: <IndianRupee size={16} />, onClick: () => openProfile(e, 'payments')},
              ]
            : []),
          {label: 'Edit', icon: <Pencil size={16} />, onClick: openEdit},
          ...account.actionsFor(e),
        ]}
        pagination={data?.pagination}
        onPageChange={list.setPage}
        sort={list.sort}
        onSortChange={list.setSort}
        toolbar={
          <ListToolbar
            tabs={STATUS_TABS}
            tab={list.filters.status}
            onTab={(status) => list.setFilter({status})}
            searchText={list.searchText}
            onSearch={list.setSearchText}
            placeholder="Search name, ID, phone or email"
          >
            {companyWide && (
              <FilterSelect
                label="Branches"
                value={list.filters.branchId}
                onChange={(branchId) =>
                  list.setFilter({branchId, shopId: undefined})
                }
                options={branches.data ?? []}
              />
            )}
            {!ownShop && (
              <FilterSelect
                label="Branches"
                value={list.filters.shopId}
                onChange={(shopId) => list.setFilter({shopId})}
                options={shops.data ?? []}
              />
            )}
          </ListToolbar>
        }
      />
      {account.dialog}
    </>
  );
};

export default EmployeeList;
