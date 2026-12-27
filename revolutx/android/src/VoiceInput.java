package app.revolutx.android;

import android.media.AudioFormat;
import android.media.AudioRecord;
import android.media.MediaRecorder;
import android.os.Handler;
import android.os.SystemClock;
import android.util.Base64;

// Foreground fallback for a WebView that cannot start an already permitted mic.
// Record in memory on a worker thread; only a completed take crosses the port.
final class VoiceInput implements Runnable {
  interface Listener { void event(VoiceInput source, String state, String data); }
  private static final int RATE = 16000, LIMIT = 90 * RATE;
  final String id;
  private final Handler main;
  private final Listener listener;
  private volatile boolean stop, discard;

  VoiceInput(String id, Handler main, Listener listener) {
    this.id = id;
    this.main = main;
    this.listener = listener;
  }

  void finish() { stop = true; }
  void cancel() { discard = true; stop = true; }
  private void emit(String state, String data) {
    if (!discard) main.post(() -> { if (!discard) listener.event(this, state, data); });
  }

  @Override public void run() {
    AudioRecord mic = null;
    byte[] pcm = new byte[2 * LIMIT];
    int used = 0;
    try {
      if (stop) return;
      int mono = AudioFormat.CHANNEL_IN_MONO, format = AudioFormat.ENCODING_PCM_16BIT;
      int min = AudioRecord.getMinBufferSize(RATE, mono, format);
      if (min <= 0) throw new IllegalStateException();
      mic = new AudioRecord(MediaRecorder.AudioSource.MIC, RATE, mono, format, Math.max(min * 2, 6400));
      if (stop) return;
      mic.startRecording();
      if (mic.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException();
      emit("start", "");
      long started = SystemClock.elapsedRealtime(), last = started;
      short[] block = new short[800];
      while (!stop && used < pcm.length && SystemClock.elapsedRealtime() - started < 90000) {
        int count = mic.read(block, 0, Math.min(block.length, (pcm.length - used) / 2));
        if (count <= 0) throw new IllegalStateException();
        int peak = 0;
        for (int i = 0; i < count; i++) {
          int sample = block[i];
          peak = Math.max(peak, Math.abs(sample));
          pcm[used++] = (byte) sample;
          pcm[used++] = (byte) (sample >> 8);
        }
        if (SystemClock.elapsedRealtime() - last >= 90) {
          last = SystemClock.elapsedRealtime();
          emit("level", Integer.toString(peak));
        }
      }
    } catch (RuntimeException ex) {
      emit("error", "");
      return;
    } finally {
      if (mic != null) {
        try { mic.stop(); } catch (RuntimeException ignored) {}
        mic.release();
      }
    }
    for (int i = 0; !discard && i < used; i += 48000) {
      emit("pcm", Base64.encodeToString(pcm, i, Math.min(48000, used - i), Base64.NO_WRAP));
    }
    emit("done", "");
  }
}
