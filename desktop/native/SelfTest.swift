import AppKit

func selfTest() throws {
    let rect = CGRect(x: 0, y: 0, width: 600, height: 200)
    func sample(_ color: NSColor) -> CGImage {
        let bitmap = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: 600, pixelsHigh: 200,
            bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
            bytesPerRow: 0, bitsPerPixel: 0)!
        NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: bitmap)
        color.setFill()
        rect.fill()
        ("Continue" as NSString).draw(at: CGPoint(x: 135, y: 64),
            withAttributes: [.font: NSFont.systemFont(ofSize: 64), .foregroundColor: NSColor.black])
        NSGraphicsContext.current = nil
        return bitmap.cgImage!
    }
    let image = sample(.white)
    let targets = try Pixels.read(image, in: rect)
    guard let label = targets.first(where: { $0.label == "Continue" }) else { throw CallError("OCR failed") }
    let point = CGPoint(x: label.bounds.midX, y: label.bounds.midY)
    let patch = Pixels.patch(image, around: point, in: rect)
    guard rect.contains(point), Pixels.unchanged(patch, patch),
          !Pixels.unchanged(patch, Pixels.patch(sample(.black), around: point, in: rect)),
          !(try Pixels.jpeg(image)).isEmpty else { throw CallError("Target comparison failed") }
    print("Synthetic frame, OCR, JPEG and target comparison passed.")
}
