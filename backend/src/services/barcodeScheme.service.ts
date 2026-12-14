import {Prisma} from '@prisma/client';
import prisma from '../client';

/*
 * Barcodes the shop designs itself: the parts it picks, in this order,
 * joined with "-". e.g. CAT + SUB + SEQ + SIZE + PRICE -> SOF-SOF-00042-3SEA-24999
 *   CAT   first 3 letters of the category
 *   SUB   first 3 letters of the subcategory (left out when there is none)
 *   SEQ   running number of the company, 5 digits
 *   SIZE  first 4 letters/digits of the variant (size / configuration)
 *   PRICE selling price in whole rupees
 */
export const BARCODE_PARTS = ['CAT', 'SUB', 'SEQ', 'SIZE', 'PRICE'] as const;
export type BarcodePart = (typeof BARCODE_PARTS)[number];
export const DEFAULT_BARCODE_PARTS: BarcodePart[] = ['CAT', 'SUB', 'SEQ', 'SIZE'];

type Db = Prisma.TransactionClient | typeof prisma;

const letters = (s: string | null | undefined, n: number) =>
    (s ?? '')
        .replace(/[^A-Za-z0-9]/g, '')
        .slice(0, n)
        .toUpperCase();

export type BarcodeRow = {variantName: string; price?: number | null};

class BarcodeSchemeService {
    /**
     * One barcode per row, not used by any variant yet (nor by each other).
     * `taken` holds codes the caller is about to use, e.g. barcodes typed in
     * other rows of the same form.
     */
    public async build(
        db: Db,
        input: {
            companyId: string;
            categoryId: string;
            subcategoryId?: string | null;
            parts: BarcodePart[];
            rows: BarcodeRow[];
            taken?: string[];
        },
    ): Promise<string[]> {
        const parts = input.parts.length ? input.parts : DEFAULT_BARCODE_PARTS;
        const [category, subcategory, used] = await Promise.all([
            prisma.category.findUnique({where: {id: input.categoryId}, select: {name: true}}),
            input.subcategoryId
                ? prisma.subcategory.findUnique({
                      where: {id: input.subcategoryId},
                      select: {name: true},
                  })
                : null,
            parts.includes('SEQ')
                ? db.productVariant.count({where: {product: {companyId: input.companyId}}})
                : 0,
        ]);
        const taken = new Set(input.taken ?? []);
        let seq = used + 1;
        const out: string[] = [];
        for (const [index, row] of input.rows.entries()) {
            for (let attempt = 0; attempt < 500 && out.length === index; attempt++) {
                const code = parts
                    .map((p) => {
                        switch (p) {
                            case 'CAT':
                                return letters(category?.name, 3);
                            case 'SUB':
                                return letters(subcategory?.name, 3);
                            case 'SEQ':
                                return String(seq).padStart(5, '0');
                            case 'SIZE':
                                return letters(row.variantName, 4);
                            case 'PRICE':
                                return row.price ? String(Math.round(row.price)) : '';
                        }
                    })
                    .filter(Boolean)
                    .join('-');
                // Without a running number two sizes can give the same code: add one
                const candidate =
                    parts.includes('SEQ') || attempt === 0 ? code : `${code}-${attempt + 1}`;
                seq++;
                if (candidate.length < 4 || taken.has(candidate)) continue;
                if (
                    await db.productVariant.findUnique({
                        where: {barcode: candidate},
                        select: {id: true},
                    })
                )
                    continue;
                taken.add(candidate);
                out.push(candidate);
            }
            // Every try was taken: fall back to a code that cannot clash
            if (out.length === index)
                out.push(`BC${Date.now().toString(36).toUpperCase()}${index}`);
        }
        return out;
    }
}

export default new BarcodeSchemeService();
