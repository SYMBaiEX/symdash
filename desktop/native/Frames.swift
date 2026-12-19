// Adapted from OpenSkydive Screen.swift (MIT, Copyright 2026 Nafis Faysal).
// See OpenSkydive-LICENSE.txt.
import AppKit
import CoreImage
import ScreenCaptureKit
import Vision

struct Target {
    let id: Int
    let label: String
    let bounds: CGRect
}

enum Pixels {
    static let maxTargets = 300
    static let maxLabelLength = 180

    /// Convert Vision's bottom-left normalized rectangles to Quartz display coordinates.
    static func quartz(_ v: CGRect, in b: CGRect) -> CGRect {
        CGRect(
            x: b.minX + v.minX * b.width, y: b.minY + (1 - v.maxY) * b.height,
            width: v.width * b.width, height: v.height * b.height)
    }

    static func read(
        _ image: CGImage, in bounds: CGRect, request ocr: VNRecognizeTextRequest = VNRecognizeTextRequest()
    ) throws -> [Target] {
        ocr.recognitionLevel = .fast
        ocr.usesLanguageCorrection = false
        ocr.minimumTextHeight = 0.006
        try VNImageRequestHandler(cgImage: image).perform([ocr])
        var result = [Target]()
        for item in ocr.results ?? [] {
            guard let candidate = item.topCandidates(1).first, candidate.confidence >= 0.28,
                !candidate.string.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            else { continue }
            result.append(
                Target(
                    id: result.count + 1, label: String(candidate.string.prefix(maxLabelLength)),
                    bounds: quartz(item.boundingBox, in: bounds)))
            if result.count >= maxTargets { break }
        }
        return result
    }

    static func jpeg(_ image: CGImage) throws -> Data {
        guard
            let data = NSBitmapImageRep(cgImage: image).representation(
                using: .jpeg, properties: [.compressionFactor: 0.78])
        else {
            throw CallError("Couldn’t encode the screen image.")
        }
        return data
    }

    /// Compare a small area around a proposed click, including unlabeled icons.
    static func patch(_ image: CGImage, around p: CGPoint, in b: CGRect) -> [UInt8] {
        let x = (p.x - b.minX) / b.width * CGFloat(image.width)
        let y = (p.y - b.minY) / b.height * CGFloat(image.height)
        let rect = CGRect(x: x - 32, y: y - 18, width: 64, height: 36).integral
            .intersection(CGRect(x: 0, y: 0, width: image.width, height: image.height))
        guard let crop = image.cropping(to: rect) else { return [] }
        var values = [UInt8](repeating: 0, count: 16 * 10 * 4)
        return values.withUnsafeMutableBytes { bytes -> [UInt8] in
            guard
                let ctx = CGContext(
                    data: bytes.baseAddress, width: 16, height: 10, bitsPerComponent: 8, bytesPerRow: 64,
                    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
            else { return [] }
            ctx.interpolationQuality = .medium
            ctx.draw(crop, in: CGRect(x: 0, y: 0, width: 16, height: 10))
            return Array(bytes)
        }
    }

    // A thumbnail lets the host skip unchanged windows without retaining JPEGs.
    static func signature(_ image: CGImage) -> [UInt8] {
        var values = [UInt8](repeating: 0, count: 48 * 32)
        let ok = values.withUnsafeMutableBytes { bytes in
            guard let ctx = CGContext(data: bytes.baseAddress, width: 48, height: 32,
                bitsPerComponent: 8, bytesPerRow: 48, space: CGColorSpaceCreateDeviceGray(),
                bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
            ctx.interpolationQuality = .medium
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: 48, height: 32))
            return true
        }
        return ok ? values : []
    }

    static func unchanged(_ first: [UInt8], _ second: [UInt8]) -> Bool {
        guard !first.isEmpty, first.count == second.count else { return false }
        let delta = zip(first, second).reduce(0) { $0 + abs(Int($1.0) - Int($1.1)) }
        return delta < 12 * first.count
    }
}

/// Keep only the latest complete frame. Skip encoding when the caller has it.
final class FrameInbox: NSObject, SCStreamOutput, SCStreamDelegate, @unchecked Sendable {
    private let lock = NSLock()
    private let context = CIContext(options: [.cacheIntermediates: false])
    private var version = 0
    private var frame: CGImage?
    private var error: Error?
    func stream(_ stream: SCStream, didOutputSampleBuffer sample: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .screen, sample.isValid,
            let info =
                (CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: false)
                as? [[SCStreamFrameInfo: Any]])?.first,
            let raw = info[.status] as? Int, let status = SCFrameStatus(rawValue: raw)
        else { return }
        // Only an idle frame explicitly means that the old pixels are current.
        if status == .idle { return }
        guard status == .complete, let pixel = sample.imageBuffer else {
            invalidateFrame()
            return
        }
        let image = CIImage(cvPixelBuffer: pixel)
        guard let cg = context.createCGImage(image, from: image.extent) else {
            invalidateFrame()
            return
        }
        lock.withLock {
            frame = cg
            version += 1
        }
    }
    private func invalidateFrame() {
        lock.withLock {
            frame = nil
        }
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        lock.withLock {
            self.error = error
            frame = nil
        }
    }
    func read(after seen: Int?) throws -> (CGImage, Int)? {
        try lock.withLock {
            if error != nil { throw CallError("Window stream ended.") }
            guard let frame, seen != version else { return nil }
            return (frame, version)
        }
    }
}
