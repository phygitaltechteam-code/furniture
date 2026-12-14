import fs from 'fs/promises';
import httpStatus from 'http-status';
import Anthropic from '@anthropic-ai/sdk';
import {z} from 'zod';
import prisma from '../client';
import {config, logger} from '@config/index';
import ApiError from '@utils/ApiError';
import {ROOM_TYPES, UNITS} from '@validations/shopProduct.validation';

/*
 * "Fill from photo" on the Add Product page: Claude looks at one product photo
 * and suggests the form fields. It picks the category and subcategory from the
 * company's own lists (by id), so nothing new is invented in the masters.
 * Prices are never guessed: purchase, franchise and selling prices come from
 * the shop. The branch reviews every field before saving.
 */

const MODEL = 'claude-opus-5-5';
const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
type PhotoType = (typeof PHOTO_TYPES)[number];

/** What Claude must return; checked again with zod before it reaches the form */
const suggestionSchema = z.object({
    name: z.string(),
    shortDesc: z.string(),
    detailedDesc: z.string(),
    categoryId: z.string().nullable(),
    subcategoryId: z.string().nullable(),
    productType: z.string(),
    roomType: z.string().nullable(),
    material: z.string(),
    finish: z.string(),
    colour: z.string(),
    lengthCm: z.number().nullable(),
    widthCm: z.number().nullable(),
    heightCm: z.number().nullable(),
    unit: z.string(),
    hsnCode: z.string(),
    tags: z.array(z.string()),
    specifications: z.array(z.object({key: z.string(), value: z.string()})),
    variants: z.array(z.object({variantName: z.string(), finish: z.string()})),
    careInstructions: z.string(),
    assemblyRequired: z.boolean(),
});
export type ProductSuggestion = z.infer<typeof suggestionSchema>;

const str = {type: 'string'} as const;
const nullableStr = {anyOf: [{type: 'string'}, {type: 'null'}]} as const;
const nullableNum = {anyOf: [{type: 'number'}, {type: 'null'}]} as const;

/** JSON schema sent as output_config.format (all objects closed, every key required) */
const OUTPUT_SCHEMA = {
    type: 'object',
    additionalProperties: false,
    required: Object.keys(suggestionSchema.shape),
    properties: {
        name: {
            ...str,
            description: 'Short shop-style product name, e.g. "Aspen 3-Seater Fabric Sofa"',
        },
        shortDesc: {...str, description: 'One line for product cards, under 120 characters'},
        detailedDesc: {...str, description: '2-4 sentences: material, construction, comfort, use'},
        categoryId: {
            ...nullableStr,
            description: 'id from the category list, or null if none fits',
        },
        subcategoryId: {
            ...nullableStr,
            description: 'id from the subcategory list of the chosen category, or null',
        },
        productType: {...str, description: 'e.g. Sofa, Bed, Wardrobe, Dining Table, Ceiling Fan'},
        roomType: {anyOf: [{type: 'string', enum: [...ROOM_TYPES]}, {type: 'null'}]},
        material: {
            ...str,
            description:
                'Main material, e.g. Sheesham Wood, Engineered Wood, Metal; empty if unsure',
        },
        finish: {...str, description: 'Main finish, e.g. Walnut, Honey, Matte; empty if unsure'},
        colour: {...str, description: 'Main colour; empty if unsure'},
        lengthCm: {
            ...nullableNum,
            description: 'Typical length in cm for this kind of product, or null',
        },
        widthCm: {...nullableNum, description: 'Typical width/depth in cm, or null'},
        heightCm: {...nullableNum, description: 'Typical height in cm, or null'},
        unit: {type: 'string', enum: [...UNITS]},
        hsnCode: {
            ...str,
            description:
                'Indian HSN code (4, 6 or 8 digits), e.g. 9401 seats, 9403 other furniture, 8414 fans',
        },
        tags: {type: 'array', items: str, description: '5-10 lowercase search tags'},
        specifications: {
            type: 'array',
            description:
                'Up to 8 visible features as key/value, e.g. Seating capacity: 3, Storage: Yes',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['key', 'value'],
                properties: {key: str, value: str},
            },
        },
        variants: {
            type: 'array',
            description:
                'Sizes/configurations and finishes this product is commonly sold in (1-4 rows)',
            items: {
                type: 'object',
                additionalProperties: false,
                required: ['variantName', 'finish'],
                properties: {
                    variantName: {
                        ...str,
                        description: 'Size or configuration, e.g. 3 Seater, King, Standard',
                    },
                    finish: {...str, description: 'Finish or colour, e.g. Walnut, Grey Fabric'},
                },
            },
        },
        careInstructions: {...str, description: 'One short line; empty if not useful'},
        assemblyRequired: {type: 'boolean'},
    },
} as const;

const clip = (s: string, max: number) => s.trim().slice(0, max);

class ProductAiService {
    private client?: Anthropic;

    public get enabled() {
        return !!config.anthropicApiKey;
    }

    private anthropic() {
        if (!config.anthropicApiKey) {
            throw new ApiError(
                httpStatus.SERVICE_UNAVAILABLE,
                'AI fill is not set up. Add ANTHROPIC_API_KEY to the backend settings.',
            );
        }
        this.client ??= new Anthropic({apiKey: config.anthropicApiKey});
        return this.client;
    }

