import type {
  CroppedPhotoPayload,
  SupportedPhotoMimeType,
} from '../types/overtime';

export const SUPPORTED_PHOTO_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const PHOTO_ACCEPT_ATTRIBUTE =
  'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

export const MAX_CANVAS_OUTPUT_PX = 4096;
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024; // 15 MB
export const PHOTO_CHUNK_BYTES = 750_000;
export const MAX_PHOTO_CHUNKS = 22;

const EXTENSION_MIME_MAP: Record<string, SupportedPhotoMimeType> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

function clamp(value: number, min: number, max: number): number {
  const clamped = Math.min(max, Math.max(min, value));
  return clamped === 0 ? 0 : clamped;
}

export function resolveSupportedImageMimeType(
  file: Pick<File, 'type' | 'name'>,
): SupportedPhotoMimeType | null {
  const normalizedType = file.type.trim().toLowerCase();
  if (normalizedType === 'image/jpeg' || normalizedType === 'image/jpg') {
    return 'image/jpeg';
  }
  if (normalizedType === 'image/png') {
    return 'image/png';
  }
  if (normalizedType === 'image/webp') {
    return 'image/webp';
  }
  // Only fall back to filename extension when the browser leaves MIME type empty.
  if (normalizedType !== '') {
    return null;
  }
  const name = file.name.trim().toLowerCase();
  const dotIdx = name.lastIndexOf('.');
  if (dotIdx === -1) return null;
  return EXTENSION_MIME_MAP[name.slice(dotIdx)] ?? null;
}

export function isSupportedImageFile(
  file: Pick<File, 'type' | 'name'>,
): boolean {
  return resolveSupportedImageMimeType(file) !== null;
}

export function computeBaseScale(
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
): number {
  if (naturalWidth <= 0 || naturalHeight <= 0 || viewportSize <= 0) {
    return 1;
  }
  return Math.max(viewportSize / naturalWidth, viewportSize / naturalHeight);
}

export function clampCropOffset(
  offset: { x: number; y: number },
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
  zoom: number,
): { x: number; y: number } {
  const baseScale = computeBaseScale(naturalWidth, naturalHeight, viewportSize);
  const displayScale = baseScale * zoom;
  const dispW = naturalWidth * displayScale;
  const dispH = naturalHeight * displayScale;
  const maxX = Math.max(0, (dispW - viewportSize) / 2);
  const maxY = Math.max(0, (dispH - viewportSize) / 2);
  return {
    x: clamp(offset.x, -maxX, maxX),
    y: clamp(offset.y, -maxY, maxY),
  };
}

export function scaleOffsetForZoom(
  offset: { x: number; y: number },
  prevZoom: number,
  nextZoom: number,
  naturalWidth: number,
  naturalHeight: number,
  viewportSize: number,
): { x: number; y: number } {
  const ratio = prevZoom > 0 ? nextZoom / prevZoom : 1;
  return clampCropOffset(
    { x: offset.x * ratio, y: offset.y * ratio },
    naturalWidth,
    naturalHeight,
    viewportSize,
    nextZoom,
  );
}

export function computeSourceCropRect(params: {
  naturalWidth: number;
  naturalHeight: number;
  viewportSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
}): { sx: number; sy: number; sSize: number } {
  const { naturalWidth, naturalHeight, viewportSize, zoom, offsetX, offsetY } =
    params;
  const baseScale = computeBaseScale(naturalWidth, naturalHeight, viewportSize);
  const displayScale = baseScale * zoom;
  const dispW = naturalWidth * displayScale;
  const dispH = naturalHeight * displayScale;
  const sSize = Math.min(naturalWidth, naturalHeight, viewportSize / displayScale);

  const rawSx = ((dispW - viewportSize) / 2 - offsetX) / displayScale;
  const rawSy = ((dispH - viewportSize) / 2 - offsetY) / displayScale;

  return {
    sx: clamp(rawSx, 0, Math.max(0, naturalWidth - sSize)),
    sy: clamp(rawSy, 0, Math.max(0, naturalHeight - sSize)),
    sSize,
  };
}

export function splitBytesIntoChunks(
  bytes: Uint8Array,
  chunkSize = PHOTO_CHUNK_BYTES,
): Uint8Array[] {
  if (bytes.byteLength === 0) return [];
  const chunks: Uint8Array[] = [];
  for (let offset = 0; offset < bytes.byteLength; offset += chunkSize) {
    chunks.push(bytes.slice(offset, Math.min(offset + chunkSize, bytes.byteLength)));
  }
  return chunks;
}

export function concatByteChunks(chunks: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const chunk of chunks) {
    total += chunk.byteLength;
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: SupportedPhotoMimeType,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode cropped image.'));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality,
    );
  });
}

function normalizeEncodedMimeType(
  rawType: string,
  fallback: SupportedPhotoMimeType,
): SupportedPhotoMimeType {
  const normalized = rawType.trim().toLowerCase();
  if (normalized === 'image/jpeg' || normalized === 'image/jpg') {
    return 'image/jpeg';
  }
  if (normalized === 'image/png') {
    return 'image/png';
  }
  if (normalized === 'image/webp') {
    return 'image/webp';
  }
  return fallback;
}

export async function renderCroppedPhotoBlob(
  img: HTMLImageElement,
  cropRect: { sx: number; sy: number; sSize: number },
  preferredMimeType: SupportedPhotoMimeType,
): Promise<CroppedPhotoPayload> {
  const outSize = Math.max(
    1,
    Math.min(MAX_CANVAS_OUTPUT_PX, Math.round(cropRect.sSize)),
  );
  const canvas = document.createElement('canvas');
  canvas.width = outSize;
  canvas.height = outSize;

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is not available.');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const encode = async (
    targetMime: SupportedPhotoMimeType,
  ): Promise<{ blob: Blob; mimeType: SupportedPhotoMimeType }> => {
    ctx.clearRect(0, 0, outSize, outSize);
    if (targetMime === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, outSize, outSize);
    }
    ctx.drawImage(
      img,
      cropRect.sx,
      cropRect.sy,
      cropRect.sSize,
      cropRect.sSize,
      0,
      0,
      outSize,
      outSize,
    );
    const quality = targetMime === 'image/png' ? undefined : 0.95;
    const blob = await canvasToBlob(canvas, targetMime, quality);
    const actualMime = normalizeEncodedMimeType(blob.type, targetMime);
    return { blob, mimeType: actualMime };
  };

  let result = await encode(preferredMimeType);

  if (preferredMimeType === 'image/png' && result.blob.size > MAX_PHOTO_BYTES) {
    const webpResult = await encode('image/webp');
    if (webpResult.mimeType === 'image/webp') {
      result = webpResult;
    } else {
      result = await encode('image/jpeg');
    }
  }

  if (result.blob.size > MAX_PHOTO_BYTES) {
    throw new Error(
      'Cropped image exceeds the 15 MB storage limit. Please zoom in or choose a smaller image.',
    );
  }

  if (!SUPPORTED_PHOTO_MIME_TYPES.includes(result.mimeType)) {
    throw new Error('Unsupported encoded image format.');
  }

  return {
    blob: result.blob,
    mimeType: result.mimeType,
    width: outSize,
    height: outSize,
  };
}
