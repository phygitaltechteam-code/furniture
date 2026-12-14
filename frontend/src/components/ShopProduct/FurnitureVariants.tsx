import {previewBarcodes} from '@/lib/api/shopProduct';
import {
  EMPTY_VARIANT,
  ShopProductValues,
} from '@/lib/validation/shopProductSchema';
import {BarcodePart} from '@/types/shopProduct';
import {getErrorMessage} from '@/utils/axios';
import {Barcode, Loader2, Plus, Trash2, Wand2} from 'lucide-react';
import {useState} from 'react';
import {get, useFieldArray, useFormContext} from 'react-hook-form';
import toast from 'react-hot-toast';

const cell =
  'field-input min-h-[38px] px-2.5 py-1.5 text-sm aria-[invalid=true]:border-error';

/** Barcode parts the shop can pick, in the order they appear in the code */
export const BARCODE_PART_OPTIONS: {
  value: BarcodePart;
  label: string;
  hint: string;
}[] = [
  {value: 'CAT', label: 'Category', hint: 'SOF'},
  {value: 'SUB', label: 'Subcategory', hint: 'SOF'},
  {value: 'SEQ', label: 'Number', hint: '00042'},
  {value: 'SIZE', label: 'Size', hint: '3SEA'},
  {value: 'PRICE', label: 'Price', hint: '24999'},
];
const PARTS_KEY = 'furnipro.barcodeParts';
const DEFAULT_PARTS: BarcodePart[] = ['CAT', 'SUB', 'SEQ', 'SIZE'];

/** The parts this shop picked last time (kept on this device) */
export const savedBarcodeParts = (): BarcodePart[] => {
  try {
    const v = JSON.parse(localStorage.getItem(PARTS_KEY) ?? 'null');
    return Array.isArray(v) && v.length ? v : DEFAULT_PARTS;
  } catch {
    return DEFAULT_PARTS;
  }
};

/** Live stock of saved sizes, by variant id (edit form) */
export type VariantStock = Record<
  string,
  {stock: number; rackNo?: string | null}
>;

/**
 * Sizes of a product: a size / configuration ("3 Seater", "King 6x6.5 ft") in
 * a finish ("Walnut", "Grey Fabric"). Each row has its own barcode, prices,
 * qty and rack. Blank prices use the product's prices; a blank barcode is
 * built from the parts picked above the table. Removing a saved row turns
 * it off (it stays for bills and order history).
 */
