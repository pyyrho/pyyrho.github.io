package app.revolutx.android;

import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

// Only the installed application can use this key. The web editor keeps an
// authenticated envelope across launches, never an exportable encryption key.
final class SessionVault {
  private static final String ALIAS = "app.revolutx.android.login.v1";
  private static final int IV_BYTES = 12;

  private SessionVault() {}

  private static SecretKey key(boolean create) throws Exception {
    KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
    ks.load(null);
    if (ks.containsAlias(ALIAS)) return (SecretKey) ks.getKey(ALIAS, null);
    if (!create) throw new IllegalStateException();
    KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
    gen.init(
        new KeyGenParameterSpec.Builder(
                ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .build());
    return gen.generateKey();
  }

  private static String validate(String value) throws Exception {
    JSONObject data = new JSONObject(value);
    if ("signin".equals(data.optString("purpose"))
        && data.getString("verifier").matches("[a-f0-9]{64}")) {
      long remaining = data.getLong("until") - System.currentTimeMillis();
      if (remaining < 0 || remaining > 300000) throw new IllegalArgumentException();
      return value;
    }
    if (!data.getString("token").matches("rx1\\.[a-f0-9]{64}\\.[a-f0-9]{64}")
        || data.getJSONObject("user").getString("uuid").isEmpty())
      throw new IllegalArgumentException();
    return value;
  }

  static String process(boolean seal, String input) throws Exception {
    if (input.isEmpty() || input.length() > 16000) throw new IllegalArgumentException();
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    byte[] aad = ALIAS.getBytes(StandardCharsets.US_ASCII);
    if (seal) {
      validate(input);
      c.init(Cipher.ENCRYPT_MODE, key(true));
      c.updateAAD(aad);
      byte[] iv = c.getIV(), cipher = c.doFinal(input.getBytes(StandardCharsets.UTF_8));
      if (iv.length != IV_BYTES) throw new IllegalStateException();
      byte[] bytes = Arrays.copyOf(iv, iv.length + cipher.length);
      System.arraycopy(cipher, 0, bytes, iv.length, cipher.length);
      return Base64.encodeToString(bytes, Base64.NO_WRAP);
    }
    byte[] raw = Base64.decode(input, Base64.NO_WRAP);
    if (raw.length <= IV_BYTES + 16) throw new IllegalArgumentException();
    c.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, raw, 0, IV_BYTES));
    c.updateAAD(aad);
    return validate(
        new String(c.doFinal(raw, IV_BYTES, raw.length - IV_BYTES), StandardCharsets.UTF_8));
  }
}
