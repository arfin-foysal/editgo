// Phase 4: Multi-Cam Audio Sync Engine.
// Aligns 2-3 camera angles using two-stage normalized cross-correlation (250Hz coarse -> 2kHz fine)
// and supports both Split-Screen and Active-Speaker Auto-Switch timeline assembly.

import type { StereoPcm48k } from './audioEngine';
import type { ClipSpec } from './timelineEngine';

export interface MulticamAngleInput {
  assetId: string;
  label: string;
  durationUs: number;
  pcm: StereoPcm48k;
}

export interface MulticamSyncMatch {
  assetId: string;
  label: string;
  offsetUs: number; // Positive => this angle starts later relative to angle 0 (skip offsetUs of this angle or delay start)
  confidence: number; // 0..1
}

function computeRmsEnvelope(pcm: StereoPcm48k, envRateHz: number): Float32Array {
  const step = Math.max(1, Math.round(pcm.sampleRate / envRateHz));
  const len = Math.floor(pcm.left.length / step);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const start = i * step;
    let sum = 0;
    for (let j = 0; j < step; j++) {
      const m = 0.5 * (pcm.left[start + j] + pcm.right[start + j]);
      sum += m * m;
    }
    out[i] = Math.sqrt(sum / step);
  }
  return out;
}

function computeOnsetEnvelope(pcm: StereoPcm48k, envRateHz: number): Float32Array {
  const rms = computeRmsEnvelope(pcm, envRateHz);
  const onset = new Float32Array(rms.length);
  for (let i = 1; i < rms.length; i++) {
    onset[i] = Math.abs(rms[i] - rms[i - 1]);
  }
  return onset;
}
function normalizedCrossCorrelation(
  ref: Float32Array,
  target: Float32Array,
  lagSamples: number,
): number {
  const startR = Math.max(0, lagSamples);
  const startT = Math.max(0, -lagSamples);
  const overlap = Math.min(ref.length - startR, target.length - startT);
  const minOverlap = Math.max(16, Math.floor(Math.min(ref.length, target.length) * 0.35));
  if (overlap < minOverlap) return -1;

  let meanR = 0;
  let meanT = 0;
  for (let i = 0; i < overlap; i++) {
    meanR += ref[startR + i];
    meanT += target[startT + i];
  }
  meanR /= overlap;
  meanT /= overlap;

  let dot = 0;
  let normR = 0;
  let normT = 0;
  for (let i = 0; i < overlap; i++) {
    const rv = ref[startR + i] - meanR;
    const tv = target[startT + i] - meanT;
    dot += rv * tv;
    normR += rv * rv;
    normT += tv * tv;
  }
  const denom = Math.sqrt(normR * normT);
  return denom > 1e-8 ? dot / denom : 0;
}

/**
 * Finds alignment offsetUs where ref[t + offset] correlates maximally with target[t].
 */
export function findAudioSyncOffsetUs(
  refPcm: StereoPcm48k,
  targetPcm: StereoPcm48k,
  maxLagUs = 10_000_000,
): { offsetUs: number; confidence: number } {
  const coarseHz = 250; // 4ms per bin
  const envRef = computeOnsetEnvelope(refPcm, coarseHz);
  const envTgt = computeOnsetEnvelope(targetPcm, coarseHz);
  const maxLagBins = Math.min(
    Math.floor((maxLagUs / 1_000_000) * coarseHz),
    Math.max(1, Math.floor(Math.min(envRef.length, envTgt.length) * 0.5)),
  );

  let bestLag = 0;
  let bestScore = -1;
  for (let lag = -maxLagBins; lag <= maxLagBins; lag++) {
    const score = normalizedCrossCorrelation(envRef, envTgt, lag);
    if (score > bestScore) {
      bestScore = score;
      bestLag = lag;
    }
  }

  // Stage 2: 2kHz (0.5ms) fine refinement around coarse peak
  const fineHz = 2000;
  const fineRef = computeOnsetEnvelope(refPcm, fineHz);
  const fineTgt = computeOnsetEnvelope(targetPcm, fineHz);
  const centerFine = Math.round((bestLag / coarseHz) * fineHz);
  const windowFine = Math.round(0.016 * fineHz); // ±16ms

  let bestFineLag = centerFine;
  let bestFineScore = bestScore;
  for (let lag = centerFine - windowFine; lag <= centerFine + windowFine; lag++) {
    const score = normalizedCrossCorrelation(fineRef, fineTgt, lag);
    if (score > bestFineScore) {
      bestFineScore = score;
      bestFineLag = lag;
    }
  }

  const offsetUs = Math.round((bestFineLag / fineHz) * 1_000_000);
  return {
    offsetUs,
    confidence: Math.max(0, Math.min(1, Number(bestFineScore.toFixed(3)))),
  };
}

