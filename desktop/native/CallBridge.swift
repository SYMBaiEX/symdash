import AppKit
import AVFoundation
import ScreenCaptureKit
import Speech

struct CallError: Error {
    let message: String
    init(_ message: String) { self.message = message }
}

typealias Payload = [String: Any]
private let stale = CallError("The window or target changed. Share again or ask for a new step.")
private let unsupported = CallError("This control can’t be verified. Complete this step yourself.")
private let unit = CGRect(x: 0, y: 0, width: 1, height: 1)

private struct Window {
    let id: CGWindowID
    let pid: pid_t
    let bundle: String
    let title: String
    let name: String

    init?(_ window: SCWindow) {
        guard let app = window.owningApplication, app.processID != getppid(),
              window.windowLayer == 0, window.isOnScreen,
              window.frame.width >= 140, window.frame.height >= 70,
              let title = window.title, !title.isEmpty,
              !["com.apple.Passwords", "com.apple.keychainaccess", "com.apple.Terminal",
                "com.apple.systempreferences", "com.apple.SecurityAgent", "com.symxlabs.symdash",
                "com.1password.1password", "com.googlecode.iterm2"].contains(app.bundleIdentifier)
        else { return nil }
        id = window.windowID
        pid = app.processID
        bundle = app.bundleIdentifier
        name = app.applicationName
        self.title = title
    }

    static func list() async throws -> [SCWindow] {
        do {
            return try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true).windows
        } catch {
            throw CallError("Allow Screen Recording for SYMDash in System Settings, then reopen the app.")
        }
    }

    func resolve() async throws -> SCWindow {
        guard let current = try await Self.list().first(where: { $0.windowID == id }),
              let checked = Window(current), checked.pid == pid, checked.bundle == bundle,
              checked.title == title else { throw stale }
        return current
    }
}

private func attribute(_ element: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(element, name as CFString, &value) == .success else { return nil }
    return value
}

private func related(_ element: AXUIElement, _ name: String) -> AXUIElement? {
    guard let value = attribute(element, name), CFGetTypeID(value) == AXUIElementGetTypeID() else { return nil }
    return (value as! AXUIElement)
}

private func matches(_ element: AXUIElement, window: Window, bounds: CGRect) -> Bool {
    var pid: pid_t = 0
    guard AXUIElementGetPid(element, &pid) == .success, pid == window.pid,
          let owner = related(element, kAXWindowAttribute),
          attribute(owner, kAXTitleAttribute) as? String == window.title,
          let position = attribute(owner, kAXPositionAttribute),
          let size = attribute(owner, kAXSizeAttribute),
          CFGetTypeID(position) == AXValueGetTypeID(), CFGetTypeID(size) == AXValueGetTypeID()
    else { return false }
    var rect = CGRect.zero
    return AXValueGetValue(position as! AXValue, .cgPoint, &rect.origin)
        && AXValueGetValue(size as! AXValue, .cgSize, &rect.size) && rect.equalTo(bounds)
}

