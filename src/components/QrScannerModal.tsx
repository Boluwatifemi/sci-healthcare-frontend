'use client';

import { BrowserQRCodeReader } from '@zxing/browser';
import { useEffect, useRef, useState } from 'react';
import { Button, Modal } from '@/components/ui';
import {
  normalisePresenceCode,
  parsePresenceQrPayload,
} from '@/lib/presence-proof';
import {
  createRepeatGuard,
  SCAN_BATCH_LIMIT,
  type BatchAddResult,
} from '@/lib/scan-batch';
import { useLocaleContext } from '@/i18n/LocaleContext';

/**
 * The shape of the browser's `BarcodeDetector`, which TypeScript's DOM lib does
 * not declare yet. Declaring it once here is what keeps `(window as any)` out
 * of the scanner.
 */
type BarcodeDetectorLike = {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
};

type BarcodeDetectorCtor = new (options: {
  formats: string[];
}) => BarcodeDetectorLike;

type CameraFacingMode = 'environment' | 'user';
type TrackCapabilitiesWithTorch = MediaTrackCapabilities & { torch?: boolean };
type TrackWithTorch = MediaStreamTrack & {
  getCapabilities?: () => TrackCapabilitiesWithTorch;
  applyConstraints: (constraints: {
    advanced: Array<MediaTrackConstraintSet & { torch: boolean }>;
  }) => Promise<void>;
};

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScan: (voucherId: string, presenceSecret?: string) => void;
  /**
   * Offers batch scanning (#491): the clerk can keep the camera open and queue
   * each voucher with `onAdd` instead of opening it with `onScan`.
   */
  batch?: {
    ids: readonly string[];
    onAdd: (voucherId: string, presenceSecret?: string) => BatchAddResult;
    onRemove: (voucherId: string) => void;
    onReview: () => void;
  };
}

/**
 * Parses raw scanned data into a valid voucher ID.
 * Supports:
 * - Direct voucher ID (e.g. "42", "#42")
 * - URL path (e.g. "https://example.com/vouchers/42", "/vouchers/42?contract=...")
 * - JSON payload (e.g. {"id":"42", ...})
 */
export function extractVoucherId(scanned: string): string | null {
  const trimmed = scanned.trim();
  if (!trimmed) return null;

  // Case 0: a patient pass carrying a presence code (#285).
  const presence = parsePresenceQrPayload(trimmed);
  if (presence) return presence.voucherId;

  // Case 1: JSON payload
  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && (parsed.id || parsed.voucherId)) {
        return String(parsed.id || parsed.voucherId).replace(/^#/, '');
      }
    } catch {
      // not JSON
    }
  }

  // Case 2: URL containing /vouchers/:id
  const urlMatch = trimmed.match(/\/vouchers\/([a-zA-Z0-9_-]+)/);
  if (urlMatch && urlMatch[1]) {
    return urlMatch[1];
  }

  // Case 3: Simple numeric or alphanumeric ID e.g. "123", "#123"
  const cleanId = trimmed.replace(/^#/, '');
  if (/^[a-zA-Z0-9_-]+$/.test(cleanId)) {
    return cleanId;
  }

  return null;
}

/** The presence code in a scanned patient pass, if it carried one (#285). */
export function extractPresenceSecret(scanned: string): string | null {
  return parsePresenceQrPayload(scanned)?.secret ?? null;
}

export type ManualEntry =
  | { ok: true; voucherId: string; presenceSecret?: string }
  | { ok: false; error: 'voucher' | 'presenceCode' };

/**
 * What a clerk typed when the camera could not read the pass (#490): the
 * voucher number (or a pasted link or pass payload) and, if the voucher needs
 * one, the presence code printed under the patient's QR. A pasted pass
 * payload already carries its code and wins over the separate field.
 */
export function parseManualEntry(
  voucherInput: string,
  presenceInput = '',
): ManualEntry {
  const voucherId = extractVoucherId(voucherInput);
  if (!voucherId) return { ok: false, error: 'voucher' };
  const fromPass = extractPresenceSecret(voucherInput);
  if (fromPass) return { ok: true, voucherId, presenceSecret: fromPass };
  if (!presenceInput.trim()) return { ok: true, voucherId };
  const code = normalisePresenceCode(presenceInput);
  return code
    ? { ok: true, voucherId, presenceSecret: code }
    : { ok: false, error: 'presenceCode' };
}

