#include "editgo_c_api.h"

#include <jni.h>
#include <cstdint>
#include <cstring>
#include <string>

namespace {

std::string jstringToUtf8(JNIEnv* env, jstring jstr) {
    if (!jstr) return {};
    const char* chars = env->GetStringUTFChars(jstr, nullptr);
    if (!chars) return {};
    std::string out(chars);
    env->ReleaseStringUTFChars(jstr, chars);
    return out;
}

EditGoEngine* fromHandle(jlong handle) noexcept {
    return reinterpret_cast<EditGoEngine*>(static_cast<uintptr_t>(handle));
}

}  // namespace

extern "C" {

JNIEXPORT jlong JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeCreateEngine(JNIEnv*, jclass) {
    return static_cast<jlong>(reinterpret_cast<uintptr_t>(editgo_engine_create()));
}

JNIEXPORT void JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeDestroyEngine(JNIEnv*, jclass, jlong handle) {
    if (auto* engine = fromHandle(handle)) {
        editgo_engine_destroy(engine);
    }
}

JNIEXPORT jboolean JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeLoadJson(JNIEnv* env,
                                                       jclass,
                                                       jlong handle,
                                                       jstring jsonStr,
                                                       jboolean strictBundleUris) {
    auto* engine = fromHandle(handle);
    if (!engine) return JNI_FALSE;
    const std::string json = jstringToUtf8(env, jsonStr);
    char errBuf[512] = {};
    const int32_t ok = editgo_engine_load_json(
        engine, json.c_str(), strictBundleUris ? 1 : 0, errBuf, sizeof(errBuf));
    return ok ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeApplyDslJson(JNIEnv* env,
                                                           jclass,
                                                           jlong handle,
                                                           jstring dslJson) {
    auto* engine = fromHandle(handle);
    if (!engine) return JNI_FALSE;
    const std::string dsl = jstringToUtf8(env, dslJson);
    char errBuf[512] = {};
    const int32_t ok = editgo_engine_apply_dsl_json(engine, dsl.c_str(), errBuf, sizeof(errBuf));
    return ok ? JNI_TRUE : JNI_FALSE;
}

/**
 * Zero-allocation frame evaluation into a caller-owned direct ByteBuffer of size >= sizeof(EditGoFrameEvalC).
 * Packed layout (little-endian):
 *   [0..7]   int64 timeline_pts_us
 *   [8..11]  uint32 layer_count
 *   [12..15] padding
 *   For each layer i in 0..layer_count-1 (stride 80 bytes):
 *     [+0..7]   int64 source_pts_us
 *     [+8..11]  int32 track_kind
 *     [+12..15] float32 pos_x
 *     [+16..19] float32 pos_y
 *     [+20..23] float32 scale
 *     [+24..27] float32 rotation_deg
 *     [+28..31] float32 opacity
 *     [+32..35] float32 volume
 *     [+36..39] float32 primary_lut_intensity
 *     [+40..71] char[32] asset_id (null-terminated)
 */
JNIEXPORT jint JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeEvaluateFramePacked(JNIEnv* env,
                                                                   jclass,
                                                                   jlong handle,
                                                                   jlong timelinePtsUs,
                                                                   jobject directOutBuffer) {
    auto* engine = fromHandle(handle);
    if (!engine || !directOutBuffer) return 0;

    auto* dst = static_cast<uint8_t*>(env->GetDirectBufferAddress(directOutBuffer));
    const jlong capacity = env->GetDirectBufferCapacity(directOutBuffer);
    if (!dst || capacity < static_cast<jlong>(16 + 16 * 72)) {
        return 0;
    }

    EditGoFrameEvalC eval{};
    if (!editgo_engine_evaluate_frame(engine, static_cast<int64_t>(timelinePtsUs), &eval)) {
        return 0;
    }

    std::memcpy(dst + 0, &eval.timeline_pts_us, sizeof(int64_t));
    std::memcpy(dst + 8, &eval.layer_count, sizeof(uint32_t));

    constexpr size_t kLayerStride = 72;
    for (uint32_t i = 0; i < eval.layer_count; ++i) {
        uint8_t* slot = dst + 16 + i * kLayerStride;
        const auto& l = eval.layers[i];
        const float px = static_cast<float>(l.pos_x);
        const float py = static_cast<float>(l.pos_y);
        const float sc = static_cast<float>(l.scale);
        const float rot = static_cast<float>(l.rotation_deg);
        const float op = static_cast<float>(l.opacity);
        const float vol = static_cast<float>(l.volume);
        const float lut = static_cast<float>(l.primary_lut_intensity);

        std::memcpy(slot + 0, &l.source_pts_us, sizeof(int64_t));
        std::memcpy(slot + 8, &l.track_kind, sizeof(int32_t));
        std::memcpy(slot + 12, &px, sizeof(float));
        std::memcpy(slot + 16, &py, sizeof(float));
        std::memcpy(slot + 20, &sc, sizeof(float));
        std::memcpy(slot + 24, &rot, sizeof(float));
        std::memcpy(slot + 28, &op, sizeof(float));
        std::memcpy(slot + 32, &vol, sizeof(float));
        std::memcpy(slot + 36, &lut, sizeof(float));
        std::memset(slot + 40, 0, 32);
        std::strncpy(reinterpret_cast<char*>(slot + 40), l.asset_id, 31);
    }

    return static_cast<jint>(eval.layer_count);
}

JNIEXPORT jboolean JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeUndo(JNIEnv*, jclass, jlong handle) {
    auto* engine = fromHandle(handle);
    return (engine && editgo_engine_undo(engine) == 1) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeRedo(JNIEnv*, jclass, jlong handle) {
    auto* engine = fromHandle(handle);
    return (engine && editgo_engine_redo(engine) == 1) ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jlong JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeGetRevision(JNIEnv*, jclass, jlong handle) {
    auto* engine = fromHandle(handle);
    return engine ? static_cast<jlong>(editgo_engine_revision(engine)) : 0;
}

JNIEXPORT jlong JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeGetDurationUs(JNIEnv*, jclass, jlong handle) {
    auto* engine = fromHandle(handle);
    return engine ? static_cast<jlong>(editgo_engine_duration_us(engine)) : 0;
}

JNIEXPORT jstring JNICALL
Java_com_editgo_engine_EditGoNativeBridge_nativeExportJson(JNIEnv* env,
                                                         jclass,
                                                         jlong handle,
                                                         jboolean pretty) {
    auto* engine = fromHandle(handle);
    if (!engine) return env->NewStringUTF("{}");
    char* json = editgo_engine_export_json(engine, pretty ? 1 : 0);
    if (!json) return env->NewStringUTF("{}");
    jstring result = env->NewStringUTF(json);
    editgo_string_free(json);
    return result;
}

}  // extern "C"

