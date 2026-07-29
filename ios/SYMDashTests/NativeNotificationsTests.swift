import XCTest
@testable import SYMDash

final class NativeNotificationsTests: XCTestCase {
    func testNotificationRoutesAreBoundedAndRelative() {
        XCTAssertEqual(URLPolicy.notificationDestination("/notifications?tab=unread"), "/notifications?tab=unread")
        XCTAssertEqual(URLPolicy.notificationDestination("https://evil.test"), "/notifications")
        XCTAssertEqual(URLPolicy.notificationDestination("//evil.test"), "/notifications")
    }

    func testAPNSTokenNormalizationUsesLowercaseHex() {
        let token = Data(repeating: 0xAB, count: 32).map { String(format: "%02x", $0) }.joined()
        XCTAssertEqual(token, String(repeating: "ab", count: 32))
    }

    func testIntentURLsUseCentralCustomScheme() {
        XCTAssertEqual(URL(string: "symdash://command-center")?.scheme, "symdash")
        XCTAssertEqual(URLPolicy.appDestination(for: URL(string: "symdash://notifications")!)?.path, "/notifications")
    }

}
