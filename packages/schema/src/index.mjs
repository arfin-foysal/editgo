/**
 * @editgo/schema — Canonical Timeline JSON & AI Copilot DSL validators.
 * Mirrors C++20 `engine/serialization` and `engine/dsl` 1:1.
 */

export const TRACK_KINDS = Object.freeze([
  'video',
  'overlay',
  'adjustment',
  'text',
  'audio',
  'sticker',
  'effect',
]);

export const ASSET_TYPES = Object.freeze(['video', 'audio', 'image']);

export const EASING_TYPES = Object.freeze([
  'linear',
  'ease_in',
  'ease_out',
  'ease_in_out',
  'cubic_bezier',
]);

export const ANIMATABLE_PROPERTIES = Object.freeze([
  'posX',
  'posY',
  'scale',
  'rotation',
  'opacity',
  'volume',
]);

export const DSL_OPS = Object.freeze([
  'trim_clip',
  'split_clip',
  'set_clip_speed',
  'apply_lut',
  'apply_color_grade',
  'add_adjustment_layer',
  'detect_and_trim_silence',
  'generate_captions',
  'add_review_marker',
]);

function isPlainObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonNegativeSafeInt(v) {
  return Number.isSafeInteger(v) && v >= 0;
}

/**
 * Mirrors C++ `editgo::serialization::isSafeBundleUri`.
 * @param {string} uri
 * @returns {boolean}
 */
export function isSafeBundleUri(uri) {
  if (typeof uri !== 'string' || uri.length === 0) return false;
  if (uri.startsWith('/') || uri.startsWith('\\')) return false;
  if (/^[a-zA-Z]:/.test(uri)) return false;
  if (uri.includes('://') || uri.includes('\\')) return false;
  for (let i = 0; i < uri.length; i++) {
    const code = uri.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return false;
  }
  const segments = uri.split('/');
  return segments.every((seg) => seg.length > 0 && seg !== '.' && seg !== '..');
}

