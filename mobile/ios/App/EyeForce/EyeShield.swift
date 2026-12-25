import ManagedSettings
import ManagedSettingsUI
import UIKit

// What stands over an app while the eyes rest. iOS draws it once, and again after a tap on Finish that came too early
// (EyeShieldAction), so the seconds left are said only then: the first time they would stand still.

@available(iOS 16.0, *)
class EyeShield: ShieldConfigurationDataSource {
    override func configuration(shielding application: Application) -> ShieldConfiguration { cover }
    override func configuration(shielding application: Application, in category: ActivityCategory) -> ShieldConfiguration { cover }
    override func configuration(shielding webDomain: WebDomain) -> ShieldConfiguration { cover }
    override func configuration(shielding webDomain: WebDomain, in category: ActivityCategory) -> ShieldConfiguration { cover }

    private var cover: ShieldConfiguration {
        let cover = EyeForce.cover
        let left = Int(EyeForce.left.rounded(.up))
        let says: String
        // Not known at all, it stands as it would at its start.
        if cover != nil, left <= 0 {
            // Past its time and still there: it goes, and Finish is the way out should it not.
            EyeForce.uncover()
            says = "That was your 20 seconds. Finish opens the app."
        } else if cover?.asked == true {
            says = left == 1 ? "1 more second." : "\(left) more seconds."
        } else {
            says = "Look at something 20 feet away for 20 seconds."
        }
        let ink = UIColor(red: 0.95, green: 0.91, blue: 0.82, alpha: 1)
        return ShieldConfiguration(
            backgroundBlurStyle: .systemChromeMaterialDark,
            backgroundColor: UIColor(red: 0.03, green: 0.03, blue: 0.035, alpha: 0.96),
            icon: tomato,
            title: ShieldConfiguration.Label(text: "Rest your eyes", color: ink),
            subtitle: ShieldConfiguration.Label(text: says, color: ink.withAlphaComponent(0.72)),
            primaryButtonLabel: ShieldConfiguration.Label(text: "Finish", color: .black),
            primaryButtonBackgroundColor: ink
        )
    }

    /// The founder's tomato, each of its pixels a square of four points.
    private var tomato: UIImage? {
        guard let drawn = UIImage(named: "tomato") else { return nil }
        let size = CGSize(width: drawn.size.width * 4, height: drawn.size.height * 4)
        return UIGraphicsImageRenderer(size: size).image { context in
            context.cgContext.interpolationQuality = .none
            drawn.draw(in: CGRect(origin: .zero, size: size))
        }
    }
}
