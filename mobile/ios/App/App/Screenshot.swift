import Capacitor
import UIKit

// A screenshot of the app offers itself as feedback (MAYOR-45). iOS says a screenshot was taken
// but does not hand it over, so this takes a picture of the app's own web view at that moment,
// at most 1600 px on its longest edge, and sends it to the page as a JPEG data URL. Nothing is
// sent anywhere unless the person taps Send feedback.

@objc(ScreenshotPlugin)
public class ScreenshotPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ScreenshotPlugin"
    public let jsName = "Screenshot"
    public let pluginMethods: [CAPPluginMethod] = []
    private var observer: NSObjectProtocol?

    override public func load() {
        observer = NotificationCenter.default.addObserver(forName: UIApplication.userDidTakeScreenshotNotification, object: nil, queue: .main) { [weak self] _ in
            self?.capture()
        }
    }

    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    private func capture() {
        guard let view = bridge?.webView else { return }
        view.takeSnapshot(with: nil) { [weak self] image, _ in
            guard let self, let image else { return }
            let longest = max(image.size.width * image.scale, image.size.height * image.scale)
            let scale = min(1, 1600 / longest)
            let size = CGSize(width: image.size.width * image.scale * scale, height: image.size.height * image.scale * scale)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let small = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
            guard let data = small.jpegData(compressionQuality: 0.8) else { return }
            self.notifyListeners("taken", data: ["image": "data:image/jpeg;base64," + data.base64EncodedString()])
        }
    }
}
