// Built-in Royalty-Free 48kHz Stereo SFX & Background Music Synthesizer.
// Copyright-safe across YouTube, TikTok, Instagram Reels, and Facebook.

import type { StereoPcm48k } from './audioEngine';

export interface SfxPresetItem {
  id: 'sfx_whoosh' | 'sfx_pop' | 'sfx_click' | 'sfx_bass_drop' | 'bgm_lofi';
  title: string;
  category: 'SFX' | 'Music';
  durationLabel: string;
  platforms: string;
}

export const SFX_CATALOG: readonly SfxPresetItem[] = [
  { id: 'sfx_whoosh', title: 'Transition Whoosh', category: 'SFX', durationLabel: '0.45s', platforms: 'YT / TT / IG' },
  { id: 'sfx_pop', title: 'Caption / Sticker Pop', category: 'SFX', durationLabel: '0.18s', platforms: 'YT / TT / IG' },
  { id: 'sfx_click', title: 'Snap Cut Click', category: 'SFX', durationLabel: '0.08s', platforms: 'YT / TT / IG' },
  { id: 'sfx_bass_drop', title: 'Cinematic Bass Drop', category: 'SFX', durationLabel: '0.95s', platforms: 'YT / TT / IG' },
  { id: 'bgm_lofi', title: 'Lo-Fi Beat Loop (120 BPM)', category: 'Music', durationLabel: '3.00s', platforms: 'YT / TT / IG' },
];

export const STICKER_PRESETS = [
  { id: 'stk_fire', emoji: '🔥', label: 'TRENDING' },
  { id: 'stk_sparkle', emoji: '✨', label: 'GLOW UP' },
  { id: 'stk_like', emoji: '❤️', label: 'LIKE & SAVE' },
  { id: 'stk_sub', emoji: '🔔', label: 'SUBSCRIBE' },
  { id: 'stk_rec', emoji: '🎬', label: 'REC • 4K' },
  { id: 'stk_100', emoji: '💯', label: '100% REAL' },
  { id: 'stk_bolt', emoji: '⚡', label: 'VIRAL CUT' },
  { id: 'stk_music', emoji: '🎵', label: 'BEAT SYNC' },
] as const;

export const CREATOR_TEMPLATE_CARDS = [
  {
    id: 'tpl_viral_reels',
    title: 'Viral Reels 9:16',
    aspect: '9:16' as const,
    subtitle: 'Warm Cinema + Light Leak + Montage Ramp + Karaoke Captions',
    lutIntensity: 0.8,
    videoEffect: 'light_leak' as const,
    speedCurvePreset: 'montage' as const,
  },
  {
    id: 'tpl_cinematic_vlog',
    title: 'Cinematic Vlog 16:9',
    aspect: '16:9' as const,
    subtitle: 'Warm Cinema 0.9 + Hero Speed Ramp + Auto Ducking',
    lutIntensity: 0.9,
    videoEffect: 'none' as const,
    speedCurvePreset: 'hero' as const,
  },
  {
    id: 'tpl_beat_montage',
    title: 'Beat-Sync Travel 9:16',
    aspect: '9:16' as const,
    subtitle: 'Chromatic Beat Hit + Bullet Speed Ramp + Beat Markers',
    lutIntensity: 0.75,
    videoEffect: 'chromatic' as const,
    speedCurvePreset: 'bullet' as const,
  },
  {
    id: 'tpl_podcast_square',
    title: 'Podcast Split 1:1',
    aspect: '1:1' as const,
    subtitle: 'Clean Grade + Auto-Captions + Vocal Ducking',
    lutIntensity: 0.45,
    videoEffect: 'none' as const,
    speedCurvePreset: 'normal' as const,
  },
];

