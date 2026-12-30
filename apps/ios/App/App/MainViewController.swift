import UIKit
import WebKit
import Capacitor

/// The app's web view. Registers the plugins that live in this app rather
/// than in an npm package (Main.storyboard uses this class).
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        keepFramesOffTheBridge()
        bridge?.registerPluginInstance(RoutineCuesPlugin())
    }

    /// Notes can show pages from other sites in a frame. WebKit gives every
    /// frame the message handlers of the page, and Capacitor's own takes a
    /// plugin call from any of them, so ours goes in front of it. (Android's
    /// bridge already checks this.)
    private func keepFramesOffTheBridge() {
        guard let webView = webView, let handler = webView.navigationDelegate as? WKScriptMessageHandler else {
            return assertionFailure("Capacitor handles its messages somewhere else now")
        }
        let controller = webView.configuration.userContentController
        controller.removeScriptMessageHandler(forName: "bridge")
        controller.add(MainFrameMessages(to: handler), name: "bridge")
    }
}

/// Passes on the messages of the app's own page, and drops those of frames.
private class MainFrameMessages: NSObject, WKScriptMessageHandler {
    /// Weak: the web view keeps this object, and the handler keeps the web view.
    private weak var handler: WKScriptMessageHandler?

    init(to handler: WKScriptMessageHandler) {
        self.handler = handler
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        handler?.userContentController(controller, didReceive: message)
    }
}
