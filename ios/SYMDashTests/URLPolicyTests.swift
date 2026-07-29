import XCTest
@testable import SYMDash

final class URLPolicyTests: XCTestCase {
    func testInternalURLsRequireExactSecureHost() {
        XCTAssertTrue(URLPolicy.isInternal(URL(string: "https://symdash.com/invite/abc")!))
        XCTAssertFalse(URLPolicy.isInternal(URL(string: "http://symdash.com/invite/abc")!))
        XCTAssertFalse(URLPolicy.isInternal(URL(string: "https://symdash.com.evil.test/")!))
        XCTAssertFalse(URLPolicy.isInternal(URL(string: "https://user@symdash.com/")!))
    }

    func testGoogleVerifierOnlyComesFromKnownConvexSignin() {
        XCTAssertEqual(
            URLPolicy.googleAuthVerifier(
                from: URL(
                    string: "https://quirky-condor-196.convex.site/api/auth/signin/google?code=verifier-id"
                )!
            ),
            "verifier-id"
        )
        XCTAssertNil(
            URLPolicy.googleAuthVerifier(
                from: URL(
                    string: "https://attacker.convex.site/api/auth/signin/google?code=verifier-id"
                )!
            )
        )
    }

    func testAuthCallbackRequiresExactCustomURL() {
        XCTAssertEqual(
            URLPolicy.authCallback(
                from: URL(string: "symdash://auth/callback?code=one-time-code")!
            ),
            AuthCallback(
                code: "one-time-code",
                error: nil,
                errorDescription: nil
            )
        )
        XCTAssertNil(
            URLPolicy.authCallback(
                from: URL(string: "symdash://other/callback?code=one-time-code")!
            )
        )
    }

    func testDeepLinksMapBackToSecureAppOrigin() {
        XCTAssertEqual(
            URLPolicy.appDestination(
                for: URL(string: "symdash://invite/abc?source=share")!
            )?.absoluteString,
            "https://symdash.com/invite/abc?source=share"
        )
    }
}
