export interface GifFrameInput {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly delayMs: number;
}

export function resolveExportFrameDelayMs(
  slideDurationSec?: number,
  masterDurationSec?: number,
  defaultDelayMs = 1500,
): number {
  if (typeof slideDurationSec === 'number' && Number.isFinite(slideDurationSec) && slideDurationSec > 0) {
    return Math.min(15_000, Math.max(200, Math.round(slideDurationSec * 1000)));
  }
  if (typeof masterDurationSec === 'number' && Number.isFinite(masterDurationSec) && masterDurationSec > 0) {
    return Math.min(15_000, Math.max(200, Math.round(masterDurationSec * 1000)));
  }
  return Math.min(15_000, Math.max(200, Math.round(defaultDelayMs)));
}

function quantizeFrameTo256(rgba: Uint8Array, pixelCount: number): {
  readonly palette: Uint8Array;
  readonly indices: Uint8Array;
} {
  const exactMap = new Map<number, number>();
  let exactExceeded = false;

  for (let i = 0; i < pixelCount; i++) {
    const off = i * 4;
    const rgb = (rgba[off] << 16) | (rgba[off + 1] << 8) | rgba[off + 2];
    if (!exactMap.has(rgb)) {
      if (exactMap.size >= 256) {
        exactExceeded = true;
        break;
      }
      exactMap.set(rgb, exactMap.size);
    }
  }

  const palette = new Uint8Array(256 * 3);
  const indices = new Uint8Array(pixelCount);

  if (!exactExceeded) {
    for (const [rgb, idx] of exactMap.entries()) {
      const pOff = idx * 3;
      palette[pOff] = (rgb >> 16) & 0xff;
      palette[pOff + 1] = (rgb >> 8) & 0xff;
      palette[pOff + 2] = rgb & 0xff;
    }
    for (let i = 0; i < pixelCount; i++) {
      const off = i * 4;
      const rgb = (rgba[off] << 16) | (rgba[off + 1] << 8) | rgba[off + 2];
      indices[i] = exactMap.get(rgb) ?? 0;
    }
    return { palette, indices };
  }

  // Uniform 3-3-2 RGB cube (8 * 8 * 4 = 256 entries) for photographic frames.
  for (let idx = 0; idx < 256; idx++) {
    const r3 = (idx >> 5) & 0x07;
    const g3 = (idx >> 2) & 0x07;
    const b2 = idx & 0x03;
    const pOff = idx * 3;
    palette[pOff] = Math.round((r3 * 255) / 7);
    palette[pOff + 1] = Math.round((g3 * 255) / 7);
    palette[pOff + 2] = Math.round((b2 * 255) / 3);
  }
  for (let i = 0; i < pixelCount; i++) {
    const off = i * 4;
    const r3 = rgba[off] >> 5;
    const g3 = rgba[off + 1] >> 5;
    const b2 = rgba[off + 2] >> 6;
    indices[i] = (r3 << 5) | (g3 << 2) | b2;
  }
  return { palette, indices };
}

