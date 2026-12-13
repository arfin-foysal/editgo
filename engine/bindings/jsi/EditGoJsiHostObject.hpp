#pragma once

#include "editgo_c_api.h"

#if __has_include(<jsi/jsi.h>)
#include <jsi/jsi.h>
#define EDITGO_HAS_JSI 1
#else
#define EDITGO_HAS_JSI 0
#endif

#if EDITGO_HAS_JSI
#include <memory>
#include <string>
#include <vector>

namespace editgo::bindings::jsi {

/**
 * React Native New Architecture JSI HostObject exposing synchronous, zero-bridge-serialization
 * access to the shared C++20 EditGo Engine.
 */
class EditGoJsiHostObject : public facebook::jsi::HostObject {
public:
    EditGoJsiHostObject();
    ~EditGoJsiHostObject() override;

    static void install(facebook::jsi::Runtime& runtime,
                        const std::string& globalName = "__EditGoEngine");

    facebook::jsi::Value get(facebook::jsi::Runtime& runtime,
                             const facebook::jsi::PropNameID& name) override;
    std::vector<facebook::jsi::PropNameID> getPropertyNames(
        facebook::jsi::Runtime& runtime) override;

private:
    EditGoEngine* engine_ = nullptr;
    EditGoFrameEvalC evalScratch_{};
};

}  // namespace editgo::bindings::jsi
#endif

