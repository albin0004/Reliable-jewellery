import { describe, expect, it } from 'vitest';
import {
  PHOTO_CHUNK_BYTES,
  clampCropOffset,
  computeBaseScale,
  computeSourceCropRect,
  concatByteChunks,
  isSupportedImageFile,
  resolveSupportedImageMimeType,
  scaleOffsetForZoom,
  splitBytesIntoChunks,
} from './imageCrop';

describe('Image file validation', () => {
  it('accepts JPG, PNG, and WebP files by MIME type', () => {
    expect(
      resolveSupportedImageMimeType({ type: 'image/jpeg', name: 'a.bin' }),
    ).toBe('image/jpeg');
    expect(
      resolveSupportedImageMimeType({ type: 'image/jpg', name: 'a.bin' }),
    ).toBe('image/jpeg');
    expect(
      resolveSupportedImageMimeType({ type: 'image/png', name: 'a.bin' }),
    ).toBe('image/png');
    expect(
      resolveSupportedImageMimeType({ type: 'image/webp', name: 'a.bin' }),
    ).toBe('image/webp');
    expect(
      isSupportedImageFile({ type: 'image/jpeg', name: 'photo.jpg' }),
    ).toBe(true);
  });

  it('falls back to extension only when MIME type is empty', () => {
    expect(
      resolveSupportedImageMimeType({ type: '', name: 'avatar.JPG' }),
    ).toBe('image/jpeg');
    expect(
      resolveSupportedImageMimeType({ type: '', name: 'avatar.jpeg' }),
    ).toBe('image/jpeg');
    expect(
      resolveSupportedImageMimeType({ type: '', name: 'avatar.png' }),
    ).toBe('image/png');
    expect(
      resolveSupportedImageMimeType({ type: '', name: 'avatar.webp' }),
    ).toBe('image/webp');
  });

  it('rejects unsupported MIME types and extensions', () => {
    expect(
      resolveSupportedImageMimeType({ type: 'image/gif', name: 'anim.gif' }),
    ).toBeNull();
    expect(
      resolveSupportedImageMimeType({ type: 'image/svg+xml', name: 'a.svg' }),
    ).toBeNull();
    expect(
      resolveSupportedImageMimeType({ type: 'application/pdf', name: 'doc.pdf' }),
    ).toBeNull();
    expect(
      resolveSupportedImageMimeType({ type: '', name: 'photo.heic' }),
    ).toBeNull();
    expect(
      isSupportedImageFile({ type: 'image/gif', name: 'anim.gif' }),
    ).toBe(false);
  });
});

