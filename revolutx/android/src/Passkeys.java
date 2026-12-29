package app.revolutx.android;

import android.app.Activity;
import android.os.Build;
import android.os.CancellationSignal;
import androidx.credentials.CreateCredentialRequest;
import androidx.credentials.CreateCredentialResponse;
import androidx.credentials.CreatePublicKeyCredentialRequest;
import androidx.credentials.CreatePublicKeyCredentialResponse;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.GetPublicKeyCredentialOption;
import androidx.credentials.PublicKeyCredential;
import androidx.credentials.exceptions.CreateCredentialCancellationException;
import androidx.credentials.exceptions.CreateCredentialException;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

// Only the signed client asks Credential Manager on behalf of the associated
// site. The app neither receives nor stores the device's unlock information.
final class Passkeys {
  interface Reply { void finish(String state, String response); }

  static void run(Activity activity, boolean create, String options, CancellationSignal signal, Reply reply) {
    if (Build.VERSION.SDK_INT < 28 || options.length() > 24000) {
      reply.finish("unavailable", "");
      return;
    }
    try {
      org.json.JSONObject json = new org.json.JSONObject(options);
      String rp = create ? json.getJSONObject("rp").getString("id") : json.getString("rpId");
      if (!"pyyrho.github.io".equals(rp)) {
        reply.finish("unavailable", "");
        return;
      }
      CredentialManager manager = CredentialManager.create(activity);
      if (create) {
        CreateCredentialRequest request = new CreatePublicKeyCredentialRequest(options);
        manager.createCredentialAsync(activity, request, signal, activity::runOnUiThread,
            new CredentialManagerCallback<CreateCredentialResponse, CreateCredentialException>() {
              public void onResult(CreateCredentialResponse result) {
                if (result instanceof CreatePublicKeyCredentialResponse)
                  reply.finish("ok", ((CreatePublicKeyCredentialResponse) result).getRegistrationResponseJson());
                else reply.finish("unavailable", "");
              }
              public void onError(CreateCredentialException error) {
                reply.finish(error instanceof CreateCredentialCancellationException ? "cancel" : "unavailable", "");
              }
            });
        return;
      }
      GetCredentialRequest request = new GetCredentialRequest.Builder()
          .addCredentialOption(new GetPublicKeyCredentialOption(options)).build();
      manager.getCredentialAsync(activity, request, signal, activity::runOnUiThread,
          new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
            public void onResult(GetCredentialResponse result) {
              if (result.getCredential() instanceof PublicKeyCredential)
                reply.finish("ok", ((PublicKeyCredential) result.getCredential()).getAuthenticationResponseJson());
              else reply.finish("unavailable", "");
            }
            public void onError(GetCredentialException error) {
              reply.finish(error instanceof GetCredentialCancellationException ? "cancel" : "unavailable", "");
            }
          });
    } catch (RuntimeException | org.json.JSONException invalid) {
      reply.finish("unavailable", "");
    }
  }
}