export function alignMulticamAngles(angles: MulticamAngleInput[]): MulticamSyncMatch[] {
  if (angles.length === 0) return [];
  const ref = angles[0];
  return angles.map((angle, idx) => {
    if (idx === 0) {
      return { assetId: angle.assetId, label: angle.label, offsetUs: 0, confidence: 1 };
    }
    const res = findAudioSyncOffsetUs(ref.pcm, angle.pcm);
    return {
      assetId: angle.assetId,
      label: angle.label,
      offsetUs: res.offsetUs,
      confidence: res.confidence,
    };
  });
}

/**
 * Generates aligned Split-Screen clips (Main + Overlay tracks) for 2-3 synced camera angles.
 */
export function buildMulticamSplitScreenLayout(
  angles: MulticamAngleInput[],
  matches: MulticamSyncMatch[],
): { mainClips: ClipSpec[]; overlayClips: ClipSpec[] } {
  if (angles.length === 0) return { mainClips: [], overlayClips: [] };

  // Compute common aligned start anchor so all clips align at t=0
  const maxOffset = Math.max(...matches.map((m) => m.offsetUs));
  const alignedEntries = angles.map((angle, i) => {
    const offset = matches[i]?.offsetUs ?? 0;
    const trimInUs = Math.max(0, maxOffset - offset);
    const durUs = Math.max(400_000, angle.durationUs - trimInUs);
    return { angle, trimInUs, durUs };
  });

  const count = alignedEntries.length;
  const scale = count === 2 ? 0.5 : 0.44;
  const xOffsets = count === 2 ? [-0.5, 0.5] : [-0.54, 0.54, 0.0];
  const yOffsets = count === 2 ? [0.0, 0.0] : [0.35, 0.35, -0.45];

  const mainEntry = alignedEntries[0];
  const mainClips: ClipSpec[] = [
    {
      id: `mcam_a_${Date.now() % 10000}`,
      assetId: mainEntry.angle.assetId,
      startUs: 0,
      durationUs: mainEntry.durUs,
      sourceInUs: mainEntry.trimInUs,
      sourceOutUs: mainEntry.trimInUs + mainEntry.durUs,
      speed: 1,
      effects: [],
      keyframes: {
        scale: [{ timeUs: 0, value: scale }],
        posX: [{ timeUs: 0, value: xOffsets[0] }],
        posY: [{ timeUs: 0, value: yOffsets[0] }],
      },
    },
  ];

  const overlayClips: ClipSpec[] = alignedEntries.slice(1, 3).map((entry, idx) => ({
    id: `mcam_${idx === 0 ? 'b' : 'c'}_${Date.now() % 10000}`,
    assetId: entry.angle.assetId,
    startUs: 0,
    durationUs: entry.durUs,
    sourceInUs: entry.trimInUs,
    sourceOutUs: entry.trimInUs + entry.durUs,
    speed: 1,
    effects: [],
    keyframes: {
      scale: [{ timeUs: 0, value: scale }],
      posX: [{ timeUs: 0, value: xOffsets[idx + 1] }],
      posY: [{ timeUs: 0, value: yOffsets[idx + 1] }],
    },
  }));

  return { mainClips, overlayClips };
}

/**
 * Automatically switches main track clips between synced angles based on dominant speaker RMS energy.
 */
