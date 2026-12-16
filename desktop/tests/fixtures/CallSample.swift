import AppKit

// A disposable AppKit window for the opt-in smoke test. No network or file access.
final class Sample: NSObject, NSApplicationDelegate {
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 600, height: 330),
                          styleMask: [.titled, .closable], backing: .buffered, defer: false)
    let field = NSTextField(string: "Example")

    func applicationDidFinishLaunching(_ notification: Notification) {
        window.title = CommandLine.arguments[1]
        window.center()
        let button = NSButton(title: "Continue", target: self, action: #selector(press))
        button.frame = NSRect(x: 200, y: 76, width: 200, height: 65)
        button.bezelStyle = .regularSquare
        button.font = .systemFont(ofSize: 24)
        field.frame = NSRect(x: 130, y: 188, width: 340, height: 46)
        field.font = .systemFont(ofSize: 26)
        window.contentView?.addSubview(button)
        window.contentView?.addSubview(field)
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(button)
        DispatchQueue.main.asyncAfter(deadline: .now() + 40) { exit(0) }
    }

    @objc func press() {
        FileHandle.standardOutput.write(Data(("Pressed " + field.stringValue + "\n").utf8))
    }
}
let app = NSApplication.shared
let delegate = Sample()
app.setActivationPolicy(.accessory)
app.delegate = delegate
app.run()
