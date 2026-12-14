import {z} from 'zod';
import {BillStatus, SalesBillType} from '@prisma/client';
import {field} from './custom.validation';
import {listQuerySchema} from '../utils/list';
import {gstRate} from './shopGst.validation';

// Shop purchase bills (stock in) and sales bills (stock out). Totals are
// always recomputed on the server; only quantities and rates are trusted.

const emptyToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : v);
const text = (label: string, max: number) => field({label, kind: 'text', max, required: false});
const money = (label: string) =>
    z.coerce
        .number({invalid_type_error: `Enter a valid ${label}`})
        .min(0, `${label} cannot be negative`)
        .max(10_000_000, `${label} is too large`)
        .transform((v) => Math.round(v * 100) / 100);
const quantity = z.coerce
    .number({invalid_type_error: 'Enter a valid Quantity'})
    .int('Quantity must be a whole number')
    .min(1, 'Quantity must be at least 1')
    .max(100_000, 'Quantity is too large');
// Any GST rate in use; purchase lines carry the supplier's rate (D-18)
const taxRate = gstRate('Tax Rate').default(0);
const billDate = z.coerce
    .date({invalid_type_error: 'Enter a valid Bill Date'})
    .refine((d) => d.getTime() <= Date.now() + 60_000, 'Bill Date cannot be in the future')
    .optional();
const dueDate = z.preprocess(
    emptyToUndefined,
    z.coerce.date({invalid_type_error: 'Enter a valid Due Date'}).optional(),
);
export const PAYMENT_MODES = ['CASH', 'UPI', 'CARD'] as const;
const paymentMode = z.enum(PAYMENT_MODES, {
    errorMap: () => ({message: 'Select Cash, UPI or Card'}),
});
/** Amounts received now, one row per mode; whatever is left becomes credit */
const payments = z
    .array(
        z.object({
            mode: paymentMode,
            amount: money('Payment Amount'),
            /** UPI reference or the card's last 4 digits */
            reference: text('Payment Reference', 40),
        }),
    )
    .max(PAYMENT_MODES.length)
    .superRefine((list, ctx) => {
        const seen = new Set<string>();
        list.forEach((p, i) => {
            if (seen.has(p.mode)) {
                ctx.addIssue({code: 'custom', path: [i, 'mode'], message: 'Each mode only once'});
            }
            seen.add(p.mode);
        });
    })
    .transform((list) => list.filter((p) => p.amount > 0))
    .optional();
/** A bill is saved as a draft (no stock effect) or confirmed (stock posted) */
const saveStatus = z.enum([BillStatus.DRAFT, BillStatus.CONFIRMED]).default(BillStatus.CONFIRMED);

const uniqueVariants = (items: Array<{variantId: string}>, ctx: z.RefinementCtx) => {
    const seen = new Set<string>();
    items.forEach((item, i) => {
        if (seen.has(item.variantId)) {
            ctx.addIssue({
                code: 'custom',
                path: [i, 'variantId'],
                message: 'This item is already on the bill; change its quantity instead',
            });
        }
        seen.add(item.variantId);
    });
};

const items = <T extends z.ZodRawShape>(shape: T) =>
    z
        .array(z.object({variantId: z.string().uuid('Select a valid item'), quantity, ...shape}), {
            required_error: 'Add at least one item',
        })
        .min(1, 'Add at least one item')
        .max(200, 'At most 200 items per bill')
        .superRefine((list, ctx) => uniqueVariants(list as Array<{variantId: string}>, ctx));

const purchaseFields = {
    supplierName: field({label: 'Supplier Name', kind: 'text', max: 120}),
    supplierInvoiceNo: text('Supplier Invoice No', 60),
    supplierPhone: field({label: 'Supplier Phone', kind: 'phone', required: false}),
    billDate,
    discount: money('Discount').default(0),
    notes: text('Notes', 1000),
    /** Paid to the supplier now; omitted = paid in full */
    amountPaid: money('Amount Paid').optional(),
    paymentMode: paymentMode.default('CASH'),
    dueDate,
    items: items({
        unitCost: money('Unit Cost'),
        taxRate,
        // Bought by weight: total kg and rate per kg; the server works out the cost per piece
        weightKg: z.preprocess(
            emptyToUndefined,
            z.coerce
                .number({invalid_type_error: 'Enter a valid Weight'})
                .positive('Weight must be more than 0')
                .max(1_000_000, 'Weight is too large')
                .transform((v) => Math.round(v * 1000) / 1000)
                .optional(),
        ),
        ratePerKg: z.preprocess(emptyToUndefined, money('Rate per kg').optional()),
    }).superRefine((list, ctx) =>
        list.forEach((l, i) => {
            if ((l.weightKg === undefined) !== (l.ratePerKg === undefined)) {
                ctx.addIssue({
                    code: 'custom',
                    path: [i, l.weightKg === undefined ? 'weightKg' : 'ratePerKg'],
                    message: 'Enter both the weight (kg) and the rate per kg',
                });
            }
        }),
    ),
};

export const PAYMENT_METHODS = ['CASH', 'CARD', 'UPI', 'CREDIT'] as const;

const billType = z.nativeEnum(SalesBillType, {
    errorMap: () => ({message: 'Select a valid bill type'}),
});

