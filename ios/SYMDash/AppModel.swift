import SwiftUI
import UIKit
import WebKit

@MainActor
final class AppModel: ObservableObject {
    static let appOrigin = URL(string: "https://symdash.com")!
    static let entryURL = URL(string: "https://symdash.com/command-center?source=ios")!

    @Published var isLoading = true
    @Published var estimatedProgress = 0.0
    @Published var loadError: String?
    @Published var currentURL = entryURL
    @Published var canGoBack = false
    @Published var canGoForward = false

    weak var webView: WKWebView?

    func attach(_ webView: WKWebView) {
        self.webView = webView
        updateNavigationState(from: webView)
    }

    func updateNavigationState(from webView: WKWebView) {
        currentURL = webView.url ?? currentURL
        canGoBack = webView.canGoBack
        canGoForward = webView.canGoForward
        isLoading = webView.isLoading
        estimatedProgress = webView.estimatedProgress
    }

    func retry() {
        loadError = nil
        if let webView {
            webView.reload()
        }
    }

    func goBack() {
        webView?.goBack()
    }

    func goForward() {
        webView?.goForward()
    }

    func open(_ url: URL) {
        guard let destination = URLPolicy.appDestination(for: url) else {
            UIApplication.shared.open(url)
            return
        }
        loadError = nil
        webView?.load(URLRequest(url: destination))
    }

    func handleIncomingURL(_ url: URL) {
        if let callback = URLPolicy.authCallback(from: url) {
            deliverAuthCallback(callback, verifier: nil)
            return
        }
        open(url)
    }

    func handleNotificationRoute(_ route: String?) {
        let safeRoute = URLPolicy.notificationDestination(route)
        open(URL(string: "symdash://\(safeRoute.dropFirst())")!)
    }

    func deliverNativeNotificationState(_ state: NativeNotificationState) {
        guard let data = try? JSONEncoder().encode(state),
              let json = String(data: data, encoding: .utf8) else { return }
        webView?.evaluateJavaScript(
            "window.dispatchEvent(new CustomEvent('symdash:native-notifications',{detail:\(json)}));"
        )
    }

    func openInBrowser() {
        UIApplication.shared.open(currentURL)
    }

    func share(title: String? = nil, text: String? = nil, url: URL? = nil) {
        var items: [Any] = []
        if let title, !title.isEmpty { items.append(title) }
        if let text, !text.isEmpty { items.append(text) }
        items.append(url ?? currentURL)

        let controller = UIActivityViewController(
            activityItems: items,
            applicationActivities: nil
        )
        guard let presenter = UIApplication.shared.activePresenter else { return }
        if let popover = controller.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(
                x: presenter.view.bounds.midX,
                y: presenter.view.bounds.minY + 80,
                width: 1,
                height: 1
            )
        }
        presenter.present(controller, animated: true)
    }

    func deliverAuthCallback(_ callback: AuthCallback, verifier: String?) {
        let payload: [String: Any?] = [
            "code": callback.code,
            "verifier": verifier,
            "error": callback.error,
            "errorDescription": callback.errorDescription,
        ]
        let normalized = payload.mapValues { $0 ?? NSNull() }
        guard
            let data = try? JSONSerialization.data(withJSONObject: normalized),
            let json = String(data: data, encoding: .utf8)
        else { return }

        webView?.evaluateJavaScript(
            "window.dispatchEvent(new CustomEvent('symdash:auth-callback',{detail:\(json)}));"
        )
    }
}

private extension UIApplication {
    var activePresenter: UIViewController? {
        let scene = connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
        var presenter = scene?.windows.first { $0.isKeyWindow }?.rootViewController
        while let presented = presenter?.presentedViewController {
            presenter = presented
        }
        return presenter
    }
}