export function synthesizeSfx48k(id: SfxPresetItem['id']): StereoPcm48k {
  const sr = 48000;
  let durSec = 0.45;
  if (id === 'sfx_pop') durSec = 0.18;
  else if (id === 'sfx_click') durSec = 0.08;
  else if (id === 'sfx_bass_drop') durSec = 0.95;
  else if (id === 'bgm_lofi') durSec = 3.0;

  const len = Math.floor(sr * durSec);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  let lpState = 0;
  for (let i = 0; i < len; i++) {
    const t = i / sr;
    const u = i / Math.max(1, len - 1);
    let s = 0;

    if (id === 'sfx_whoosh') {
      const noise = Math.sin(i * 12.9898) * 43758.5453;
      const white = (noise - Math.floor(noise)) * 2 - 1;
      const cutoff = 0.03 + 0.18 * Math.sin(Math.PI * u);
      lpState = lpState + cutoff * (white - lpState);
      const env = Math.sin(Math.PI * u) ** 1.4;
      s = lpState * env * 0.85;
    } else if (id === 'sfx_pop') {
      const freq = 280 + 620 * u;
      const env = Math.exp(-t * 22);
      s = Math.sin(2 * Math.PI * freq * t) * env * 0.7;
    } else if (id === 'sfx_click') {
      const env = Math.exp(-t * 65);
      s = (Math.sin(2 * Math.PI * 1600 * t) + 0.5 * Math.sin(2 * Math.PI * 3200 * t)) * env * 0.65;
    } else if (id === 'sfx_bass_drop') {
      const freq = 115 * Math.pow(0.32, u);
      const env = Math.min(1, t / 0.02) * Math.exp(-t * 2.8);
      s = Math.sin(2 * Math.PI * freq * t) * env * 0.85;
    } else {
      // Lo-Fi 120 BPM loop (kick every 0.5s + warm triad pad)
      const beatPhase = t % 0.5;
      const kick = Math.exp(-beatPhase * 18) * Math.sin(2 * Math.PI * (95 - beatPhase * 90) * beatPhase) * 0.45;
      const chord =
        (Math.sin(2 * Math.PI * 220 * t) +
          Math.sin(2 * Math.PI * 261.63 * t) +
          Math.sin(2 * Math.PI * 329.63 * t)) *
        0.09;
      s = kick + chord;
    }

    left[i] = Math.max(-0.89, Math.min(0.89, s));
    right[i] = Math.max(-0.89, Math.min(0.89, s));
  }

  return {
    sampleRate: 48000,
    left,
    right,
    durationUs: Math.round(durSec * 1_000_000),
  };
}

export function mixSfxIntoMasterPcm(
  master: StereoPcm48k | null,
  sfx: StereoPcm48k,
  startUs: number,
  gain = 0.85,
): StereoPcm48k {
  const startSample = Math.max(0, Math.round((startUs / 1_000_000) * 48000));
  const baseLen = master ? master.left.length : 0;
  const totalLen = Math.max(baseLen, startSample + sfx.left.length);

  const left = new Float32Array(totalLen);
  const right = new Float32Array(totalLen);
  if (master) {
    left.set(master.left);
    right.set(master.right);
  }

  // Mix + soft -1.0 dBTP True-Peak Limiter (0.891)
  for (let i = 0; i < sfx.left.length; i++) {
    const idx = startSample + i;
    const l = left[idx] + sfx.left[i] * gain;
    const r = right[idx] + sfx.right[i] * gain;
    left[idx] = Math.abs(l) > 0.891 ? Math.tanh(l) * 0.891 : l;
    right[idx] = Math.abs(r) > 0.891 ? Math.tanh(r) * 0.891 : r;
  }

  return {
    sampleRate: 48000,
    left,
    right,
    durationUs: Math.round((totalLen / 48000) * 1_000_000),
  };
}

export function previewSfxInBrowser(id: SfxPresetItem['id']): void {
  if (typeof AudioContext === 'undefined') return;
  const pcm = synthesizeSfx48k(id);
  const ctx = new AudioContext({ sampleRate: 48000 });
  const buf = ctx.createBuffer(2, pcm.left.length, 48000);
  buf.getChannelData(0).set(pcm.left);
  buf.getChannelData(1).set(pcm.right);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.onended = () => void ctx.close();
  src.start();
}
