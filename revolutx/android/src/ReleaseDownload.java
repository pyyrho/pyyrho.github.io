package app.revolutx.android;

import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.*;
import android.content.pm.*;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.widget.*;
import java.io.*;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Downloads a release in private storage. Never installs it or asks for install privileges. */
final class ReleaseDownload {
  static final int SAVE_APK = 20;
  private static final String TYPE = "application/vnd.android.package-archive";
  private final StudioActivity host;
  private final String version, name;
  private final Runnable finished;
  private ProgressBar bar;
  private TextView status;
  private AlertDialog dialog;
  private volatile boolean closed;
  private volatile File file;
  private Thread worker;
  private volatile long size;
  private volatile String checksum;

  ReleaseDownload(StudioActivity activity, String release, Runnable callback) {
    host = activity;
    version = release;
    name = "Revolutx-" + version + ".apk";
    finished = callback;
  }

  void begin() {
    int dp = Math.max(1, Math.round(host.getResources().getDisplayMetrics().density));
    LinearLayout row = new LinearLayout(host);
    row.setOrientation(LinearLayout.VERTICAL);
    row.setPadding(23*dp, 14*dp, 23*dp, 10*dp);
    status = new TextView(host);
    status.setText("Consultando a versão publicada…");
    status.setTextSize(16);
    row.addView(status, -1, -2);
    bar = new ProgressBar(host, null, android.R.attr.progressBarStyleHorizontal);
    bar.setIndeterminate(true);
    row.addView(bar, -1, 28*dp);
    dialog = new AlertDialog.Builder(host).setTitle("RevolutX " + version)
        .setView(row).setNegativeButton("Cancelar", (d,w) -> close())
        .setOnCancelListener(d -> close()).show();
    worker = new Thread(this::acquire, "RevolutX-apk");
    worker.start();
  }

  private boolean active() {
    return !closed && !host.isFinishing() && !host.isDestroyed();
  }

  private void progress(String label, int percent) {
    host.runOnUiThread(() -> {
      if (!active()) return;
      status.setText(label);
      bar.setIndeterminate(percent < 0);
      if (percent >= 0) bar.setProgress(percent);
    });
  }

