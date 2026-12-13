#include "editgo_c_api.h"

#include "editgo/dsl_executor.hpp"
#include "editgo/evaluator.hpp"
#include "editgo/history.hpp"
#include "editgo/timeline_json.hpp"

#include <algorithm>
#include <cstdlib>
#include <cstring>
#include <string>

struct EditGoEngine {
    editgo::core::TimelineSession session{editgo::core::Timeline{}};
};

namespace {

void copyTruncated(char* dst, size_t dstSize, std::string_view src) noexcept {
    if (!dst || dstSize == 0) return;
    const size_t n = std::min(dstSize - 1, src.size());
    if (n > 0) {
        std::memcpy(dst, src.data(), n);
    }
    dst[n] = '\0';
}

}  // namespace

extern "C" {

EditGoEngine* editgo_engine_create(void) {
    return new EditGoEngine{};
}

void editgo_engine_destroy(EditGoEngine* engine) {
    delete engine;
}

int32_t editgo_engine_load_json(EditGoEngine* engine,
                                const char* json_str,
                                int32_t strict_bundle_uris,
                                char* err_buf,
                                size_t err_buf_len) {
    if (!engine || !json_str) {
        copyTruncated(err_buf, err_buf_len, "Invalid arguments");
        return 0;
    }
    editgo::core::Timeline tl;
    std::string err;
    if (!editgo::serialization::parseTimelineJson(json_str, tl, err, strict_bundle_uris != 0)) {
        copyTruncated(err_buf, err_buf_len, err);
        return 0;
    }
    engine->session.reset(std::move(tl));
    return 1;
}

int32_t editgo_engine_evaluate_frame(const EditGoEngine* engine,
                                     int64_t timeline_pts_us,
                                     EditGoFrameEvalC* out_frame) {
    if (!engine || !out_frame) return 0;
    auto snap = engine->session.snapshot();
    if (!snap) return 0;

    editgo::core::FrameEvalResult res;
    editgo::core::evaluateFrame(*snap, timeline_pts_us, res);

    out_frame->timeline_pts_us = res.timelinePtsUs;
    out_frame->layer_count = static_cast<uint32_t>(res.layerCount);
    for (size_t i = 0; i < res.layerCount; ++i) {
        const auto& src = res.layers[i];
        auto& dst = out_frame->layers[i];
        copyTruncated(dst.track_id, sizeof(dst.track_id), src.trackId);
        copyTruncated(dst.clip_id, sizeof(dst.clip_id), src.clipId);
        copyTruncated(dst.asset_id, sizeof(dst.asset_id), src.assetId);
        dst.track_kind = static_cast<int32_t>(src.trackKind);
        dst.clip_local_us = src.clipLocalUs;
        dst.source_pts_us = src.sourcePtsUs;
        dst.pos_x = src.posX;
        dst.pos_y = src.posY;
        dst.scale = src.scale;
        dst.rotation_deg = src.rotationDeg;
        dst.opacity = src.opacity;
        dst.volume = src.volume;
        dst.primary_lut_id[0] = '\0';
        dst.primary_lut_intensity = 0.0;
        for (size_t fx = 0; fx < src.effectCount; ++fx) {
            if (src.effects[fx].type == "lut") {
                copyTruncated(dst.primary_lut_id, sizeof(dst.primary_lut_id), src.effects[fx].id);
                dst.primary_lut_intensity = src.effects[fx].intensity;
                break;
            }
        }
    }
    return 1;
}

int32_t editgo_engine_apply_dsl_json(EditGoEngine* engine,
                                     const char* dsl_json,
                                     char* err_buf,
                                     size_t err_buf_len) {
    if (!engine || !dsl_json) {
        copyTruncated(err_buf, err_buf_len, "Invalid arguments");
        return 0;
    }
    const auto res = editgo::dsl::executeDslBatchJson(engine->session, dsl_json);
    if (!res.ok) {
        copyTruncated(err_buf, err_buf_len, res.errorMessage);
        return 0;
    }
    return 1;
}

int32_t editgo_engine_undo(EditGoEngine* engine) {
    if (!engine) return 0;
    return engine->session.undo() ? 1 : 0;
}

int32_t editgo_engine_redo(EditGoEngine* engine) {
    if (!engine) return 0;
    return engine->session.redo() ? 1 : 0;
}

int64_t editgo_engine_revision(const EditGoEngine* engine) {
    if (!engine) return 0;
    auto snap = engine->session.snapshot();
    return snap ? snap->revision : 0;
}

int64_t editgo_engine_duration_us(const EditGoEngine* engine) {
    if (!engine) return 0;
    auto snap = engine->session.snapshot();
    return snap ? snap->durationUs() : 0;
}

char* editgo_engine_export_json(const EditGoEngine* engine, int32_t pretty) {
    if (!engine) return nullptr;
    auto snap = engine->session.snapshot();
    if (!snap) return nullptr;
    const std::string json = editgo::serialization::serializeTimelineJson(*snap, pretty != 0);
    char* buf = static_cast<char*>(std::malloc(json.size() + 1));
    if (!buf) return nullptr;
    std::memcpy(buf, json.data(), json.size() + 1);
    return buf;
}

void editgo_string_free(char* ptr) {
    std::free(ptr);
}

}  // extern "C"
