import {BrowserMultiFormatReader, IScannerControls} from '@zxing/browser';
import {CameraOff, Loader2} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';

/** Short beep and buzz so the person scanning knows it was read without looking */
export const scanFeedback = (ok = true) => {
  try {
    const ctx = new (window.AudioContext ||
      (window as unknown as {webkitAudioContext: typeof AudioContext})
        .webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.frequency.value = ok ? 1400 : 300;
    gain.gain.value = 0.15;
    osc.connect(gain).connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + (ok ? 0.09 : 0.3));
    osc.onended = () => ctx.close();
  } catch {
    // no sound available
  }
  navigator.vibrate?.(ok ? 60 : [80, 60, 80]);
};

/**
 * Live camera scanner for labels: QR codes and CODE128 barcodes. Uses the
 * back camera on phones. The same code is ignored for `repeatMs` so one
 * label held in front of the camera counts once; scan it again after that
 * to count another piece.
 */
export default function CameraScanner({
  onCode,
  paused = false,
  repeatMs = 1500,
}: {
  onCode: (code: string) => void;
  paused?: boolean;
  repeatMs?: number;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const last = useRef<{code: string; at: number}>({code: '', at: 0});
  const pausedRef = useRef(paused);
  const onCodeRef = useRef(onCode);
  const [state, setState] = useState<'starting' | 'live' | 'error'>('starting');
  const [error, setError] = useState('');
  pausedRef.current = paused;
  onCodeRef.current = onCode;

  useEffect(() => {
    let controls: IScannerControls | undefined;
    let cancelled = false;
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setState('error');
      setError(
        'The camera needs a secure (https) address. Type or use a scanner gun meanwhile.',
      );
      return;
    }
    const reader = new BrowserMultiFormatReader();
    reader
      .decodeFromConstraints(
        {video: {facingMode: {ideal: 'environment'}}},
        videoRef.current!,
        (result) => {
          if (!result || pausedRef.current) return;
          const code = result.getText().trim();
          const now = Date.now();
          if (code === last.current.code && now - last.current.at < repeatMs)
            return;
          last.current = {code, at: now};
          onCodeRef.current(code);
        },
      )
      .then((c) => {
        if (cancelled) c.stop();
        else {
          controls = c;
          setState('live');
        }
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setState('error');
        setError(
          e instanceof Error && e.name === 'NotAllowedError'
            ? 'Camera permission was refused. Allow the camera for this site and reopen the scanner.'
            : 'No camera could be opened on this device.',
        );
      });
    return () => {
      cancelled = true;
      controls?.stop();
    };
  }, [repeatMs]);

  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg bg-black">
      <video
        ref={videoRef}
        className="h-full w-full object-cover"
        muted
        playsInline
      />
      {state === 'live' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            className={`h-1/2 w-3/4 rounded-lg border-2 ${paused ? 'border-white/30' : 'border-brass'} shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]`}
          />
        </div>
      )}
      {state === 'starting' && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white">
          <Loader2 size={16} className="animate-spin" /> Opening camera…
        </div>
      )}
      {state === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-sm text-white">
          <CameraOff size={22} /> {error}
        </div>
      )}
    </div>
  );
}
