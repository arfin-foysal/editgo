// Phase 4: AI Shot-to-Shot Color Match Solver.
// Analyzes a decoded reference VideoFrame vs target VideoFrame on-demand (user action only)
// using VideoFrame.copyTo() and solves optimal ColorGradeSpec parameters.

import type { ColorGradeSpec } from './timelineEngine';

export interface FrameColorStats {
  meanLuma: number;
  stdLuma: number;
  meanR: number;
  meanG: number;
  meanB: number;
  warmth: number;
  satSpread: number;
  sampleCount: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function yuvToRgb(y: number, u: number, v: number): [number, number, number] {
  const yn = y / 255;
  const un = (u - 128) / 255;
  const vn = (v - 128) / 255;
  return [
    clamp(yn + 1.5748 * vn, 0, 1),
    clamp(yn - 0.1873 * un - 0.4681 * vn, 0, 1),
    clamp(yn + 1.8556 * un, 0, 1),
  ];
}

export async function analyzeVideoFrameColorStats(frame: VideoFrame): Promise<FrameColorStats> {
  const w = frame.codedWidth;
  const h = frame.codedHeight;
  const size = frame.allocationSize();
  const buf = new Uint8Array(size);
  const layout = await frame.copyTo(buf);
  const fmt = frame.format || 'RGBA';

  const cols = 32;
  const rows = 18;
  const lumas: number[] = [];
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let sumSat = 0;
  let count = 0;

  for (let ry = 0; ry < rows; ry++) {
    const py = Math.min(h - 1, Math.floor(((ry + 0.5) / rows) * h));
    for (let rx = 0; rx < cols; rx++) {
      const px = Math.min(w - 1, Math.floor(((rx + 0.5) / cols) * w));
      let r = 0;
      let g = 0;
      let b = 0;

      if (fmt === 'RGBA' || fmt === 'RGBX') {
        const plane = layout[0];
        const off = plane.offset + py * plane.stride + px * 4;
        r = buf[off] / 255;
        g = buf[off + 1] / 255;
        b = buf[off + 2] / 255;
      } else if (fmt === 'BGRA' || fmt === 'BGRX') {
        const plane = layout[0];
        const off = plane.offset + py * plane.stride + px * 4;
        b = buf[off] / 255;
        g = buf[off + 1] / 255;
        r = buf[off + 2] / 255;
      } else if (fmt === 'I420' || fmt === 'I420A') {
        const yP = layout[0];
        const uP = layout[1];
        const vP = layout[2];
        const y = buf[yP.offset + py * yP.stride + px];
        const u = buf[uP.offset + Math.floor(py / 2) * uP.stride + Math.floor(px / 2)];
        const v = buf[vP.offset + Math.floor(py / 2) * vP.stride + Math.floor(px / 2)];
        [r, g, b] = yuvToRgb(y, u, v);
      } else if (fmt === 'NV12') {
        const yP = layout[0];
        const uvP = layout[1];
        const y = buf[yP.offset + py * yP.stride + px];
        const uvOff = uvP.offset + Math.floor(py / 2) * uvP.stride + Math.floor(px / 2) * 2;
        [r, g, b] = yuvToRgb(y, buf[uvOff], buf[uvOff + 1]);
      } else {
        continue;
      }

      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      lumas.push(luma);
      sumR += r;
      sumG += g;
      sumB += b;
      sumSat += mx - mn;
      count++;
    }
  }

  if (count === 0) {
    return {
      meanLuma: 0.5,
      stdLuma: 0.2,
      meanR: 0.5,
      meanG: 0.5,
      meanB: 0.5,
      warmth: 0,
      satSpread: 0.2,
      sampleCount: 0,
    };
  }

  const meanR = sumR / count;
  const meanG = sumG / count;
  const meanB = sumB / count;
  const meanLuma = lumas.reduce((acc, v) => acc + v, 0) / count;
  const variance = lumas.reduce((acc, v) => acc + (v - meanLuma) ** 2, 0) / count;

  return {
    meanLuma,
    stdLuma: Math.sqrt(variance),
    meanR,
    meanG,
    meanB,
    warmth: meanR - meanB,
    satSpread: sumSat / count,
    sampleCount: count,
  };
}

/**
 * Solves ColorGradeSpec parameters so a target clip matches the tonal & color balance of a reference shot.
 */
export function computeColorMatchGrade(
  targetStats: FrameColorStats,
  referenceStats: FrameColorStats,
): ColorGradeSpec {
  const exposure = clamp(
    Math.log2((referenceStats.meanLuma + 0.06) / (targetStats.meanLuma + 0.06)),
    -0.85,
    0.85,
  );
  const contrast = clamp(
    referenceStats.stdLuma / Math.max(0.05, targetStats.stdLuma),
    0.65,
    1.45,
  );
  const temperature = clamp((referenceStats.warmth - targetStats.warmth) * 2.4, -0.85, 0.85);
  const saturation = clamp(
    referenceStats.satSpread / Math.max(0.05, targetStats.satSpread),
    0.4,
    1.8,
  );

  return {
    exposure: Number(exposure.toFixed(2)),
    contrast: Number(contrast.toFixed(2)),
    temperature: Number(temperature.toFixed(2)),
    saturation: Number(saturation.toFixed(2)),
    vignette: 0,
  };
}

