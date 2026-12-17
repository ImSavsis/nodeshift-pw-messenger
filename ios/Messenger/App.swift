import UIKit
import WebKit

@main
@MainActor
final class App: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = MessengerController()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

@MainActor
final class MessengerController: UIViewController, WKNavigationDelegate, WKUIDelegate {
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

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        radio.stop(); lan.stop()
        webView.reload()
    }
}

