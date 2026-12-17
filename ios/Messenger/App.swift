import AVFoundation
import UIKit
import UserNotifications
import WebKit

@main
@MainActor
final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey:Any] = [:]) -> Bool { url.scheme == "nsmsgpw" && url.host == "return" }

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playAndRecord, mode: .voiceChat, options: [.defaultToSpeaker, .allowBluetooth, .mixWithOthers])
        try? session.setActive(true)
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = MessengerController()
        window.makeKeyAndVisible()
        self.window = window
        return true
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
        if let text = info["url"], let url = URL(string:text), url.scheme == "https",
           (text == "https://nodeshift.space/" || text.hasPrefix("https://i.savsis.xyz/messenger/oauth/open?state=")) {
            UIApplication.shared.open(url)
            return
        }
        if info["action"] == "audio" {
            let session = AVAudioSession.sharedInstance()
            if info["active"] == "1" {
                try? session.setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker, .allowBluetooth, .allowBluetoothA2DP, .mixWithOthers])
                try? session.setActive(true)
                try? session.overrideOutputAudioPort(.speaker)
            } else {
                try? session.overrideOutputAudioPort(.none)
            }
            return
        }
        if info["action"] == "api", let id = info["id"], let rawUrl = info["url"],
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
        if info["action"] == "allow" {
            center.requestAuthorization(options: [.alert,.sound,.badge]) { _,_ in }
            return
        }
        let call = info["action"] == "call"
        guard call || UIApplication.shared.applicationState != .active else { return }
        let content = UNMutableNotificationContent()
        content.title = "nodeshift.pw"
        content.body = call ? "Входящий вызов" : "Новое сообщение"
        content.sound = .default
        center.add(UNNotificationRequest(identifier: call ? "call" : "message", content:content, trigger:nil))
    }
    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([.banner,.sound])
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        radio.stop(); lan.stop()
        webView.reload()
    }
}

