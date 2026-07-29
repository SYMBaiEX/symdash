import Foundation

struct AuthCallback: Equatable {
    let code: String?
    let error: String?
    let errorDescription: String?
}

enum URLPolicy {
    static let appHost = "symdash.com"
    static let convexAuthHosts: Set<String> = [
        "hearty-mosquito-220.convex.site",
        "quirky-condor-196.convex.site",
    ]

    static func isInternal(_ url: URL) -> Bool {
        url.scheme?.lowercased() == "https"
            && url.host?.lowercased() == appHost
            && url.user == nil
            && url.password == nil
    }

    static func isConvexAuth(_ url: URL) -> Bool {
        guard
            url.scheme?.lowercased() == "https",
            let host = url.host?.lowercased(),
            convexAuthHosts.contains(host),
            url.path.hasPrefix("/api/auth/"),
            url.user == nil,
            url.password == nil
        else { return false }
        return true
    }

    static func googleAuthVerifier(from url: URL) -> String? {
        guard isConvexAuth(url), url.path == "/api/auth/signin/google" else {
            return nil
        }
        return URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?
            .first { $0.name == "code" }?
            .value
    }

    static func isSafeExternal(_ url: URL) -> Bool {
        guard url.user == nil, url.password == nil else { return false }
        return ["https", "http", "mailto", "tel"].contains(
            url.scheme?.lowercased() ?? ""
        )
    }

    static func appDestination(for url: URL) -> URL? {
        if isInternal(url) { return url }
        guard
            url.scheme?.lowercased() == "symdash",
            url.user == nil,
            url.password == nil,
            url.host?.lowercased() != "auth"
        else { return nil }

        var components = URLComponents()
        components.scheme = "https"
        components.host = appHost
        let hostSegment = url.host.map { "/\($0)" } ?? ""
        let combinedPath = "\(hostSegment)\(url.path.isEmpty ? "/" : url.path)"
        components.path = combinedPath.replacingOccurrences(
            of: "/{2,}",
            with: "/",
            options: .regularExpression
        )
        components.query = url.query
        components.fragment = url.fragment
        return components.url
    }

    static func authCallback(from url: URL) -> AuthCallback? {
        guard
            url.scheme?.lowercased() == "symdash",
            url.host?.lowercased() == "auth",
            url.path == "/callback",
            url.user == nil,
            url.password == nil
        else { return nil }

        let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems ?? []
        func value(_ name: String) -> String? {
            items.first { $0.name == name }?.value
        }
        let code = value("code")
        let error = value("error")
        guard code != nil || error != nil else { return nil }
        return AuthCallback(
            code: code,
            error: error,
            errorDescription: value("error_description")
        )
    }

    static func notificationDestination(_ route: String?) -> String {
        guard let route, route.hasPrefix("/"), !route.hasPrefix("//"), route.count <= 512 else {
            return "/notifications"
        }
        return route
    }
}