// No synthesized mouse or keyboard events. Only operate on a matching accessible
// control in the selected process and window, even if another app took focus.
private func apply(_ action: String, text: String, target: Target, window: Window,
                   bounds: CGRect, navigationOnly: Bool) throws {
    guard AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary) else {
        throw CallError("Allow Accessibility for SYMDash in System Settings, then request another step.")
    }
    let app = AXUIElementCreateApplication(window.pid)
    AXUIElementSetMessagingTimeout(app, 0.8)
    var item: AXUIElement?
    let x = Float(bounds.minX + target.bounds.midX * bounds.width)
    let y = Float(bounds.minY + target.bounds.midY * bounds.height)
    guard AXUIElementCopyElementAtPosition(app, x, y, &item) == .success else { throw unsupported }
    for _ in 0..<4 {
        guard let control = item, matches(control, window: window, bounds: bounds),
              let role = attribute(control, kAXRoleAttribute) as? String else { throw unsupported }
        let field = role == kAXTextFieldRole
        if field || [kAXButtonRole, kAXCheckBoxRole, kAXRadioButtonRole].contains(role) {
            let names = field ? [kAXValueAttribute] : [kAXTitleAttribute, kAXDescriptionAttribute]
            guard attribute(control, kAXEnabledAttribute) as? Bool == true,
                  attribute(control, kAXSubroleAttribute) as? String != kAXSecureTextFieldSubrole,
                  names.contains(where: { attribute(control, $0) as? String == target.label })
            else { throw unsupported }
            if navigationOnly {
                guard action == "press", role == kAXButtonRole,
                      attribute(control, kAXSubroleAttribute) as? String != kAXCloseButtonSubrole
                else { throw unsupported }
            }
            if action == "press", !field,
               AXUIElementPerformAction(control, kAXPressAction as CFString) == .success { return }
            if action == "replace", field, !text.isEmpty, text.count <= 1000,
               text.rangeOfCharacter(from: .controlCharacters) == nil,
               AXUIElementSetAttributeValue(control, kAXValueAttribute as CFString, text as CFString) == .success { return }
            throw unsupported
        }
        item = related(control, kAXParentAttribute)
    }
    throw unsupported
}

private struct Observation {
    let image: CGImage
    let bounds: CGRect
    let targets: [Target]
    let token = UUID().uuidString
    let time = ProcessInfo.processInfo.systemUptime
}

@MainActor
private final class Capture {
    private var candidates: [String: Window] = [:]
    private var selected: Window?
    private var stream: SCStream?
    private let inbox = FrameInbox()
    private var observation: Observation?

    private func config(_ window: SCWindow) -> SCStreamConfiguration {
        let result = SCStreamConfiguration()
        let size = window.frame.size
        let scale = min(2, 1600 / max(size.width, size.height))
        result.width = max(1, Int((size.width * scale).rounded()))
        result.height = max(1, Int((size.height * scale).rounded()))
        result.ignoreShadowsSingleWindow = true
        result.capturesAudio = false
        result.showsCursor = false
        result.queueDepth = 3
        result.minimumFrameInterval = CMTime(value: 1, timescale: 6)
        return result
    }

    private func fresh(_ current: SCWindow) async throws -> CGImage {
        try await SCScreenshotManager.captureImage(
            contentFilter: SCContentFilter(desktopIndependentWindow: current), configuration: config(current))
    }

    // Small title-bar animations and blinking carets can affect the thumbnail
    // while the target and text stay fixed. Reconfirm the whole OCR layout.
    private func sameContent(_ previous: Observation, _ current: CGImage) throws -> Bool {
        let before = Pixels.signature(previous.image)
        let after = Pixels.signature(current)
        guard !before.isEmpty, before.count == after.count else { return false }
        if before == after { return true }
        let changes = zip(before, after).filter { abs(Int($0) - Int($1)) > 8 }
        guard changes.count <= before.count / 50 else { return false }
        let live = try Pixels.read(current, in: unit)
        return live.count == previous.targets.count && zip(live, previous.targets).allSatisfy {
            $0.label == $1.label && abs($0.bounds.midX - $1.bounds.midX) < 0.003
                && abs($0.bounds.midY - $1.bounds.midY) < 0.003
        }
    }

