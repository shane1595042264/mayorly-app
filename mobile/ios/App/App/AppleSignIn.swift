import AuthenticationServices
import Capacitor
import CryptoKit

// Sign in with Apple, beside Google (App Store guideline 4.8). iOS's own sheet asks for the
// name and email; the identity token it returns goes to mayorly-api's /auth/apple with the
// nonce made here, whose SHA-256 Apple signed into the token, so a token cannot be replayed.

@objc(AppleSignInPlugin)
public class AppleSignInPlugin: CAPPlugin, CAPBridgedPlugin, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    public let identifier = "AppleSignInPlugin"
    public let jsName = "AppleSignIn"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)
    ]
    private var call: CAPPluginCall?
    private var nonce = ""

    @objc func signIn(_ call: CAPPluginCall) {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            call.reject("Could not start the sign-in")
            return
        }
        nonce = bytes.map { String(format: "%02x", $0) }.joined()
        self.call = call
        let request = ASAuthorizationAppleIDProvider().createRequest()
        request.requestedScopes = [.fullName, .email]
        request.nonce = SHA256.hash(data: Data(nonce.utf8)).map { String(format: "%02x", $0) }.joined()
        DispatchQueue.main.async {
            let controller = ASAuthorizationController(authorizationRequests: [request])
            controller.delegate = self
            controller.presentationContextProvider = self
            controller.performRequests()
        }
    }

    public func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor {
        bridge?.webView?.window ?? ASPresentationAnchor()
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
              let data = credential.identityToken, let token = String(data: data, encoding: .utf8) else {
            call?.reject("Apple returned no sign-in")
            call = nil
            return
        }
        let name = [credential.fullName?.givenName, credential.fullName?.familyName].compactMap { $0 }.joined(separator: " ")
        call?.resolve(["identityToken": token, "nonce": nonce, "name": name])
        call = nil
    }

    public func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        if (error as? ASAuthorizationError)?.code == .canceled {
            call?.reject("cancelled", "CANCELLED")
        } else {
            call?.reject(error.localizedDescription)
        }
        call = nil
    }
}
