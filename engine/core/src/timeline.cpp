#include "editgo/timeline.hpp"

#include <algorithm>

namespace editgo::core {

Us Timeline::durationUs() const noexcept {
    Us maxEnd = 0;
    for (const auto& track : tracks) {
        for (const auto& clip : track.clips) {
            const Us end = clip.startUs + std::max<Us>(0, clip.durationUs);
            if (end > maxEnd) {
                maxEnd = end;
            }
        }
    }
    return maxEnd;
}

Track* Timeline::findTrack(const std::string& trackId) noexcept {
    for (auto& track : tracks) {
        if (track.id == trackId) {
            return &track;
        }
    }
    return nullptr;
}

const Track* Timeline::findTrack(const std::string& trackId) const noexcept {
    for (const auto& track : tracks) {
        if (track.id == trackId) {
            return &track;
        }
    }
    return nullptr;
}

Clip* Timeline::findClip(const std::string& clipId, Track** outTrack) noexcept {
    for (auto& track : tracks) {
        for (auto& clip : track.clips) {
            if (clip.id == clipId) {
                if (outTrack) {
                    *outTrack = &track;
                }
                return &clip;
            }
        }
    }
    if (outTrack) {
        *outTrack = nullptr;
    }
    return nullptr;
}

const Clip* Timeline::findClip(const std::string& clipId, const Track** outTrack) const noexcept {
    for (const auto& track : tracks) {
        for (const auto& clip : track.clips) {
            if (clip.id == clipId) {
                if (outTrack) {
                    *outTrack = &track;
                }
                return &clip;
            }
        }
    }
    if (outTrack) {
        *outTrack = nullptr;
    }
    return nullptr;
}

void Timeline::normalizeKeyframes() noexcept {
    for (auto& track : tracks) {
        for (auto& clip : track.clips) {
            for (auto& [prop, frames] : clip.keyframes) {
                (void)prop;
                std::sort(frames.begin(), frames.end(), [](const Keyframe& a, const Keyframe& b) {
                    return a.timeUs < b.timeUs;
                });
            }
        }
    }
}

const char* toString(TrackKind kind) noexcept {
    switch (kind) {
        case TrackKind::Video: return "video";
        case TrackKind::Overlay: return "overlay";
        case TrackKind::Adjustment: return "adjustment";
        case TrackKind::Text: return "text";
        case TrackKind::Audio: return "audio";
        case TrackKind::Sticker: return "sticker";
        case TrackKind::Effect: return "effect";
    }
    return "video";
}

bool parseTrackKind(const std::string& str, TrackKind& out) noexcept {
    if (str == "video") { out = TrackKind::Video; return true; }
    if (str == "overlay") { out = TrackKind::Overlay; return true; }
    if (str == "adjustment") { out = TrackKind::Adjustment; return true; }
    if (str == "text") { out = TrackKind::Text; return true; }
    if (str == "audio") { out = TrackKind::Audio; return true; }
    if (str == "sticker") { out = TrackKind::Sticker; return true; }
    if (str == "effect") { out = TrackKind::Effect; return true; }
    return false;
}

const char* toString(AssetType type) noexcept {
    switch (type) {
        case AssetType::Video: return "video";
        case AssetType::Audio: return "audio";
        case AssetType::Image: return "image";
    }
    return "video";
}

bool parseAssetType(const std::string& str, AssetType& out) noexcept {
    if (str == "video") { out = AssetType::Video; return true; }
    if (str == "audio") { out = AssetType::Audio; return true; }
    if (str == "image") { out = AssetType::Image; return true; }
    return false;
}

const char* toString(EasingType type) noexcept {
    switch (type) {
        case EasingType::Linear: return "linear";
        case EasingType::EaseIn: return "ease_in";
        case EasingType::EaseOut: return "ease_out";
        case EasingType::EaseInOut: return "ease_in_out";
        case EasingType::CubicBezier: return "cubic_bezier";
    }
    return "linear";
}

bool parseEasingType(const std::string& str, EasingType& out) noexcept {
    if (str == "linear") { out = EasingType::Linear; return true; }
    if (str == "ease_in") { out = EasingType::EaseIn; return true; }
    if (str == "ease_out") { out = EasingType::EaseOut; return true; }
    if (str == "ease_in_out") { out = EasingType::EaseInOut; return true; }
    if (str == "cubic_bezier") { out = EasingType::CubicBezier; return true; }
    return false;
}

const char* toString(AnimatableProperty prop) noexcept {
    switch (prop) {
        case AnimatableProperty::PosX: return "posX";
        case AnimatableProperty::PosY: return "posY";
        case AnimatableProperty::Scale: return "scale";
        case AnimatableProperty::Rotation: return "rotation";
        case AnimatableProperty::Opacity: return "opacity";
        case AnimatableProperty::Volume: return "volume";
    }
    return "posX";
}

bool parseAnimatableProperty(const std::string& str, AnimatableProperty& out) noexcept {
    if (str == "posX") { out = AnimatableProperty::PosX; return true; }
    if (str == "posY") { out = AnimatableProperty::PosY; return true; }
    if (str == "scale") { out = AnimatableProperty::Scale; return true; }
    if (str == "rotation") { out = AnimatableProperty::Rotation; return true; }
    if (str == "opacity") { out = AnimatableProperty::Opacity; return true; }
    if (str == "volume") { out = AnimatableProperty::Volume; return true; }
    return false;
}

}  // namespace editgo::core
