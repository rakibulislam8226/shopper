import { Button } from '@components/ui/Button';
import { CloseIcon } from '@components/ui/icons';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

import i18n from '@/i18n';

/** The same code seen again within this window is the same item still in view. */
const REPEAT_GUARD_MS = 2000;
const SCAN_INTERVAL_MS = 200;

function cameraErrorMessage(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') return i18n.t('sales:camera.blocked');
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return i18n.t('sales:camera.notFound');
  if (name === 'NotReadableError') return i18n.t('sales:camera.inUse');
  return i18n.t('sales:camera.unable');
}

/**
 * Live camera QR scanner. Keeps scanning after each read so several items can
 * be scanned in a row; `onScan` gets each new code once.
 */
export function QrCameraScanner({
  onScan,
  onClose,
}: {
  onScan: (value: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('sales');
  const videoRef = useRef<HTMLVideoElement>(null);
  const onScanRef = useRef(onScan);
  const [error, setError] = useState<string | null>(null);
  const [starting, setStarting] = useState(true);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = { value: '', at: 0 };

    const start = async () => {
      if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new Error(i18n.t('sales:camera.secure'));
      }
      const [{ createQrDetector }, media] = await Promise.all([
        import('@lib/qrDetector'),
        navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        }),
      ]);
      stream = media;
      const video = videoRef.current;
      if (stopped || !video) return;
      video.srcObject = media;
      await video.play();
      const detector = createQrDetector();
      setStarting(false);

      const tick = async () => {
        if (stopped) return;
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          try {
            const [code] = await detector.detect(video);
            const value = code?.rawValue;
            if (value) {
              const now = Date.now();
              // Held in view, a code keeps refreshing `last` and fires once.
              if (value !== last.value || now - last.at > REPEAT_GUARD_MS) onScanRef.current(value);
              last = { value, at: now };
            }
          } catch {
            // A frame that fails to decode is normal; try the next one.
          }
        }
        if (!stopped) timer = setTimeout(() => void tick(), SCAN_INTERVAL_MS);
      };
      void tick();
    };

    start().catch((err: unknown) => {
      if (stopped) return;
      setStarting(false);
      setError(
        err instanceof Error && !(err instanceof DOMException)
          ? err.message
          : cameraErrorMessage(err),
      );
    });

    return () => {
      stopped = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  return (
    <div className="relative overflow-hidden rounded-xl border border-edge-strong bg-black">
      <video
        ref={videoRef}
        muted
        playsInline
        className="mx-auto aspect-video max-h-72 w-full object-cover"
      />
      {!error && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-40 w-40 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" />
        </div>
      )}
      {(starting || error) && (
        <p className="absolute inset-x-0 top-1/2 -translate-y-1/2 px-6 text-center text-sm text-white">
          {error ?? t('camera.starting')}
        </p>
      )}
      <Button
        type="button"
        variant="secondary"
        size="icon"
        aria-label={t('camera.close')}
        onClick={onClose}
        className="absolute top-2 right-2"
      >
        <CloseIcon className="h-4 w-4" />
      </Button>
    </div>
  );
}
