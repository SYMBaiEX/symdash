import AVFoundation
import Speech

// A separate short-lived helper owns the microphone. Return an editable draft
// after a pause. No audio goes to the agent or to server-based recognition.
@MainActor
func dictate() async throws -> String {
    guard let recognizer = SFSpeechRecognizer(), recognizer.supportsOnDeviceRecognition else {
        throw CallError("On-device dictation isn’t available for this language.")
    }
    let status = await withCheckedContinuation { continuation in
        SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
    }
    guard status == .authorized, await AVCaptureDevice.requestAccess(for: .audio) else {
        throw CallError("Allow Microphone and Speech Recognition in System Settings.")
    }
    let engine = AVAudioEngine()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else { throw CallError("Microphone unavailable.") }
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = true
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in request.append(buffer) }
    defer { engine.stop(); input.removeTap(onBus: 0); request.endAudio() }
    try engine.start()
    let result = AsyncStream<String> { stream in
        let task = recognizer.recognitionTask(with: request) { response, error in
            if let response { stream.yield(response.bestTranscription.formattedString) }
            if error != nil || response?.isFinal == true { stream.finish() }
        }
        stream.onTermination = { _ in task.cancel() }
    }
    let transcript = await Task { @MainActor in
        var latest = ""
        var lastChange = ContinuousClock.now
        let reader = Task { @MainActor in
            for await text in result {
                if text != latest { latest = text; lastChange = .now }
            }
        }
        defer { reader.cancel() }
        for _ in 0..<80 {
            try? await Task.sleep(for: .milliseconds(200))
            if !latest.isEmpty && lastChange.duration(to: .now) > .milliseconds(1400) { break }
        }
        return latest
    }.value
    guard !transcript.isEmpty else { throw CallError("No speech detected. Try again or type a message.") }
    return transcript
}
