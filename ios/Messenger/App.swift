import AVFoundation
import UIKit
import UserNotifications
import WebKit

@main
@MainActor
final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    private var bgTask: UIBackgroundTaskIdentifier = .invalid

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey:Any] = [:]) -> Bool {
        url.scheme == "nsmsgpw" && url.host == "return"
    }

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let accept = UNNotificationAction(identifier: "ACCEPT_CALL", title: "Принять", options: [.foreground])
        let decline = UNNotificationAction(identifier: "DECLINE_CALL", title: "Отклонить", options: [.destructive])
        let callCategory = UNNotificationCategory(identifier: "CALL_INVITE", actions: [accept, decline], intentIdentifiers: [], options: [.customDismissAction])
        let msgCategory = UNNotificationCategory(identifier: "CHAT_MESSAGE", actions: [], intentIdentifiers: [], options: [])
        UNUserNotificationCenter.current().setNotificationCategories([callCategory, msgCategory])

        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = MessengerController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        if bgTask != .invalid { application.endBackgroundTask(bgTask) }
        bgTask = application.beginBackgroundTask(withName: "nodeshift-keepalive") { [weak self] in
            if let id = self?.bgTask, id != .invalid {
                application.endBackgroundTask(id)
                self?.bgTask = .invalid
            }
        }
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        if bgTask != .invalid {
            application.endBackgroundTask(bgTask)
            bgTask = .invalid
        }
    }
}

@MainActor
final class MessengerController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler, UNUserNotificationCenterDelegate {
    private let radio = Radio()
    private let lan = LocalLink()
    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }
    override var prefersHomeIndicatorAutoHidden: Bool { false }
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    override func loadView() {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.add(radio, name: "ble")
        config.userContentController.add(lan, name: "lan")
        config.userContentController.add(self, name: "system")
        UNUserNotificationCenter.current().delegate = self
        let web = WKWebView(frame: .zero, configuration: config)
        radio.web = web; lan.web = web; web.uiDelegate = self
        web.navigationDelegate = self
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isOpaque = false
        web.backgroundColor = .black
        view = web
        guard let file = Bundle.main.url(forResource: "nodeshift.pw", withExtension: "html") else {
            preconditionFailure("Missing interface")
        }
        web.loadFileURL(file, allowingReadAccessTo: file)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(navigationAction.request.url?.isFileURL == true ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(frame.isMainFrame && frame.request.url?.isFileURL == true ? .grant : .deny)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              let info = message.body as? [String:String] else { return }
        if let text = info["url"], let url = URL(string: text), url.scheme == "https",
           (text == "https://nodeshift.space/" || text.hasPrefix("https://i.savsis.xyz/messenger/oauth/open?state=")) {
            UIApplication.shared.open(url)
            return
        }
        let action = info["action"] ?? ""
        if action == "audio" {
            let active = info["active"] == "1"
            let speaker = info["speaker"] != "0"
            UIApplication.shared.isIdleTimerDisabled = active
            let session = AVAudioSession.sharedInstance()
            if active {
                try? session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth, .allowBluetoothA2DP, .mixWithOthers])
                try? session.setActive(true)
                try? session.overrideOutputAudioPort(speaker ? .speaker : .none)
            } else {
                try? session.overrideOutputAudioPort(.none)
            }
            return
        }
        if action == "api", let id = info["id"], let rawUrl = info["url"],
           rawUrl.hasPrefix("https://i.savsis.xyz/messenger/"), let url = URL(string: rawUrl) {
            var req = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 14)
            req.httpMethod = "POST"
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            if let token = info["token"], !token.isEmpty {
                req.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
            }
            req.httpBody = (info["body"] ?? "{}").data(using: .utf8)
            let webView = self.view as? WKWebView
            URLSession.shared.dataTask(with: req) { data, response, error in
                let status = (response as? HTTPURLResponse)?.statusCode ?? 0
                let text = data.flatMap { String(data: $0, encoding: .utf8) } ?? ""
                let errMsg = error?.localizedDescription ?? ""
                let encode: (String) -> String = { s in
                    (try? String(data: JSONEncoder().encode(s), encoding: .utf8)) ?? "\"\""
                }
                let js = "window._iosApi?.(\(encode(id)),\(status),\(encode(text)),\(encode(errMsg)))"
                DispatchQueue.main.async { webView?.evaluateJavaScript(js, completionHandler: nil) }
            }.resume()
            return
        }
        let center = UNUserNotificationCenter.current()
        if action == "allow" {
            center.requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
            return
        }
        if action == "callNotice" {
            let state = info["state"] ?? ""
            if state == "end" || state == "active" {
                center.removePendingNotificationRequests(withIdentifiers: ["call"])
                center.removeDeliveredNotifications(withIdentifiers: ["call"])
                return
            }
            let who = (info["who"]?.isEmpty == false) ? info["who"]! : "Собеседник"
            let video = info["video"] == "1"
            let content = UNMutableNotificationContent()
            content.title = who
            content.body = video ? "Входящий видеозвонок · Нажмите, чтобы ответить" : "Входящий аудиозвонок · Нажмите, чтобы ответить"
            content.categoryIdentifier = "CALL_INVITE"
            content.sound = .defaultRingtone
            content.interruptionLevel = .timeSensitive
            center.add(UNNotificationRequest(identifier: "call", content: content, trigger: nil))
            return
        }
        if action == "msgNotice" {
            guard UIApplication.shared.applicationState != .active else { return }
            let who = (info["who"]?.isEmpty == false) ? info["who"]! : "nodeshift.pw"
            let body = (info["text"]?.isEmpty == false) ? info["text"]! : "Новое сообщение"
            let peer = info["peer"] ?? "0"
            let content = UNMutableNotificationContent()
            content.title = who
            content.body = body
            content.categoryIdentifier = "CHAT_MESSAGE"
            content.userInfo = ["peer": peer]
            content.sound = .default
            content.interruptionLevel = .timeSensitive
            center.add(UNNotificationRequest(identifier: "msg-" + peer + "-" + String(Int(Date().timeIntervalSince1970)), content: content, trigger: nil))
            return
        }
        let call = action == "call"
        guard call || UIApplication.shared.applicationState != .active else { return }
        let content = UNMutableNotificationContent()
        content.title = "nodeshift.pw"
        content.body = call ? "Входящий вызов" : "Новое сообщение"
        content.sound = call ? .defaultRingtone : .default
        center.add(UNNotificationRequest(identifier: call ? "call" : "message", content: content, trigger: nil))
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                            withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner, .sound, .list])
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                            withCompletionHandler completionHandler: @escaping () -> Void) {
        let actionId = response.actionIdentifier
        let catId = response.notification.request.content.categoryIdentifier
        let peer = response.notification.request.content.userInfo["peer"] as? String
        Task { @MainActor in
            let webView = self.view as? WKWebView
            if catId == "CALL_INVITE" {
                if actionId == "DECLINE_CALL" {
                    webView?.evaluateJavaScript("window.nativeCallAction?.('end')", completionHandler: nil)
                } else if actionId == "ACCEPT_CALL" {
                    webView?.evaluateJavaScript("window.nativeCallAction?.('accept')", completionHandler: nil)
                }
            } else if let peer, let idx = Int(peer) {
                webView?.evaluateJavaScript("window.nativeOpenChat?.(\(idx))", completionHandler: nil)
            }
            completionHandler()
        }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        UIApplication.shared.isIdleTimerDisabled = false
        radio.stop(); lan.stop()
        webView.reload()
    }
}
