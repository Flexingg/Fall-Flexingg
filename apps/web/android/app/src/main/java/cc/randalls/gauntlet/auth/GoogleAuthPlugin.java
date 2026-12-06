package cc.randalls.gauntlet.auth;

import android.app.Activity;
import android.os.CancellationSignal;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

/**
 * Native Android Sign in with Google via Credential Manager (same flow as Word and Salt).
 * Returns a Google ID token to JS, which exchanges it with Firebase Auth via `signInWithCredential`
 * — avoiding WebView popup/redirect sessionStorage partitioning issues completely.
 */
@CapacitorPlugin(name = "GoogleAuth")
public class GoogleAuthPlugin extends Plugin {
    @PluginMethod
    public void signIn(PluginCall call) {
        String webClientId = call.getString("webClientId");
        if (webClientId == null || webClientId.isEmpty()) {
            call.reject("Missing webClientId");
            return;
        }
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("No active Android activity");
            return;
        }

        GetSignInWithGoogleOption option = new GetSignInWithGoogleOption.Builder(webClientId).build();
        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(option)
                .build();

        CredentialManager manager = CredentialManager.create(activity);
        manager.getCredentialAsync(
                activity,
                request,
                new CancellationSignal(),
                ContextCompat.getMainExecutor(activity),
                new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                    @Override
                    public void onResult(GetCredentialResponse result) {
                        Credential cred = result.getCredential();
                        if (cred instanceof CustomCredential
                                && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(cred.getType())) {
                            try {
                                GoogleIdTokenCredential idCred = GoogleIdTokenCredential.createFrom(cred.getData());
                                JSObject out = new JSObject();
                                out.put("idToken", idCred.getIdToken());
                                call.resolve(out);
                            } catch (Exception e) {
                                call.reject("Could not read Google ID token: " + e.getMessage());
                            }
                        } else {
                            call.reject("Unexpected credential type: " + cred.getType());
                        }
                    }

                    @Override
                    public void onError(@NonNull GetCredentialException e) {
                        call.reject(e.getErrorMessage() != null ? e.getErrorMessage().toString() : e.getMessage());
                    }
                });
    }
}
