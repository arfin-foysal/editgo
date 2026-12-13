#include "editgo/evaluator.hpp"

#include <algorithm>
#include <cmath>

namespace editgo::core {

namespace {

double sampleCubicBezier1D(double p1, double p2, double t) noexcept {
    const double inv = 1.0 - t;
    return 3.0 * inv * inv * t * p1 + 3.0 * inv * t * t * p2 + t * t * t;
}

double sampleCubicBezierDerivative1D(double p1, double p2, double t) noexcept {
    const double inv = 1.0 - t;
    return 3.0 * inv * inv * p1 + 6.0 * inv * t * (p2 - p1) + 3.0 * t * t * (1.0 - p2);
}

double solveCubicBezierY(double x1, double y1, double x2, double y2, double u) noexcept {
    if (u <= 0.0) return 0.0;
    if (u >= 1.0) return 1.0;

    // Initial guess + Newton-Raphson with bisection bounds
    double lo = 0.0;
    double hi = 1.0;
    double t = u;

    for (int i = 0; i < 8; ++i) {
        const double x = sampleCubicBezier1D(x1, x2, t);
        const double err = x - u;
        if (std::abs(err) < 1e-6) {
            break;
        }
        if (err < 0.0) {
            lo = t;
        } else {
            hi = t;
        }
        const double dx = sampleCubicBezierDerivative1D(x1, x2, t);
        if (std::abs(dx) > 1e-6) {
            const double next = t - err / dx;
            if (next > lo && next < hi) {
                t = next;
                continue;
            }
        }
        t = 0.5 * (lo + hi);
    }

    return sampleCubicBezier1D(y1, y2, t);
}

void evaluateClipProperties(const Clip& clip, Us clipLocalUs, EvaluatedLayer& layer) noexcept {
    layer.posX = 0.0;
    layer.posY = 0.0;
    layer.scale = 1.0;
    layer.rotationDeg = 0.0;
    layer.opacity = 1.0;
    layer.volume = 1.0;

    for (const auto& [prop, frames] : clip.keyframes) {
        switch (prop) {
            case AnimatableProperty::PosX:
                layer.posX = evaluateKeyframes(frames, clipLocalUs, 0.0);
                break;
            case AnimatableProperty::PosY:
                layer.posY = evaluateKeyframes(frames, clipLocalUs, 0.0);
                break;
            case AnimatableProperty::Scale:
                layer.scale = evaluateKeyframes(frames, clipLocalUs, 1.0);
                break;
            case AnimatableProperty::Rotation:
                layer.rotationDeg = evaluateKeyframes(frames, clipLocalUs, 0.0);
                break;
            case AnimatableProperty::Opacity:
                layer.opacity = std::clamp(evaluateKeyframes(frames, clipLocalUs, 1.0), 0.0, 1.0);
                break;
            case AnimatableProperty::Volume:
                layer.volume = std::clamp(evaluateKeyframes(frames, clipLocalUs, 1.0), 0.0, 2.0);
                break;
        }
    }
}

}  // namespace

double evaluateEasing(const Easing& easing, double u) noexcept {
    const double clamped = std::clamp(u, 0.0, 1.0);
    switch (easing.type) {
        case EasingType::Linear:
            return clamped;
        case EasingType::EaseIn:
            return solveCubicBezierY(0.42, 0.0, 1.0, 1.0, clamped);
        case EasingType::EaseOut:
            return solveCubicBezierY(0.0, 0.0, 0.58, 1.0, clamped);
        case EasingType::EaseInOut:
            return solveCubicBezierY(0.42, 0.0, 0.58, 1.0, clamped);
        case EasingType::CubicBezier:
            return solveCubicBezierY(
                std::clamp(easing.cp1x, 0.0, 1.0),
                easing.cp1y,
                std::clamp(easing.cp2x, 0.0, 1.0),
                easing.cp2y,
                clamped);
    }
    return clamped;
}

double evaluateKeyframes(const std::vector<Keyframe>& keyframes,
                         Us clipLocalUs,
                         double defaultValue) noexcept {
    if (keyframes.empty()) {
        return defaultValue;
    }
    if (keyframes.size() == 1 || clipLocalUs <= keyframes.front().timeUs) {
        return keyframes.front().value;
    }
    if (clipLocalUs >= keyframes.back().timeUs) {
        return keyframes.back().value;
    }

    const auto it = std::upper_bound(
        keyframes.begin(),
        keyframes.end(),
        clipLocalUs,
        [](Us t, const Keyframe& kf) { return t < kf.timeUs; });

    const size_t rightIdx = static_cast<size_t>(it - keyframes.begin());
    const Keyframe& k0 = keyframes[rightIdx - 1];
    const Keyframe& k1 = keyframes[rightIdx];

    const Us spanUs = k1.timeUs - k0.timeUs;
    if (spanUs <= 0) {
        return k1.value;
    }

    const double u = static_cast<double>(clipLocalUs - k0.timeUs) / static_cast<double>(spanUs);
    const double eased = evaluateEasing(k0.easing, u);
    return k0.value + (k1.value - k0.value) * eased;
}

Us mapTimelineToSourceUs(const Clip& clip, Us clipLocalUs) noexcept {
    const double safeSpeed = (clip.speed > 0.0) ? clip.speed : 1.0;
    const Us scaledLocal = static_cast<Us>(std::llround(static_cast<double>(clipLocalUs) * safeSpeed));

    if (clip.reverse) {
        const Us anchorOut = (clip.sourceOutUs > clip.sourceInUs)
            ? clip.sourceOutUs
            : (clip.sourceInUs + clip.durationUs);
        const Us mapped = anchorOut - scaledLocal;
        return std::max<Us>(clip.sourceInUs, mapped);
    }

    const Us mapped = clip.sourceInUs + scaledLocal;
    if (clip.sourceOutUs > clip.sourceInUs) {
        return std::min<Us>(clip.sourceOutUs, mapped);
    }
    return mapped;
}

void evaluateFrame(const Timeline& timeline, Us timelinePtsUs, FrameEvalResult& out) noexcept {
    out.clear();
    out.timelinePtsUs = std::max<Us>(0, timelinePtsUs);

    for (const auto& track : timeline.tracks) {
        for (const auto& clip : track.clips) {
            if (clip.durationUs <= 0) {
                continue;
            }
            const Us clipEndUs = clip.startUs + clip.durationUs;
            if (out.timelinePtsUs < clip.startUs || out.timelinePtsUs >= clipEndUs) {
                continue;
            }

            if (out.layerCount >= kMaxRenderLayers) {
                out.truncatedLayers = true;
                break;
            }

            EvaluatedLayer& layer = out.layers[out.layerCount++];
            layer.trackId = track.id;
            layer.trackKind = track.kind;
            layer.clipId = clip.id;
            layer.assetId = clip.assetId;
            layer.clipLocalUs = out.timelinePtsUs - clip.startUs;
            layer.sourcePtsUs = mapTimelineToSourceUs(clip, layer.clipLocalUs);

            evaluateClipProperties(clip, layer.clipLocalUs, layer);

            layer.effectCount = 0;
            for (const auto& fx : clip.effects) {
                if (layer.effectCount >= kMaxLayerEffects) {
                    break;
                }
                layer.effects[layer.effectCount++] = EvaluatedEffect{
                    fx.type,
                    fx.id,
                    fx.intensity
                };
            }
        }

        // Evaluate active transitions centered around the boundary between clipA and clipB
        for (const auto& trn : track.transitions) {
            if (trn.durationUs <= 0 || out.transitionCount >= kMaxActiveTransitions) {
                continue;
            }
            const Clip* clipA = nullptr;
            const Clip* clipB = nullptr;
            for (const auto& c : track.clips) {
                if (c.id == trn.clipAId) clipA = &c;
                if (c.id == trn.clipBId) clipB = &c;
            }
            if (!clipA || !clipB) {
                continue;
            }

            const Us boundaryUs = clipA->startUs + clipA->durationUs;
            const Us halfDurUs = trn.durationUs / 2;
            const Us trnStartUs = boundaryUs - halfDurUs;
            const Us trnEndUs = trnStartUs + trn.durationUs;
            if (out.timelinePtsUs >= trnStartUs && out.timelinePtsUs < trnEndUs) {
                EvaluatedTransition& et = out.transitions[out.transitionCount++];
                et.id = trn.id;
                et.type = trn.type;
                et.clipAId = trn.clipAId;
                et.clipBId = trn.clipBId;
                et.progress = static_cast<double>(out.timelinePtsUs - trnStartUs) /
                              static_cast<double>(trn.durationUs);
            }
        }
    }
}

}  // namespace editgo::core
