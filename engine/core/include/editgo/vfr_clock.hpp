#pragma once

#include "editgo/timeline.hpp"

#include <atomic>
#include <cstddef>
#include <cstdint>
#include <vector>

namespace editgo::core {

// Per-clip VFR Presentation Timestamp lookup table built at import time.
// Lookup is O(log N) and strictly zero-allocation during playback/scrubbing.
class VfrPtsTable {
public:
    VfrPtsTable() = default;
    explicit VfrPtsTable(std::vector<Us> sortedFramePtsUs);

    void setPtsList(std::vector<Us> sortedFramePtsUs);

    [[nodiscard]] bool empty() const noexcept { return framePtsUs_.empty(); }
    [[nodiscard]] size_t frameCount() const noexcept { return framePtsUs_.size(); }

    // Returns the nearest frame PTS <= targetUs (or nearest frame when snapToNearest is true).
    [[nodiscard]] Us snapPts(Us targetUs, bool snapToNearest = false) const noexcept;

    // Estimates nominal frame index in O(log N).
    [[nodiscard]] size_t frameIndexForPts(Us targetUs) const noexcept;

private:
    std::vector<Us> framePtsUs_;
};

// Lock-free master audio clock driving video presentation snapping.
class MasterAudioClock {
public:
    void setPlaying(bool playing) noexcept { playing_.store(playing, std::memory_order_release); }
    [[nodiscard]] bool isPlaying() const noexcept { return playing_.load(std::memory_order_acquire); }

    void setPtsUs(Us ptsUs) noexcept { masterPtsUs_.store(ptsUs, std::memory_order_release); }
    [[nodiscard]] Us ptsUs() const noexcept { return masterPtsUs_.load(std::memory_order_acquire); }

    void advanceBySamples(int64_t sampleCount, int32_t sampleRateHz) noexcept;

private:
    std::atomic<Us> masterPtsUs_{0};
    std::atomic<bool> playing_{false};
};

}  // namespace editgo::core
