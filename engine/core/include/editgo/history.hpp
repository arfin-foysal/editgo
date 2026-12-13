#pragma once

#include "editgo/timeline.hpp"

#include <atomic>
#include <functional>
#include <memory>
#include <mutex>
#include <string>
#include <vector>

namespace editgo::core {

struct HistoryEntry {
    std::string label;
    std::shared_ptr<const Timeline> before;
    std::shared_ptr<const Timeline> after;
};

// Manages timeline state with:
// 1. Lock-free immutable snapshot reads for render/audio threads (`snapshot()`).
// 2. Gesture coalescing (`beginGesture()` / `commitGesture()`) so 60fps drags create 1 undo entry.
// 3. Atomic transaction application for AI Copilot DSL batches.
class TimelineSession {
public:
    explicit TimelineSession(Timeline initialTimeline = Timeline{});

    // Snapshot reads for UI/tests (`snapshot()`) and wait-free raw pointer read for
    // real-time render/audio hot paths (`snapshotRaw()`).
    [[nodiscard]] std::shared_ptr<const Timeline> snapshot() const noexcept;
    [[nodiscard]] const Timeline* snapshotRaw() const noexcept {
        return rawSnapshot_.load(std::memory_order_acquire);
    }

    // Immediate non-gesture edit (recorded as one undo entry, increments revision).
    bool applyEdit(const std::string& label, const std::function<bool(Timeline&)>& mutator);

    // Gesture lifecycle for continuous drags (sliders, pinch-transform, trim handle).
    bool beginGesture(const std::string& label);
    bool updateGesturePreview(const std::function<bool(Timeline&)>& mutator);
    bool commitGesture();
    bool cancelGesture();
    [[nodiscard]] bool inGesture() const noexcept;

    bool undo();
    bool redo();

    [[nodiscard]] size_t undoCount() const noexcept;
    [[nodiscard]] size_t redoCount() const noexcept;

    void reset(Timeline newTimeline);

private:
    void publish(std::shared_ptr<const Timeline> next) noexcept;

    mutable std::mutex editMutex_;
    mutable std::mutex snapshotMutex_;
    std::shared_ptr<const Timeline> currentSnapshot_;
    std::atomic<const Timeline*> rawSnapshot_{nullptr};

    bool gestureActive_ = false;
    std::string gestureLabel_;
    std::shared_ptr<const Timeline> gestureBaseline_;
    bool gestureDirty_ = false;

    std::vector<HistoryEntry> undoStack_;
    std::vector<HistoryEntry> redoStack_;
};

}  // namespace editgo::core
