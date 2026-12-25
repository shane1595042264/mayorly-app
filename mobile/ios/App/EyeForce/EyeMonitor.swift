import DeviceActivity
import Foundation

// iOS wakes this when one of the activities begins (EyeForce.wanted): it covers the picked apps, sets what comes next,
// and takes the cover away after its 20 seconds. Should iOS end it before that, Finish on the cover opens the apps, and
// so does the end of the activity or Mayorly opened.

@available(iOS 16.0, *)
class EyeMonitor: DeviceActivityMonitor {
    override func intervalDidStart(for activity: DeviceActivityName) {
        super.intervalDidStart(for: activity)
        let until = EyeForce.come(activity.rawValue)
        EyeForce.watch()
        guard let until else { return }
        Thread.sleep(until: until.addingTimeInterval(0.2))
        EyeForce.uncover()
        EyeForce.note("\(activity.rawValue): uncovered")
    }

    override func intervalDidEnd(for activity: DeviceActivityName) {
        super.intervalDidEnd(for: activity)
        EyeForce.uncoverIfOver()
        EyeForce.watch()
    }
}
