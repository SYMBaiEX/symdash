import SwiftUI

struct ContentView: View {
    @EnvironmentObject private var model: AppModel

    var body: some View {
        ZStack {
            Color(red: 0.025, green: 0.027, blue: 0.031)
                .ignoresSafeArea()

            SYMDashWebView(model: model)

            if model.isLoading && model.estimatedProgress < 0.35 {
                launchOverlay
                    .transition(.opacity)
            }

            if let message = model.loadError {
                offlineOverlay(message: message)
            }
        }
        .overlay(alignment: .top) {
            if model.isLoading && model.estimatedProgress >= 0.1 {
                ProgressView(value: model.estimatedProgress)
                    .tint(Color(red: 0.51, green: 0.85, blue: 1.0))
                    .scaleEffect(x: 1, y: 0.65, anchor: .center)
                    .accessibilityLabel("Loading SYMDash")
            }
        }
        .overlay(alignment: .topTrailing) {
            nativeMenu
                .padding(.top, 8)
                .padding(.trailing, 10)
        }
        .preferredColorScheme(.dark)
    }

    private var launchOverlay: some View {
        VStack(spacing: 18) {
            ZStack {
                Circle()
                    .fill(Color(red: 0.05, green: 0.13, blue: 0.14))
                    .frame(width: 84, height: 84)
                    .shadow(
                        color: Color(red: 0.1, green: 0.95, blue: 0.7).opacity(0.35),
                        radius: 24
                    )
                Image(systemName: "sparkles")
                    .font(.system(size: 34, weight: .semibold))
                    .foregroundStyle(Color(red: 0.3, green: 0.95, blue: 0.72))
            }
            Text("SYMDash")
                .font(.system(size: 28, weight: .bold, design: .rounded))
            Text("Your AI command center")
                .font(.subheadline)
                .foregroundStyle(.secondary)
            ProgressView()
                .tint(Color(red: 0.3, green: 0.95, blue: 0.72))
                .padding(.top, 6)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(red: 0.025, green: 0.027, blue: 0.031))
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Opening SYMDash")
    }

    private func offlineOverlay(message: String) -> some View {
        VStack(spacing: 16) {
            Image(systemName: "wifi.slash")
                .font(.system(size: 30, weight: .semibold))
                .foregroundStyle(Color(red: 0.51, green: 0.85, blue: 1.0))
            Text("Connection interrupted")
                .font(.title3.weight(.semibold))
            Text(message)
                .font(.subheadline)
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)
            HStack(spacing: 12) {
                Button("Open in Safari") {
                    model.openInBrowser()
                }
                .buttonStyle(.bordered)
                Button("Try again") {
                    model.retry()
                }
                .buttonStyle(.borderedProminent)
                .tint(Color(red: 0.15, green: 0.62, blue: 0.82))
            }
        }
        .padding(28)
        .frame(maxWidth: 390)
        .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 24))
        .padding(24)
        .accessibilityElement(children: .contain)
    }

    private var nativeMenu: some View {
        Menu {
            Button {
                model.share()
            } label: {
                Label("Share", systemImage: "square.and.arrow.up")
            }
            Button {
                model.openInBrowser()
            } label: {
                Label("Open in Safari", systemImage: "safari")
            }
            Divider()
            Button {
                model.retry()
            } label: {
                Label("Reload", systemImage: "arrow.clockwise")
            }
            if model.canGoBack {
                Button {
                    model.goBack()
                } label: {
                    Label("Back", systemImage: "chevron.backward")
                }
            }
            if model.canGoForward {
                Button {
                    model.goForward()
                } label: {
                    Label("Forward", systemImage: "chevron.forward")
                }
            }
        } label: {
            Image(systemName: "ellipsis")
                .font(.system(size: 16, weight: .bold))
                .frame(width: 34, height: 30)
                .background(.ultraThinMaterial, in: Capsule())
                .overlay(
                    Capsule()
                        .stroke(Color.white.opacity(0.12), lineWidth: 0.5)
                )
        }
        .accessibilityLabel("SYMDash app menu")
    }
}