  private void acquire() {
    try {
      JSONObject meta = UpdateJob.available(host.getApplicationContext());
      if (closed) return;
      if (meta == null || !version.equals(meta.getString("versionName"))) {
        problem("Confira a internet e consulte a versão novamente.");
        return;
      }
      size = meta.getLong("bytes");
      checksum = meta.getString("sha256");
      if (size < 10000 || size > 32000000) throw new IOException();
      file = File.createTempFile("update-", ".apk", host.getCacheDir());
      try {
        download(UpdateJob.PRIMARY, "Baixando");
      } catch (IOException e) {
        if (closed) return;
        download(UpdateJob.BACKUP, "Usando o segundo endereço");
      }
      if (closed) return;
      progress("Verificando a assinatura…", -1);
      if (!matchesInstalledApp(meta.getInt("versionCode"))) {
        problem("O arquivo de atualização foi descartado porque a assinatura, o pacote ou a versão não corresponde ao aplicativo instalado.");
        return;
      }
      if (Build.VERSION.SDK_INT >= 29) saveToDownloads();
      else host.runOnUiThread(() -> {
        if (!active()) return;
        try {
          dialog.dismiss();
          host.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
              .addCategory(Intent.CATEGORY_OPENABLE).setType(TYPE)
              .putExtra(Intent.EXTRA_TITLE, name), SAVE_APK);
        } catch (RuntimeException e) {
          problem("O seletor de arquivos não abriu. Tente usar a página de download.");
        }
      });
    } catch (Exception e) {
      problem("Não foi possível baixar e verificar a atualização. Confira a conexão ou tente pela página de download.");
    } finally {
      if (closed) discard();
    }
  }

  private void download(String base, String label) throws IOException {
    if (closed) throw new InterruptedIOException();
    progress(label + "…", 0);
    final long start = SystemClock.elapsedRealtime();
    HttpsURLConnection conn = (HttpsURLConnection) new URL(base + "downloads/" + name).openConnection();
    try {
      conn.setConnectTimeout(10000);
      conn.setReadTimeout(12000);
      conn.setInstanceFollowRedirects(false);
      conn.setUseCaches(false);
      conn.setRequestProperty("Accept-Encoding","identity");
      if (conn.getResponseCode() != 200 || conn.getContentLengthLong() > size) throw new IOException();
      final int[] last = {-1};
      try (InputStream in = conn.getInputStream(); OutputStream out = new FileOutputStream(file)) {
        ApkTransfer.copy(in, out, size, checksum, n -> {
          if (closed || SystemClock.elapsedRealtime() - start > 75000) throw new InterruptedIOException();
          int pc = (int) (100L*n/size);
          if (pc != last[0]) {
            last[0] = pc;
            progress(label + " · " + pc + "%", pc);
          }
        });
      }
    } finally {
      conn.disconnect();
    }
  }

  @SuppressWarnings("deprecation")
  private boolean matchesInstalledApp(int code) throws Exception {
    boolean modern = Build.VERSION.SDK_INT >= 28;
    int flags = modern ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    PackageManager pm = host.getPackageManager();
    PackageInfo current = pm.getPackageInfo(host.getPackageName(), flags);
    PackageInfo next = pm.getPackageArchiveInfo(file.getAbsolutePath(), flags);
    if (next == null || !current.packageName.equals(next.packageName) ||
        !version.equals(next.versionName) ||
        (modern ? next.getLongVersionCode() : next.versionCode) != code ||
        (modern ? current.getLongVersionCode() : current.versionCode) >= code) return false;
    if (modern && (next.signingInfo == null || current.signingInfo == null)) return false;
    Signature[] a = modern ? current.signingInfo.getApkContentsSigners() : current.signatures;
    Signature[] b = modern ? next.signingInfo.getApkContentsSigners() : next.signatures;
    return a != null && b != null && a.length > 0 && a.length == b.length &&
        new HashSet<>(Arrays.asList(a)).equals(new HashSet<>(Arrays.asList(b)));
  }

  private void write(Uri target) throws IOException {
    try (InputStream in = new FileInputStream(file);
         OutputStream out = host.getContentResolver().openOutputStream(target,"wt")) {
      if (out == null) throw new IOException();
      ApkTransfer.copy(in, out, size, checksum, n -> {
        if (closed) throw new InterruptedIOException();
      });
    }
  }

  private void saveToDownloads() {
    progress("Salvando em Downloads…", -1);
    ContentResolver resolver = host.getContentResolver();
    Uri target = null;
    try {
      if (closed) return;
      ContentValues data = new ContentValues();
      data.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
      data.put(MediaStore.MediaColumns.MIME_TYPE, TYPE);
      data.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
      data.put(MediaStore.MediaColumns.IS_PENDING, 1);
      target = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, data);
      if (target == null) throw new IOException();
      write(target);
      if (closed) throw new InterruptedIOException();
      data.clear();
      data.put(MediaStore.MediaColumns.IS_PENDING, 0);
      if (resolver.update(target, data, null, null) != 1) throw new IOException();
      target = null;
      success(true);
    } catch (Exception e) {
      problem("Não foi possível salvar. Confira o espaço livre em Downloads.");
    } finally {
      // Delete only our own unpublished entry, never a document picked by the user.
      if (target != null) try { resolver.delete(target, null, null); } catch (Exception ignored) {}
    }
  }

  void target(Uri uri) {
    if (uri == null || !"content".equals(uri.getScheme()) || !active()) { close(); return; }
    worker = new Thread(() -> {
      try { write(uri); success(false); }
      catch (Exception e) { problem("Não foi possível salvar. Descarte o arquivo incompleto."); }
    }, "RevolutX-save");
    worker.start();
  }

  private void success(boolean downloads) {
    host.runOnUiThread(() -> {
      if (!active()) return;
      close();
      AlertDialog.Builder notice = new AlertDialog.Builder(host)
          .setTitle("Atualização verificada")
          .setMessage((downloads ? "Em Meus Arquivos → Downloads, abra " : "Abra o arquivo salvo ")+
              name+" e toque em Atualizar. Mantenha o aplicativo instalado.")
          .setNegativeButton("Fechar", null);
      if (downloads) notice.setPositiveButton("Abrir Downloads", (d,w) -> {
        try { host.startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS)); }
        catch (RuntimeException e) { host.toast("Abra Meus Arquivos e toque em Downloads."); }
      });
      notice.show();
    });
  }

  private void problem(String message) {
    host.runOnUiThread(() -> {
      if (!active()) return;
      close();
      new AlertDialog.Builder(host).setTitle("Atualização interrompida").setMessage(message)
          .setNegativeButton("Fechar", null)
          .setNeutralButton("Ver página", (d,w) -> host.browse(UpdateJob.PRIMARY+"baixar.html"))
          .setPositiveButton("Tentar de novo", (d,w) -> host.downloadRelease(version)).show();
    });
  }

  private void discard() {
    File staged = file;
    if (staged != null) staged.delete();
  }
  void close() {
    if (closed) return;
    closed = true;
    if (worker != null) worker.interrupt();
    if (dialog != null) dialog.dismiss();
    discard();
    finished.run();
  }
}
