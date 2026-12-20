package app.revolutx.android;

import java.io.*;
import java.security.*;

// Streaming verification is independent from Android UI and storage APIs.
final class ApkTransfer {
  interface Listener { void received(long bytes) throws IOException; }
  static void copy(InputStream source, OutputStream target, long length, String expected,
      Listener progress) throws IOException {
    if (length < 10000 || length > 32000000 || !expected.matches("[0-9a-f]{64}"))
      throw new IOException("invalid descriptor");
    MessageDigest digest;
    try {
      digest = MessageDigest.getInstance("SHA-256");
    } catch (NoSuchAlgorithmException error) {
      throw new IOException(error);
    }
    byte[] block = new byte[32768];
    long total = 0;
    int count;
    while ((count = source.read(block)) != -1) {
      if (Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
      total += count;
      if (total > length) throw new IOException("size");
      digest.update(block, 0, count);
      target.write(block, 0, count);
      progress.received(total);
    }
    if (total != length) throw new IOException("incomplete");
    StringBuilder hex = new StringBuilder(64);
    for (byte b : digest.digest()) {
      hex.append(Character.forDigit((b >>> 4) & 15,16));
      hex.append(Character.forDigit(b & 15,16));
    }
    if (!expected.equals(hex.toString())) throw new IOException("digest");
  }
}
