import AppIntents

@available(iOS 18.0, *)
struct OpenCommandCenterIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Command Center"
    static let openAppWhenRun = true
    func perform() async throws -> some IntentResult & OpensIntent {
        .result(opensIntent: OpenURLIntent(URL(string: "symdash://command-center")!))
    }
}

@available(iOS 18.0, *)
struct OpenNotificationsIntent: AppIntent {
    static let title: LocalizedStringResource = "Open Notifications"
    static let openAppWhenRun = true
    func perform() async throws -> some IntentResult & OpensIntent {
        .result(opensIntent: OpenURLIntent(URL(string: "symdash://notifications")!))
    }
}

@available(iOS 18.0, *)
struct SYMDashShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: OpenCommandCenterIntent(), phrases: ["Open \(.applicationName) command center"], shortTitle: "Command Center", systemImageName: "sparkles")
        AppShortcut(intent: OpenNotificationsIntent(), phrases: ["Open \(.applicationName) notifications"], shortTitle: "Notifications", systemImageName: "bell")
    }
}
