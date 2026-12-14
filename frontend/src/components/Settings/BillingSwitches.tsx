import {CompanyRules} from '@/lib/api/companySettings';
import {
  useCompanyRules,
  useUpdateCompanyRules,
} from '@/lib/react-query/queriesAndMutations/companySettings';
import {getErrorMessage} from '@/utils/axios';
import toast from 'react-hot-toast';

type SwitchKey = 'allowBillDiscount' | 'allowCreditSales';

const SWITCHES: {key: SwitchKey; label: string; on: string; off: string}[] = [
  {
    key: 'allowBillDiscount',
    label: 'Discount on bills',
    on: 'Staff can give a bill discount and change the rate of an item.',
    off: 'Bills use the tag price only: no discount box and no rate change.',
  },
  {
    key: 'allowCreditSales',
    label: 'Credit (pay later)',
    on: 'A bill can be left part-paid; the rest is the customer’s due.',
    off: 'Every bill is paid in full by cash, UPI or card. There is no credit option.',
  },
];

interface Props {
  /** company-admin: Company Profile; shop-admin: the owner in shop mode */
  panel?: 'company-admin' | 'shop-admin';
  compact?: boolean;
}

/** Billing switches the owner sets for every shop (Phase 4) */
export default function BillingSwitches({
  panel = 'company-admin',
  compact,
}: Props) {
  const {data, isPending} = useCompanyRules(panel);
  const save = useUpdateCompanyRules(panel);

  const toggle = (key: SwitchKey, value: boolean) =>
    save.mutate({[key]: value} as Partial<CompanyRules>, {
      onSuccess: () => toast.success('Billing setting saved'),
      onError: (e) =>
        toast.error(getErrorMessage(e, 'Could not save the setting')),
    });

  return (
    <div className={compact ? 'space-y-3' : 'panel space-y-4 p-5'}>
      {!compact && (
        <div>
          <h3 className="font-serif text-headline-sm text-espresso">Billing</h3>
          <p className="text-body-sm text-on-surface-variant">
            Applies to the POS and every sales bill in all your shops.
          </p>
        </div>
      )}
      {SWITCHES.map((s) => {
        const value = !!data?.[s.key];
        return (
          <label
            key={s.key}
            className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border border-ivory-300 bg-white p-3"
          >
            <span>
              <span className="block text-body-sm font-semibold text-espresso">
                {s.label}
              </span>
              <span className="block text-xs text-outline">
                {value ? s.on : s.off}
              </span>
            </span>
            <span className="relative mt-0.5 inline-flex shrink-0 items-center">
              <input
                type="checkbox"
                role="switch"
                className="peer sr-only"
                checked={value}
                disabled={isPending || save.isPending}
                onChange={(e) => toggle(s.key, e.target.checked)}
              />
              <span className="h-6 w-11 rounded-full bg-ivory-300 transition-colors peer-checked:bg-burgundy peer-disabled:opacity-50" />
              <span className="absolute left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform peer-checked:translate-x-5" />
            </span>
          </label>
        );
      })}
    </div>
  );
}