type BatchFeedback = { result: BatchAddResult; voucherId: string };

/**
 * Camera QR scanner modal: the native BarcodeDetector where available, with a
 * ZXing fallback (#4), and a typed fallback for the same flow (#490).
 * Works offline once loaded.
 *
 * With `batch`, a clerk can switch to batch scanning (#491): the camera stays
 * open and each pass is queued instead of opened, for review afterwards.
 */
export function QrScannerModal({
  open,
  onClose,
  onScan,
  batch,
}: QrScannerModalProps) {
  const { t } = useLocaleContext();
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const manualInputRef = useRef<HTMLInputElement>(null);

  const [hasCamera, setHasCamera] = useState<boolean | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualInput, setManualInput] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [manualError, setManualError] = useState<Extract<
    ManualEntry,
    { ok: false }
  > | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [feedback, setFeedback] = useState<BatchFeedback | null>(null);

  // The camera loop reads the latest callbacks through refs, so a parent
  // re-render (every queued scan re-renders it) does not restart the camera.
  const onScanRef = useRef(onScan);
  const batchRef = useRef(batch);
  const batchModeRef = useRef(batchMode);
  useEffect(() => {
    onScanRef.current = onScan;
    batchRef.current = batch;
    batchModeRef.current = batchMode;
  });

  function addToBatch(voucherId: string, presenceSecret?: string) {
    const current = batchRef.current;
    if (!current) return;
    const result = current.onAdd(voucherId, presenceSecret);
    setFeedback({ result, voucherId });
    if (result === 'added') navigator.vibrate?.(60);
  }
  // Stable for the camera effect, which must only depend on `open` and the camera.
  const addToBatchRef = useRef(addToBatch);
  useEffect(() => {
    addToBatchRef.current = addToBatch;
  });

  const [facingMode, setFacingMode] =
    useState<CameraFacingMode>('environment');
  const [canSwitchCamera, setCanSwitchCamera] = useState(false);
  const [cameraDevices, setCameraDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string | null>(null);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchEnabled, setTorchEnabled] = useState(false);
  const [torchError, setTorchError] = useState<string | null>(null);

  // Forget the previous session's camera and torch state when the modal
  // closes, and start every new stream (opening, or switching camera) from a
  // clean slate. Adjusted during render, React's pattern for resetting state
  // on a prop change, so it does not cascade through the stream effect.
  const streamKey = open ? `${facingMode}|${selectedCameraId ?? ''}` : null;
  const [lastStreamKey, setLastStreamKey] = useState(streamKey);
  if (streamKey !== lastStreamKey) {
    setLastStreamKey(streamKey);
    setCanSwitchCamera(false);
    setTorchAvailable(false);
    if (streamKey !== null) {
      setHasCamera(null);
    } else {
      setCameraDevices([]);
      setSelectedCameraId(null);
      setTorchEnabled(false);
      setTorchError(null);
    }
  }

  // Start camera stream when modal opens
  useEffect(() => {
    function stopCamera() {
      if (animationFrameRef.current !== null) {
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }

    if (!open) {
      stopCamera();
      return;
    }

    let active = true;
    const isRepeat = createRepeatGuard();

    /** Handles a decoded code; true when scanning is finished. */
    function handleDetected(rawValue: string): boolean {
      const id = extractVoucherId(rawValue);
      if (!id) return false;
      const secret = extractPresenceSecret(rawValue) ?? undefined;
      if (batchModeRef.current && batchRef.current) {
        // Keep the camera running; a pass held in view counts once.
        if (isRepeat(rawValue, performance.now())) {
          addToBatchRef.current(id, secret);
        }
        return false;
      }
      stopCamera();
      onScanRef.current(id, secret);
      return true;
    }

    function startScanning() {
      const BarcodeDetectorClass =
        typeof window !== 'undefined'
          ? (window as Window & { BarcodeDetector?: BarcodeDetectorCtor })
              .BarcodeDetector
          : undefined;
      let detector: BarcodeDetectorLike | null = null;

      if (BarcodeDetectorClass) {
        try {
          detector = new BarcodeDetectorClass({ formats: ['qr_code'] });
        } catch {
          detector = null;
        }
      }

      const zxing = new BrowserQRCodeReader();
      const scanFrame = async () => {
        if (!active) return;
        const video = videoRef.current;
        if (!video || video.readyState !== video.HAVE_ENOUGH_DATA) {
          animationFrameRef.current = requestAnimationFrame(scanFrame);
          return;
        }

        let decoded: string | null = null;

        // Try native BarcodeDetector first
        if (detector) {
          try {
            const barcodes = await detector.detect(video);
            decoded = barcodes[0]?.rawValue || null;
          } catch {
            // Fall through to the ZXing fallback
          }
        }

        // Fallback: draw the frame to a canvas and decode it with ZXing, the
        // QR library the app already uses for patient backups.
        const canvas = canvasRef.current;
        if (!decoded && canvas) {
          const width = video.videoWidth;
          const height = video.videoHeight;
          if (width > 0 && height > 0) {
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d', { willReadFrequently: true });
            if (ctx) {
              ctx.drawImage(video, 0, 0, width, height);
              try {
                decoded = zxing.decodeFromCanvas(canvas).getText() || null;
              } catch {
                // No QR code in this frame; keep scanning.
              }
            }
          }
        }

        if (!active) return;
        if (decoded && handleDetected(decoded)) return;
        animationFrameRef.current = requestAnimationFrame(scanFrame);
      };

      animationFrameRef.current = requestAnimationFrame(scanFrame);
    }

    async function startCamera() {
      setCameraError(null);
      setTorchError(null);
      setTorchEnabled(false);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setHasCamera(false);
        setCameraError('Camera access is not supported by your browser.');
        return;
      }

      try {
        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: {
              ...(selectedCameraId
                ? { deviceId: { exact: selectedCameraId } }
                : { facingMode: { ideal: facingMode } }),
              width: { ideal: 640 },
              height: { ideal: 480 },
            },
            audio: false,
          });
        } catch (err) {
          if (
            active &&
            selectedCameraId &&
            err instanceof Error &&
            (err.name === 'OverconstrainedError' ||
              err.name === 'NotFoundError')
          ) {
            setSelectedCameraId(null);
            return;
          }
          throw err;
        }

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        setHasCamera(true);
        const track = stream.getVideoTracks()[0] as TrackWithTorch | undefined;
        try {
          const capabilities = track?.getCapabilities?.() as
            | TrackCapabilitiesWithTorch
            | undefined;
          setTorchAvailable(capabilities?.torch === true);
        } catch {
          setTorchAvailable(false);
        }

        try {
          if (typeof navigator.mediaDevices.enumerateDevices === 'function') {
            const devices = await navigator.mediaDevices.enumerateDevices();
            if (active) {
              const cameras = devices.filter(
                (device) => device.kind === 'videoinput',
              );
              setCameraDevices(cameras);
              setCanSwitchCamera(cameras.length > 1);
            }
          }
        } catch {
          if (active) {
            setCameraDevices([]);
            setCanSwitchCamera(false);
          }
        }

        if (!active) return;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          await videoRef.current.play();
          startScanning();
        }
      } catch (err) {
        if (!active) return;
        setHasCamera(false);
        setCanSwitchCamera(false);
        setCameraDevices([]);
        setTorchAvailable(false);
        const msg =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Camera permission was denied. You can enter the voucher ID manually below.'
              : err.message
            : 'Unable to access camera.';
        setCameraError(msg);
      }
    }

    void startCamera();

    return () => {
      active = false;
      stopCamera();
    };
  }, [open, facingMode, selectedCameraId]);

  function switchCamera() {
    const currentId =
      selectedCameraId ??
      streamRef.current?.getVideoTracks()[0]?.getSettings().deviceId;
    const currentIndex = cameraDevices.findIndex(
      (device) => device.deviceId === currentId,
    );
    const next = cameraDevices[(currentIndex + 1) % cameraDevices.length];
    if (next?.deviceId) {
      setSelectedCameraId(next.deviceId);
      return;
    }
    setFacingMode((current) =>
      current === 'environment' ? 'user' : 'environment',
    );
  }

  async function toggleTorch() {
    const track = streamRef.current?.getVideoTracks()[0] as
      | TrackWithTorch
      | undefined;
    if (!track || !torchAvailable) return;

    const next = !torchEnabled;
    try {
      await track.applyConstraints({ advanced: [{ torch: next }] });
      setTorchEnabled(next);
      setTorchError(null);
    } catch {
      setTorchError(t('scanner.torchUnavailable'));
    }
  }

  function handleManualSubmit(e: React.FormEvent) {
    e.preventDefault();
    const entry = parseManualEntry(manualInput, manualCode);
    if (!entry.ok) {
      setManualError(entry);
      return;
    }
    setManualError(null);
    setManualInput('');
    setManualCode('');
    if (batchMode && batch) {
      addToBatch(entry.voucherId, entry.presenceSecret);
      manualInputRef.current?.focus();
      return;
    }
    onScan(entry.voucherId, entry.presenceSecret);
  }

  const batchIds = batch?.ids ?? [];
  const inBatch = batchMode && batch !== undefined;

  return (
    <Modal open={open} onClose={onClose} title={t('scanner.title')}>
      {/* Scrolls on a small phone, where the camera, the form and the batch do
          not fit at once. The side padding keeps focus rings from clipping. */}
      <div className="-mx-1 max-h-[calc(100dvh-7rem)] space-y-4 overflow-y-auto px-1 pb-1">
        <p className="text-xs text-[var(--color-ink-soft)]">
          {inBatch
            ? t('scanDesk.batchInstructions')
            : t('scanner.instructions')}
        </p>

        {batch && (
          <label className="flex items-start gap-2 text-xs">
            <input
              type="checkbox"
              checked={batchMode}
              onChange={(e) => {
                setBatchMode(e.target.checked);
                setFeedback(null);
              }}
              className="mt-0.5"
            />
            <span>
              <span className="font-medium">{t('scanDesk.batchToggle')}</span>{' '}
              <span className="text-[var(--color-ink-soft)]">
                {t('scanDesk.batchToggleHint')}
              </span>
            </span>
          </label>
        )}

        {/* Video Scanner Area */}
        <div className="relative mx-auto flex aspect-square w-full max-w-xs items-center justify-center overflow-hidden rounded-xl border-2 border-dashed border-[var(--color-line)] bg-black">
          <video
            ref={videoRef}
            className={`h-full w-full object-cover ${hasCamera ? '' : 'hidden'}`}
            muted
          />
          <canvas ref={canvasRef} className="hidden" />

          {/* Target Scanning Overlay */}
          {hasCamera && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-44 w-44 rounded-lg border-2 border-[var(--color-brand)] bg-transparent shadow-[0_0_0_9999px_rgba(0,0,0,0.3)]" />
            </div>
          )}

          {hasCamera && (canSwitchCamera || torchAvailable) && (
            <div className="absolute inset-x-2 bottom-2 z-10 flex justify-center gap-2">
              {canSwitchCamera && (
                <Button
                  type="button"
                  variant="ghost"
                  className="bg-white/95 px-3 py-1.5 text-xs text-slate-900"
                  onClick={switchCamera}
                >
                  {t('scanner.switchCamera')}
                </Button>
              )}
              {torchAvailable && (
                <Button
                  type="button"
                  variant="ghost"
                  className="bg-white/95 px-3 py-1.5 text-xs text-slate-900"
                  aria-pressed={torchEnabled}
                  onClick={() => void toggleTorch()}
                >
                  {torchEnabled ? t('scanner.torchOff') : t('scanner.torchOn')}
                </Button>
              )}
            </div>
          )}

          {hasCamera === false && (
            <div className="space-y-2 p-4 text-center text-xs text-white">
              <p>{cameraError || t('scanner.cameraUnavailable')}</p>
            </div>
          )}

          {hasCamera === null && (
            <div className="animate-pulse text-xs text-white/70 motion-reduce:animate-none">
              {t('scanner.requestingCamera')}
            </div>
          )}
        </div>
        {torchError && (
          <p role="alert" className="text-xs text-[var(--color-danger)]">
            {torchError}
          </p>
        )}

        {inBatch && (
          <p
            role="status"
            aria-live="polite"
            className="min-h-4 text-xs font-medium"
          >
            {feedback &&
              t(`scanDesk.batch.${feedback.result}`, {
                id: feedback.voucherId,
                max: SCAN_BATCH_LIMIT,
              })}
          </p>
        )}

        {/* Manual Fallback Input (#490) */}
        <form
          onSubmit={handleManualSubmit}
          noValidate
          className="space-y-2 border-t border-[var(--color-line)] pt-2"
        >
          <label
            htmlFor="manual-voucher-id"
            className="block text-xs font-medium text-[var(--color-ink-soft)]"
          >
            {t('scanner.manualPrompt')}
          </label>
          <input
            ref={manualInputRef}
            id="manual-voucher-id"
            type="text"
            autoComplete="off"
            value={manualInput}
            onChange={(e) => {
              setManualInput(e.target.value);
              setManualError(null);
            }}
            placeholder={t('scanner.manualPlaceholder')}
            aria-invalid={manualError?.error === 'voucher'}
            aria-describedby={manualError ? 'manual-entry-error' : undefined}
            className="mono w-full rounded-lg border border-[var(--color-line)] px-3 py-1.5 text-sm text-[var(--color-ink)]"
          />
          <label
            htmlFor="manual-presence-code"
            className="block text-xs font-medium text-[var(--color-ink-soft)]"
          >
            {t('scanDesk.manualCodePrompt')}
          </label>
          <div className="flex gap-2">
            <input
              id="manual-presence-code"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={manualCode}
              onChange={(e) => {
                setManualCode(e.target.value);
                setManualError(null);
              }}
              placeholder={t('voucher.presenceCodePlaceholder')}
              aria-invalid={manualError?.error === 'presenceCode'}
              aria-describedby={manualError ? 'manual-entry-error' : undefined}
              className="mono min-w-0 flex-1 rounded-lg border border-[var(--color-line)] px-3 py-1.5 text-sm text-[var(--color-ink)]"
            />
            <Button
              type="submit"
              disabled={!manualInput.trim()}
              className="px-3 text-xs"
            >
              {inBatch ? t('scanDesk.addToBatch') : t('scanner.open')}
            </Button>
          </div>
          {manualError && (
            <p
              id="manual-entry-error"
              role="alert"
              className="text-xs text-[var(--color-danger)]"
            >
              {manualError.error === 'voucher'
                ? t('scanDesk.invalidVoucher')
                : t('scanDesk.invalidPresenceCode')}
            </p>
          )}
        </form>

        {inBatch && (
          <div className="space-y-2 border-t border-[var(--color-line)] pt-2">
            <p className="text-xs font-medium text-[var(--color-ink-soft)]">
              {t('scanDesk.batchCount', { count: batchIds.length })}
            </p>
            {batchIds.length > 0 && (
              <ul
                className="flex flex-wrap gap-1.5"
                aria-label={t('scanDesk.batchListLabel')}
              >
                {batchIds.map((id) => (
                  <li
                    key={id}
                    className="mono inline-flex items-center gap-1 rounded-full border border-[var(--color-line)] py-0.5 pr-1 pl-2 text-xs"
                  >
                    #{id}
                    <button
                      type="button"
                      onClick={() => batch.onRemove(id)}
                      aria-label={t('scanDesk.removeFromBatch', { id })}
                      className="rounded-full px-1 leading-none text-[var(--color-ink-soft)] hover:bg-[var(--color-canvas)] hover:text-[var(--color-ink)]"
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Button
              onClick={batch.onReview}
              disabled={batchIds.length === 0}
              className="w-full text-xs"
            >
              {t('scanDesk.reviewBatch', { count: batchIds.length })}
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