const salesFields = {
    /** RETAIL (counter price) or WHOLESALE (dealer price); the POS picks the unit prices */
    saleType: z.enum(['RETAIL', 'WHOLESALE']).default('RETAIL'),
    /** The quotation this bill is made from (it becomes CONVERTED) */
    quotationId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid quotation').optional()),
    customerName: text('Customer Name', 120),
    customerPhone: field({label: 'Customer Phone', kind: 'phone', required: false}),
    /** Optional; printed on the bill and saved on a new customer */
    customerAddress: text('Customer Address', 300),
    customerGstin: field({label: 'Customer GSTIN', kind: 'gstin', required: false}),
    salesmanId: z.preprocess(
        emptyToUndefined,
        z.string().uuid('Select a valid salesman').optional(),
    ),
    billDate,
    paymentMethod: z.enum(PAYMENT_METHODS).default('CASH'),
    /** Received at billing; omitted means paid in full (or nothing, for CREDIT) */
    paidAmount: z.preprocess(emptyToUndefined, money('Amount Paid').optional()),
    /** Split payment; omitted = paid in full by paymentMethod */
    payments,
    dueDate,
    /** Credit days for a customer this bill creates (not stored on the bill) */
    creditDays: z
        .number({invalid_type_error: 'Credit days must be a number'})
        .int('Credit days must be a whole number')
        .min(0, 'Credit days cannot be negative')
        .max(365, 'Credit days can be at most 365')
        .optional(),
    discount: money('Discount').default(0),
    notes: text('Notes', 1000),
    // No GST rate: the server works it out per line (D-18); a sent rate is dropped
    items: items({
        unitPrice: money('Unit Price'),
        discount: money('Item Discount').default(0),
    }),
};

const createPurchaseBillSchema = z.object({...purchaseFields, status: saveStatus});
/** A B2B tax invoice needs the buyer's GSTIN */
const b2bNeedsGstin = (
    bill: {billType?: SalesBillType; customerGstin?: string},
    ctx: z.RefinementCtx,
) => {
    if (bill.billType === SalesBillType.TAX_INVOICE_B2B && !bill.customerGstin) {
        ctx.addIssue({
            code: 'custom',
            path: ['customerGstin'],
            message: 'Customer GSTIN is required for a B2B tax invoice',
        });
    }
};
const createSalesBillSchema = z
    .object({
        ...salesFields,
        billType: billType.default(SalesBillType.TAX_INVOICE_B2C),
        status: saveStatus,
    })
    .superRefine(b2bNeedsGstin);

// Edits resend the full bill plus the version that was loaded (optimistic lock)
const version = z.coerce.number({required_error: 'Bill version is required'}).int().min(0);
const updatePurchaseBillSchema = z.object({...purchaseFields, version});
// billType omitted on an edit (older bill forms) keeps the bill's type, GSTIN and salesman
const updateSalesBillSchema = z
    .object({...salesFields, billType: billType.optional(), version})
    .omit({quotationId: true})
    .superRefine(b2bNeedsGstin);

/** POS / bill form preview: only what changes the amounts and the GST split */
const previewSalesBillSchema = z.object({
    items: salesFields.items,
    discount: salesFields.discount,
    billType: billType.optional(),
    customerGstin: salesFields.customerGstin,
});

const cancelBillSchema = z.object({
    reason: field({label: 'Cancel Reason', kind: 'text', max: 300}),
});

const deleteRequestSchema = z.object({
    reason: field({label: 'Reason', kind: 'text', max: 300}),
});

/** Due collection from a customer, or a payment to a supplier */
const recordPaymentSchema = z.object({
    mode: paymentMode,
    amount: money('Amount').refine((v) => v > 0, 'Amount must be more than 0'),
    note: text('Note', 300),
});

const billListSchema = listQuerySchema(
    ['billDate', 'billNumber', 'totalAmount', 'createdAt'] as const,
    'billDate',
).extend({
    status: z.preprocess(emptyToUndefined, z.nativeEnum(BillStatus).optional()),
    from: z.preprocess(emptyToUndefined, z.coerce.date().optional()),
    to: z.preprocess(emptyToUndefined, z.coerce.date().optional()),
    /** DUE = part credit or credit */
    paymentStatus: z.preprocess(
        emptyToUndefined,
        z.enum(['PAID', 'PART_CREDIT', 'CREDIT', 'DUE']).optional(),
    ),
    /** Only bills an employee asked to delete */
    deleteRequested: z.preprocess(emptyToUndefined, z.enum(['true']).optional()),
});

/** Branch admin: sales bills of every shop in the branch (view only) */
const branchSalesListSchema = billListSchema.extend({
    shopId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid shop').optional()),
    paymentMethod: z.preprocess(emptyToUndefined, z.enum(PAYMENT_METHODS).optional()),
    flag: z.preprocess(emptyToUndefined, z.enum(['EDITED', 'ON_CREDIT']).optional()),
});

const branchSalesSummarySchema = z.object({
    shopId: z.preprocess(emptyToUndefined, z.string().uuid('Invalid shop').optional()),
    from: z.preprocess(emptyToUndefined, z.coerce.date().optional()),
    to: z.preprocess(emptyToUndefined, z.coerce.date().optional()),
});

const idSchema = z.object({id: z.string().uuid('Invalid ID parameter')});

export default {
    createPurchaseBillSchema,
    updatePurchaseBillSchema,
    createSalesBillSchema,
    updateSalesBillSchema,
    previewSalesBillSchema,
    cancelBillSchema,
    deleteRequestSchema,
    recordPaymentSchema,
    billListSchema,
    branchSalesListSchema,
    branchSalesSummarySchema,
    idSchema,
};
