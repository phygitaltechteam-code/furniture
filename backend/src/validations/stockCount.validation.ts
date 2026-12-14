import {z} from 'zod';

// Physical stock count (draft -> finalise)

const optionalText = (label: string, max: number) =>
    z
        .string()
        .trim()
        .max(max, `${label} is at most ${max} characters`)
        .optional();

export const stockCountIdSchema = z.object({id: z.string().uuid('Invalid count')});

export const stockCountListSchema = z.object({
    status: z.preprocess((v) => (v === '' ? undefined : v), z.enum(['DRAFT', 'COMPLETED']).optional()),
});

export const createStockCountSchema = z.object({
    title: optionalText('Title', 80),
    notes: optionalText('Notes', 500),
});

export const updateStockCountSchema = createStockCountSchema;

export const scanSchema = z.object({
    code: z.string({required_error: 'Scan or type a code'}).trim().min(1, 'Scan or type a code').max(80),
    /** Pieces this scan stands for (a box of 4 = 4) */
    qty: z.coerce.number().int('Whole pieces only').min(1).max(10_000).default(1),
});

export const setLineSchema = z
    .object({
        variantId: z.string().uuid(),
        countedQty: z.coerce.number().int('Whole pieces only').min(0, 'Count cannot be negative').max(1_000_000).optional(),
        remove: z.boolean().optional(),
    })
    .refine((v) => v.remove || v.countedQty !== undefined, 'Enter the counted qty');
