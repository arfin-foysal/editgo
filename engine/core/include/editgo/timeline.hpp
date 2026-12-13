#pragma once

#include <cstdint>
#include <map>
#include <string>
#include <unordered_map>
#include <vector>

namespace editgo::core {

using Us = int64_t;  // Canonical 64-bit integer microseconds

enum class TrackKind {
    Video,
    Overlay,
    Adjustment,
    Text,
    Audio,
    Sticker,
    Effect
};

enum class AssetType {
    Video,
    Audio,
    Image
};

enum class EasingType {
    Linear,
    EaseIn,
    EaseOut,
    EaseInOut,
    CubicBezier
};

enum class AnimatableProperty {
    PosX,
    PosY,
    Scale,
    Rotation,
    Opacity,
    Volume
};

struct Easing {
    EasingType type = EasingType::Linear;
    double cp1x = 0.25;
    double cp1y = 0.1;
    double cp2x = 0.25;
    double cp2y = 1.0;
};

struct Keyframe {
    Us timeUs = 0;  // Relative to clip startUs
    double value = 0.0;
    Easing easing{};
};

struct Effect {
    std::string type;  // e.g. "lut", "color"
    std::string id;    // e.g. "warm_cinema_01"
    double intensity = 1.0;
};

struct ColorGrade {
    double exposure = 0.0;
    double contrast = 1.0;
    double temperature = 0.0;
    double saturation = 1.0;
    double vignette = 0.0;
    bool hasCustomValues = false;
};

struct ReviewMarker {
    std::string id;
    Us timeUs = 0;
    std::string author;
    std::string comment;
    bool resolved = false;
    std::string createdAt;
};

struct Clip {
    std::string id;
    std::string assetId;
    Us startUs = 0;
    Us durationUs = 0;
    Us sourceInUs = 0;
    Us sourceOutUs = 0;
    double speed = 1.0;
    bool preservePitch = true;
    bool reverse = false;
    std::string linkedClipId;
    ColorGrade colorGrade{};
    std::vector<Effect> effects;
    std::map<AnimatableProperty, std::vector<Keyframe>> keyframes;
};

struct Transition {
    std::string id;
    std::string clipAId;
    std::string clipBId;
    std::string type;
    Us durationUs = 0;
};

struct Track {
    std::string id;
    TrackKind kind = TrackKind::Video;
    bool isMagnetic = false;
    std::vector<Clip> clips;
    std::vector<Transition> transitions;
};

struct Asset {
    std::string id;
    AssetType type = AssetType::Video;
    std::string sourceUri;
    std::string proxyUri;
    std::string sha256;
    Us durationUs = 0;
    int32_t width = 0;
    int32_t height = 0;
    int32_t rotationDeg = 0;
    bool isVfr = false;
    std::string colorTransfer = "rec709";
    std::string colorRange = "limited";
    std::string colorMatrix = "bt709";
    bool hasAlpha = false;
};

struct CanvasBackground {
    std::string type = "solid";  // "solid", "blur", "gradient", "image"
    double intensity = 0.0;
    std::string color = "#000000";
};

struct Canvas {
    int32_t width = 1080;
    int32_t height = 1920;
    double fps = 60.0;
    std::string colorSpace = "rec709";
    CanvasBackground background{};
};

struct Timeline {
    std::string schemaVersion = "1.0.0";
    std::string projectId;
    int64_t revision = 1;
    std::string title = "Untitled Project";
    Canvas canvas{};
    std::unordered_map<std::string, Asset> assets;
    std::vector<Track> tracks;
    std::vector<ReviewMarker> reviewMarkers;

    [[nodiscard]] Us durationUs() const noexcept;
    [[nodiscard]] Track* findTrack(const std::string& trackId) noexcept;
    [[nodiscard]] const Track* findTrack(const std::string& trackId) const noexcept;
    [[nodiscard]] Clip* findClip(const std::string& clipId, Track** outTrack = nullptr) noexcept;
    [[nodiscard]] const Clip* findClip(const std::string& clipId, const Track** outTrack = nullptr) const noexcept;
    void normalizeKeyframes() noexcept;
};

[[nodiscard]] const char* toString(TrackKind kind) noexcept;
[[nodiscard]] bool parseTrackKind(const std::string& str, TrackKind& out) noexcept;
[[nodiscard]] const char* toString(AssetType type) noexcept;
[[nodiscard]] bool parseAssetType(const std::string& str, AssetType& out) noexcept;
[[nodiscard]] const char* toString(EasingType type) noexcept;
[[nodiscard]] bool parseEasingType(const std::string& str, EasingType& out) noexcept;
[[nodiscard]] const char* toString(AnimatableProperty prop) noexcept;
[[nodiscard]] bool parseAnimatableProperty(const std::string& str, AnimatableProperty& out) noexcept;

}  // namespace editgo::core
