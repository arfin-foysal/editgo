package com.editgo.engine

import java.nio.ByteBuffer
import java.nio.ByteOrder

data class EvaluatedLayerSnapshot(
    var sourcePtsUs: Long = 0L,
    var trackKind: Int = 0,
    var posX: Float = 0f,
    var posY: Float = 0f,
    var scale: Float = 1f,
    var rotationDeg: Float = 0f,
    var opacity: Float = 1f,
    var volume: Float = 1f,
    var lutIntensity: Float = 0f,
    var assetId: String = "",
)

/**
 * Kotlin JNI bridge to the shared C++20 EditGo core (`libeditgo_jni.so`).
 * Uses a pre-allocated direct ByteBuffer so 60fps/120fps frame evaluation performs zero GC allocations.
 */
class EditGoNativeBridge : AutoCloseable {
    companion object {
        private const val MAX_LAYERS = 16
        private const val HEADER_BYTES = 16
        private const val LAYER_STRIDE = 72

        init {
            System.loadLibrary("editgo_jni")
        }

        @JvmStatic external fun nativeCreateEngine(): Long
        @JvmStatic external fun nativeDestroyEngine(handle: Long)
        @JvmStatic external fun nativeLoadJson(handle: Long, jsonStr: String, strictBundleUris: Boolean): Boolean
        @JvmStatic external fun nativeApplyDslJson(handle: Long, dslJson: String): Boolean
        @JvmStatic external fun nativeEvaluateFramePacked(handle: Long, timelinePtsUs: Long, directOutBuffer: ByteBuffer): Int
        @JvmStatic external fun nativeUndo(handle: Long): Boolean
        @JvmStatic external fun nativeRedo(handle: Long): Boolean
        @JvmStatic external fun nativeGetRevision(handle: Long): Long
        @JvmStatic external fun nativeGetDurationUs(handle: Long): Long
        @JvmStatic external fun nativeExportJson(handle: Long, pretty: Boolean): String
    }

    private var handle: Long = nativeCreateEngine()
    private val evalBuffer: ByteBuffer = ByteBuffer
        .allocateDirect(HEADER_BYTES + MAX_LAYERS * LAYER_STRIDE)
        .order(ByteOrder.LITTLE_ENDIAN)
    private val assetIdScratch = ByteArray(32)
    val layerPool = Array(MAX_LAYERS) { EvaluatedLayerSnapshot() }

    fun loadTimelineJson(json: String, strictBundleUris: Boolean = true): Boolean =
        handle != 0L && nativeLoadJson(handle, json, strictBundleUris)

    fun applyDslJson(dslJson: String): Boolean =
        handle != 0L && nativeApplyDslJson(handle, dslJson)

    fun evaluateFrameZeroAlloc(timelinePtsUs: Long): Int {
        if (handle == 0L) return 0
        val count = nativeEvaluateFramePacked(handle, timelinePtsUs, evalBuffer)
        for (i in 0 until count) {
            val base = HEADER_BYTES + i * LAYER_STRIDE
            val slot = layerPool[i]
            slot.sourcePtsUs = evalBuffer.getLong(base)
            slot.trackKind = evalBuffer.getInt(base + 8)
            slot.posX = evalBuffer.getFloat(base + 12)
            slot.posY = evalBuffer.getFloat(base + 16)
            slot.scale = evalBuffer.getFloat(base + 20)
            slot.rotationDeg = evalBuffer.getFloat(base + 24)
            slot.opacity = evalBuffer.getFloat(base + 28)
            slot.volume = evalBuffer.getFloat(base + 32)
            slot.lutIntensity = evalBuffer.getFloat(base + 36)

            evalBuffer.position(base + 40)
            evalBuffer.get(assetIdScratch, 0, 32)
            var len = 0
            while (len < 32 && assetIdScratch[len] != 0.toByte()) len++
            slot.assetId = String(assetIdScratch, 0, len, Charsets.UTF_8)
        }
        return count
    }

    fun undo(): Boolean = handle != 0L && nativeUndo(handle)
    fun redo(): Boolean = handle != 0L && nativeRedo(handle)
    fun revision(): Long = if (handle != 0L) nativeGetRevision(handle) else 0L
    fun durationUs(): Long = if (handle != 0L) nativeGetDurationUs(handle) else 0L
    fun exportJson(pretty: Boolean = false): String =
        if (handle != 0L) nativeExportJson(handle, pretty) else "{}"

    override fun close() {
        if (handle != 0L) {
            nativeDestroyEngine(handle)
            handle = 0L
        }
    }
}