/**
 * Validates a Canonical Timeline JSON object against the C++ schema rules.
 * @param {unknown} timeline
 * @param {{ strictBundleUris?: boolean }} [options]
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateTimeline(timeline, options = {}) {
  const strictBundleUris = options.strictBundleUris ?? true;
  const errors = [];

  if (!isPlainObject(timeline)) {
    return { ok: false, errors: ['Timeline root must be an object'] };
  }

  if (typeof timeline.schemaVersion !== 'string' || timeline.schemaVersion.length === 0) {
    errors.push('schemaVersion must be a non-empty string');
  }
  if (typeof timeline.projectId !== 'string' || timeline.projectId.length === 0) {
    errors.push('projectId must be a non-empty string');
  }
  if (!Number.isSafeInteger(timeline.revision) || timeline.revision < 1) {
    errors.push('revision must be an integer >= 1');
  }

  if (!isPlainObject(timeline.canvas)) {
    errors.push('canvas must be an object');
  } else {
    const { width, height, fps } = timeline.canvas;
    if (!Number.isSafeInteger(width) || width < 1 || width > 16384) {
      errors.push('canvas.width must be an integer in [1, 16384]');
    }
    if (!Number.isSafeInteger(height) || height < 1 || height > 16384) {
      errors.push('canvas.height must be an integer in [1, 16384]');
    }
    if (typeof fps !== 'number' || !Number.isFinite(fps) || fps < 1 || fps > 240) {
      errors.push('canvas.fps must be a finite number in [1, 240]');
    }
  }

  if (!isPlainObject(timeline.assets)) {
    errors.push('assets must be an object');
  } else {
    for (const [assetId, asset] of Object.entries(timeline.assets)) {
      if (!isPlainObject(asset)) {
        errors.push(`assets.${assetId} must be an object`);
        continue;
      }
      if (!ASSET_TYPES.includes(asset.type)) {
        errors.push(`assets.${assetId}.type invalid: ${String(asset.type)}`);
      }
      if (strictBundleUris) {
        if (!isSafeBundleUri(asset.sourceUri)) {
          errors.push(`assets.${assetId}.sourceUri unsafe: ${String(asset.sourceUri)}`);
        }
        if (asset.proxyUri && !isSafeBundleUri(asset.proxyUri)) {
          errors.push(`assets.${assetId}.proxyUri unsafe: ${String(asset.proxyUri)}`);
        }
      }
      if (!isNonNegativeSafeInt(asset.durationUs)) {
        errors.push(`assets.${assetId}.durationUs must be non-negative integer microseconds`);
      }
    }
  }

  if (!Array.isArray(timeline.tracks)) {
    errors.push('tracks must be an array');
  } else {
    for (let ti = 0; ti < timeline.tracks.length; ti++) {
      const track = timeline.tracks[ti];
      if (!isPlainObject(track) || typeof track.id !== 'string' || !track.id) {
        errors.push(`tracks[${ti}] missing valid id`);
        continue;
      }
      if (!TRACK_KINDS.includes(track.kind)) {
        errors.push(`tracks[${ti}].kind invalid: ${String(track.kind)}`);
      }
      if (!Array.isArray(track.clips)) {
        errors.push(`tracks[${ti}].clips must be an array`);
      } else {
        for (let ci = 0; ci < track.clips.length; ci++) {
          const clip = track.clips[ci];
          if (!isPlainObject(clip) || typeof clip.id !== 'string' || !clip.id) {
            errors.push(`tracks[${ti}].clips[${ci}] missing valid id`);
            continue;
          }
          for (const field of ['startUs', 'durationUs', 'sourceInUs', 'sourceOutUs']) {
            if (!isNonNegativeSafeInt(clip[field])) {
              errors.push(`clip ${clip.id}.${field} must be non-negative integer microseconds`);
            }
          }
          if (clip.keyframes !== undefined) {
            if (!isPlainObject(clip.keyframes)) {
              errors.push(`clip ${clip.id}.keyframes must be an object`);
            } else {
              for (const [prop, frames] of Object.entries(clip.keyframes)) {
                if (!ANIMATABLE_PROPERTIES.includes(prop)) {
                  errors.push(`clip ${clip.id}.keyframes.${prop} unknown property`);
                }
                if (!Array.isArray(frames)) {
                  errors.push(`clip ${clip.id}.keyframes.${prop} must be an array`);
                }
              }
            }
          }
        }
      }
    }
  }

  if (timeline.reviewMarkers !== undefined) {
    if (!Array.isArray(timeline.reviewMarkers)) {
      errors.push('reviewMarkers must be an array');
    } else {
      for (let mi = 0; mi < timeline.reviewMarkers.length; mi++) {
        const m = timeline.reviewMarkers[mi];
        if (!isPlainObject(m) || typeof m.id !== 'string' || m.id.length === 0) {
          errors.push(`reviewMarkers[${mi}] missing valid id`);
          continue;
        }
        if (!isNonNegativeSafeInt(m.timeUs)) {
          errors.push(`reviewMarkers[${mi}].timeUs must be non-negative integer microseconds`);
        }
        if (typeof m.comment !== 'string' || m.comment.length === 0) {
          errors.push(`reviewMarkers[${mi}].comment must be a non-empty string`);
        }
        if (m.resolved !== undefined && typeof m.resolved !== 'boolean') {
          errors.push(`reviewMarkers[${mi}].resolved must be a boolean`);
        }
      }
    }
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/**
 * Validates an AI Copilot DSL command batch before passing to C++ `engine/dsl`.
 * @param {unknown} payload
 * @returns {{ ok: true } | { ok: false, errors: string[] }}
 */
export function validateDslBatch(payload) {
  const errors = [];
  if (!isPlainObject(payload)) {
    return { ok: false, errors: ['DSL payload must be an object'] };
  }
  if (typeof payload.transactionId !== 'string' || payload.transactionId.length === 0) {
    errors.push('transactionId must be a non-empty string');
  }
  if (!Array.isArray(payload.commands) || payload.commands.length === 0) {
    errors.push('commands must be a non-empty array');
  } else {
    payload.commands.forEach((cmd, idx) => {
      if (!isPlainObject(cmd) || !DSL_OPS.includes(cmd.op)) {
        errors.push(`commands[${idx}].op invalid: ${String(cmd?.op)}`);
      }
    });
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}
