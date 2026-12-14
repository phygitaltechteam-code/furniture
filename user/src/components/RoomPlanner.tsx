import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Camera,
  Download,
  FlipHorizontal2,
  ImagePlus,
  RotateCcw,
  ShoppingBag,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {btn} from './ui';

export interface PlannerPhoto {
  url: string;
  /** e.g. the finish name */
  label: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  productName: string;
  /** Product photos to place (one per finish where there is one) */
  photos: PlannerPhoto[];
  /** Real size, to help the shopper judge the scale */
  sizeText?: string | null;
  onAddToBag?: () => void;
}

/** Where the piece sits: centre and width as fractions of the room photo */
type Place = {cx: number; cy: number; w: number; rotate: number; flip: boolean};
const START: Place = {cx: 0.5, cy: 0.68, w: 0.42, rotate: 0, flip: false};

/** A plain room (wall + wooden floor) for shoppers without a photo at hand */
const sampleRoom = () => {
  const c = document.createElement('canvas');
  c.width = 1200;
  c.height = 800;
  const g = c.getContext('2d')!;
  const wall = g.createLinearGradient(0, 0, 0, 520);
  wall.addColorStop(0, '#efe7dc');
  wall.addColorStop(1, '#e2d6c6');
  g.fillStyle = wall;
  g.fillRect(0, 0, 1200, 520);
  g.fillStyle = '#d8c8b2';
  g.fillRect(0, 505, 1200, 15);
  const floor = g.createLinearGradient(0, 520, 0, 800);
  floor.addColorStop(0, '#a77b52');
  floor.addColorStop(1, '#7d5634');
  g.fillStyle = floor;
  g.fillRect(0, 520, 1200, 280);
  g.strokeStyle = 'rgba(60,35,15,0.18)';
  for (let x = -400; x < 1600; x += 110) {
    g.beginPath();
    g.moveTo(600 + (x - 600) * 0.35, 520);
    g.lineTo(x, 800);
    g.stroke();
  }
  return c.toDataURL('image/jpeg', 0.9);
};

const loadImage = (src: string, cors: boolean) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    if (cors) img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load the picture'));
    img.src = src;
  });

/**
 * "See it in your room": the shopper uploads (or takes) a photo of their
 * room and drags, resizes, turns and flips the product photo on it, then can
 * save the picture. All in the browser: nothing is uploaded.
 */
