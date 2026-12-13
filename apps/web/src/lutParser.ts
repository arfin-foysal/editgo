// Parses standard Adobe `.cube` 3D LUT files into normalized RGB Float32 RGBA data (size^3 * 4).
export interface ParsedCubeLut {
  id: string;
  title: string;
  size: number; // e.g. 17, 32, 33
  data: Float32Array; // RGBA32F packed as (size * size) x size 2D atlas or 3D texture
}

export function parseCubeLut(text: string, fallbackName = 'custom_lut'): ParsedCubeLut {
  const lines = text.split(/\r?\n/);
  let title = fallbackName;
  let size = 0;
  const values: number[] = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('TITLE')) {
      title = line.replace(/^TITLE\s+/, '').replace(/^"|"$/g, '') || fallbackName;
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      size = Math.max(2, Math.min(64, parseInt(line.split(/\s+/)[1] || '0', 10)));
      continue;
    }
    if (line.startsWith('DOMAIN_MIN') || line.startsWith('DOMAIN_MAX') || line.startsWith('LUT_1D_SIZE')) {
      continue;
    }
    const parts = line.split(/\s+/);
    if (parts.length >= 3) {
      const r = parseFloat(parts[0]);
      const g = parseFloat(parts[1]);
      const b = parseFloat(parts[2]);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        values.push(
          Math.max(0, Math.min(1, r)),
          Math.max(0, Math.min(1, g)),
          Math.max(0, Math.min(1, b)),
        );
      }
    }
  }

  if (size === 0) {
    size = Math.round(Math.cbrt(values.length / 3));
  }
  const expected = size * size * size;
  if (size < 2 || values.length < expected * 3) {
    throw new Error('Invalid .cube 3D LUT file');
  }

  // Convert to RGBA Float32 (or Uint8 RGBA for universal WebGL2/WebGPU 2D atlas sampling)
  const rgba = new Float32Array(expected * 4);
  for (let i = 0; i < expected; i++) {
    rgba[i * 4] = values[i * 3];
    rgba[i * 4 + 1] = values[i * 3 + 1];
    rgba[i * 4 + 2] = values[i * 3 + 2];
    rgba[i * 4 + 3] = 1.0;
  }

  return {
    id: `cube_${fallbackName.replace(/[^a-zA-Z0-9_-]/g, '_')}`,
    title,
    size,
    data: rgba,
  };
}

// Converts Float32 RGBA LUT to 8-bit 2D horizontal strip atlas (width = size * size, height = size)
// where X = R + B * size, Y = G for universal GPU sampling without float-texture filtering extensions.
export function lutTo2DAtlasRgba8(lut: ParsedCubeLut): {
  width: number;
  height: number;
  size: number;
  pixels: Uint8Array;
} {
  const N = lut.size;
  const width = N * N;
  const height = N;
  const pixels = new Uint8Array(width * height * 4);

  // .cube ordering: R varies fastest, then G, then B (index = r + g*N + b*N*N)
  for (let b = 0; b < N; b++) {
    for (let g = 0; g < N; g++) {
      for (let r = 0; r < N; r++) {
        const srcIdx = (r + g * N + b * N * N) * 4;
        const atlasX = b * N + r;
        const atlasY = g;
        const dstIdx = (atlasY * width + atlasX) * 4;
        pixels[dstIdx] = Math.round(lut.data[srcIdx] * 255);
        pixels[dstIdx + 1] = Math.round(lut.data[srcIdx + 1] * 255);
        pixels[dstIdx + 2] = Math.round(lut.data[srcIdx + 2] * 255);
        pixels[dstIdx + 3] = 255;
      }
    }
  }

  return { width, height, size: N, pixels };
}
