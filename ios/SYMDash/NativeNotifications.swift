import Foundation
import UIKit
import UserNotifications

struct NativeNotificationState: Codable {
    let permission: String
    let token: String?
    let deviceId: String
    let environment: String
}

@MainActor
final class NotificationCoordinator: NSObject, @preconcurrency UNUserNotificationCenterDelegate {
    weak var model: AppModel?
    private let deviceIdKey = "com.symxlabs.symdash.apnsDeviceId"
    private let tokenKey = "com.symxlabs.symdash.apnsToken"

    var deviceId: String {
        if let stored = UserDefaults.standard.string(forKey: deviceIdKey) { return stored }
        let id = UUID().uuidString.lowercased()
        UserDefaults.standard.set(id, forKey: deviceIdKey)
        return id
    }

    func requestPermission() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { [weak self] granted, _ in
            DispatchQueue.main.async {
                self?.publish(permission: granted ? "granted" : "denied", token: nil)
                if granted { UIApplication.shared.registerForRemoteNotifications() }
            }
        }
    }

    func didRegister(tokenData: Data) {
        let token = tokenData.map { String(format: "%02x", $0) }.joined()
        UserDefaults.standard.set(token, forKey: tokenKey)
        publish(permission: "granted", token: token)
    }

    func didFailRegistration() { publish(permission: "error", token: nil) }

    func publishCurrentState() {
        UNUserNotificationCenter.current().getNotificationSettings { [weak self] settings in
            DispatchQueue.main.async {
                let permission: String
                switch settings.authorizationStatus {
                case .authorized, .provisional, .ephemeral:
                    permission = "granted"
                case .denied:
                    permission = "denied"
                default:
                    permission = "default"
                }
                self?.publish(permission: permission, token: UserDefaults.standard.string(forKey: self?.tokenKey ?? ""))
            }
        }
    }

    func disable() {
        UserDefaults.standard.removeObject(forKey: tokenKey)
        UIApplication.shared.unregisterForRemoteNotifications()
        publish(permission: "default", token: nil)
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let route = response.notification.request.content.userInfo["route"] as? String
        model?.handleNotificationRoute(route)
        completionHandler()
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) { completionHandler([.banner, .sound, .badge]) }

    private func publish(permission: String, token: String?) {
        #if DEBUG
        let environment = "development"
        #else
        let environment = "production"
        #endif
        model?.deliverNativeNotificationState(NativeNotificationState(permission: permission, token: token, deviceId: deviceId, environment: environment))
    }
}

final class AppDelegate: NSObject, UIApplicationDelegate {
    let notifications = NotificationCoordinator()

    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
    ) -> Bool {
        UNUserNotificationCenter.current().delegate = notifications
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        Task { @MainActor in notifications.didRegister(tokenData: deviceToken) }
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        Task { @MainActor in notifications.didFailRegistration() }
    }
}
