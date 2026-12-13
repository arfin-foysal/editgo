#pragma once

#include "editgo/timeline.hpp"

#include <string>

namespace editgo::serialization {

// Validates that an .editgo archive relative URI has no path traversal (`..`),
// backslashes, absolute OS paths, URL schemes, or control characters.
[[nodiscard]] bool isSafeBundleUri(const std::string& uri) noexcept;

// Parses Canonical Timeline JSON into `out`.
// When `strictBundleUris` is true (e.g. .editgo bundle import), rejects unsafe asset URIs.
bool parseTimelineJson(const std::string& jsonStr,
                       core::Timeline& out,
                       std::string& outError,
                       bool strictBundleUris = true);

std::string serializeTimelineJson(const core::Timeline& timeline, bool pretty = false);

}  // namespace editgo::serialization
