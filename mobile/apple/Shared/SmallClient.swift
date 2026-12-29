import Foundation
import Security

struct SmallSession: Codable, Sendable {
    struct User: Codable, Sendable { let name: String?; let email: String }
    let token: String
    let user: User
}
enum SmallFailure: Error { case signedOut, configuration, server, storage }

/// The token belongs to this device alone. Widgets only read the cached view.
enum SmallKeychain {
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "MayorlySmall", kSecAttrAccount as String: "session"]
    }
    static func read() throws -> SmallSession? {
        var q = query
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var item: CFTypeRef?
        let status = SecItemCopyMatching(q as CFDictionary, &item)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = item as? Data else { throw SmallFailure.storage }
        return try JSONDecoder().decode(SmallSession.self, from: data)
    }
    static func write(_ value: SmallSession) throws {
        let data = try JSONEncoder().encode(value)
        let attrs: [String: Any] = [kSecValueData as String: data, kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly]
        let status = SecItemUpdate(query as CFDictionary, attrs as CFDictionary)
        if status == errSecItemNotFound {
            guard SecItemAdd(query.merging(attrs) { _, b in b } as CFDictionary, nil) == errSecSuccess else { throw SmallFailure.storage }
        } else if status != errSecSuccess { throw SmallFailure.storage }
    }
    static func remove() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw SmallFailure.storage }
    }
}

enum SmallCache {
    static func url() throws -> URL {
        #if os(watchOS)
        guard let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.app.mayorly.watch") else { throw SmallFailure.storage }
        #else
        let folder = try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        #endif
        return folder.appendingPathComponent("small.json")
    }
    static func read() -> SmallSnapshot? {
        guard let at = try? url(), let data = try? Data(contentsOf: at) else { return nil }
        return try? JSONDecoder().decode(SmallSnapshot.self, from: data)
    }
    static func write(_ value: SmallSnapshot) throws {
        try JSONEncoder().encode(value).write(to: url(), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    static func remove() { if let at = try? url() { try? FileManager.default.removeItem(at: at) } }
}

struct SmallClient: Sendable {
    let base: URL
    let device: String
    let session: URLSession

    init(device: String, session: URLSession = .shared) throws {
        guard let raw = Bundle.main.object(forInfoDictionaryKey: "MAYORLY_API") as? String,
              let base = URL(string: raw), base.scheme == "https", base.host != nil else { throw SmallFailure.configuration }
        self.base = base; self.device = device; self.session = session
    }
    func request<T: Decodable>(_ path: String, token: String? = nil, body: Data? = nil) async throws -> T {
        var request = URLRequest(url: base.appendingPathComponent(path))
        request.timeoutInterval = 20
        request.httpMethod = body == nil ? "GET" : "POST"
        request.httpBody = body
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue(device, forHTTPHeaderField: "X-Mayorly-Device")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw SmallFailure.server }
        if http.statusCode == 401 { throw SmallFailure.signedOut }
        guard (200..<300).contains(http.statusCode) else { throw SmallFailure.server }
        return try JSONDecoder().decode(T.self, from: data)
    }
    func load(token: String) async throws -> SmallSnapshot { try await request("small", token: token) }
    func press(_ press: SmallPress, token: String) async throws -> SmallSnapshot {
        try await request("small", token: token, body: JSONEncoder().encode(press))
    }
    func claim(code: String) async throws -> SmallSession {
        try await request("auth/link/claim", body: JSONEncoder().encode(["code": code]))
    }
    func claim(code: String, verifier: String) async throws -> SmallSession {
        try await request("phone/claim", body: JSONEncoder().encode(["code": code, "verifier": verifier]))
    }
}
