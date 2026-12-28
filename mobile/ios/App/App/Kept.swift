import Foundation
import Security

// What the app, its widgets and its share sheet have between them, and what is secret: the sign-in, the AI keys, what the
// widgets show, a line shared from another app. It is in the keychain, which iOS keeps encrypted, and not in a shared
// folder, since xcodebuild registers no app group for this account. The app writes without naming a group, so into its
// own, `<team>.app.mayorly`; that is the only one the two extensions have (their .entitlements), so all three read and
// write the same things.
//
// Readable from the first unlock after a restart on: the widgets, and what Siri and the lock screen's buttons do, need
// it behind a locked screen.

enum Kept {
    /// By their names on the page (src/phone/shared.ts), and `phone`: where to send a line, and as which phone. `alarms` are
    /// the ids of those iOS has taken (AlarmPlugin.swift).
    static let session = "session", widgets = "widgets", phone = "phone", alarms = "alarms"
    /// What is by name, one of each.
    private static let one = "app.mayorly.kept"

    struct Trouble: Error, CustomStringConvertible {
        let status: OSStatus
        var description: String { "The keychain said \(status): \(SecCopyErrorMessageString(status, nil) as String? ?? "nothing more")" }
    }

    /// Nil when there is none. One that is there and cannot be read throws.
    static func read(_ name: String, in service: String = one) throws -> Data? {
        var found: CFTypeRef?
        let status = SecItemCopyMatching(query(name, service).merging([kSecReturnData as String: true]) { $1 } as CFDictionary, &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = found as? Data else { throw Trouble(status: status) }
        return data
    }

    static func write(_ name: String, _ data: Data, in service: String = one) throws {
        let new: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock]
        var status = SecItemUpdate(query(name, service) as CFDictionary, new as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(query(name, service).merging(new) { $1 } as CFDictionary, nil)
            // Another of the three wrote it between the two.
            if status == errSecDuplicateItem { status = SecItemUpdate(query(name, service) as CFDictionary, new as CFDictionary) }
        }
        guard status == errSecSuccess else { throw Trouble(status: status) }
    }

    static func remove(_ name: String, in service: String = one) throws {
        let status = SecItemDelete(query(name, service) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw Trouble(status: status) }
    }

    /// The names of all there are.
    static func names(in service: String) -> [String] {
        var found: CFTypeRef?
        let all: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecMatchLimit as String: kSecMatchLimitAll, kSecReturnAttributes as String: true]
        guard SecItemCopyMatching(all as CFDictionary, &found) == errSecSuccess else { return [] }
        return (found as? [[String: Any]] ?? []).compactMap { $0[kSecAttrAccount as String] as? String }
    }

    private static func query(_ name: String, _ service: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: service, kSecAttrAccount as String: name]
    }
}

extension Kept {
    static func json<T: Decodable>(_ type: T.Type, _ name: String) -> T? {
        guard let data = (try? read(name)) ?? nil else { return nil }
        return try? JSONDecoder().decode(type, from: data)
    }

    /// Written only where it is another than what is there. True: it was.
    @discardableResult
    static func put(_ name: String, _ data: Data) throws -> Bool {
        if ((try? read(name)) ?? nil) == data { return false }
        try write(name, data)
        return true
    }
}

/// A line shared from another app, from the moment Add is pressed until the account has it. Each is an item of its own, so
/// the share sheet and the app never write over one another.
struct SharedLine: Codable, Sendable {
    /// Also the command's at the server: asked twice under one id, it does it once.
    let id: String
    let line: String
    /// When it was shared, in milliseconds.
    let at: Double
    /// It went to the server, and nobody knows whether it got there.
    var sent: Bool
    /// The share sheet is at it until then, in milliseconds: nobody else sends it meanwhile.
    var until: Double

    private static let service = "app.mayorly.shared"

    var busy: Bool { until > Date().timeIntervalSince1970 * 1000 }

    /// The oldest first.
    static func all() -> [SharedLine] {
        Kept.names(in: service).compactMap { id in
            guard let data = (try? Kept.read(id, in: service)) ?? nil else { return nil }
            return try? JSONDecoder().decode(SharedLine.self, from: data)
        }.sorted { $0.at < $1.at }
    }

    func keep() throws { try Kept.write(id, JSONEncoder().encode(self), in: Self.service) }

    static func remove(_ id: String) { try? Kept.remove(id, in: service) }
}
