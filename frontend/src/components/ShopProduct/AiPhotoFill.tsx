import {aiFillFromPhoto, getAiFillStatus} from '@/lib/api/shopProduct';
import {
  EMPTY_VARIANT,
  ShopProductValues,
} from '@/lib/validation/shopProductSchema';
import {getErrorMessage} from '@/utils/axios';
import {useQuery} from '@tanstack/react-query';
import {Camera, Loader2, Sparkles, Upload} from 'lucide-react';
import {useRef, useState} from 'react';
import {useFormContext} from 'react-hook-form';
import toast from 'react-hot-toast';

/** Phone photos are large: send at most 1600 px as JPEG (also keeps the upload under 2 MB) */
export const shrinkPhoto = (file: File, max = 1600): Promise<File> =>
  new Promise((resolve) => {
    if (!file.type.startsWith('image/') || file.type === 'image/svg+xml')
      return resolve(file);
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      if (scale === 1 && file.size < 1.5 * 1024 * 1024) return resolve(file);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas
        .getContext('2d')
        ?.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob(
        (blob) =>
          resolve(
            blob
              ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', {
                  type: 'image/jpeg',
                })
              : file,
          ),
        'image/jpeg',
        0.85,
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });

/**
 * Add Product: upload or take one photo, and Claude fills name, description,
 * category, subcategory, attributes, sizes and tags. The photo is also kept
 * as the product's first photo. Prices are left to the shop.
 */
const AiPhotoFill = ({onPhoto}: {onPhoto: (file: File) => void}) => {
  const {setValue, getValues} = useFormContext<ShopProductValues>();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [filled, setFilled] = useState<string[]>([]);
  const status = useQuery({
    queryKey: ['ai-fill-status'],
    queryFn: () => getAiFillStatus().then((r) => r.data),
    staleTime: 5 * 60_000,
  });
  const enabled = status.data?.enabled;

  const pick = async (raw?: File) => {
    if (!raw) return;
    const file = await shrinkPhoto(raw);
    setPreview(URL.createObjectURL(file));
    onPhoto(file);
    if (!enabled) return;
    setBusy(true);
    setFilled([]);
    try {
      const {data: s} = await aiFillFromPhoto(file);
      const opts = {shouldDirty: true, shouldValidate: true} as const;
      const done: string[] = [];
      const put = (
        name: keyof ShopProductValues,
        value: unknown,
        label: string,
      ) => {
        if (value === null || value === undefined || value === '') return;
        if (Array.isArray(value) && !value.length) return;
        setValue(name, value as never, opts);
        done.push(label);
      };
      put('name', s.name, 'name');
      put('detailedDesc', s.detailedDesc, 'description');
      put('shortDesc', s.shortDesc, 'short description');
      put('categoryId', s.categoryId, 'category');
      put('subcategoryId', s.subcategoryId, 'subcategory');
      put('productType', s.productType, 'type');
      put('roomType', s.roomType, 'room');
      put('material', s.material, 'material');
      put('finish', s.finish, 'finish');
      put('colour', s.colour, 'colour');
      put('lengthCm', s.lengthCm ? String(s.lengthCm) : '', 'size');
      put('widthCm', s.widthCm ? String(s.widthCm) : '', '');
      put('heightCm', s.heightCm ? String(s.heightCm) : '', '');
      put('unit', s.unit, '');
      put('hsnCode', s.hsnCode, 'HSN');
      put('tagsText', s.tags.join(', '), 'tags');
      put('specifications', s.specifications, 'specifications');
      put('careInstructions', s.careInstructions, '');
      setValue('assemblyRequired', s.assemblyRequired, opts);
      // Only replace the sizes while they are still the untouched blank row
      const rows = getValues('variants');
      const untouched = rows.length === 1 && !rows[0].finish && !rows[0].id;
      if (untouched && s.variants.length) {
        setValue(
          'variants',
          s.variants.map((v) => ({...EMPTY_VARIANT, ...v})),
          opts,
        );
        done.push('sizes');
      }
      setFilled(done.filter(Boolean));
      toast.success(
        'Details filled from the photo. Check them, then add prices.',
      );
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not read the photo'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-brass/40 bg-brass-soft/40 p-3 sm:flex-row sm:items-center">
      <div className="flex h-20 w-20 flex-none items-center justify-center overflow-hidden rounded-md border border-ivory-300 bg-white">
        {preview ? (
          <img
            src={preview}
            alt="Product photo"
            className="h-full w-full object-cover"
          />
        ) : (
          <Sparkles size={26} className="text-brass" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-espresso">Fill from photo</p>
        <p className="text-xs text-on-surface-variant">
          {enabled === false
            ? 'Photo is added to the product. AI fill is off: add ANTHROPIC_API_KEY to the backend to turn it on.'
            : busy
              ? 'Reading the photo… this takes a few seconds.'
              : filled.length
                ? `Filled: ${filled.join(', ')}. Check each field, then enter purchase, franchise and selling prices.`
                : 'Upload or take a photo: name, category, subcategory, details, sizes and tags are filled for you.'}
        </p>
      </div>
      <div className="flex flex-none gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))}
        />
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          capture="environment"
          hidden
          onChange={(e) => (pick(e.target.files?.[0]), (e.target.value = ''))}
        />
        <button
          type="button"
          className="btn-ghost"
          disabled={busy}
          onClick={() => cameraRef.current?.click()}
        >
          <Camera size={15} /> Camera
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={busy}
          onClick={() => fileRef.current?.click()}
        >
          {busy ? (
            <Loader2 size={15} className="animate-spin" />
          ) : (
            <Upload size={15} />
          )}{' '}
          {busy ? 'Reading…' : 'Upload photo'}
        </button>
      </div>
    </div>
  );
};

export default AiPhotoFill;
