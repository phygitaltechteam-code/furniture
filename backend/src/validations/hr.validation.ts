import {z} from 'zod';
import {ACCOUNT_TYPES} from '../services/moneyAccount.service';
import {PAYMENT_KINDS} from '../services/employeeHr.service';

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter a valid date');
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Enter a valid month');
const optText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .optional()
        .nullable()
        .transform((v) => (v ? v : null));
const money = (label: string) =>
    z.coerce
        .number({invalid_type_error: `${label} must be a number`})
        .min(0, `${label} cannot be negative`)
        .max(1e9);

export const idParam = z.object({id: z.string().uuid()});
export const entryParam = z.object({id: z.string().uuid(), entryId: z.string().uuid()});

// ---- Account master
export const accountSchema = z.object({
    name: z.string().trim().min(2, 'Enter the account name').max(60),
    type: z.enum(ACCOUNT_TYPES),
    bankName: optText(80),
    accountNumber: optText(30),
    ifsc: optText(15).transform((v) => (v ? v.toUpperCase() : v)),
    upiId: optText(60),
    openingBalance: z.coerce.number().min(-1e9).max(1e9).optional().default(0),
    notes: optText(300),
    isActive: z.boolean().optional(),
});
export const accountUpdateSchema = accountSchema.partial();

// ---- Employee HR
export const profileQuery = z.object({period: period.optional()});

export const termsSchema = z.object({
    monthlySalary: money('Salary').nullable().optional(),
    incentivePercent: z.coerce
        .number()
        .min(0)
        .max(100, 'Incentive cannot be over 100%')
        .nullable()
        .optional(),
    otRatePerHour: money('OT rate').nullable().optional(),
});

export const overtimeSchema = z.object({
    date: ymd,
    hours: z.coerce.number().positive('Enter the hours').max(24, 'Hours cannot be over 24'),
    rate: money('Rate').optional(),
    note: z.string().trim().max(200).optional(),
});

export const paymentSchema = z.object({
    kind: z.enum(PAYMENT_KINDS),
    period,
    amount: z.coerce.number().positive('Enter the amount').max(1e9),
    mode: z.enum(['CASH', 'BANK', 'UPI', 'CHEQUE']),
    accountName: z.string().trim().max(60).optional(),
    reference: z.string().trim().max(60).optional(),
    note: z.string().trim().max(200).optional(),
    paidAt: ymd.optional(),
});

export const exitSchema = z.object({
    exitDate: ymd.nullable(),
    reason: z.string().trim().max(200).optional(),
});

// ---- Category stats
export const statsQuery = z
    .object({from: ymd.optional(), to: ymd.optional()})
    .transform((v) => {
        const now = new Date();
        const fmt = (d: Date) => d.toLocaleDateString('en-CA');
        return {
            from: v.from ?? fmt(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
            to: v.to ?? fmt(now),
        };
    })
    .refine((v) => v.to >= v.from, {message: 'To date cannot be before From date', path: ['to']});