    func handle(_ method: String, _ params: Payload) async throws -> Any {
        if method == "list", selected == nil {
            candidates.removeAll()
            return try await Window.list().compactMap { entry -> [String: String]? in
                guard let window = Window(entry) else { return nil }
                let token = UUID().uuidString
                candidates[token] = window
                return ["id": token, "name": String((window.name + " — " + window.title).prefix(140))]
            }
        }
        if method == "share", selected == nil, let id = params["id"] as? String, let window = candidates[id] {
            candidates.removeAll()
            let current = try await window.resolve()
            let stream = SCStream(filter: SCContentFilter(desktopIndependentWindow: current),
                                  configuration: config(current), delegate: inbox)
            try stream.addStreamOutput(inbox, type: .screen, sampleHandlerQueue: DispatchQueue(label: "call.frames"))
            try await stream.startCapture()
            self.stream = stream
            selected = window
            return true
        }
        guard let window = selected else { throw stale }
        let current = try await window.resolve()
        switch method {
        case "preview":
            guard let (frame, version) = try inbox.read(after: params["seen"] as? Int) else { return NSNull() }
            return ["jpeg": try Pixels.jpeg(frame).base64EncodedString(), "version": version,
                    "signature": Pixels.signature(frame)] as Payload
        case "observe":
            observation = nil
            let image = try await fresh(current)
            let targets = try Pixels.read(image, in: unit)
            guard try await window.resolve().frame == current.frame else { throw stale }
            let shot = Observation(image: image, bounds: current.frame, targets: targets)
            observation = shot
            let labels: [Payload] = targets.map {
                ["id": $0.id, "text": $0.label, "x": $0.bounds.midX, "y": $0.bounds.midY]
            }
            let jpeg = params["labelsOnly"] as? Bool == true ? "" : try Pixels.jpeg(image).base64EncodedString()
            return ["jpeg": jpeg, "labels": labels,
                    "signature": Pixels.signature(image), "token": shot.token] as Payload
        case "perform":
            let last = observation
            observation = nil
            guard let last, params["token"] as? String == last.token,
                  let id = params["target"] as? Int, let target = last.targets.first(where: { $0.id == id }),
                  let action = params["action"] as? String, let text = params["text"] as? String,
                  last.bounds == current.frame, ProcessInfo.processInfo.systemUptime - last.time < 120
            else { throw stale }
            let now = try await fresh(current)
            let point = CGPoint(x: target.bounds.midX, y: target.bounds.midY)
            guard try await window.resolve().frame == last.bounds,
                  Pixels.unchanged(Pixels.patch(last.image, around: point, in: unit),
                                   Pixels.patch(now, around: point, in: unit)) else { throw stale }
            let navigation = params["navigationOnly"] as? Bool == true
            if navigation {
                let names = ["next", "previous", "back", "forward", "continue", "go back", "next page",
                    "previous page", "show more", "show less", "expand", "collapse", "zoom in", "zoom out",
                    "first page", "last page", "next slide", "previous slide"]
                guard names.contains(target.label.lowercased()),
                      ProcessInfo.processInfo.systemUptime - last.time < 15,
                      last.targets.filter({ $0.label.lowercased() == target.label.lowercased() }).count == 1,
                      try sameContent(last, now) else { throw stale }
            }
            try apply(action, text: text, target: target, window: window, bounds: last.bounds,
                      navigationOnly: navigation)
            return true
        default: throw unsupported
        }
    }
}

@main
struct CallBridge {
    @MainActor static func main() async throws {
        if CommandLine.arguments.contains("--self-test") {
            try selfTest()
            return
        }
        let capture = Capture()
        let mic = SpeechInput()
        defer { mic.stop() }
        for try await line in FileHandle.standardInput.bytes.lines {
            guard let request = try? JSONSerialization.jsonObject(with: Data(line.utf8)) as? Payload,
                  let id = request["id"] as? Int, let method = request["method"] as? String,
                  let params = request["params"] as? Payload else { break }
            var output: Payload = ["id": id]
            do {
                if method == "streamSpeech" {
                    try await mic.start { kind, text in
                        let event: Payload = ["method": "speech", "params": ["kind": kind, "text": text]]
                        if let data = try? JSONSerialization.data(withJSONObject: event) {
                            FileHandle.standardOutput.write(data + Data([10]))
                        }
                    }
                    output["result"] = true
                } else if method == "listen" { output["result"] = try await dictate() }
                else { output["result"] = try await capture.handle(method, params) }
            } catch {
                output["error"] = ["message": (error as? CallError)?.message ?? "Capture unavailable. Try another window."]
            }
            FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: output) + Data([10]))
        }
    }
}
