import { validateDslBatch } from '@editgo/schema';

/**
 * Compiles natural-language editing instructions into a validated EditGo Safe Command DSL batch.
 * Never mutates timeline JSON directly.
 */
export function compilePromptToDsl(promptText, context = {}) {
  const prompt = String(promptText || '').trim();
  const lower = prompt.toLowerCase();
  const mainTrackId = context.mainTrackId || 'trk_main';
  const targetClipId = context.selectedClipId || 'clip_1';
  const playheadUs = Number.isSafeInteger(context.playheadUs) ? context.playheadUs : 1_000_000;

  const commands = [];
  const summaryParts = [];

  if (lower.includes('silence') || lower.includes('pause') || lower.includes('clean')) {
    commands.push({
      op: 'detect_and_trim_silence',
      trackId: mainTrackId,
      thresholdDb: -38,
      minSilenceMs: 350,
    });
    summaryParts.push('trimmed silent pauses');
  }

  if (lower.includes('warm') || lower.includes('cinema') || lower.includes('lut') || lower.includes('color')) {
    commands.push({
      op: 'add_adjustment_layer',
      startUs: 0,
      durationUs: 'timeline_end',
      lutId: 'warm_cinema_01',
      intensity: 0.85,
    });
    summaryParts.push('applied Warm Cinema LUT');
  }

  if (lower.includes('caption') || lower.includes('subtitle')) {
    const lang = lower.includes('bn') || lower.includes('bangla') ? 'bn' : 'en';
    commands.push({
      op: 'generate_captions',
      sourceTrackId: mainTrackId,
      language: lang,
      stylePresetId: 'bold_yellow_karaoke',
    });
    summaryParts.push(`generated ${lang.toUpperCase()} karaoke captions`);
  }

  if (lower.includes('speed')) {
    const m = lower.match(/([0-9]+(?:\.[0-9]+)?)x?/);
    const speed = m ? Math.max(0.25, Math.min(4.0, parseFloat(m[1]))) : 1.5;
    commands.push({
      op: 'set_clip_speed',
      clipId: targetClipId,
      speed,
      preservePitch: true,
    });
    summaryParts.push(`set speed ${speed}x`);
  }

  if (lower.includes('split') || lower.includes('cut')) {
    commands.push({
      op: 'split_clip',
      clipId: targetClipId,
      splitAtUs: Math.max(100_000, playheadUs),
    });
    summaryParts.push('split clip at playhead');
  }

  if (lower.includes('exposure') || lower.includes('bright') || lower.includes('grade')) {
    commands.push({
      op: 'apply_color_grade',
      clipId: targetClipId,
      exposure: 0.15,
      contrast: 1.08,
      saturation: 1.1,
    });
    summaryParts.push('applied balanced exposure/contrast grade');
  }

  if (lower.includes('review') || lower.includes('note') || lower.includes('marker')) {
    commands.push({
      op: 'add_review_marker',
      timeUs: Math.max(0, playheadUs),
      author: 'Copilot',
      comment: prompt.slice(0, 120) || 'Review marker',
    });
    summaryParts.push('added review marker at playhead');
  }

  // Fallback safe enhancement if prompt didn't match specific keywords
  if (commands.length === 0) {
    commands.push({
      op: 'add_adjustment_layer',
      startUs: 0,
      durationUs: 'timeline_end',
      lutId: 'warm_cinema_01',
      intensity: 0.65,
    });
    summaryParts.push('applied subtle Warm Cinema grade');
  }

  const batch = {
    transactionId: `tx_cloud_${Date.now()}`,
    summary: `AI Copilot: ${summaryParts.join(', ')}.`,
    commands,
  };

  const check = validateDslBatch(batch);
  if (!check.ok) {
    throw new Error(`Invalid generated DSL batch: ${check.errors.join('; ')}`);
  }
  return batch;
}

/**
 * Runs a simulated Whisper (BN/EN) or Demucs stem separation worker task.
 * Audio buffer is discarded immediately after inference.
 */
export async function runCloudAudioAiWorker({ taskType, language = 'en', simulateFailure = false }) {
  if (simulateFailure) {
    throw new Error('GPU worker timeout during inference');
  }
  if (taskType === 'whisper_captions') {
    const lines =
      language === 'bn'
        ? [
            { startUs: 0, durationUs: 1_400_000, text: 'EditGo প্রো স্টুডিও ✨' },
            { startUs: 1_400_000, durationUs: 1_400_000, text: '৬০fps জিরো-কপি রেন্ডারিং' },
          ]
        : [
            { startUs: 0, durationUs: 1_400_000, text: 'EditGo Cloud Whisper ✨' },
            { startUs: 1_400_000, durationUs: 1_400_000, text: 'Synced Across Mobile & Web' },
          ];
    return { taskType, language, captions: lines };
  }
  if (taskType === 'demucs_stems') {
    return {
      taskType,
      stems: ['vocals_48k', 'music_48k'],
      duckingRecommended: true,
    };
  }
  throw new Error(`Unsupported GPU worker taskType: ${taskType}`);
}
