import Capacitor
import Foundation
import GoogleSignIn

/// Google sign-in on iPhone, with the same JS name and result as the Android plugin
/// (`GoogleAuth.signIn` → `{ idToken }`), so the web code signs in to Firebase the same way.
@objc(GoogleAuthPlugin)
public class GoogleAuthPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "GoogleAuthPlugin"
    public let jsName = "GoogleAuth"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "signIn", returnType: CAPPluginReturnPromise)
    ]

    override public func load() {
        // Google sends the browser back to the app's reversed-client-ID URL scheme.
        NotificationCenter.default.addObserver(self, selector: #selector(handleOpenUrl(_:)),
                                               name: .capacitorOpenURL, object: nil)
    }

    @objc func handleOpenUrl(_ notification: Notification) {
        guard let object = notification.object as? [String: Any], let url = object["url"] as? URL else {
            return
        }
        _ = GIDSignIn.sharedInstance.handle(url)
    }

    @objc func signIn(_ call: CAPPluginCall) {
        guard let clientID = call.getString("iosClientId"), !clientID.isEmpty else {
            call.reject("Missing iosClientId")
            return
        }
        DispatchQueue.main.async {
            guard let presenter = self.bridge?.viewController else {
                call.reject("No view to show Google sign-in from")
                return
            }
            GIDSignIn.sharedInstance.configuration = GIDConfiguration(clientID: clientID)
            GIDSignIn.sharedInstance.signIn(withPresenting: presenter) { result, error in
                if let error = error as NSError? {
                    if error.domain == kGIDSignInErrorDomain, error.code == GIDSignInError.canceled.rawValue {
                        call.reject("Sign-in was cancelled", "canceled")
                    } else {
                        call.reject(error.localizedDescription)
                    }
                    return
                }
                guard let idToken = result?.user.idToken?.tokenString else {
                    call.reject("Google didn't return an ID token")
                    return
                }
                call.resolve(["idToken": idToken])
            }
        }
    }
}
