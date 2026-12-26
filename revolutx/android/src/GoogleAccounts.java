package app.revolutx.android;

import android.app.Activity;
import android.os.CancellationSignal;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import java.util.UUID;

// Only the account selected by the user returns an ID token. The API checks
// its signature and audience just like the Google button on the web.
final class GoogleAccounts {
  private static final String CLIENT =
      "819346170269-09h031f8o0tsenlf85qj9vq64nsl4g6r.apps.googleusercontent.com";

  interface Reply {
    void finish(String state, String token);
  }

  static void choose(Activity activity, CancellationSignal signal, Reply reply) {
    try {
      String nonce = UUID.randomUUID().toString();
      GetSignInWithGoogleOption google =
          new GetSignInWithGoogleOption.Builder(CLIENT).setNonce(nonce).build();
      GetCredentialRequest request =
          new GetCredentialRequest.Builder().addCredentialOption(google).build();
      CredentialManager.create(activity).getCredentialAsync(
          activity, request, signal, activity::runOnUiThread,
          new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
            @Override
            public void onResult(GetCredentialResponse result) {
              if (signal.isCanceled()) return;
              Credential value = result.getCredential();
              String type = value.getType();
              if (value instanceof CustomCredential
                  && (GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(type)
                      || GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_SIWG_CREDENTIAL.equals(type))) {
                try {
                  GoogleIdTokenCredential googleToken = value instanceof GoogleIdTokenCredential
                      ? (GoogleIdTokenCredential) value
                      : GoogleIdTokenCredential.createFrom(value.getData());
                  String token = googleToken.getIdToken();
                  if (nonce.equals(tokenNonce(token))) {
                    reply.finish("ok", token);
                    return;
                  }
                } catch (Exception invalid) {
                  // Never log the credential or include its contents in errors.
                }
              }
              reply.finish("unavailable", "");
            }

            @Override
            public void onError(GetCredentialException e) {
              // Google also returns cancellation for some unapproved requests.
              // Only our own signal establishes that the caller left the flow.
              if (signal.isCanceled()) return;
              reply.finish(e instanceof GetCredentialCancellationException ? "incomplete" : "unavailable", "");
            }
          });
    } catch (RuntimeException unavailable) {
      reply.finish("unavailable", "");
    }
  }

  // Correlate the result with this tap. Only the server authenticates the token.
  private static String tokenNonce(String token) throws org.json.JSONException {
    String[] parts = token.split("\\.");
    if (parts.length != 3) return "";
    byte[] payload = android.util.Base64.decode(parts[1], android.util.Base64.URL_SAFE);
    return new org.json.JSONObject(new String(payload, java.nio.charset.StandardCharsets.UTF_8))
        .optString("nonce");
  }
}
