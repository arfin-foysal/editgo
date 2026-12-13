package com.editgo.render

import android.media.MediaCodec
import android.media.MediaExtractor
import android.media.MediaFormat
import android.view.Surface

/**
 * Active Hardware Decoder Pool for Android MediaCodec.
 * Enforces EditGo invariant: max 3 concurrent hardware decoders on Android,
 * retaining only clips within [playheadUs - 1.5s, playheadUs + 3.0s] to prevent SoC OOM crashes.
 */
class DecoderPool(
    private val maxActiveDecoders: Int = 3,
) {
    companion object {
        const val WINDOW_BEHIND_US = 1_500_000L
        const val WINDOW_AHEAD_US = 3_000_000L
    }

    data class ActiveSlot(
        val key: String,
        val assetUri: String,
        val decoder: MediaCodec,
        val extractor: MediaExtractor,
        var lastUsedNs: Long,
        var clipStartUs: Long,
        var clipEndUs: Long,
    )

    private val slots = LinkedHashMap<String, ActiveSlot>(maxActiveDecoders, 0.75f, true)
    var evictionCount: Int = 0
        private set

    fun requiresPreFlatten(overlappingVisualLayers: Int): Boolean =
        overlappingVisualLayers > maxActiveDecoders

    fun evictOutsideWindow(playheadUs: Long) {
        val minKeep = playheadUs - WINDOW_BEHIND_US
        val maxKeep = playheadUs + WINDOW_AHEAD_US
        val it = slots.entries.iterator()
        while (it.hasNext()) {
            val entry = it.next()
            val slot = entry.value
            val insideWindow = slot.clipEndUs >= minKeep && slot.clipStartUs <= maxKeep
            if (!insideWindow) {
                releaseSlot(slot)
                it.remove()
                evictionCount++
            }
        }
    }

    fun acquire(
        key: String,
        assetUri: String,
        outputSurface: Surface,
        clipStartUs: Long,
        clipEndUs: Long,
    ): ActiveSlot {
        slots[key]?.let { existing ->
            existing.lastUsedNs = System.nanoTime()
            existing.clipStartUs = clipStartUs
            existing.clipEndUs = clipEndUs
            return existing
        }

        while (slots.size >= maxActiveDecoders) {
            val lru = slots.entries.firstOrNull() ?: break
            releaseSlot(lru.value)
            slots.remove(lru.key)
            evictionCount++
        }

        val extractor = MediaExtractor().apply { setDataSource(assetUri) }
        var videoTrackIdx = -1
        var format: MediaFormat? = null
        for (i in 0 until extractor.trackCount) {
            val fmt = extractor.getTrackFormat(i)
            val mime = fmt.getString(MediaFormat.KEY_MIME) ?: ""
            if (mime.startsWith("video/")) {
                videoTrackIdx = i
                format = fmt
                break
            }
        }
        require(videoTrackIdx >= 0 && format != null) { "No video track in $assetUri" }
        extractor.selectTrack(videoTrackIdx)

        val mime = format.getString(MediaFormat.KEY_MIME)!!
        val decoder = MediaCodec.createDecoderByType(mime).apply {
            configure(format, outputSurface, null, 0)
            start()
        }

        val slot = ActiveSlot(
            key = key,
            assetUri = assetUri,
            decoder = decoder,
            extractor = extractor,
            lastUsedNs = System.nanoTime(),
            clipStartUs = clipStartUs,
            clipEndUs = clipEndUs,
        )
        slots[key] = slot
        return slot
    }

    fun releaseAll() {
        slots.values.forEach(::releaseSlot)
        slots.clear()
    }

    private fun releaseSlot(slot: ActiveSlot) {
        runCatching { slot.decoder.stop() }
        runCatching { slot.decoder.release() }
        runCatching { slot.extractor.release() }
    }
}

