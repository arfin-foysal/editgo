// Emscripten WebAssembly + SIMD128 entry point for PC Web (`apps/web/workers`).
#include "editgo_c_api.h"

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#define EDITGO_WASM_KEEP EMSCRIPTEN_KEEPALIVE
#else
#define EDITGO_WASM_KEEP
#endif

extern "C" {

EDITGO_WASM_KEEP EditGoEngine* wasm_create_engine() {
    return editgo_engine_create();
}

EDITGO_WASM_KEEP void wasm_destroy_engine(EditGoEngine* engine) {
    editgo_engine_destroy(engine);
}

EDITGO_WASM_KEEP int32_t wasm_load_json(EditGoEngine* engine,
                                        const char* json_str,
                                        int32_t strict_bundle_uris,
                                        char* err_buf,
                                        size_t err_buf_len) {
    return editgo_engine_load_json(engine, json_str, strict_bundle_uris, err_buf, err_buf_len);
}

EDITGO_WASM_KEEP int32_t wasm_evaluate_frame(const EditGoEngine* engine,
                                             int64_t timeline_pts_us,
                                             EditGoFrameEvalC* out_frame) {
    return editgo_engine_evaluate_frame(engine, timeline_pts_us, out_frame);
}

EDITGO_WASM_KEEP int32_t wasm_apply_dsl_json(EditGoEngine* engine,
                                             const char* dsl_json,
                                             char* err_buf,
                                             size_t err_buf_len) {
    return editgo_engine_apply_dsl_json(engine, dsl_json, err_buf, err_buf_len);
}

EDITGO_WASM_KEEP int32_t wasm_undo(EditGoEngine* engine) {
    return editgo_engine_undo(engine);
}

EDITGO_WASM_KEEP int32_t wasm_redo(EditGoEngine* engine) {
    return editgo_engine_redo(engine);
}

EDITGO_WASM_KEEP int64_t wasm_get_revision(const EditGoEngine* engine) {
    return editgo_engine_revision(engine);
}

EDITGO_WASM_KEEP int64_t wasm_get_duration_us(const EditGoEngine* engine) {
    return editgo_engine_duration_us(engine);
}

EDITGO_WASM_KEEP char* wasm_export_json(const EditGoEngine* engine, int32_t pretty) {
    return editgo_engine_export_json(engine, pretty);
}

EDITGO_WASM_KEEP void wasm_free_string(char* ptr) {
    editgo_string_free(ptr);
}

}  // extern "C"