export default function RoomPlanner({
  open,
  onClose,
  productName,
  photos,
  sizeText,
  onAddToBag,
}: Props) {
  const [room, setRoom] = useState<string | null>(null);
  const [photo, setPhoto] = useState(photos[0]?.url ?? '');
  const [place, setPlace] = useState<Place>(START);
  const [blend, setBlend] = useState(true);
  const [ratio, setRatio] = useState(1);
  const stage = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    mode: 'move' | 'size';
    x: number;
    y: number;
    start: Place;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setPhoto(photos[0]?.url ?? '');
    setPlace(START);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const {overflow} = document.body.style;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // The room photo stays in the browser; free it when replaced
  useEffect(
    () => () => {
      if (room?.startsWith('blob:')) URL.revokeObjectURL(room);
    },
    [room],
  );

  if (!open) return null;

  const pickFile = (f?: File) => {
    if (!f) return;
    if (!f.type.startsWith('image/')) {
      toast.error('Choose a photo (JPG or PNG)');
      return;
    }
    setRoom(URL.createObjectURL(f));
    setPlace(START);
  };

  const begin = (mode: 'move' | 'size') => (e: ReactPointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = {mode, x: e.clientX, y: e.clientY, start: place};
  };
  const moveTo = (e: ReactPointerEvent) => {
    const d = drag.current;
    const box = stage.current?.getBoundingClientRect();
    if (!d || !box) return;
    const dx = (e.clientX - d.x) / box.width;
    const dy = (e.clientY - d.y) / box.height;
    if (d.mode === 'move') {
      setPlace({
        ...d.start,
        cx: Math.min(1, Math.max(0, d.start.cx + dx)),
        cy: Math.min(1, Math.max(0, d.start.cy + dy)),
      });
    } else {
      setPlace({
        ...d.start,
        w: Math.min(1.5, Math.max(0.05, d.start.w + dx * 2)),
      });
    }
  };
  const end = () => {
    drag.current = null;
  };

  const save = async () => {
    if (!room) return;
    try {
      const [bg, item] = await Promise.all([
        loadImage(room, false),
        loadImage(photo, true),
      ]);
      const c = document.createElement('canvas');
      c.width = bg.naturalWidth;
      c.height = bg.naturalHeight;
      const g = c.getContext('2d')!;
      g.drawImage(bg, 0, 0);
      const w = place.w * c.width;
      const h = w * (item.naturalHeight / item.naturalWidth);
      g.save();
      g.translate(place.cx * c.width, place.cy * c.height);
      g.rotate((place.rotate * Math.PI) / 180);
      g.scale(place.flip ? -1 : 1, 1);
      if (blend) g.globalCompositeOperation = 'multiply';
      g.drawImage(item, -w / 2, -h / 2, w, h);
      g.restore();
      const a = document.createElement('a');
      a.download = `${productName.replace(/[^\w-]+/g, '-').toLowerCase()}-in-my-room.jpg`;
      a.href = c.toDataURL('image/jpeg', 0.9);
      a.click();
    } catch {
      // The product photo's server does not allow saving it into a picture
      toast.error(
        'This photo cannot be saved here. Take a screenshot instead.',
      );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex flex-col bg-black/80"
      role="dialog"
      aria-label="See it in your room"
    >
      <div className="flex items-center justify-between gap-3 bg-white px-4 py-3">
        <div className="min-w-0">
          <p className="font-serif text-lg leading-tight text-ink">
            See it in your room
          </p>
          <p className="truncate text-xs text-ink-soft">
            {productName}
            {sizeText ? ` · ${sizeText}` : ''}
          </p>
        </div>
        <button
          onClick={onClose}
          aria-label="Close"
          className="rounded-full p-2 text-ink-soft hover:bg-canvas hover:text-ink"
        >
          <X size={20} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* The room */}
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-3">
          {!room ? (
            <div className="max-w-md rounded-2xl bg-white p-6 text-center">
              <ImagePlus size={36} className="mx-auto text-brand" />
              <p className="mt-3 font-serif text-xl text-ink">
                Add a photo of your room
              </p>
              <p className="mt-1 text-sm text-ink-soft">
                Stand back and take the photo straight on, with the floor in
                view. It stays on your device.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button
                  className={btn.primary}
                  onClick={() => fileRef.current?.click()}
                >
                  <ImagePlus size={16} /> Choose photo
                </button>
                <button
                  className={`${btn.outline} sm:hidden`}
                  onClick={() => cameraRef.current?.click()}
                >
                  <Camera size={16} /> Take photo
                </button>
                <button
                  className={btn.outline}
                  onClick={() => setRoom(sampleRoom())}
                >
                  Try a sample room
                </button>
              </div>
            </div>
          ) : (
            <div
              ref={stage}
              className="relative inline-block touch-none select-none"
              onPointerMove={moveTo}
              onPointerUp={end}
              onPointerCancel={end}
            >
              <img
                src={room}
                alt="Your room"
                className="block max-h-[62vh] max-w-full lg:max-h-[78vh]"
                draggable={false}
              />
              {photo && (
                <div
                  className="absolute cursor-move"
                  style={{
                    left: `${place.cx * 100}%`,
                    top: `${place.cy * 100}%`,
                    width: `${place.w * 100}%`,
                    aspectRatio: String(ratio),
                    transform: `translate(-50%, -50%) rotate(${place.rotate}deg)`,
                  }}
                  onPointerDown={begin('move')}
                >
                  <img
                    src={photo}
                    alt={productName}
                    draggable={false}
                    onLoad={(e) => {
                      const i = e.currentTarget;
                      if (i.naturalWidth)
                        setRatio(i.naturalWidth / i.naturalHeight);
                    }}
                    className="h-full w-full object-contain"
                    style={{
                      transform: place.flip ? 'scaleX(-1)' : undefined,
                      mixBlendMode: blend ? 'multiply' : 'normal',
                    }}
                  />
                  <span className="pointer-events-none absolute inset-0 rounded border border-dashed border-white/80" />
                  <span
                    onPointerDown={begin('size')}
                    className="absolute -bottom-2.5 -right-2.5 h-6 w-6 cursor-nwse-resize rounded-full border-2 border-white bg-brand shadow"
                    title="Drag to resize"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        {/* Controls */}
        <div className="max-h-[40vh] shrink-0 space-y-4 overflow-y-auto bg-white p-4 lg:max-h-none lg:w-72">
          {photos.length > 1 && (
            <div>
              <p className="mb-1.5 text-xs font-bold uppercase tracking-wider text-ink">
                Photo
              </p>
              <div className="flex flex-wrap gap-2">
                {photos.map((ph) => (
                  <button
                    key={ph.url}
                    onClick={() => setPhoto(ph.url)}
                    title={ph.label}
                    aria-pressed={photo === ph.url}
                    className={`h-14 w-14 overflow-hidden rounded-lg border-2 bg-canvas ${photo === ph.url ? 'border-brand' : 'border-line'}`}
                  >
                    <img
                      src={ph.url}
                      alt={ph.label}
                      className="h-full w-full object-contain"
                    />
                  </button>
                ))}
              </div>
            </div>
          )}

          <label className="block text-xs font-semibold text-ink-soft">
            Size
            <input
              type="range"
              min={5}
              max={150}
              value={Math.round(place.w * 100)}
              onChange={(e) =>
                setPlace((p) => ({...p, w: Number(e.target.value) / 100}))
              }
              className="mt-1 w-full accent-brand"
              disabled={!room}
            />
          </label>
          <label className="block text-xs font-semibold text-ink-soft">
            Turn
            <input
              type="range"
              min={-30}
              max={30}
              value={place.rotate}
              onChange={(e) =>
                setPlace((p) => ({...p, rotate: Number(e.target.value)}))
              }
              className="mt-1 w-full accent-brand"
              disabled={!room}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              className={`${btn.outline} !px-3 !py-2`}
              disabled={!room}
              onClick={() => setPlace((p) => ({...p, flip: !p.flip}))}
            >
              <FlipHorizontal2 size={15} /> Flip
            </button>
            <button
              className={`${btn.outline} !px-3 !py-2`}
              disabled={!room}
              onClick={() => setPlace(START)}
            >
              <RotateCcw size={15} /> Reset
            </button>
          </div>
          <label className="flex items-start gap-2 text-sm text-ink-soft">
            <input
              type="checkbox"
              checked={blend}
              onChange={(e) => setBlend(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-brand"
            />
            <span>
              Hide white background
              <span className="block text-xs text-ink-faint">
                Best for photos on a white backdrop
              </span>
            </span>
          </label>
          <p className="text-xs text-ink-faint">
            Drag the piece to move it. Drag the round corner to resize.
          </p>

          <div className="space-y-2 border-t border-line pt-4">
            {room && (
              <>
                <button
                  className={`${btn.outline} w-full`}
                  onClick={() => fileRef.current?.click()}
                >
                  <ImagePlus size={16} /> Change room photo
                </button>
                <button className={`${btn.outline} w-full`} onClick={save}>
                  <Download size={16} /> Save picture
                </button>
              </>
            )}
            {onAddToBag && (
              <button className={`${btn.primary} w-full`} onClick={onAddToBag}>
                <ShoppingBag size={16} /> Add to bag
              </button>
            )}
          </div>
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          pickFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={(e) => {
          pickFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
    </div>
  );
}
