#pragma once

#include "editgo/history.hpp"

#include <string>

namespace editgo::dsl {

struct DslExecutionResult {
    bool ok = false;
    std::string transactionId;
    std::string summary;
    size_t executedCommandCount = 0;
    std::string errorMessage;
};

// Parses, validates, and executes an AI Copilot DSL JSON batch atomically on `session`.
// If any command fails validation, the entire transaction rolls back cleanly.
DslExecutionResult executeDslBatchJson(core::TimelineSession& session, const std::string& dslJson);

}  // namespace editgo::dsl