export function buildMulticamActiveSpeakerClips(
  angles: MulticamAngleInput[],
  matches: MulticamSyncMatch[],
  windowUs = 750_000,
): ClipSpec[] {
  if (angles.length === 0) return [];
  const maxOffset = Math.max(...matches.map((m) => m.offsetUs));
  const trims = angles.map((_, i) => Math.max(0, maxOffset - (matches[i]?.offsetUs ?? 0)));
  const commonDurUs = Math.min(
    ...angles.map((a, i) => Math.max(400_000, a.durationUs - trims[i])),
  );

  const envelopes = angles.map((a) => computeRmsEnvelope(a.pcm, 100)); // 10ms bins
  const winBins = Math.max(10, Math.round((windowUs / 1_000_000) * 100));
  const totalWindows = Math.max(1, Math.floor(commonDurUs / windowUs));

  const segments: Array<{ angleIdx: number; startUs: number; endUs: number }> = [];
  for (let w = 0; w < totalWindows; w++) {
    const tStartUs = w * windowUs;
    const tEndUs = w === totalWindows - 1 ? commonDurUs : (w + 1) * windowUs;

    let bestIdx = 0;
    let bestEnergy = -1;
    for (let ai = 0; ai < angles.length; ai++) {
      const env = envelopes[ai];
      const trimBins = Math.round((trims[ai] / 1_000_000) * 100);
      const b0 = Math.min(env.length - 1, trimBins + w * winBins);
      const b1 = Math.min(env.length, b0 + winBins);
      let sum = 0;
      for (let b = b0; b < b1; b++) sum += env[b];
      const avg = b1 > b0 ? sum / (b1 - b0) : 0;
      if (avg > bestEnergy) {
        bestEnergy = avg;
        bestIdx = ai;
      }
    }

    const prev = segments[segments.length - 1];
    if (prev && prev.angleIdx === bestIdx) {
      prev.endUs = tEndUs;
    } else {
      segments.push({ angleIdx: bestIdx, startUs: tStartUs, endUs: tEndUs });
    }
  }

  return segments.map((seg, i) => {
    const dur = seg.endUs - seg.startUs;
    const srcIn = trims[seg.angleIdx] + seg.startUs;
    return {
      id: `mcam_sw_${i + 1}`,
      assetId: angles[seg.angleIdx].assetId,
      startUs: seg.startUs,
      durationUs: dur,
      sourceInUs: srcIn,
      sourceOutUs: srcIn + dur,
      speed: 1,
      effects: [],
      keyframes: {},
    };
  });
}

/**
 * Generates a realistic second camera angle PCM with a known time shift and alternating dialogue burst
 * so Multi-Cam Sync can be tested without external multi-camera footage.
 */
export function generateMulticamAnglePcm(
  durationUs = 3_000_000,
  angle: 'a' | 'b',
  shiftUs = 0,
): StereoPcm48k {
  const sampleRate = 48000;
  const len = Math.floor((durationUs / 1_000_000) * sampleRate);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    const tSec = i / sampleRate + shiftUs / 1_000_000;
    if (tSec < 0) continue;
    // Shared room clap impulse at t=0.35s for crisp cross-correlation lock
    const clapEnv = Math.exp(-Math.abs(tSec - 0.35) * 90);
    const sharedClap = clapEnv * Math.sin(2 * Math.PI * 880 * tSec) * 0.7;

    // Alternating speaker energy with syllabic modulation & room bleed:
    // Speaker A active [0.5..1.6s], Speaker B active [1.6..2.8s]
    const inSlotA = tSec >= 0.5 && tSec < 1.6;
    const inSlotB = tSec >= 1.6 && tSec < 2.8;
    const syllable = 0.55 + 0.45 * Math.sin(2 * Math.PI * 5.5 * tSec);
    const ampA = (angle === 'a' ? (inSlotA ? 0.48 : 0.04) : (inSlotA ? 0.22 : 0.04)) * syllable;
    const ampB = (angle === 'b' ? (inSlotB ? 0.48 : 0.04) : (inSlotB ? 0.22 : 0.04)) * syllable;
    const voice =
      ampA * Math.sin(2 * Math.PI * 210 * tSec) +
      ampB * Math.sin(2 * Math.PI * 290 * tSec);
    const val = Math.max(-0.9, Math.min(0.9, sharedClap + voice));
    left[i] = val;
    right[i] = val;
  }

  return { sampleRate, left, right, durationUs };
}