    /** Suggest product fields from one photo (a multer temp file); the file is always removed */
    public async fromPhoto(
        companyId: string,
        file: Express.Multer.File,
    ): Promise<ProductSuggestion> {
        try {
            if (!PHOTO_TYPES.includes(file.mimetype as PhotoType)) {
                throw new ApiError(
                    httpStatus.BAD_REQUEST,
                    'Use a JPG, PNG or WEBP photo for AI fill.',
                );
            }
            const visible = {isActive: true, OR: [{companyId}, {companyId: null}]};
            const [categories, subcategories, data] = await Promise.all([
                prisma.category.findMany({
                    where: visible,
                    select: {id: true, name: true},
                    orderBy: {name: 'asc'},
                }),
                prisma.subcategory.findMany({
                    where: visible,
                    select: {id: true, name: true, categoryId: true},
                    orderBy: {name: 'asc'},
                }),
                fs.readFile(file.path),
            ]);

            const lists = categories
                .map((c) => {
                    const subs = subcategories.filter((s) => s.categoryId === c.id);
                    return `- ${c.name} (id ${c.id})${subs.length ? `\n${subs.map((s) => `    - ${s.name} (id ${s.id})`).join('\n')}` : ''}`;
                })
                .join('\n');

            const response = await this.anthropic().beta.messages.create({
                model: MODEL,
                max_tokens: 4000,
                betas: ['server-side-fallback-2026-07-01'],
                fallbacks: 'default',
                output_config: {
                    effort: 'low',
                    format: {type: 'json_schema', schema: OUTPUT_SCHEMA},
                },
                system:
                    'You fill in the product entry form of an Indian furniture, electrical and kitchenware shop from a product photo. ' +
                    'Describe only what is visible or typical for this kind of product; leave a text field empty when unsure. ' +
                    'Never state prices. Pick categoryId and subcategoryId only from the list given; use null when nothing fits.',
                messages: [
                    {
                        role: 'user',
                        content: [
                            {
                                type: 'image',
                                source: {
                                    type: 'base64',
                                    media_type: file.mimetype as PhotoType,
                                    data: data.toString('base64'),
                                },
                            },
                            {
                                type: 'text',
                                text: `Categories and subcategories of this shop:\n${lists || '(none yet)'}\n\nFill the form for the product in the photo.`,
                            },
                        ],
                    },
                ],
            });

            if (response.stop_reason === 'refusal') {
                throw new ApiError(
                    httpStatus.UNPROCESSABLE_ENTITY,
                    'The AI could not describe this photo. Fill the form by hand.',
                );
            }
            const text = response.content.find((b) => b.type === 'text');
            const parsed = suggestionSchema.safeParse(
                text?.type === 'text' ? JSON.parse(text.text) : null,
            );
            if (!parsed.success) {
                logger.warn(`AI fill returned an unexpected shape: ${parsed.error.message}`);
                throw new ApiError(
                    httpStatus.BAD_GATEWAY,
                    'The AI answer could not be read. Try again or fill the form by hand.',
                );
            }
            return this.clean(parsed.data, categories, subcategories);
        } catch (error) {
            if (error instanceof Anthropic.AuthenticationError) {
                throw new ApiError(
                    httpStatus.SERVICE_UNAVAILABLE,
                    'The AI key is not valid. Check ANTHROPIC_API_KEY.',
                );
            }
            if (error instanceof Anthropic.RateLimitError) {
                throw new ApiError(
                    httpStatus.TOO_MANY_REQUESTS,
                    'The AI is busy. Try again in a minute.',
                );
            }
            if (error instanceof Anthropic.APIError) {
                logger.error(`AI fill failed: ${error.status} ${error.message}`);
                throw new ApiError(
                    httpStatus.BAD_GATEWAY,
                    'The AI service did not answer. Try again or fill the form by hand.',
                );
            }
            throw error;
        } finally {
            await fs.unlink(file.path).catch(() => undefined);
        }
    }

    /** Keep ids that really exist, and every value within the form's limits */
    private clean(
        s: ProductSuggestion,
        categories: {id: string}[],
        subcategories: {id: string; categoryId: string}[],
    ): ProductSuggestion {
        const categoryId = categories.some((c) => c.id === s.categoryId) ? s.categoryId : null;
        const subcategoryId = subcategories.some(
            (x) => x.id === s.subcategoryId && x.categoryId === categoryId,
        )
            ? s.subcategoryId
            : null;
        const cm = (v: number | null) => (v && v > 0 && v <= 5000 ? Math.round(v) : null);
        return {
            ...s,
            name: clip(s.name, 120),
            shortDesc: clip(s.shortDesc, 300),
            detailedDesc: clip(s.detailedDesc, 4000),
            categoryId,
            subcategoryId,
            productType: clip(s.productType, 60),
            roomType:
                s.roomType && (ROOM_TYPES as readonly string[]).includes(s.roomType)
                    ? s.roomType
                    : null,
            material: clip(s.material, 60),
            finish: clip(s.finish, 60),
            colour: clip(s.colour, 40),
            lengthCm: cm(s.lengthCm),
            widthCm: cm(s.widthCm),
            heightCm: cm(s.heightCm),
            unit: (UNITS as readonly string[]).includes(s.unit) ? s.unit : 'PCS',
            hsnCode: /^(\d{4}|\d{6}|\d{8})$/.test(s.hsnCode.trim()) ? s.hsnCode.trim() : '',
            tags: [...new Set(s.tags.map((t) => clip(t.toLowerCase(), 30)).filter(Boolean))].slice(
                0,
                15,
            ),
            specifications: s.specifications
                .map((x) => ({key: clip(x.key, 40), value: clip(x.value, 120)}))
                .filter((x) => x.key && x.value)
                .slice(0, 30),
            variants: s.variants
                .map((v) => ({
                    variantName: clip(v.variantName, 60) || 'Standard',
                    finish: clip(v.finish, 60),
                }))
                .filter((v) => v.finish)
                .slice(0, 10),
            careInstructions: clip(s.careInstructions, 300),
        };
    }
}

export default new ProductAiService();
