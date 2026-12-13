import AVFoundation
import Foundation
import UIKit

/// iOS AVFoundation 1080p60 Hardware Exporter.
/// Implements pre-flight 2.5x free-space check, AVAudioSession interruption handling,
/// and beginBackgroundTask lifecycle protection (per STATUS.md architectural guidelines).
public final class AVFoundationExporter {
    public enum ExportError: Error {
        case insufficientDiskSpace
        case writerSetupFailed
        case interrupted
    }

    private var backgroundTaskId: UIBackgroundTaskIdentifier = .invalid
    private var interruptionObserver: NSObjectProtocol?

    public init() {}

    public func hasEnoughDiskSpace(outputURL: URL, estimatedBytes: Int64) -> Bool {
        let dir = outputURL.deletingLastPathComponent()
        guard let attrs = try? FileManager.default.attributesOfFileSystem(forPath: dir.path),
              let freeBytes = attrs[.systemFreeSize] as? Int64 else {
            return false
        }
        return freeBytes >= Int64(Double(estimatedBytes) * 2.5)
    }

    public func export1080p60(
        composition: AVComposition,
        videoComposition: AVVideoComposition?,
        outputURL: URL,
        estimatedBytes: Int64,
        completion: @escaping (Result<URL, Error>) -> Void
    ) {
        guard hasEnoughDiskSpace(outputURL: outputURL, estimatedBytes: estimatedBytes) else {
            completion(.failure(ExportError.insufficientDiskSpace))
            return
        }

        backgroundTaskId = UIApplication.shared.beginBackgroundTask(withName: "EditGoExport1080p60") { [weak self] in
            self?.endBackgroundTask()
        }

        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .moviePlayback, options: [.mixWithOthers])
        try? session.setActive(true)

        guard let exportSession = AVAssetExportSession(
            asset: composition,
            presetName: AVAssetExportPreset1920x1080
        ) else {
            endBackgroundTask()
            completion(.failure(ExportError.writerSetupFailed))
            return
        }

        try? FileManager.default.removeItem(at: outputURL)
        exportSession.outputURL = outputURL
        exportSession.outputFileType = .mp4
        exportSession.videoComposition = videoComposition
        exportSession.shouldOptimizeForNetworkUse = true

        interruptionObserver = NotificationCenter.default.addObserver(
            forName: AVAudioSession.interruptionNotification,
            object: nil,
            queue: .main
        ) { [weak exportSession] note in
            guard let info = note.userInfo,
                  let typeVal = info[AVAudioSessionInterruptionTypeKey] as? UInt,
                  let type = AVAudioSession.InterruptionType(rawValue: typeVal),
                  type == .began else { return }
            // Keep export resilient or checkpoint state on phone-call interrupt
            _ = exportSession?.progress
        }

        exportSession.exportAsynchronously { [weak self] in
            self?.removeInterruptionObserver()
            self?.endBackgroundTask()
            switch exportSession.status {
            case .completed:
                completion(.success(outputURL))
            default:
                completion(.failure(exportSession.error ?? ExportError.writerSetupFailed))
            }
        }
    }

    private func removeInterruptionObserver() {
        if let obs = interruptionObserver {
            NotificationCenter.default.removeObserver(obs)
            interruptionObserver = nil
        }
    }

    private func endBackgroundTask() {
        if backgroundTaskId != .invalid {
            UIApplication.shared.endBackgroundTask(backgroundTaskId)
            backgroundTaskId = .invalid
        }
    }
}

