import AuthenticationServices
import CryptoKit
import Foundation
import Security
import UIKit

@MainActor final class VisionSignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    private var session: ASWebAuthenticationSession?
    func start(store: SmallStore) {
        guard session == nil else { return }
        do {
            let client = try store.client()
            var bytes = [UInt8](repeating: 0, count: 32)
            guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else { throw SmallFailure.configuration }
            let verifier = Self.url64(Data(bytes))
            let challenge = Self.url64(Data(SHA256.hash(data: Data(verifier.utf8))))
            var url = URLComponents(url: client.base.appendingPathComponent("phone/signin"), resolvingAgainstBaseURL: false)!
            url.queryItems = [URLQueryItem(name: "challenge", value: challenge)]
            guard let address = url.url else { throw SmallFailure.configuration }
            let flow = ASWebAuthenticationSession(url: address, callbackURLScheme: "mayorly") { [weak self, weak store] callback, _ in
                Task { @MainActor in
                    self?.session = nil
                    guard let store else { return }
                    guard let callback, callback.scheme == "mayorly", callback.host == "signed-in",
                          let code = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "code" })?.value else {
                        store.said = "Sign-in did not complete."
                        return
                    }
                    do { await store.accept(try await client.claim(code: code, verifier: verifier)) }
                    catch { store.said = "Sign-in could not be completed." }
                }
            }
            flow.presentationContextProvider = self
            session = flow
            if !flow.start() { session = nil; store.said = "Could not open sign-in." }
        } catch { store.said = "This build has no sign-in server." }
    }
    private static func url64(_ data: Data) -> String {
        data.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
}
