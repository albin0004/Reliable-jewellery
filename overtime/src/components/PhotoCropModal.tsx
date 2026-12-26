import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  MAX_CANVAS_OUTPUT_PX,
  clampCropOffset,
  computeBaseScale,
  computeSourceCropRect,
  renderCroppedPhotoBlob,
  resolveSupportedImageMimeType,
  scaleOffsetForZoom,
} from '../lib/imageCrop';
import type { CroppedPhotoPayload } from '../types/overtime';

interface PhotoCropModalProps {
  file: File;
  title?: string;
  onCancel: () => void;
  onApply: (result: CroppedPhotoPayload) => Promise<void> | void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;

export function PhotoCropModal({
  file,
  title = 'Crop Profile Photo',
  onCancel,
  onApply,
}: PhotoCropModalProps) {
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [viewportSize, setViewportSize] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 400 ? 220 : 256,
  );

  const imgRef = useRef<HTMLImageElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{ distance: number; zoom: number } | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const naturalSizeRef = useRef(naturalSize);
  naturalSizeRef.current = naturalSize;
  const viewportSizeRef = useRef(viewportSize);
  viewportSizeRef.current = viewportSize;

  useEffect(() => {
    function handleResize() {
      setViewportSize(window.innerWidth < 400 ? 220 : 256);
    }
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    setNaturalSize(null);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);
    pointersRef.current.clear();
    pinchStartRef.current = null;
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !applying) {
        onCancel();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [applying, onCancel]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    function handleWheel(e: WheelEvent) {
      const size = naturalSizeRef.current;
      if (!size) return;
      e.preventDefault();
      const prevZoom = zoomRef.current;
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const nextZoom = Math.min(
        MAX_ZOOM,
        Math.max(MIN_ZOOM, Number((prevZoom * factor).toFixed(3))),
      );
      if (nextZoom === prevZoom) return;
      setZoom(nextZoom);
      setOffset((prev) =>
        scaleOffsetForZoom(
          prev,
          prevZoom,
          nextZoom,
          size.width,
          size.height,
          viewportSizeRef.current,
        ),
      );
    }

    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, []);

  const displayDimensions = useMemo(() => {
    if (!naturalSize) return null;
    const baseScale = computeBaseScale(
      naturalSize.width,
      naturalSize.height,
      viewportSize,
    );
    const scale = baseScale * zoom;
    return {
      width: naturalSize.width * scale,
      height: naturalSize.height * scale,
    };
  }, [naturalSize, viewportSize, zoom]);

  const currentCropOutputSize = useMemo(() => {
    if (!naturalSize) return null;
    const rect = computeSourceCropRect({
      naturalWidth: naturalSize.width,
      naturalHeight: naturalSize.height,
      viewportSize,
      zoom,
      offsetX: offset.x,
      offsetY: offset.y,
    });
    return Math.max(1, Math.min(MAX_CANVAS_OUTPUT_PX, Math.round(rect.sSize)));
  }, [naturalSize, viewportSize, zoom, offset.x, offset.y]);

