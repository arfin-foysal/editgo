#pragma once

#include "editgo/timeline.hpp"

#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>

namespace editgo::core {

inline constexpr size_t kMaxRenderLayers = 16;
inline constexpr size_t kMaxLayerEffects = 8;
inline constexpr size_t kMaxActiveTransitions = 8;

struct EvaluatedEffect {
    std::string_view type;
    std::string_view id;
    double intensity = 1.0;
};

struct EvaluatedLayer {
    std::string_view trackId;
    TrackKind trackKind = TrackKind::Video;
    std::string_view clipId;
    std::string_view assetId;
    Us clipLocalUs = 0;
    Us sourcePtsUs = 0;

    double posX = 0.0;
    double posY = 0.0;
    double scale = 1.0;
    double rotationDeg = 0.0;
    double opacity = 1.0;
    double volume = 1.0;

    std::array<EvaluatedEffect, kMaxLayerEffects> effects{};
    size_t effectCount = 0;
};

struct EvaluatedTransition {
    std::string_view id;
    std::string_view type;
    std::string_view clipAId;
    std::string_view clipBId;
    double progress = 0.0;  // [0.0, 1.0]
};

// Fixed-capacity evaluation output for zero-allocation hot-path rendering.
struct FrameEvalResult {
    Us timelinePtsUs = 0;
    std::array<EvaluatedLayer, kMaxRenderLayers> layers{};
    size_t layerCount = 0;
    std::array<EvaluatedTransition, kMaxActiveTransitions> transitions{};
    size_t transitionCount = 0;
    bool truncatedLayers = false;

    void clear() noexcept {
        timelinePtsUs = 0;
        layerCount = 0;
        transitionCount = 0;
        truncatedLayers = false;
    }
};

// Pure math helpers (zero allocation)
[[nodiscard]] double evaluateEasing(const Easing& easing, double u) noexcept;
[[nodiscard]] double evaluateKeyframes(const std::vector<Keyframe>& keyframes,
                                       Us clipLocalUs,
                                       double defaultValue) noexcept;
[[nodiscard]] Us mapTimelineToSourceUs(const Clip& clip, Us clipLocalUs) noexcept;

// Zero-allocation frame evaluator. Caller owns `out` and passes a pre-allocated struct.
void evaluateFrame(const Timeline& timeline, Us timelinePtsUs, FrameEvalResult& out) noexcept;

}  // namespace editgo::core
