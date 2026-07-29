import AuthenticationServices
import SwiftUI
import UIKit
import WebKit

struct SYMDashWebView: UIViewRepresentable {
    @ObservedObject var model: AppModel

    func makeCoordinator() -> Coordinator {
        Coordinator(model: model)
    }

    func makeUIView(context: Context) -> WKWebView {
        let controller = WKUserContentController()
        let bridgeNames = [
            "symdashRetry",
            "symdashOpenInBrowser",
            "symdashShare",
            "symdashRequestNotifications",
            "symdashNotificationStatus",
            "symdashDisableNotifications",
        ]
        bridgeNames.forEach {
            controller.add(context.coordinator, name: $0)
        }
        controller.addUserScript(
            WKUserScript(
                source: Self.runtimeBridgeSource,
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true
            )
        )

        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = .default()
        configuration.userContentController = controller
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = []
        configuration.applicationNameForUserAgent = "SYMDash-iOS/1.0"

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.uiDelegate = context.coordinator
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = true
        webView.scrollView.keyboardDismissMode = .interactive
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic
        webView.backgroundColor = UIColor(red: 0.025, green: 0.027, blue: 0.031, alpha: 1)
        webView.isOpaque = true

        context.coordinator.observe(webView)
        model.attach(webView)
        webView.load(URLRequest(
            url: AppModel.entryURL,
            cachePolicy: .useProtocolCachePolicy,
            timeoutInterval: 30
        ))
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        // The web view owns its navigation state after construction. Rebinding
        // here would publish during every SwiftUI render and create a feedback
        // loop between UIViewRepresentable and the observable model.
    }

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        coordinator.stopObserving()
        ["symdashRetry", "symdashOpenInBrowser", "symdashShare", "symdashRequestNotifications", "symdashNotificationStatus", "symdashDisableNotifications"].forEach {
            webView.configuration.userContentController.removeScriptMessageHandler(
                forName: $0
            )
        }
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
    }

    private static let runtimeBridgeSource = """
    (() => {
      if (window.symdashIOS) return;
      const call = (name, payload) =>
        window.webkit.messageHandlers[name].postMessage(payload ?? {});
      const runtime = Object.freeze({
        isIOS: true,
        platform: "ios",
        appVersion: "1.0.0",
        retry: () => call("symdashRetry"),
        openInBrowser: () => call("symdashOpenInBrowser"),
        share: (payload) => call("symdashShare", payload || {}),
        requestNotifications: () => call("symdashRequestNotifications"),
        notificationStatus: () => call("symdashNotificationStatus"),
        disableNotifications: () => call("symdashDisableNotifications"),
        onAuthCallback: (listener) => {
          if (typeof listener !== "function") return () => {};
          const handler = (event) => listener(Object.freeze(event.detail || {}));
          window.addEventListener("symdash:auth-callback", handler);
          return () => window.removeEventListener("symdash:auth-callback", handler);
        }
      });
      Object.defineProperty(window, "symdashIOS", {
        value: runtime,
        configurable: false,
        enumerable: false,
        writable: false
      });
      document.documentElement.dataset.symdashIos = "true";
      window.addEventListener("beforeinstallprompt", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
      }, { capture: true });
    })();
    """

    @MainActor
    final class Coordinator: NSObject {
        private let model: AppModel
        private var authenticationSession: ASWebAuthenticationSession?
        private var pendingVerifier: String?
        private var observations: [NSKeyValueObservation] = []

        init(model: AppModel) {
            self.model = model
        }

        func observe(_ webView: WKWebView) {
            observations = [
                webView.observe(\.estimatedProgress, options: [.new]) {
                    [weak self, weak webView] _, _ in
                    guard let self, let webView else { return }
                    Task { @MainActor in
                        self.model.updateNavigationState(from: webView)
                    }
                },
                webView.observe(\.isLoading, options: [.new]) {
                    [weak self, weak webView] _, _ in
                    guard let self, let webView else { return }
                    Task { @MainActor in
                        self.model.updateNavigationState(from: webView)
                    }
                },
            ]
        }

        func stopObserving() {
            observations.removeAll()
            authenticationSession?.cancel()
            authenticationSession = nil
        }

        private func startAuthentication(at url: URL) {
            pendingVerifier = URLPolicy.googleAuthVerifier(from: url)
            let session = ASWebAuthenticationSession(
                url: url,
                callbackURLScheme: "symdash"
            ) { [weak self] callbackURL, error in
                Task { @MainActor in
                    guard let self else { return }
                    defer {
                        self.authenticationSession = nil
                        self.pendingVerifier = nil
                    }

                    let callback: AuthCallback
                    if let callbackURL,
                       let parsed = URLPolicy.authCallback(from: callbackURL) {
                        callback = parsed
                    } else {
                        let authError = error as? ASWebAuthenticationSessionError
                        callback = AuthCallback(
                            code: nil,
                            error: authError?.code == .canceledLogin
                                ? "access_denied"
                                : "authentication_failed",
                            errorDescription: authError?.code == .canceledLogin
                                ? "Google sign-in was cancelled."
                                : "Google sign-in could not be completed."
                        )
                    }
                    self.model.deliverAuthCallback(
                        callback,
                        verifier: self.pendingVerifier
                    )
                }
            }
            session.presentationContextProvider = self
            session.prefersEphemeralWebBrowserSession = false
            authenticationSession = session
            if !session.start() {
                model.deliverAuthCallback(
                    AuthCallback(
                        code: nil,
                        error: "authentication_failed",
                        errorDescription: "Google sign-in could not be opened."
                    ),
                    verifier: pendingVerifier
                )
                authenticationSession = nil
                pendingVerifier = nil
            }
        }
    }
}

