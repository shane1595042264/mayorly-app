import Capacitor
import CoreLocation
import Foundation
import MapKit
import UserNotifications

// A task that rings at a place: iOS watches the circle by itself and shows the notification, with Mayorly closed, and
// tells the app nothing of where the phone is. Which there are to be is worked out from the account, by the page
// (src/phone/places.ts) or by the server for a phone that is closed (Ring in SiriServer.swift).
//
//   state    {state}: unasked, refused, rough (Precise Location is off, and iOS then watches no place) or allowed
//   ask      {state}: iOS's question, for while Mayorly is in use, only ever as somebody puts a place on a task
//   search   {text, near?: {lat, lng}} -> {found: [{name, address, lat, lng}]}: Apple's search, as in Maps
//   here     {state, lat?, lng?}: one look at where the phone is, there and then
//   set      {places: [{of, title, body, lat, lng, radius, on}]}: these are watched for and no others

@objc(PlacePlugin)
public class PlacePlugin: CAPPlugin, CAPBridgedPlugin, CLLocationManagerDelegate {
    public let identifier = "PlacePlugin"
    public let jsName = "Places"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "state", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ask", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "search", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "here", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "set", returnType: CAPPluginReturnPromise)
    ]
    /// Made on the main thread, which is where it then answers.
    private lazy var manager: CLLocationManager = {
        let m = CLLocationManager()
        m.desiredAccuracy = kCLLocationAccuracyHundredMeters
        m.delegate = self
        return m
    }()
    private var asking: [CAPPluginCall] = []
    private var looking: [CAPPluginCall] = []

    private var leave: String {
        switch manager.authorizationStatus {
        case .notDetermined: return "unasked"
        case .authorizedAlways, .authorizedWhenInUse: return manager.accuracyAuthorization == .fullAccuracy ? "allowed" : "rough"
        default: return "refused"
        }
    }

    @objc func state(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["state": self.leave]) }
    }

    @objc func ask(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.manager.authorizationStatus == .notDetermined else { return call.resolve(["state": self.leave]) }
            self.asking.append(call)
            self.manager.requestWhenInUseAuthorization()
        }
    }

    @objc func here(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.looking.append(call)
            if self.manager.authorizationStatus == .notDetermined { self.manager.requestWhenInUseAuthorization() } else { self.look() }
        }
    }

    /// Roughly where the phone is would be some other place.
    private func look() {
        if leave == "allowed" { manager.requestLocation() } else { found(nil) }
    }

    private func found(_ at: CLLocationCoordinate2D?) {
        let answer: [String: Any] = ["state": leave].merging(at.map { ["lat": $0.latitude, "lng": $0.longitude] } ?? [:]) { $1 }
        looking.forEach { $0.resolve(answer) }
        looking = []
    }

    /// Called as the manager is made too, with nothing decided yet.
    public func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager.authorizationStatus != .notDetermined else { return }
        asking.forEach { $0.resolve(["state": leave]) }
        asking = []
        if !looking.isEmpty { look() }
    }

    public func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) { found(locations.last?.coordinate) }
    public func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) { found(nil) }

    @objc func search(_ call: CAPPluginCall) {
        guard let text = call.getString("text"), !text.isEmpty else { return call.resolve(["found": []]) }
        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = text
        request.resultTypes = [.address, .pointOfInterest]
        if let near = call.getObject("near"), let lat = (near["lat"] as? NSNumber)?.doubleValue, let lng = (near["lng"] as? NSNumber)?.doubleValue {
            request.region = MKCoordinateRegion(center: CLLocationCoordinate2D(latitude: lat, longitude: lng), latitudinalMeters: 40_000, longitudinalMeters: 40_000)
        }
        DispatchQueue.main.async {
            MKLocalSearch(request: request).start { answer, error in
                if let items = answer?.mapItems {
                    call.resolve(["found": items.prefix(8).map { item -> [String: Any] in
                        let at = item.placemark
                        return ["name": item.name ?? at.name ?? "", "address": at.title ?? "", "lat": at.coordinate.latitude, "lng": at.coordinate.longitude]
                    }])
                } else if (error as? MKError)?.code == .placemarkNotFound {
                    call.resolve(["found": []])
                } else {
                    call.reject(error?.localizedDescription ?? "Apple did not answer")
                }
            }
        }
    }

    @objc func set(_ call: CAPPluginCall) {
        guard let all = call.getArray("places"), JSONSerialization.isValidJSONObject(all), let data = try? JSONSerialization.data(withJSONObject: all),
              let places = try? JSONDecoder().decode([SiriAnswer.Place].self, from: data) else { return call.reject("places could not be read") }
        Task {
            await PlaceList.set(places)
            call.resolve()
        }
    }
}

enum PlaceList {
    private static let mark = "place-"

    /// One that is there already stays as it is: set anew, iOS would have to learn first on which side of the circle the phone is.
    static func set(_ wanted: [SiriAnswer.Place]) async {
        let center = UNUserNotificationCenter.current()
        let there = await center.pendingNotificationRequests().filter { $0.identifier.hasPrefix(mark) }
        let names = Set(wanted.map { mark + $0.of })
        center.removePendingNotificationRequests(withIdentifiers: there.map(\.identifier).filter { !names.contains($0) })
        for place in wanted {
            let new = request(place)
            if there.contains(where: { $0.identifier == new.identifier && same($0, new) }) { continue }
            try? await center.add(new)
        }
    }

    private static func same(_ a: UNNotificationRequest, _ b: UNNotificationRequest) -> Bool {
        guard let x = (a.trigger as? UNLocationNotificationTrigger)?.region as? CLCircularRegion, let y = (b.trigger as? UNLocationNotificationTrigger)?.region as? CLCircularRegion else { return false }
        return a.content.title == b.content.title && a.content.body == b.content.body && x.radius == y.radius && x.notifyOnEntry == y.notifyOnEntry
            && x.center.latitude == y.center.latitude && x.center.longitude == y.center.longitude
    }

    /// With a reminder's buttons (src/phone/rings.ts). It rings each time, until the task is done or has no place any more.
    private static func request(_ p: SiriAnswer.Place) -> UNNotificationRequest {
        let region = CLCircularRegion(center: CLLocationCoordinate2D(latitude: p.lat, longitude: p.lng), radius: p.radius, identifier: mark + p.of)
        region.notifyOnEntry = p.on != "leave"
        region.notifyOnExit = p.on == "leave"
        let content = UNMutableNotificationContent()
        content.title = p.title
        content.body = p.body
        content.sound = UNNotificationSound(named: UNNotificationSoundName("public/ring.wav"))
        content.interruptionLevel = .timeSensitive
        content.threadIdentifier = "reminders"
        content.categoryIdentifier = "task"
        content.userInfo["cap_extra"] = ["kind": "place", "of": p.of, "when": 0.0]
        return UNNotificationRequest(identifier: mark + p.of, content: content, trigger: UNLocationNotificationTrigger(region: region, repeats: true))
    }
}
