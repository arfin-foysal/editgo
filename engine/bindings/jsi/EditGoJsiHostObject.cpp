#include "EditGoJsiHostObject.hpp"

#if EDITGO_HAS_JSI

namespace editgo::bindings::jsi {

namespace jsi = facebook::jsi;

EditGoJsiHostObject::EditGoJsiHostObject() : engine_(editgo_engine_create()) {}

EditGoJsiHostObject::~EditGoJsiHostObject() {
    if (engine_) {
        editgo_engine_destroy(engine_);
        engine_ = nullptr;
    }
}

void EditGoJsiHostObject::install(jsi::Runtime& runtime, const std::string& globalName) {
    auto hostObj = std::make_shared<EditGoJsiHostObject>();
    runtime.global().setProperty(
        runtime,
        globalName.c_str(),
        jsi::Object::createFromHostObject(runtime, std::move(hostObj)));
}

jsi::Value EditGoJsiHostObject::get(jsi::Runtime& runtime, const jsi::PropNameID& name) {
    const std::string prop = name.utf8(runtime);

    if (prop == "loadJson") {
        return jsi::Function::createFromHostFunction(
            runtime, name, 2,
            [this](jsi::Runtime& rt, const jsi::Value&, const jsi::Value* args, size_t count) -> jsi::Value {
                if (count < 1 || !args[0].isString()) {
                    throw jsi::JSError(rt, "loadJson expects (jsonStr, strictBundleUris?)");
                }
                const std::string jsonStr = args[0].asString(rt).utf8(rt);
                const bool strict = count >= 2 ? args[1].asBool() : true;
                char errBuf[512] = {};
                const int32_t ok = editgo_engine_load_json(
                    engine_, jsonStr.c_str(), strict ? 1 : 0, errBuf, sizeof(errBuf));
                if (!ok) {
                    throw jsi::JSError(rt, errBuf[0] ? errBuf : "Failed to load timeline JSON");
                }
                return jsi::Value(true);
            });
    }

    if (prop == "applyDslJson") {
        return jsi::Function::createFromHostFunction(
            runtime, name, 1,
            [this](jsi::Runtime& rt, const jsi::Value&, const jsi::Value* args, size_t count) -> jsi::Value {
                if (count < 1 || !args[0].isString()) {
                    throw jsi::JSError(rt, "applyDslJson expects (dslJsonStr)");
                }
                const std::string dslStr = args[0].asString(rt).utf8(rt);
                char errBuf[512] = {};
                const int32_t ok = editgo_engine_apply_dsl_json(
                    engine_, dslStr.c_str(), errBuf, sizeof(errBuf));
                jsi::Object res(rt);
                res.setProperty(rt, "ok", ok == 1);
                if (!ok) {
                    res.setProperty(rt, "error", jsi::String::createFromUtf8(rt, errBuf));
                }
                res.setProperty(rt, "revision", static_cast<double>(editgo_engine_revision(engine_)));
                return res;
            });
    }

    if (prop == "evaluateFrame") {
        return jsi::Function::createFromHostFunction(
            runtime, name, 1,
            [this](jsi::Runtime& rt, const jsi::Value&, const jsi::Value* args, size_t count) -> jsi::Value {
                if (count < 1 || !args[0].isNumber()) {
                    throw jsi::JSError(rt, "evaluateFrame expects integer microsecond ptsUs");
                }
                const auto ptsUs = static_cast<int64_t>(args[0].asNumber());
                editgo_engine_evaluate_frame(engine_, ptsUs, &evalScratch_);

                jsi::Object out(rt);
                out.setProperty(rt, "timelinePtsUs", static_cast<double>(evalScratch_.timeline_pts_us));
                jsi::Array layers(rt, evalScratch_.layer_count);
                for (uint32_t i = 0; i < evalScratch_.layer_count; ++i) {
                    const auto& l = evalScratch_.layers[i];
                    jsi::Object obj(rt);
                    obj.setProperty(rt, "trackId", jsi::String::createFromUtf8(rt, l.track_id));
                    obj.setProperty(rt, "clipId", jsi::String::createFromUtf8(rt, l.clip_id));
                    obj.setProperty(rt, "assetId", jsi::String::createFromUtf8(rt, l.asset_id));
                    obj.setProperty(rt, "trackKind", static_cast<int>(l.track_kind));
                    obj.setProperty(rt, "sourcePtsUs", static_cast<double>(l.source_pts_us));
                    obj.setProperty(rt, "posX", l.pos_x);
                    obj.setProperty(rt, "posY", l.pos_y);
                    obj.setProperty(rt, "scale", l.scale);
                    obj.setProperty(rt, "rotationDeg", l.rotation_deg);
                    obj.setProperty(rt, "opacity", l.opacity);
                    obj.setProperty(rt, "volume", l.volume);
                    obj.setProperty(rt, "primaryLutId", jsi::String::createFromUtf8(rt, l.primary_lut_id));
                    obj.setProperty(rt, "primaryLutIntensity", l.primary_lut_intensity);
                    layers.setValueAtIndex(rt, i, std::move(obj));
                }
                out.setProperty(rt, "layers", std::move(layers));
                return out;
            });
    }

    if (prop == "undo") {
        return jsi::Function::createFromHostFunction(
            runtime, name, 0,
            [this](jsi::Runtime&, const jsi::Value&, const jsi::Value*, size_t) -> jsi::Value {
                return jsi::Value(editgo_engine_undo(engine_) == 1);
            });
    }

    if (prop == "redo") {
        return jsi::Function::createFromHostFunction(
            runtime, name, 0,
            [this](jsi::Runtime&, const jsi::Value&, const jsi::Value*, size_t) -> jsi::Value {
                return jsi::Value(editgo_engine_redo(engine_) == 1);
            });
    }

    if (prop == "getRevision") {
        return jsi::Function::createFromHostFunction(
            runtime, name, 0,
            [this](jsi::Runtime&, const jsi::Value&, const jsi::Value*, size_t) -> jsi::Value {
                return jsi::Value(static_cast<double>(editgo_engine_revision(engine_)));
            });
    }

    if (prop == "getDurationUs") {
        return jsi::Function::createFromHostFunction(
            runtime, name, 0,
            [this](jsi::Runtime&, const jsi::Value&, const jsi::Value*, size_t) -> jsi::Value {
                return jsi::Value(static_cast<double>(editgo_engine_duration_us(engine_)));
            });
    }

    if (prop == "exportJson") {
        return jsi::Function::createFromHostFunction(
            runtime, name, 1,
            [this](jsi::Runtime& rt, const jsi::Value&, const jsi::Value* args, size_t count) -> jsi::Value {
                const bool pretty = count >= 1 && args[0].asBool();
                char* str = editgo_engine_export_json(engine_, pretty ? 1 : 0);
                if (!str) return jsi::String::createFromUtf8(rt, "{}");
                jsi::String out = jsi::String::createFromUtf8(rt, str);
                editgo_string_free(str);
                return out;
            });
    }

    return jsi::Value::undefined();
}

std::vector<jsi::PropNameID> EditGoJsiHostObject::getPropertyNames(jsi::Runtime& runtime) {
    std::vector<jsi::PropNameID> names;
    const char* props[] = {
        "loadJson", "applyDslJson", "evaluateFrame",
        "undo", "redo", "getRevision", "getDurationUs", "exportJson"
    };
    for (const char* p : props) {
        names.push_back(jsi::PropNameID::forUtf8(runtime, p));
    }
    return names;
}

}  // namespace editgo::bindings::jsi
#endif

