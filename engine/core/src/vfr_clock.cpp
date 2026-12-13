#include "editgo/vfr_clock.hpp"

#include <algorithm>
#include <cmath>

namespace editgo::core {

VfrPtsTable::VfrPtsTable(std::vector<Us> sortedFramePtsUs) {
    setPtsList(std::move(sortedFramePtsUs));
}

void VfrPtsTable::setPtsList(std::vector<Us> sortedFramePtsUs) {
    framePtsUs_ = std::move(sortedFramePtsUs);
    if (!std::is_sorted(framePtsUs_.begin(), framePtsUs_.end())) {
        std::sort(framePtsUs_.begin(), framePtsUs_.end());
    }
}

Us VfrPtsTable::snapPts(Us targetUs, bool snapToNearest) const noexcept {
    if (framePtsUs_.empty()) {
        return std::max<Us>(0, targetUs);
    }
    if (targetUs <= framePtsUs_.front()) {
        return framePtsUs_.front();
    }
    if (targetUs >= framePtsUs_.back()) {
        return framePtsUs_.back();
    }

    const auto it = std::upper_bound(framePtsUs_.begin(), framePtsUs_.end(), targetUs);
    const Us prevPts = *(it - 1);
    if (!snapToNearest || it == framePtsUs_.end()) {
        return prevPts;
    }

    const Us nextPts = *it;
    return (targetUs - prevPts <= nextPts - targetUs) ? prevPts : nextPts;
}

size_t VfrPtsTable::frameIndexForPts(Us targetUs) const noexcept {
    if (framePtsUs_.empty() || targetUs <= framePtsUs_.front()) {
        return 0;
    }
    if (targetUs >= framePtsUs_.back()) {
        return framePtsUs_.size() - 1;
    }
    const auto it = std::upper_bound(framePtsUs_.begin(), framePtsUs_.end(), targetUs);
    return static_cast<size_t>((it - framePtsUs_.begin()) - 1);
}

void MasterAudioClock::advanceBySamples(int64_t sampleCount, int32_t sampleRateHz) noexcept {
    if (sampleCount <= 0 || sampleRateHz <= 0) {
        return;
    }
    const Us deltaUs = (sampleCount * 1'000'000LL) / static_cast<int64_t>(sampleRateHz);
    masterPtsUs_.fetch_add(deltaUs, std::memory_order_acq_rel);
}

}  // namespace editgo::core