describe('1:1 square crop math & full-resolution coordinate mapping', () => {
  it('computes cover base scale so shortest side fills viewport', () => {
    // Landscape 4000x2000 into 256x256 -> scale = 256 / 2000 = 0.128
    expect(computeBaseScale(4000, 2000, 256)).toBeCloseTo(256 / 2000, 6);
    // Portrait 2000x4000 into 256x256 -> scale = 256 / 2000 = 0.128
    expect(computeBaseScale(2000, 4000, 256)).toBeCloseTo(256 / 2000, 6);
    // Square 1000x1000 into 256x256 -> scale = 0.256
    expect(computeBaseScale(1000, 1000, 256)).toBeCloseTo(0.256, 6);
  });

  it('centers 1:1 crop at native resolution without downscaling', () => {
    // Landscape 4000x2000 at zoom=1, offset=(0,0) -> centered 2000x2000 square at x=1000, y=0
    const landscape = computeSourceCropRect({
      naturalWidth: 4000,
      naturalHeight: 2000,
      viewportSize: 256,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(landscape.sSize).toBeCloseTo(2000, 5);
    expect(landscape.sx).toBeCloseTo(1000, 5);
    expect(landscape.sy).toBeCloseTo(0, 5);

    // Portrait 2000x4000 at zoom=1, offset=(0,0) -> centered 2000x2000 square at x=0, y=1000
    const portrait = computeSourceCropRect({
      naturalWidth: 2000,
      naturalHeight: 4000,
      viewportSize: 256,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(portrait.sSize).toBeCloseTo(2000, 5);
    expect(portrait.sx).toBeCloseTo(0, 5);
    expect(portrait.sy).toBeCloseTo(1000, 5);
  });

  it('clamps pan offsets to image bounds and maps zoomed crop accurately', () => {
    // Square 2000x2000 at zoom=1 has zero pan slack
    expect(clampCropOffset({ x: 50, y: -50 }, 2000, 2000, 256, 1)).toEqual({
      x: 0,
      y: 0,
    });

    // Landscape 4000x2000 in 256 viewport at zoom=1 has dispW=512, maxX = (512-256)/2 = 128, maxY = 0
    expect(clampCropOffset({ x: 999, y: 999 }, 4000, 2000, 256, 1)).toEqual({
      x: 128,
      y: 0,
    });

    // Panning all the way right (+128) reveals the left edge (sx = 0)
    const leftEdge = computeSourceCropRect({
      naturalWidth: 4000,
      naturalHeight: 2000,
      viewportSize: 256,
      zoom: 1,
      offsetX: 128,
      offsetY: 0,
    });
    expect(leftEdge.sx).toBeCloseTo(0, 5);
    expect(leftEdge.sSize).toBeCloseTo(2000, 5);

    // Zoom 2x on 2000x2000 square -> 1000x1000 source crop centered at (500, 500)
    const zoomed = computeSourceCropRect({
      naturalWidth: 2000,
      naturalHeight: 2000,
      viewportSize: 256,
      zoom: 2,
      offsetX: 0,
      offsetY: 0,
    });
    expect(zoomed.sSize).toBeCloseTo(1000, 5);
    expect(zoomed.sx).toBeCloseTo(500, 5);
    expect(zoomed.sy).toBeCloseTo(500, 5);
  });

  it('scales offset proportionally when zoom changes and clamps to new bounds', () => {
    // At zoom=2 on 2000x2000 in 256 viewport: disp=512, maxOffset=128
    // At zoom=2.5: disp=640, maxOffset=192
    const scaled = scaleOffsetForZoom(
      { x: 40, y: -20 },
      2,
      2.5,
      2000,
      2000,
      256,
    );
    expect(scaled.x).toBeCloseTo(50, 5);
    expect(scaled.y).toBeCloseTo(-25, 5);

    // Zooming back to 1 clamps offset back to 0
    const clampedBack = scaleOffsetForZoom(
      { x: 80, y: -80 },
      2,
      1,
      2000,
      2000,
      256,
    );
    expect(clampedBack).toEqual({ x: 0, y: 0 });
  });
});

describe('Binary photo chunking & reassembly', () => {
  it('keeps payloads <= PHOTO_CHUNK_BYTES in a single chunk and round-trips large payloads byte-for-byte', () => {
    const small = new Uint8Array(1024);
    small.forEach((_, i) => {
      small[i] = i % 256;
    });
    const smallChunks = splitBytesIntoChunks(small, PHOTO_CHUNK_BYTES);
    expect(smallChunks).toHaveLength(1);
    expect(concatByteChunks(smallChunks)).toEqual(small);

    const largeSize = PHOTO_CHUNK_BYTES * 2 + 12345;
    const large = new Uint8Array(largeSize);
    for (let i = 0; i < largeSize; i += 1) {
      large[i] = (i * 17 + 3) % 256;
    }
    const largeChunks = splitBytesIntoChunks(large, PHOTO_CHUNK_BYTES);
    expect(largeChunks).toHaveLength(3);
    expect(largeChunks[0].byteLength).toBe(PHOTO_CHUNK_BYTES);
    expect(largeChunks[1].byteLength).toBe(PHOTO_CHUNK_BYTES);
    expect(largeChunks[2].byteLength).toBe(12345);
    const reassembled = concatByteChunks(largeChunks);
    expect(reassembled.byteLength).toBe(large.byteLength);
    expect(reassembled.every((val, idx) => val === large[idx])).toBe(true);
  });
});
