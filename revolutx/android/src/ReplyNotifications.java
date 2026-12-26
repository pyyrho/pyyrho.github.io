package app.revolutx.android;

import android.Manifest;
import android.app.*;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

/** Local notifications only. No conversation text, account id or access token leaves the studio. */
final class ReplyNotifications {
  static final int REQUEST = 17;
  private static final String CHANNEL = "replies";
  private static final String ACTION = "app.revolutx.android.OPEN_REPLY";
  private static final String THREAD = "[a-fA-F0-9]{8}-(?:[a-fA-F0-9]{4}-){3}[a-fA-F0-9]{12}";
  private final StudioActivity activity;
  private final NotificationManager manager;
  private boolean requesting;

  ReplyNotifications(StudioActivity a) {
    activity = a;
    manager = a.getSystemService(NotificationManager.class);
  }

  static String target(Intent intent) {
    if (!ACTION.equals(intent.getAction())) return null;
    String id = intent.getStringExtra("thread");
    return id != null && id.matches(THREAD) ? id : null;
  }

  private boolean needsPermission() {
    return Build.VERSION.SDK_INT >= 33 &&
      activity.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED;
  }

  private String state() {
    if (manager == null) return "blocked";
    NotificationChannel ch = manager.getNotificationChannel(CHANNEL);
    if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) return "blocked";
    if (needsPermission()) {
      return activity.getPreferences(0).getBoolean("notificationsAsked",false) ? "blocked" : "ask";
    }
    return manager.areNotificationsEnabled() ? "allowed" : "blocked";
  }

  void status(boolean completed) {
    if (activity.ready()) activity.send("notificationStatus", "value", state(),
      "completed", String.valueOf(completed), "sdk", String.valueOf(Build.VERSION.SDK_INT));
  }

  void request() {
    if (requesting) return;
    if (needsPermission() && "ask".equals(state())) {
      requesting = true;
      try {
        activity.requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, REQUEST);
      } catch (RuntimeException e) {
        requesting = false;
        status(true);
      }
    } else status(true);
  }

  void result() {
    requesting = false;
    activity.getPreferences(0).edit().putBoolean("notificationsAsked",true).apply();
    status(true);
  }

  void settings(boolean notifications) {
    try {
      Intent intent;
      if (notifications) {
        NotificationChannel ch = manager == null ? null : manager.getNotificationChannel(CHANNEL);
        if (ch != null && manager.areNotificationsEnabled() && ch.getImportance() == NotificationManager.IMPORTANCE_NONE)
          intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_CHANNEL_ID, CHANNEL);
        else intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
        intent.putExtra(Settings.EXTRA_APP_PACKAGE, activity.getPackageName());
      } else {
        intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
          Uri.fromParts("package", activity.getPackageName(),null));
      }
      activity.startActivity(intent);
    } catch (RuntimeException e) {
      activity.toast("Abra Configurações do Android, Aplicativos, Revolutx e Permissões.");
    }
  }
  void clearReplies() {
    if (manager == null) return;
    for (android.service.notification.StatusBarNotification n : manager.getActiveNotifications())
      if (CHANNEL.equals(n.getNotification().getChannelId()) || "working".equals(n.getNotification().getChannelId())) manager.cancel(n.getTag(), n.getId());
  }

  void clear() {
    if (manager != null) manager.cancelAll();
  }

  void dismissProgress(String id) {
    if (manager != null && id.matches(THREAD)) manager.cancel(id, 2);
  }

  // Only fixed descriptions leave the WebView. Never use the prompt or a chat title.
  private static String label(String kind, boolean working) {
    switch (kind) {
      case "site": return working ? "Criando seu site" : "Site pronto";
      case "project": return working ? "Montando o projeto" : "Projeto pronto";
      case "image": return working ? "Preparando sua imagem" : "Imagem pronta";
      case "video": return working ? "Preparando seu vídeo" : "Vídeo pronto";
      default: return working ? "Preparando resposta" : "Resposta pronta";
    }
  }

  void post(String id, boolean test, String kind, boolean working) {
    if (!test && !id.matches(THREAD)) return;
    if (!"allowed".equals(state())) {
      status(false);
      return;
    }
    try {
      NotificationChannel ch = new NotificationChannel(CHANNEL, "Respostas",
          NotificationManager.IMPORTANCE_DEFAULT);
      ch.setDescription("Acompanha pedidos e avisa quando o resultado fica pronto.");
      ch.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
      manager.createNotificationChannel(ch);
      Intent tap = new Intent(activity, StudioActivity.class)
        .setAction(ACTION)
        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
      if (!test) tap.putExtra("thread", id);
      PendingIntent open = PendingIntent.getActivity(activity, test ? 0 : id.hashCode(), tap,
         PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
      if (working) {
        NotificationChannel progress = new NotificationChannel("working", "Em andamento",
            NotificationManager.IMPORTANCE_LOW);
        progress.setSound(null, null);
        progress.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        manager.createNotificationChannel(progress);
      }
      Notification n = new Notification.Builder(activity, working ? "working" : CHANNEL)
        .setSmallIcon(R.drawable.notification)
        .setColor(0xff5546c9)
        .setContentTitle(test ? "Revolutx" : label(kind, working))
        .setContentText(test ? "Notificações ativadas neste aparelho." :
            working ? "Toque para acompanhar a conversa." : "Toque para ver o resultado.")
        .setProgress(0, 0, working)
        .setOnlyAlertOnce(true)
        .setGroup("revolutx.replies")
        .setCategory(Notification.CATEGORY_STATUS)
        .setVisibility(Notification.VISIBILITY_PRIVATE)
        .setContentIntent(open)
        .setAutoCancel(true)
        .setTimeoutAfter(working ? 120000L : 86400000L)
        .build();
      if (!working && !test) dismissProgress(id);
      manager.notify(test ? "test" : id, working ? 2 : 1, n);
    } catch (RuntimeException e) {
      if (test) activity.toast("Confira as permissões de notificação do Android.");
      status(false);
    }
  }
}
