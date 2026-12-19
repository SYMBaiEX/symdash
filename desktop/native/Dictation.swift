import AVFoundation
import Speech

// A call owns one audio engine. Rotate the recognition task after an utterance,
// keeping the input tap hot while the model works and while speech plays.
private final class AudioFeed: @unchecked Sendable {
    private let lock = NSLock()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var lastBuffer = ProcessInfo.processInfo.systemUptime

    func install(_ next: SFSpeechAudioBufferRecognitionRequest?) {
        lock.withLock {
            if request == nil { lastBuffer = ProcessInfo.processInfo.systemUptime }
            request = next
        }
    }

    func append(_ buffer: AVAudioPCMBuffer) {
        lock.withLock {
            lastBuffer = ProcessInfo.processInfo.systemUptime
            request?.append(buffer)
        }
    }

    var active: Bool {
        lock.withLock { ProcessInfo.processInfo.systemUptime - lastBuffer < 1.5 }
    }
}

@MainActor
final class SpeechInput {
    private let engine = AVAudioEngine()
    private let feed = AudioFeed()
    private var recognizer: SFSpeechRecognizer?
    private var task: SFSpeechRecognitionTask?
    private var clock: Task<Void, Never>?
    private var epoch = 0
    private var latest = ""
    private var started = ContinuousClock.now
    private var changed = ContinuousClock.now
    private var hasTap = false
    private var deliver: ((String, String) -> Void)?

    func start(_ receive: @escaping (String, String) -> Void) async throws {
        guard !hasTap, let recognizer = SFSpeechRecognizer(), recognizer.supportsOnDeviceRecognition else {
            throw CallError("On-device speech isn’t available for this language.")
        }
        let status = await withCheckedContinuation { continuation in
            SFSpeechRecognizer.requestAuthorization { continuation.resume(returning: $0) }
        }
        guard status == .authorized, await AVCaptureDevice.requestAccess(for: .audio) else {
            throw CallError("Allow Microphone and Speech Recognition in System Settings.")
        }
        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.sampleRate > 0, format.channelCount > 0 else { throw CallError("Microphone unavailable.") }
        self.recognizer = recognizer
        self.deliver = receive
        renew()
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [feed] buffer, _ in feed.append(buffer) }
        hasTap = true
        try engine.start()
        clock = Task { @MainActor [weak self] in
            var ticks = 0
            while !Task.isCancelled {
                do { try await Task.sleep(for: .milliseconds(50)) } catch { return }
                guard let self else { return }
                guard engine.isRunning, feed.active else { fail(); return }
                ticks += 1
                if ticks % 8 == 0 { deliver?("pulse", "") }
                if !latest.isEmpty && changed.duration(to: .now) >= .milliseconds(500) {
                    finish()
                } else if started.duration(to: .now) > .seconds(45) {
                    if latest.isEmpty { renew() } else { finish() }
                }
            }
        }
    }

    private func renew() {
        epoch += 1
        let generation = epoch
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true
        request.shouldReportPartialResults = true
        request.taskHint = .dictation
        request.contextualStrings = ["take over", "stop"]
        let previous = task
        latest = ""
        started = .now
        feed.install(request)
        previous?.cancel()
        task = recognizer?.recognitionTask(with: request) { [weak self] response, error in
            let text = response?.bestTranscription.formattedString
            let final = response?.isFinal == true
            Task { @MainActor in
                guard let self, generation == self.epoch else { return }
                if let text, !text.isEmpty, text != self.latest {
                    self.latest = text
                    self.changed = .now
                    self.deliver?("partial", text)
                }
                if error != nil {
                    self.fail()
                } else if final {
                    if self.latest.isEmpty { self.renew() } else { self.finish() }
                }
            }
        }
    }

    private func finish() {
        let transcript = latest
        renew()
        deliver?("final", transcript)
    }

    private func fail() {
        deliver?("failed", "")
        stop()
    }

    func stop() {
        epoch += 1
        deliver = nil
        clock?.cancel()
        feed.install(nil)
        task?.cancel()
        if hasTap { engine.stop(); engine.inputNode.removeTap(onBus: 0); hasTap = false }
    }
}

@MainActor
func dictate() async throws -> String {
    let mic = SpeechInput()
    defer { mic.stop() }
    var result: String?
    var failed = false
    try await mic.start { kind, text in
        if kind == "final" { result = text }
        if kind == "failed" { failed = true }
    }
    for _ in 0..<320 {
        if let result { return result }
        if failed { break }
        try await Task.sleep(for: .milliseconds(50))
    }
    throw CallError("No speech detected. Try again or type a message.")
}
