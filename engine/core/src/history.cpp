#include "editgo/history.hpp"

namespace editgo::core {

TimelineSession::TimelineSession(Timeline initialTimeline) {
    initialTimeline.normalizeKeyframes();
    auto initial = std::make_shared<const Timeline>(std::move(initialTimeline));
    publish(std::move(initial));
}

std::shared_ptr<const Timeline> TimelineSession::snapshot() const noexcept {
    std::lock_guard<std::mutex> lock(snapshotMutex_);
    return currentSnapshot_;
}

void TimelineSession::publish(std::shared_ptr<const Timeline> next) noexcept {
    rawSnapshot_.store(next.get(), std::memory_order_release);
    std::lock_guard<std::mutex> lock(snapshotMutex_);
    currentSnapshot_ = std::move(next);
}

bool TimelineSession::applyEdit(const std::string& label, const std::function<bool(Timeline&)>& mutator) {
    std::lock_guard<std::mutex> lock(editMutex_);
    if (gestureActive_) {
        return false;
    }

    auto before = snapshot();
    auto working = std::make_shared<Timeline>(*before);
    if (!mutator(*working)) {
        return false;
    }
    working->revision = before->revision + 1;
    working->normalizeKeyframes();

    auto after = std::shared_ptr<const Timeline>(std::move(working));
    undoStack_.push_back(HistoryEntry{label, before, after});
    redoStack_.clear();
    publish(std::move(after));
    return true;
}

bool TimelineSession::beginGesture(const std::string& label) {
    std::lock_guard<std::mutex> lock(editMutex_);
    if (gestureActive_) {
        return false;
    }
    gestureActive_ = true;
    gestureLabel_ = label;
    gestureBaseline_ = snapshot();
    gestureDirty_ = false;
    return true;
}

bool TimelineSession::updateGesturePreview(const std::function<bool(Timeline&)>& mutator) {
    std::lock_guard<std::mutex> lock(editMutex_);
    if (!gestureActive_) {
        return false;
    }

    auto current = snapshot();
    auto working = std::make_shared<Timeline>(*current);
    if (!mutator(*working)) {
        return false;
    }
    working->normalizeKeyframes();
    gestureDirty_ = true;
    publish(std::shared_ptr<const Timeline>(std::move(working)));
    return true;
}

bool TimelineSession::commitGesture() {
    std::lock_guard<std::mutex> lock(editMutex_);
    if (!gestureActive_) {
        return false;
    }

    auto current = snapshot();
    gestureActive_ = false;

    if (!gestureDirty_) {
        gestureBaseline_.reset();
        gestureLabel_.clear();
        return true;
    }

    auto finalized = std::make_shared<Timeline>(*current);
    finalized->revision = gestureBaseline_->revision + 1;
    finalized->normalizeKeyframes();
    auto after = std::shared_ptr<const Timeline>(std::move(finalized));

    undoStack_.push_back(HistoryEntry{gestureLabel_, gestureBaseline_, after});
    redoStack_.clear();
    publish(std::move(after));

    gestureBaseline_.reset();
    gestureLabel_.clear();
    gestureDirty_ = false;
    return true;
}

bool TimelineSession::cancelGesture() {
    std::lock_guard<std::mutex> lock(editMutex_);
    if (!gestureActive_) {
        return false;
    }
    publish(gestureBaseline_);
    gestureActive_ = false;
    gestureBaseline_.reset();
    gestureLabel_.clear();
    gestureDirty_ = false;
    return true;
}

bool TimelineSession::inGesture() const noexcept {
    std::lock_guard<std::mutex> lock(editMutex_);
    return gestureActive_;
}

bool TimelineSession::undo() {
    std::lock_guard<std::mutex> lock(editMutex_);
    if (gestureActive_ || undoStack_.empty()) {
        return false;
    }
    HistoryEntry entry = std::move(undoStack_.back());
    undoStack_.pop_back();
    publish(entry.before);
    redoStack_.push_back(std::move(entry));
    return true;
}

bool TimelineSession::redo() {
    std::lock_guard<std::mutex> lock(editMutex_);
    if (gestureActive_ || redoStack_.empty()) {
        return false;
    }
    HistoryEntry entry = std::move(redoStack_.back());
    redoStack_.pop_back();
    publish(entry.after);
    undoStack_.push_back(std::move(entry));
    return true;
}

size_t TimelineSession::undoCount() const noexcept {
    std::lock_guard<std::mutex> lock(editMutex_);
    return undoStack_.size();
}

size_t TimelineSession::redoCount() const noexcept {
    std::lock_guard<std::mutex> lock(editMutex_);
    return redoStack_.size();
}

void TimelineSession::reset(Timeline newTimeline) {
    std::lock_guard<std::mutex> lock(editMutex_);
    gestureActive_ = false;
    gestureBaseline_.reset();
    gestureLabel_.clear();
    gestureDirty_ = false;
    undoStack_.clear();
    redoStack_.clear();
    newTimeline.normalizeKeyframes();
    publish(std::make_shared<const Timeline>(std::move(newTimeline)));
}

}  // namespace editgo::core
