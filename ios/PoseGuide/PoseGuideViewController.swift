import UIKit
import WebKit

final class PoseGuideViewController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private lazy var webView: WKWebView = {
        let configuration = WKWebViewConfiguration()
        configuration.setURLSchemeHandler(PoseGuideResources(), forURLScheme: PoseGuideResources.scheme)
        configuration.allowsInlineMediaPlayback = true

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        webView.underPageBackgroundColor = .systemBackground
        #if DEBUG
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        #endif
        return webView
    }()

    override func loadView() {
        view = webView
        webView.load(URLRequest(url: PoseGuideResources.startURL))
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel)
            return
        }
        let isLocal = PoseGuideResources.matches(url)
        if isLocal && navigationAction.targetFrame != nil {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        if isLocal {
            webView.load(navigationAction.request)
        } else if navigationAction.navigationType == .linkActivated,
                  url.scheme == "https" || url.scheme == "http" {
            UIApplication.shared.open(url)
        }
    }

    func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let isLocalPage = frame.isMainFrame && origin.protocol == PoseGuideResources.scheme
            && origin.host == PoseGuideResources.host
        decisionHandler(isLocalPage && type == .camera ? .prompt : .deny)
    }
}

private final class PoseGuideResources: NSObject, WKURLSchemeHandler {
    static let scheme = "poseguide"
    static let host = "localhost"
    // Keep the origin stable across app updates so WebKit retains bookmarks and lists.
    static let startURL = URL(string: "\(scheme)://\(host)/index.html")!

    private let root = Bundle.main.resourceURL!.appendingPathComponent("Web", isDirectory: true)
        .resolvingSymlinksInPath().standardizedFileURL
    private let contentTypes = [
        "html": "text/html; charset=utf-8", "css": "text/css; charset=utf-8",
        "js": "text/javascript; charset=utf-8", "mjs": "text/javascript; charset=utf-8",
        "json": "application/json", "webmanifest": "application/manifest+json",
        "webp": "image/webp", "png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg",
        "svg": "image/svg+xml", "wasm": "application/wasm", "task": "application/octet-stream",
        "txt": "text/plain; charset=utf-8"
    ]

    static func matches(_ url: URL) -> Bool { url.scheme == scheme && url.host == host && url.port == nil }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url, Self.matches(url) else {
            task.didFailWithError(URLError(.unsupportedURL))
            return
        }
        let method = task.request.httpMethod ?? "GET"
        guard method == "GET" || method == "HEAD" else {
            respond(to: task, url: url, status: 405)
            return
        }

        let path = url.path == "/" ? "/index.html" : url.path
        let file = root.appendingPathComponent(String(path.dropFirst()))
            .resolvingSymlinksInPath().standardizedFileURL
        guard file.path.hasPrefix(root.path + "/"),
              let type = contentTypes[file.pathExtension.lowercased()],
              let metadata = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
              metadata.isRegularFile == true, let size = metadata.fileSize else {
            respond(to: task, url: url, status: 404)
            return
        }
        if method == "HEAD" {
            respond(to: task, url: url, status: 200, type: type, size: size)
        } else if let data = try? Data(contentsOf: file, options: .mappedIfSafe) {
            respond(to: task, url: url, status: 200, type: type, size: data.count, data: data)
        } else {
            respond(to: task, url: url, status: 404)
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}

    private func respond(to task: WKURLSchemeTask, url: URL, status: Int,
                         type: String = "text/plain", size: Int = 0, data: Data? = nil) {
        guard let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: [
            "Content-Type": type, "Content-Length": String(size), "Access-Control-Allow-Origin": "*"
        ]) else {
            task.didFailWithError(URLError(.badServerResponse))
            return
        }
        task.didReceive(response)
        if let data { task.didReceive(data) }
        task.didFinish()
    }
}