  function applyZoomChange(nextRawZoom: number) {
    if (!naturalSize) return;
    const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, nextRawZoom));
    const prevZoom = zoom;
    setZoom(nextZoom);
    setOffset((prev) =>
      scaleOffsetForZoom(
        prev,
        prevZoom,
        nextZoom,
        naturalSize.width,
        naturalSize.height,
        viewportSize,
      ),
    );
  }

  function handleReset() {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  }

  function getPinchDistance(): number | null {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return null;
    return Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
  }

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (!naturalSize || applying) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setIsDragging(true);
    const dist = getPinchDistance();
    if (dist !== null && dist > 0) {
      pinchStartRef.current = { distance: dist, zoom: zoomRef.current };
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!naturalSize || !pointersRef.current.has(e.pointerId)) return;
    const prevPoint = pointersRef.current.get(e.pointerId)!;
    const dx = e.clientX - prevPoint.x;
    const dy = e.clientY - prevPoint.y;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2 && pinchStartRef.current) {
      const dist = getPinchDistance();
      if (dist !== null && pinchStartRef.current.distance > 0) {
        const ratio = dist / pinchStartRef.current.distance;
        applyZoomChange(pinchStartRef.current.zoom * ratio);
      }
      return;
    }

    setOffset((prev) =>
      clampCropOffset(
        { x: prev.x + dx, y: prev.y + dy },
        naturalSize.width,
        naturalSize.height,
        viewportSize,
        zoomRef.current,
      ),
    );
  }

  function handlePointerEnd(e: React.PointerEvent<HTMLDivElement>) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 0) {
      setIsDragging(false);
    }
  }

  async function handleConfirm() {
    if (!imgRef.current || !naturalSize || applying) return;
    const preferredMime = resolveSupportedImageMimeType(file);
    if (!preferredMime) {
      setError('Please select a JPG, PNG, or WebP image.');
      return;
    }

    setApplying(true);
    setError(null);
    try {
      const rect = computeSourceCropRect({
        naturalWidth: naturalSize.width,
        naturalHeight: naturalSize.height,
        viewportSize,
        zoom,
        offsetX: offset.x,
        offsetY: offset.y,
      });
      const payload = await renderCroppedPhotoBlob(
        imgRef.current,
        rect,
        preferredMime,
      );
      await onApply(payload);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to crop profile photo.',
      );
      setApplying(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]"
    >
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            <p className="text-xs text-slate-500">
              1:1 square crop · Original resolution preserved
            </p>
          </div>
          <button
            type="button"
            aria-label="Close crop modal"
            disabled={applying}
            onClick={onCancel}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-center space-y-4">
          <div
            ref={stageRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            style={{ width: viewportSize, height: viewportSize }}
            className="relative cursor-grab overflow-hidden rounded-xl bg-slate-950 select-none touch-none active:cursor-grabbing"
          >
            {imageUrl && (
              <img
                ref={imgRef}
                src={imageUrl}
                alt="Crop preview"
                decoding="async"
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                    setNaturalSize({
                      width: img.naturalWidth,
                      height: img.naturalHeight,
                    });
                    setZoom(1);
                    setOffset({ x: 0, y: 0 });
                    setError(null);
                  } else {
                    setError('Unable to read image dimensions.');
                  }
                }}
                onError={() => setError('Could not load the selected image.')}
                style={
                  displayDimensions
                    ? {
                        width: displayDimensions.width,
                        height: displayDimensions.height,
                        maxWidth: 'none',
                        maxHeight: 'none',
                        transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px))`,
                      }
                    : { opacity: 0 }
                }
                className="pointer-events-none absolute top-1/2 left-1/2 select-none"
              />
            )}

            {!naturalSize && !error && (
              <div className="absolute inset-0 flex items-center justify-center text-xs font-medium text-slate-300">
                Loading image...
              </div>
            )}

            {/* Circular preview mask overlay with dark surround */}
            <div className="pointer-events-none absolute inset-0 border border-dashed border-white/30" />
            <div className="pointer-events-none absolute inset-0 rounded-full border-2 border-white/95 shadow-[0_0_0_9999px_rgba(15,23,42,0.62)]" />

            {/* Subtle alignment crosshair while positioning */}
            {isDragging && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="h-5 w-px bg-white/45" />
                <div className="absolute h-px w-5 bg-white/45" />
              </div>
            )}
          </div>

          <div className="w-full space-y-2">
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Zoom out"
                disabled={!naturalSize || zoom <= MIN_ZOOM || applying}
                onClick={() => applyZoomChange(zoom - 0.15)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
              >
                <ZoomOut className="h-4 w-4" />
              </button>
              <input
                type="range"
                aria-label="Zoom level"
                min={MIN_ZOOM}
                max={MAX_ZOOM}
                step={0.01}
                value={zoom}
                disabled={!naturalSize || applying}
                onChange={(e) => applyZoomChange(Number(e.target.value))}
                className="h-1.5 w-full cursor-pointer accent-slate-900"
              />
              <button
                type="button"
                aria-label="Zoom in"
                disabled={!naturalSize || zoom >= MAX_ZOOM || applying}
                onClick={() => applyZoomChange(zoom + 0.15)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
              >
                <ZoomIn className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Reset crop position and zoom"
                disabled={!naturalSize || applying || (zoom === 1 && offset.x === 0 && offset.y === 0)}
                onClick={handleReset}
                className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
              <span>Drag to center face · Scroll or slide to zoom</span>
              {currentCropOutputSize !== null && (
                <span className="tabular-nums rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                  {currentCropOutputSize} × {currentCropOutputSize} px ({Math.round(zoom * 100)}%)
                </span>
              )}
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="w-full rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          <div className="flex w-full items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={applying}
              onClick={onCancel}
              className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!naturalSize || applying}
              onClick={() => void handleConfirm()}
              className="h-10 rounded-lg bg-slate-900 px-4 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {applying ? 'Applying...' : 'Save / Apply Crop'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