function lzwCompressGifIndices(indices: Uint8Array): Uint8Array {
  const minCodeSize = 8;
  const clearCode = 1 << minCodeSize; // 256
  const eoiCode = clearCode + 1;      // 257

  const rawBytes: number[] = [];
  let bitBuffer = 0;
  let bitCount = 0;

  const emitCode = (code: number, bits: number): void => {
    bitBuffer |= code << bitCount;
    bitCount += bits;
    while (bitCount >= 8) {
      rawBytes.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  };

  let codeSize = minCodeSize + 1; // 9
  let nextCode = eoiCode + 1;     // 258
  const dict = new Map<number, number>();

  emitCode(clearCode, codeSize);

  if (indices.length > 0) {
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = prefix * 256 + k;
      const hit = dict.get(key);
      if (hit !== undefined) {
        prefix = hit;
      } else {
        emitCode(prefix, codeSize);
        if (nextCode < 4096) {
          if (nextCode === 1 << codeSize && codeSize < 12) {
            codeSize++;
          }
          dict.set(key, nextCode++);
        } else {
          emitCode(clearCode, codeSize);
          dict.clear();
          codeSize = minCodeSize + 1;
          nextCode = eoiCode + 1;
        }
        prefix = k;
      }
    }
    emitCode(prefix, codeSize);
    if (nextCode === 1 << codeSize && codeSize < 12) {
      codeSize++;
    }
  }

  emitCode(eoiCode, codeSize);
  if (bitCount > 0) {
    rawBytes.push(bitBuffer & 0xff);
  }

  // Pack into GIF sub-blocks (max 255 bytes each) + 0x00 block terminator.
  const subBlockCount = Math.ceil(rawBytes.length / 255);
  const out = new Uint8Array(1 + subBlockCount + rawBytes.length + 1);
  let pos = 0;
  out[pos++] = minCodeSize;
  let offset = 0;
  while (offset < rawBytes.length) {
    const chunkLen = Math.min(255, rawBytes.length - offset);
    out[pos++] = chunkLen;
    for (let j = 0; j < chunkLen; j++) {
      out[pos++] = rawBytes[offset + j];
    }
    offset += chunkLen;
  }
  out[pos++] = 0x00;
  return out.subarray(0, pos);
}

export function encodeAnimatedGif(
  frames: readonly GifFrameInput[],
  loop = true,
): Uint8Array<ArrayBuffer> {
  if (!frames.length) {
    throw new Error('At least one frame is required to encode an animated GIF.');
  }
  const width = frames[0].width;
  const height = frames[0].height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || width > 4096 || height > 4096) {
    throw new Error('Invalid GIF dimensions.');
  }
  const pixelCount = width * height;
  for (const frame of frames) {
    if (frame.width !== width || frame.height !== height) {
      throw new Error('All GIF frames must share identical width and height.');
    }
    if (frame.rgba.byteLength !== pixelCount * 4) {
      throw new Error('Frame RGBA buffer length does not match width * height * 4.');
    }
  }

  const chunks: Uint8Array[] = [];
  const u16 = (val: number): [number, number] => [val & 0xff, (val >> 8) & 0xff];

  // Header ("GIF89a") + Logical Screen Descriptor (no global color table -> packed = 0x70)
  chunks.push(new Uint8Array([
    0x47, 0x49, 0x46, 0x38, 0x39, 0x61,
    ...u16(width),
    ...u16(height),
    0x70, // 8-bit color resolution, GCT flag = 0
    0x00, // background color index
    0x00, // pixel aspect ratio
  ]));

  if (loop && frames.length > 1) {
    // NETSCAPE2.0 infinite loop extension
    chunks.push(new Uint8Array([
      0x21, 0xff, 0x0b,
      0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
      0x03, 0x01, 0x00, 0x00, 0x00,
    ]));
  }

  for (const frame of frames) {
    const delayCs = Math.min(65535, Math.max(2, Math.round(frame.delayMs / 10)));
    const { palette, indices } = quantizeFrameTo256(frame.rgba, pixelCount);
    const lzwData = lzwCompressGifIndices(indices);

    // Graphic Control Extension (disposal = 1: do not dispose)
    chunks.push(new Uint8Array([
      0x21, 0xf9, 0x04,
      0x04, // disposal method 1, no transparency
      ...u16(delayCs),
      0x00,
      0x00,
    ]));

    // Image Descriptor with Local Color Table (256 entries -> packed = 0x87)
    chunks.push(new Uint8Array([
      0x2c,
      0x00, 0x00, // left
      0x00, 0x00, // top
      ...u16(width),
      ...u16(height),
      0x87,
    ]));

    chunks.push(palette);
    chunks.push(lzwData);
  }

  // GIF Trailer
  chunks.push(new Uint8Array([0x3b]));

  const totalLength = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const output = new Uint8Array(new ArrayBuffer(totalLength));
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}