export const FurnitureVariants = ({
  isNew,
  stock = {},
  onPartsChange,
}: {
  isNew: boolean;
  stock?: VariantStock;
  onPartsChange?: (parts: BarcodePart[]) => void;
}) => {
  const {
    control,
    register,
    getValues,
    setValue,
    watch,
    formState: {errors},
  } = useFormContext<ShopProductValues>();
  // Bought by kg: each size can have its own piece weight
  const byWeight = watch('buyByWeight');
  const {fields, append, remove} = useFieldArray({control, name: 'variants'});
  const [sizes, setSizes] = useState('');
  const [finishes, setFinishes] = useState('');
  const [parts, setParts] = useState<BarcodePart[]>(savedBarcodeParts);
  const [building, setBuilding] = useState(false);
  const listError = get(errors, 'variants')?.message as string | undefined;

  const toggle = (part: BarcodePart) => {
    const next = BARCODE_PART_OPTIONS.map((o) => o.value).filter((v) =>
      v === part ? !parts.includes(v) : parts.includes(v),
    );
    setParts(next);
    localStorage.setItem(PARTS_KEY, JSON.stringify(next));
    onPartsChange?.(next);
  };

  /** Fill blank barcodes from the picked parts (the server keeps them unique) */
  const generate = async (all: boolean) => {
    const {categoryId, subcategoryId, variants, sellingPrice, mrp} =
      getValues();
    if (!categoryId) return toast.error('Select a category first');
    if (!parts.length) return toast.error('Pick at least one barcode part');
    const targets = variants
      .map((v, i) => ({v, i}))
      .filter(({v}) => all || !v.barcode?.trim());
    if (!targets.length) return toast('Every size already has a barcode');
    setBuilding(true);
    try {
      const price = (v: (typeof variants)[number]) =>
        Number(v.sellingPrice || v.mrp || sellingPrice || mrp) || undefined;
      const {data: codes} = await previewBarcodes({
        categoryId,
        subcategoryId: subcategoryId || null,
        parts,
        taken: variants
          .filter((_, i) => !targets.some((t) => t.i === i))
          .map((v) => v.barcode)
          .filter(Boolean),
        rows: targets.map(({v}) => ({
          variantName: v.variantName,
          price: price(v),
        })),
      });
      targets.forEach(({i}, k) =>
        setValue(`variants.${i}.barcode`, codes[k] ?? '', {
          shouldDirty: true,
          shouldValidate: true,
        }),
      );
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not make barcodes'));
    } finally {
      setBuilding(false);
    }
  };

  /** Every size × finish typed in the quick builder */
  const build = () => {
    const names = sizes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const fins = finishes
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (!fins.length) return;
    (names.length ? names : ['Standard']).forEach((variantName) =>
      fins.forEach((finish) => append({...EMPTY_VARIANT, variantName, finish})),
    );
    setSizes('');
    setFinishes('');
  };

  const err = (i: number, k: string) =>
    get(errors, `variants.${i}.${k}`)?.message as string | undefined;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-dashed border-walnut-200 bg-walnut-50/60 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-walnut">
            <Wand2 size={14} /> Quick builder: makes every size × finish
          </p>
          <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
            <input
              value={sizes}
              onChange={(e) => setSizes(e.target.value)}
              placeholder="Sizes, e.g. 3 Seater, 2 Seater"
              className={cell}
              aria-label="Sizes, comma separated"
            />
            <input
              value={finishes}
              onChange={(e) => setFinishes(e.target.value)}
              onKeyDown={(e) =>
                e.key === 'Enter' && (e.preventDefault(), build())
              }
              placeholder="Finishes, e.g. Walnut, Teak"
              className={cell}
              aria-label="Finishes, comma separated"
            />
            <button
              type="button"
              onClick={build}
              disabled={!finishes.trim()}
              className="btn-ghost"
            >
              <Plus size={16} /> Add
            </button>
          </div>
        </div>

        <div className="rounded-lg border border-dashed border-walnut-200 bg-walnut-50/60 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-walnut">
            <Barcode size={14} /> Barcode made of
          </p>
          <div className="flex flex-wrap items-center gap-1.5">
            {BARCODE_PART_OPTIONS.map((o) => {
              const on = parts.includes(o.value);
              return (
                <button
                  key={o.value}
                  type="button"
                  onClick={() => toggle(o.value)}
                  aria-pressed={on}
                  title={`e.g. ${o.hint}`}
                  className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                    on
                      ? 'border-walnut bg-walnut text-white'
                      : 'border-ivory-300 bg-white text-on-surface-variant hover:border-walnut-200'
                  }`}
                >
                  {o.label}
                </button>
              );
            })}
            <span className="ml-auto flex gap-1.5">
              <button
                type="button"
                className="btn-ghost !px-2.5 !py-1 text-xs"
                disabled={building}
                onClick={() => generate(false)}
              >
                {building ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Wand2 size={13} />
                )}{' '}
                Fill blanks
              </button>
              <button
                type="button"
                className="btn-text !px-1.5 text-xs"
                disabled={building}
                onClick={() => generate(true)}
              >
                Redo all
              </button>
            </span>
          </div>
          <p className="font-mono mt-1.5 text-[11px] text-on-surface-variant">
            e.g.{' '}
            {BARCODE_PART_OPTIONS.filter((o) => parts.includes(o.value))
              .map((o) => o.hint)
              .join('-') || '—'}{' '}
            · blank barcodes are made this way on save
          </p>
        </div>
      </div>

      <div className="table-wrap rounded-lg border border-ivory-300">
        <table className="w-full min-w-[60rem] text-left text-sm">
          <thead className="bg-ivory-100 text-xs font-semibold text-on-surface-variant">
            <tr>
              <th className="px-3 py-2">Size *</th>
              <th className="px-3 py-2">Finish / Colour *</th>
              <th className="px-3 py-2">Barcode</th>
              <th className="px-3 py-2">MRP (₹)</th>
              <th className="px-3 py-2">Price (₹)</th>
              <th className="px-3 py-2">Franchise (₹)</th>
              {byWeight && <th className="px-3 py-2">Kg / piece</th>}
              <th className="px-3 py-2">{isNew ? 'Qty' : 'Qty / Stock'}</th>
              <th className="px-3 py-2">Rack</th>
              <th className="px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {fields.map((row, i) => {
              const savedId = getValues(`variants.${i}.id`);
              const saved = savedId ? stock[savedId] : undefined;
              const rowError =
                err(i, 'variantName') ??
                err(i, 'finish') ??
                err(i, 'barcode') ??
                err(i, 'sellingPrice') ??
                err(i, 'mrp') ??
                err(i, 'weightKg') ??
                err(i, 'openingStock');
              return (
                <tr
                  key={row.id}
                  className="border-t border-ivory-200 align-top"
                >
                  <td className="px-2 py-2">
                    <input
                      {...register(`variants.${i}.variantName`)}
                      aria-label={`Size ${i + 1}`}
                      aria-invalid={!!err(i, 'variantName')}
                      placeholder="Standard"
                      className={cell}
                    />
                    {rowError && <p className="field-error">{rowError}</p>}
                  </td>
                  <td className="px-2 py-2">
                    <input
                      {...register(`variants.${i}.finish`)}
                      aria-label={`Size ${i + 1} finish`}
                      aria-invalid={!!err(i, 'finish')}
                      placeholder="Walnut"
                      className={cell}
                    />
                  </td>
                  <td className="w-44 px-2 py-2">
                    <input
                      {...register(`variants.${i}.barcode`)}
                      aria-label={`Size ${i + 1} barcode`}
                      aria-invalid={!!err(i, 'barcode')}
                      placeholder="Auto"
                      className={`${cell} font-mono uppercase`}
                    />
                  </td>
                  {(['mrp', 'sellingPrice', 'franchisePrice'] as const).map(
                    (k) => (
                      <td key={k} className="w-28 px-2 py-2">
                        <input
                          {...register(`variants.${i}.${k}`)}
                          inputMode="decimal"
                          aria-label={`Size ${i + 1} ${k}`}
                          aria-invalid={!!err(i, k)}
                          placeholder="Same"
                          className={cell}
                        />
                      </td>
                    ),
                  )}
                  {byWeight && (
                    <td className="w-24 px-2 py-2">
                      <input
                        {...register(`variants.${i}.weightKg`)}
                        inputMode="decimal"
                        aria-label={`Size ${i + 1} weight per piece in kg`}
                        aria-invalid={!!err(i, 'weightKg')}
                        placeholder="Same"
                        className={cell}
                      />
                    </td>
                  )}
                  <td className="w-24 px-2 py-2">
                    {saved ? (
                      <span
                        className="flex min-h-[38px] items-center text-sm font-semibold tabular-nums text-espresso"
                        title="Change stock with Adjust on the product page"
                      >
                        {saved.stock}
                      </span>
                    ) : (
                      <input
                        {...register(`variants.${i}.openingStock`)}
                        inputMode="numeric"
                        aria-label={`Size ${i + 1} qty`}
                        aria-invalid={!!err(i, 'openingStock')}
                        placeholder="0"
                        className={cell}
                      />
                    )}
                  </td>
                  <td className="w-28 px-2 py-2">
                    <input
                      {...register(`variants.${i}.rackNo`)}
                      aria-label={`Size ${i + 1} rack`}
                      placeholder="Same"
                      className={cell}
                    />
                  </td>
                  <td className="px-2 py-2">
                    <button
                      type="button"
                      onClick={() => remove(i)}
                      disabled={fields.length === 1}
                      aria-label={`Remove size ${i + 1}`}
                      className="btn-icon hover:text-error disabled:opacity-30"
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {listError && <p className="field-error">{listError}</p>}
      <button
        type="button"
        onClick={() => append({...EMPTY_VARIANT, variantName: '', finish: ''})}
        className="btn-text"
      >
        <Plus size={15} /> Add a size
      </button>
    </div>
  );
};

/** Key / value specifications: seats, storage, load capacity, motor… */
export const SpecificationsEditor = () => {
  const {
    control,
    register,
    formState: {errors},
  } = useFormContext<ShopProductValues>();
  const {fields, append, remove} = useFieldArray({
    control,
    name: 'specifications',
  });
  const err = (i: number, k: string) =>
    get(errors, `specifications.${i}.${k}`)?.message as string | undefined;
  return (
    <div className="space-y-2">
      {fields.map((row, i) => (
        <div key={row.id} className="grid grid-cols-[1fr_1.4fr_auto] gap-2">
          <div>
            <input
              {...register(`specifications.${i}.key`)}
              placeholder="Seating capacity"
              aria-label={`Specification ${i + 1} name`}
              aria-invalid={!!err(i, 'key')}
              className={cell}
            />
            {err(i, 'key') && <p className="field-error">{err(i, 'key')}</p>}
          </div>
          <div>
            <input
              {...register(`specifications.${i}.value`)}
              placeholder="3"
              aria-label={`Specification ${i + 1} value`}
              aria-invalid={!!err(i, 'value')}
              className={cell}
            />
            {err(i, 'value') && (
              <p className="field-error">{err(i, 'value')}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => remove(i)}
            aria-label={`Remove specification ${i + 1}`}
            className="btn-icon hover:text-error"
          >
            <Trash2 size={15} />
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => append({key: '', value: ''})}
        className="btn-text"
      >
        <Plus size={15} /> Add a specification
      </button>
    </div>
  );
};