extension SYMDashWebView.Coordinator: WKNavigationDelegate {
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }

        if URLPolicy.isInternal(url) {
            decisionHandler(.allow)
            return
        }

        if URLPolicy.googleAuthVerifier(from: url) != nil {
            decisionHandler(.cancel)
            startAuthentication(at: url)
            return
        }

        if URLPolicy.isConvexAuth(url) {
            decisionHandler(.allow)
            return
        }

        if let callback = URLPolicy.authCallback(from: url) {
            decisionHandler(.cancel)
            model.deliverAuthCallback(callback, verifier: pendingVerifier)
            return
        }

        if let destination = URLPolicy.appDestination(for: url) {
            decisionHandler(.cancel)
            webView.load(URLRequest(url: destination))
            return
        }

        decisionHandler(.cancel)
        if URLPolicy.isSafeExternal(url) {
            UIApplication.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        model.loadError = nil
        model.updateNavigationState(from: webView)
    }

    func webView(
        _ webView: WKWebView,
        didFail navigation: WKNavigation!,
        withError error: Error
    ) {
        handleLoadFailure(error, in: webView)
    }

    func webView(
        _ webView: WKWebView,
        didFailProvisionalNavigation navigation: WKNavigation!,
        withError error: Error
    ) {
        handleLoadFailure(error, in: webView)
    }

    private func handleLoadFailure(_ error: Error, in webView: WKWebView) {
        let nsError = error as NSError
        guard nsError.code != NSURLErrorCancelled else { return }
        model.loadError = nsError.code == NSURLErrorNotConnectedToInternet
            ? "You appear to be offline."
            : "SYMDash could not be reached."
        model.updateNavigationState(from: webView)
    }
}

extension SYMDashWebView.Coordinator: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        guard let url = navigationAction.request.url else { return nil }
        if URLPolicy.isInternal(url) || URLPolicy.isConvexAuth(url) {
            webView.load(URLRequest(url: url))
        } else if URLPolicy.isSafeExternal(url) {
            UIApplication.shared.open(url)
        }
        return nil
    }

    func webView(
        _ webView: WKWebView,
        requestMediaCapturePermissionFor origin: WKSecurityOrigin,
        initiatedByFrame frame: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping (WKPermissionDecision) -> Void
    ) {
        let isSYMDash = origin.protocol.lowercased() == "https"
            && origin.host.lowercased() == URLPolicy.appHost
        decisionHandler(isSYMDash ? .prompt : .deny)
    }
}

extension SYMDashWebView.Coordinator: WKScriptMessageHandler {
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage
    ) {
        switch message.name {
        case "symdashRetry":
            model.retry()
        case "symdashOpenInBrowser":
            model.openInBrowser()
        case "symdashShare":
            let payload = message.body as? [String: Any]
            let title = payload?["title"] as? String
            let text = payload?["text"] as? String
            let url = (payload?["url"] as? String).flatMap(URL.init(string:))
            model.share(title: title, text: text, url: url)
        case "symdashRequestNotifications":
            (UIApplication.shared.delegate as? AppDelegate)?.notifications.requestPermission()
        case "symdashNotificationStatus":
            (UIApplication.shared.delegate as? AppDelegate)?.notifications.publishCurrentState()
        case "symdashDisableNotifications":
            (UIApplication.shared.delegate as? AppDelegate)?.notifications.disable()
        default:
            break
        }
    }
}

extension SYMDashWebView.Coordinator: ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(
        for session: ASWebAuthenticationSession
    ) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }?
            .windows
            .first { $0.isKeyWindow } ?? ASPresentationAnchor()
    }
}
