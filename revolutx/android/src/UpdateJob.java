package app.revolutx.android;

import android.app.*;
import android.app.job.*;
import android.content.*;
import android.os.*;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** Checks a fixed, public descriptor. No tokens, analytics or silent installation. */
public final class UpdateJob extends JobService {
  private static final int ID = 1251;
  private static final String CHANNEL = "updates";
  static final String PRIMARY = "https://pyyrho.github.io/revolutx/";
  static final String BACKUP = "https://raw.githubusercontent.com/pyyrho/pyyrho.github.io/main/revolutx/";
  private static SharedPreferences prefs(Context context) {
    return context.getSharedPreferences("version_alerts", MODE_PRIVATE);
  }
  static void configure(Context context, boolean enabled) {
    prefs(context).edit().putBoolean("enabled", enabled).apply();
    try {
      JobScheduler jobs = context.getSystemService(JobScheduler.class);
      if (!enabled) {
        jobs.cancel(ID);
        context.getSystemService(NotificationManager.class).cancel(ID);
        return;
      }
      if (jobs.getPendingJob(ID) == null) {
        jobs.schedule(new JobInfo.Builder(ID, new ComponentName(context, UpdateJob.class))
          .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
          .setRequiresBatteryNotLow(true)
          .setPersisted(true)
          .setPeriodic(12L * 60 * 60 * 1000)
          .build());
      }
    } catch (RuntimeException ignored) {
      // Opening the app also checks for updates.
    }
  }
  static synchronized void alert(Context c, int code, String version, int min) {
    try {
      SharedPreferences data = prefs(c);
      if (!data.getBoolean("enabled",false) || min < 26 || min > Build.VERSION.SDK_INT ||
          code <= c.getPackageManager().getPackageInfo(c.getPackageName(),0).versionCode ||
          code <= data.getInt("last",0) || code > 2100000000 ||
          !version.matches("[1-9][0-9]{0,3}[.][0-9]{1,3}([.][0-9]{1,3})?")) return;
      NotificationManager manager = c.getSystemService(NotificationManager.class);
      if (!manager.areNotificationsEnabled()) return;
      NotificationChannel channel = new NotificationChannel(CHANNEL,"Atualizações",NotificationManager.IMPORTANCE_DEFAULT);
      channel.setDescription("Avisa quando uma nova versão do Revolutx está disponível.");
      manager.createNotificationChannel(channel);
      if (manager.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE) return;
      Intent tap = new Intent(c,StudioActivity.class).setAction("app.revolutx.android.CHECK_UPDATE")
        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
      PendingIntent open = PendingIntent.getActivity(c,ID,tap,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
      Notification notification = new Notification.Builder(c,CHANNEL)
        .setSmallIcon(R.drawable.notification)
        .setColor(0xff5546c9)
        .setContentTitle("Revolutx · Atualização disponível")
        .setContentText("A versão " + version + " está disponível. Toque para conferir.")
        .setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true).build();
      manager.notify(ID,notification);
      data.edit().putInt("last",code).apply();
    } catch (Exception ignored) { /* Respect system policy and per-channel settings. */ }
  }
  // The lightweight editor and the scheduled job use the same fixed source.
  static JSONObject available(Context context) {
    JSONObject meta = available(context, PRIMARY);
    if (meta == null && !Thread.currentThread().isInterrupted()) meta = available(context, BACKUP);
    try {
      if (meta != null && meta.getInt("versionCode") >
          context.getPackageManager().getPackageInfo(context.getPackageName(),0).versionCode)
        return meta;
    } catch (Exception ignored) {}
    return null;
  }
  private static JSONObject available(Context context, String base) {
    HttpsURLConnection conn=null;
    try {
      conn=(HttpsURLConnection)new URL(base + "android-release.json?check=" + System.currentTimeMillis()).openConnection();
      conn.setConnectTimeout(6000);
      conn.setReadTimeout(6500);
      conn.setInstanceFollowRedirects(false);
      conn.setUseCaches(false);
      if (conn.getResponseCode()!=200 || conn.getContentLength()>4096) return null;
      ByteArrayOutputStream out=new ByteArrayOutputStream();
      try (InputStream in=conn.getInputStream()) {
        byte[] buf=new byte[1024];
        int n;
        while((n=in.read(buf))!=-1){
          if(out.size()+n>4096 || Thread.currentThread().isInterrupted()) return null;
          out.write(buf,0,n);
        }
      }
      JSONObject meta=new JSONObject(new String(out.toByteArray(),StandardCharsets.UTF_8));
      if (!context.getPackageName().equals(meta.getString("applicationId")) ||
          !meta.getString("sha256").matches("[a-f0-9]{64}") ||
          meta.getLong("bytes")<10000 || meta.getLong("bytes")>150000000) return null;
      int minimum = meta.getInt("minSdk"), code = meta.getInt("versionCode");
      String version = meta.getString("versionName");
      if (minimum < 26 || minimum > Build.VERSION.SDK_INT ||
          code < 1 ||
          code > 2100000000 || !version.matches("[1-9][0-9]{0,3}[.][0-9]{1,3}([.][0-9]{1,3})?"))
        return null;
      return meta;
    } catch (Exception ignored) {
      return null;
    } finally {
      if (conn != null) conn.disconnect();
    }
  }
  private volatile Thread current;
  @Override public boolean onStartJob(JobParameters params) {
    if (!prefs(this).getBoolean("enabled",false)) return false;
    Thread worker = new Thread(() -> {
      try {
        JSONObject meta = available(this);
        if (meta != null && current == Thread.currentThread())
          alert(this, meta.optInt("versionCode"), meta.optString("versionName"), meta.optInt("minSdk"));
      } finally {
        Thread completed=Thread.currentThread();
        new Handler(Looper.getMainLooper()).post(()->{
          if(current==completed){current=null;jobFinished(params,false);}
        });
      }
    },"Revolutx-update");
    current=worker;
    worker.start();
    return true;
  }
  @Override public boolean onStopJob(JobParameters params){
    Thread previous=current;
    current=null;
    if(previous!=null) previous.interrupt();
    return false;
  }
}
