import WebKit
import Network

final class LocalLink: NSObject, WKScriptMessageHandler {
    weak var web: WKWebView?
    private var browser: NWBrowser?
    private var listener: NWListener?
    private var peer: NWConnection?
    private let type = "_nsmsg._tcp"
    private var buffer = Data()
    private let limit = 1050000

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.isFileURL == true,
              let info = message.body as? [String:String], let value = info["value"] else { return }
        if info["cmd"] == "send" {
            guard let connection = peer, value.utf8.count <= limit else { return }
            connection.send(content: Data((value + "\n").utf8), completion: .contentProcessed { [weak self] error in
                if error != nil && self?.peer === connection { self?.emit("error") }
            })
            return
        }
        stop()
        guard value.range(of: "^[0-9]{6}$", options: .regularExpression) != nil else { return }
        let name = "nsmsg-" + value
        if info["cmd"] == "host" {
            do {
                let server = try NWListener(using: .tcp)
                listener = server
                server.service = .init(name: name, type: type)
                server.newConnectionHandler = { [weak self, weak server] connection in
                    guard let self, let server, server === self.listener, self.peer == nil else { connection.cancel(); return }
                    self.attach(connection)
                }
                server.stateUpdateHandler = { [weak self, weak server] state in
                    if case .failed = state, let server, self?.listener === server { self?.emit("error") }
                }
                server.start(queue: .main)
            } catch { emit("error") }
        } else if info["cmd"] == "join" {
            let search = NWBrowser(for: .bonjour(type: type, domain: nil), using: .tcp)
            browser = search
            search.browseResultsChangedHandler = { [weak self, weak search] results, _ in
                guard let self, let search, search === self.browser, self.peer == nil else { return }
                for result in results {
                    if case .service(let found, _, _, _) = result.endpoint, found == name {
                        self.attach(NWConnection(to: result.endpoint, using: .tcp))
                        break
                    }
                }
            }
            search.stateUpdateHandler = { [weak self, weak search] state in
                if case .failed = state, let search, self?.browser === search { self?.emit("error") }
            }
            search.start(queue: .main)
        }
    }

    private func emit(_ event: String, _ line: String = "") {
        guard let json = try? JSONEncoder().encode(line), let safe = String(data: json, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.onLAN('\(event)',\(safe))")
    }

    private func attach(_ connection: NWConnection) {
        peer = connection
        browser?.cancel()
        listener?.cancel()
        connection.stateUpdateHandler = { [weak self, weak connection] state in
            guard let self, let connection, connection === self.peer else { return }
            switch state {
            case .ready: self.emit("ready"); self.read(connection)
            case .failed: self.emit("error")
            default: break
            }
        }
        connection.start(queue: .main)
    }
    private func read(_ connection: NWConnection) {
        connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [weak self] bytes, _, end, error in
            guard let self, connection === self.peer else { return }
            if let bytes {
                self.buffer.append(bytes)
                while let split = self.buffer.firstIndex(of: 10) {
                    let line = self.buffer[..<split]
                    guard line.count <= self.limit, let text = String(data: line, encoding: .ascii) else { self.emit("error"); return }
                    self.emit("data", text)
                    self.buffer.removeSubrange(...split)
                }
            }
            if end || error != nil || self.buffer.count > self.limit { self.emit("error") }
            else { self.read(connection) }
        }
    }
    func stop() {
        peer?.cancel()
        listener?.cancel()
        browser?.cancel()
        buffer.removeAll()
        peer = nil
        browser = nil
        listener = nil
    }
}
