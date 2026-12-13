package com.editgo.export

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.StatFs
import androidx.media3.common.MediaItem
import androidx.media3.common.MimeTypes
import androidx.media3.transformer.Composition
import androidx.media3.transformer.EditedMediaItem
import androidx.media3.transformer.EditedMediaItemSequence
import androidx.media3.transformer.ExportException
import androidx.media3.transformer.ExportResult
import androidx.media3.transformer.Transformer
import java.io.File

/**
 * Android Media3 Transformer 1080p60 Hardware Exporter.
 * Performs 2.5x free-space pre-flight check and AudioFocus interrupt handling.
 */
class Media3Exporter(private val context: Context) {
    fun hasEnoughDiskSpace(outputFile: File, estimatedOutputBytes: Long): Boolean {
        val parent = outputFile.parentFile ?: context.filesDir
        val stat = StatFs(parent.absolutePath)
        val requiredBytes = (estimatedOutputBytes * 2.5).toLong()
        return stat.availableBytes >= requiredBytes
    }

    fun export1080p60(
        inputMediaUris: List<String>,
        outputFile: File,
        estimatedBytes: Long,
        onComplete: () -> Unit,
        onError: (Throwable) -> Unit,
    ) {
        if (!hasEnoughDiskSpace(outputFile, estimatedBytes)) {
            onError(IllegalStateException("Insufficient storage: requires >= 2.5x estimated output size"))
            return
        }

        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val focusReq = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MOVIE)
                    .build()
            )
            .build()
        audioManager.requestAudioFocus(focusReq)

        val items = inputMediaUris.map { uri ->
            EditedMediaItem.Builder(MediaItem.fromUri(uri)).build()
        }
        val seq = EditedMediaItemSequence.Builder(items).build()
        val composition = Composition.Builder(seq).build()

        val transformer = Transformer.Builder(context)
            .setVideoMimeType(MimeTypes.VIDEO_H264)
            .setAudioMimeType(MimeTypes.AUDIO_AAC)
            .addListener(object : Transformer.Listener {
                override fun onCompleted(composition: Composition, exportResult: ExportResult) {
                    audioManager.abandonAudioFocusRequest(focusReq)
                    onComplete()
                }

                override fun onError(
                    composition: Composition,
                    exportResult: ExportResult,
                    exportException: ExportException,
                ) {
                    audioManager.abandonAudioFocusRequest(focusReq)
                    onError(exportException)
                }
            })
            .build()

        transformer.start(composition, outputFile.absolutePath)
    }
}

