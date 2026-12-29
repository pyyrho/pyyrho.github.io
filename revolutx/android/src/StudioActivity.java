package app.revolutx.android;

import android.Manifest;
import android.app.*;
import android.content.*;
import android.content.pm.PackageManager;
import android.graphics.*;
import android.net.Uri;
import android.os.*;
import android.print.PrintManager;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import android.window.OnBackInvokedDispatcher;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.activity.result.PickVisualMediaRequest;
import androidx.activity.result.contract.ActivityResultContracts.PickMultipleVisualMedia;
import androidx.activity.result.contract.ActivityResultContracts.PickVisualMedia;
import java.io.*;
import java.util.*;
import org.json.*;

// The origin is also registered for CORS on the studio API. It is virtual here:
// every request to this host, including misses, terminates in the asset loader.
public final class StudioActivity extends Activity {
  private static final String ORIGIN = "https://pyyrho.github.io", START = ORIGIN + "/revolutx/";
  private static final int PICK = 14, SAVE = 15, AUDIO = 16;
  private LinearLayout root;
  private View slowStart;
  private LaunchCover startupCover;
  private ReleaseDownload download;
  void downloadRelease(String version) {
    if (!visible || !version.matches("[1-9][0-9]{0,3}[.][0-9]{1,3}([.][0-9]{1,3})?")) return;
    if (download != null) {
      toast("Uma atualização já está em andamento.");
      return;
    }
    download = new ReleaseDownload(this, version, () -> download = null);
    download.begin();
  }
  private Runnable startupCheck;
  private WebView web;
  private NativeMode lite;
  private StudioControls controls;
  private WebMessagePort channel;
  private final java.util.concurrent.ExecutorService vault =
      java.util.concurrent.Executors.newSingleThreadExecutor();
  private int vaultJobs;

  private void sessionMessage(JSONObject m, boolean seal) {
    final WebMessagePort recipient = channel;
    final String input = m.optString("value"), id = m.optString("id");
    if (recipient == null || !id.matches("[0-9]{1,9}") || input.length() > 16000 || vaultJobs >= 4)
      return;
    vaultJobs++;
    vault.execute(
        () -> {
          String value = "";
          try {
            value = SessionVault.process(seal, input);
          } catch (Exception ignored) {
          }
          final String reply = obj("vaultReply", "id", id, "value", value).toString();
          main.post(
              () -> {
                vaultJobs--;
                if (recipient == channel && !isDestroyed() && !isFinishing()) {
                  try {
                    recipient.postMessage(new WebMessage(reply));
                  } catch (IllegalStateException ignored) {
                  }
                }
              });
        });
  }

  private ValueCallback<Uri[]> picker;
  private PermissionRequest microphone;
  private VoiceInput voice;

  private void cancelVoice() {
    if (voice == null) return;
    VoiceInput old = voice;
    voice = null;
    old.cancel();
    if (ready()) send("voiceInput", "id", old.id, "state", "cancel");
  }

  private void recordVoice(String id) {
    if (!id.matches("[0-9]{1,16}")) return;
    if (!visible || !ready() || microphone != null || voice != null ||
        checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
      send("voiceInput", "id", id, "state", "error");
      return;
    }
    WebMessagePort owner = channel;
    voice = new VoiceInput(id, main, (source, state, data) -> {
      if (voice != source || owner != channel || !visible || !ready()) return;
      if (state.equals("done") || state.equals("error")) voice = null;
      send("voiceInput", "id", id, "state", state, "data", data);
    });
    new Thread(voice, "RevolutX-voice").start();
  }
  private byte[] exportData;
  private String pending, pendingGoogle, pendingReply;
  private ReplyNotifications alerts;
  private String lastPage = "inicio";
  private boolean visible, loaded;
  private int attempts;
  private final Handler main = new Handler(Looper.getMainLooper());

  static JSONObject obj(String type, String... pairs) {
    JSONObject o = new JSONObject();
    try {
      o.put("type", type);
      for (int i = 0; i < pairs.length; i += 2) o.put(pairs[i], pairs[i + 1]);
    } catch (JSONException ignored) {
    }
    return o;
  }

  boolean ready() {
    return loaded && channel != null;
  }

  void send(String type, String... pairs) {
    if (!ready() && (type.equals("action") || type.equals("tab"))) {
      pending = obj(type, pairs).toString();
      toast("Abrindo o estúdio…");
      return;
    }
    if (channel != null) channel.postMessage(new WebMessage(obj(type, pairs).toString()));
  }

  void toast(String message) {
    Toast.makeText(this, message, Toast.LENGTH_LONG).show();
  }

  @Override
  public void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    root = new LinearLayout(this);
    root.setOrientation(LinearLayout.VERTICAL);
    root.setBackgroundColor(0xff17191c);
    setContentView(root);
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      getWindow().setStatusBarColor(Color.TRANSPARENT);
      getWindow().setNavigationBarColor(Color.TRANSPARENT);
      root.setOnApplyWindowInsetsListener(
          (v, insets) -> {
            Insets i =
                insets.getInsets(
                    WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            if (controls != null) controls.keyboard(insets.isVisible(WindowInsets.Type.ime()));
            return WindowInsets.CONSUMED;
          });
    }
    if (Build.VERSION.SDK_INT >= 33)
      getOnBackInvokedDispatcher()
          .registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    alerts = new ReplyNotifications(this);
    acceptReturn(getIntent());
    lastPage = state == null ? "inicio" : state.getString("page", "inicio");
    if ((state != null && state.getBoolean("lite"))
        || "app.revolutx.android.LITE".equals(getIntent().getAction())) lightMode(false);
    else startStudio(state != null);
  }

  void colors(boolean light, int background) {
    if (web != null) web.setBackgroundColor(background);
    root.setBackgroundColor(background);
    if (Build.VERSION.SDK_INT >= 30) {
      WindowInsetsController c = getWindow().getInsetsController();
      int flags =
          WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
              | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
      if (c != null) c.setSystemBarsAppearance(light ? flags : 0, flags);
    } else {
      getWindow().setStatusBarColor(background);
      getWindow().setNavigationBarColor(background);
      getWindow()
          .getDecorView()
          .setSystemUiVisibility(
              light
                  ? View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                  : 0);
    }
  }

  private void back() {
    if (channel != null && loaded) send("back");
    else moveTaskToBack(true);
  }

  @Override
  public void onBackPressed() {
    back();
  }

  @Override
  protected void onSaveInstanceState(Bundle state) {
    super.onSaveInstanceState(state);
    state.putString("page", lastPage);
    state.putBoolean("lite", lite != null);
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    acceptReturn(intent);
  }

  private void acceptReturn(Intent intent) {
    String target = ReplyNotifications.target(intent);
    if (target != null) {
      pendingReply = target;
      setIntent(new Intent(this, StudioActivity.class));
      deliverReply();
      return;
    }
    Uri uri = intent.getData();
    if (Intent.ACTION_VIEW.equals(intent.getAction())
        && uri != null
        && uri.toString().matches("revolutx://google/[a-f0-9]{64}")) {
      pendingGoogle = uri.getLastPathSegment();
      setIntent(new Intent(this, StudioActivity.class));
      deliverGoogle();
    }
  }

  private void deliverReply() {
    if (pendingReply != null && ready()) {
      String id = pendingReply;
      pendingReply = null;
      send("openReply", "thread", id);
    }
  }

  private void deliverGoogle() {
    if (pendingGoogle != null && channel != null && loaded) {
      String code = pendingGoogle;
      pendingGoogle = null;
      send("returnGoogle", "code", code);
    }
  }

  void browse(String address) {
    Uri uri = Uri.parse(address);
    if (!"https".equals(uri.getScheme()) || uri.getHost() == null || uri.getUserInfo() != null)
      return;
    try {
      startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
    } catch (ActivityNotFoundException e) {
      toast("Instale um navegador para abrir o link.");
    }
  }

  // The system browser keeps the studio, login and draft underneath.
  // No token or e-mail goes into the URL, only the short-lived challenge.
  private void googleTab(String challenge) {
    if (!challenge.matches("[a-f0-9]{64}")) return;
    String target = START + "google-access.html?rx=13.10&app=android#android=" + challenge;
    try {
      int height = Math.max(1, getResources().getDisplayMetrics().heightPixels * 4 / 5);
      new CustomTabsIntent.Builder().setInitialActivityHeightPx(height)
          .setToolbarCornerRadiusDp(16).setShareState(CustomTabsIntent.SHARE_STATE_OFF)
          .build().launchUrl(this, Uri.parse(target));
    } catch (ActivityNotFoundException | SecurityException | IllegalArgumentException e) {
      try {
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(target))
            .addCategory(Intent.CATEGORY_BROWSABLE));
      } catch (ActivityNotFoundException | SecurityException unavailable) {
        send("googleOpenError");
      }
    }
  }

  private CancellationSignal signingIn;

  private void cancelIdentity() {
    CancellationSignal old = signingIn;
    signingIn = null;
    if (old != null) old.cancel();
  }

  private void usePasskey(String id, boolean create, String options) {
    if (!id.matches("[0-9]{1,16}")) return;
    if (!visible || !ready() || signingIn != null) {
      send("passkeyResult", "id", id, "state", "unavailable");
      return;
    }
    WebMessagePort source = channel;
    CancellationSignal request = new CancellationSignal();
    signingIn = request;
    Passkeys.run(this, create, options, request, (state, response) -> {
      if (source != channel || signingIn != request || isDestroyed() || isFinishing()) return;
      signingIn = null;
      send("passkeyResult", "id", id, "state", state, "credential", response);
    });
  }

  private void chooseGoogle(String id) {
    if (!id.matches("[0-9]{1,16}")) return;
    if (!visible || !ready() || signingIn != null) {
      send("googleResult", "id", id, "state", "unavailable");
      return;
    }
    WebMessagePort source = channel;
    CancellationSignal request = new CancellationSignal();
    signingIn = request;
    GoogleAccounts.choose(this, request, (state, token) -> {
      if (source != channel || signingIn != request || isDestroyed() || isFinishing()) return;
      signingIn = null;
      send("googleResult", "id", id, "state", state, "credential", token);
    });
  }

  private void release() {
    cancelVoice();
    cancelIdentity();
    clearStartupCheck();
    startupCover = null;
    loaded = false;
    if (channel != null) {
      channel.close();
      channel = null;
    }
    if (controls != null) {
      controls.close();
      controls = null;
    }
    root.removeAllViews();
    if (web != null) {
      if (web.getParent() instanceof ViewGroup) ((ViewGroup) web.getParent()).removeView(web);
      web.destroy();
      web = null;
    }
    if (picker != null) {
      picker.onReceiveValue(null);
      picker = null;
    }
    microphone = null;
  }

  private void recovery() {
    lightMode(true);
  }

  private void clearStartupCheck() {
    if (startupCheck != null) main.removeCallbacks(startupCheck);
    startupCheck = null;
    if (slowStart != null && slowStart.getParent() instanceof ViewGroup)
      ((ViewGroup) slowStart.getParent()).removeView(slowStart);
    slowStart = null;
  }

  // A slow WebView can still be loading local modules. Don't throw the
  // running page or its state away simply because a timer elapsed.
  private void watchStartup(WebView view) {
    clearStartupCheck();
    startupCheck = () -> {
      if (web != view || loaded || isDestroyed() || isFinishing()) return;
      int dp = Math.max(1, Math.round(getResources().getDisplayMetrics().density));
      LinearLayout row = new LinearLayout(this);
      row.setGravity(Gravity.CENTER_VERTICAL);
      row.setBackgroundColor(0xff1a1c1f);
      row.setPadding(16 * dp, 8 * dp, 12 * dp, 8 * dp);
      TextView info = new TextView(this);
      info.setText("Abrindo o estúdio…");
      info.setTextSize(14);
      info.setTextColor(Color.WHITE);
      info.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
      row.addView(info, new LinearLayout.LayoutParams(0, -2, 1));
      Button light = new Button(this);
      light.setText("Modo leve");
      light.setAllCaps(false);
      light.setTextSize(14);
      light.setTextColor(0xff17191b);
      light.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xfff6f6f4));
      light.setOnClickListener(v -> {
        if (web == view && !loaded) lightMode(false);
      });
      row.addView(light, -2, -2);
      if (startupCover == null) return;
      slowStart = row;
      startupCover.addView(row, new FrameLayout.LayoutParams(-1, -2, Gravity.BOTTOM));
      startupCheck = () -> {
        if (web == view && !loaded && !isDestroyed() && !isFinishing())
          info.setText("Ainda carregando. Você pode abrir o modo leve.");
      };
      main.postDelayed(startupCheck, 13000);
    };
    main.postDelayed(startupCheck, 7000);
  }

  void lightMode(boolean failed) {
    if (lite != null || isDestroyed() || isFinishing()) return;
    pending = null;
    release();
    lite = new NativeMode(this, root, failed);
  }

  void retryStudio() {
    lite = null;
    root.removeAllViews();
    attempts = 0;
    startStudio(true);
  }

  void saveText(String name, String value) {
    save(
        obj(
            "file",
            "name",
            name,
            "mime",
            name.endsWith(".html")
                ? "text/html"
                : name.endsWith(".csv") ? "text/csv" : "text/plain",
            "data",
            Base64.encodeToString(
                value.getBytes(java.nio.charset.StandardCharsets.UTF_8), Base64.NO_WRAP)));
  }

  private void startStudio(boolean restore) {
    FrameLayout surface = new FrameLayout(this);
    LaunchCover cover = new LaunchCover(this, restore || pendingGoogle != null || pendingReply != null);
    startupCover = cover;
    surface.addView(cover, -1, -1);
    root.addView(surface, new LinearLayout.LayoutParams(-1, 0, 1));
    // Submit the first frame before incurring WebView construction costs.
    surface.postOnAnimation(() -> surface.post(() -> {
      if (startupCover == cover && surface.getParent() == root && !isDestroyed() && !isFinishing())
        attachStudio(surface, restore);
    }));
  }

  private void attachStudio(FrameLayout surface, boolean restore) {
    try {
      web = new WebView(this);
    } catch (RuntimeException e) {
      recovery();
      return;
    }
    WebView view = web;
    view.setBackgroundColor(
        getSharedPreferences("appearance", 0).getBoolean("light", false) ? 0xfff5f4f1 : 0xff000000);
    view.setSaveEnabled(false);
    // Layer both views under the launch cover. The drawer and its scrim need
    // the full inset-safe viewport even when the native tabs are invisible.
    FrameLayout content = new FrameLayout(this);
    content.addView(view, new FrameLayout.LayoutParams(-1, -1));
    surface.addView(content, 0, new FrameLayout.LayoutParams(-1, -1));
    controls = new StudioControls(this, content);
    WebSettings settings = view.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(false);
    settings.setAllowFileAccessFromFileURLs(false);
    settings.setAllowUniversalAccessFromFileURLs(false);
    settings.setSafeBrowsingEnabled(true);
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    settings.setSupportMultipleWindows(false);
    settings.setGeolocationEnabled(false);
    settings.setCacheMode(WebSettings.LOAD_DEFAULT);
    CookieManager.getInstance().setAcceptThirdPartyCookies(view, false);
    view.setWebViewClient(new LocalClient());
    view.setWebChromeClient(new MediaClient());
    String suffix = restore && lastPage.matches("[a-z]+") ? "#" + lastPage : "";
    watchStartup(view);
    view.loadUrl(START + suffix);
  }

  private static String type(String name) {
    if (name.endsWith(".js")) return "text/javascript";
    if (name.endsWith(".css")) return "text/css";
    if (name.endsWith(".html")) return "text/html";
    if (name.endsWith(".woff2")) return "font/woff2";
    if (name.endsWith(".webmanifest")) return "application/manifest+json";
    if (name.endsWith(".svg")) return "image/svg+xml";
    if (name.endsWith(".webp")) return "image/webp";
    if (name.endsWith(".png")) return "image/png";
    return "application/octet-stream";
  }

  private static WebResourceResponse missing() {
    return new WebResourceResponse(
        "text/plain",
        "utf-8",
        404,
        "Missing",
        Collections.emptyMap(),
        new ByteArrayInputStream(new byte[0]));
  }

  private void revealPage(WebView view) {
    LaunchCover cover = startupCover;
    if (view == null || view != web || cover == null) return;
    // A document commit may be just the initial empty HTML. Wait for the
    // actual screen chosen by the user to be available for the next draw.
    Runnable reveal = () -> {
      if (view != web || cover != startupCover || !loaded) return;
      startupCover = null;
      cover.reveal();
    };
    view.postVisualStateCallback(2L, new WebView.VisualStateCallback() {
      @Override public void onComplete(long id) { reveal.run(); }
    });
    // Accommodate old WebViews that drop visual callbacks in the background.
    view.postDelayed(reveal, 2400);
  }

  private final class LocalClient extends WebViewClient {
    @Override
    public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
      Uri uri = request.getUrl();
      if (!request.isForMainFrame()
          && ("data".equals(uri.getScheme())
              || "about".equals(uri.getScheme())
              || "blob".equals(uri.getScheme()))) return null;
      if (!"pyyrho.github.io".equalsIgnoreCase(uri.getHost())) {
        if (request.isForMainFrame()
            || !"https".equals(uri.getScheme())
            || uri.getUserInfo() != null
            || (uri.getPort() != -1 && uri.getPort() != 443)) return missing();
        String host = uri.getHost(), requested = uri.getPath();
        if (host == null || requested == null) return missing();
        if ("GET".equals(request.getMethod()) &&
            "raw.githubusercontent.com".equals(host) &&
            "/pyyrho/pyyrho.github.io/main/revolutx/android-release.json".equals(requested) &&
            uri.getQuery() != null && uri.getQuery().matches("check=[0-9]{1,16}")) return null;
        if ("revolutx-studio.isabellesophi77.workers.dev".equals(host)
            && requested.startsWith("/api/")) return null;
        if ("GET".equals(request.getMethod())
            && (host.matches("lh[0-9]+\\.googleusercontent\\.com")
                || ("cdn.jsdelivr.net".equals(host)
                    && (requested.startsWith("/pyodide/") || requested.startsWith("/npm/")))
                || ("api.puter.com".equals(host)
                    && requested.equals("/puterai/chat/models/details")))) return null;
        return missing();
      }
      if (!"https".equals(uri.getScheme())
          || !"pyyrho.github.io".equals(uri.getAuthority())
          || !"GET".equals(request.getMethod())) return missing();
      String path = uri.getPath();
      if (path == null
          || !path.startsWith("/revolutx/")
          || path.contains("..")
          || !path.matches("/[A-Za-z0-9._/-]+")) return missing();
      // Only anonymous release metadata may leave the local asset loader.
      // A web update cannot replace scripts or the studio bundled in this APK.
      if (!request.isForMainFrame() && uri.toString().matches(
            "https://pyyrho[.]github[.]io/revolutx/android-release[.]json[?]check=[0-9]{1,16}"))
        return null;
      String file = path.substring(10);
      if (file.isEmpty()) file = "index.html";
      if (request.isForMainFrame() && !file.equals("index.html")) return missing();
      try {
        String mime = type(file);
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Referrer-Policy", "no-referrer");
        if (file.equals("index.html"))
          headers.put(
              "Content-Security-Policy",
              "base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'self';"
                  + " frame-src 'self' blob:; connect-src 'self'"
                  + " https://revolutx-studio.isabellesophi77.workers.dev https://cdn.jsdelivr.net"
                  + " https://raw.githubusercontent.com/pyyrho/pyyrho.github.io/main/revolutx/android-release.json"
                  + " https://api.puter.com blob: data:");
        return new WebResourceResponse(
            mime,
            mime.startsWith("text/") ? "utf-8" : null,
            200,
            "OK",
            headers,
            getAssets().open("studio/" + file));
      } catch (IOException ignored) {
        return missing();
      }
    }

    @Override
    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
      Uri uri = request.getUrl();
      if (!request.isForMainFrame())
        return !(uri.toString().startsWith("about:") || uri.toString().startsWith("blob:"));
      if (uri.toString().equals(START) || uri.toString().startsWith(START + "#")) return false;
      if ("https".equals(uri.getScheme())) browse(uri.toString());
      if ("mailto".equals(uri.getScheme()) && "revolutx.ai@gmail.com".equals(uri.getSchemeSpecificPart().split("[?]", 2)[0])) {
        try {
          startActivity(new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:revolutx.ai@gmail.com")));
        } catch (ActivityNotFoundException | SecurityException e) {
          toast("Escreva para revolutx.ai@gmail.com");
        }
      }
      return true;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
      if (view == web && request.isForMainFrame() && !loaded)
        main.post(() -> {
          if (view == web && !loaded) recovery();
        });
    }

    @Override
    public void onPageFinished(WebView view, String url) {
      if (view != web || channel != null || !(url.equals(START) || url.startsWith(START + "#")))
        return;
      WebMessagePort[] ports = view.createWebMessageChannel();
      channel = ports[0];
      channel.setWebMessageCallback(
          new WebMessagePort.WebMessageCallback() {
            @Override
            public void onMessage(WebMessagePort port, WebMessage message) {
              if (port != channel || message.getData() == null) return;
              try {
                receive(new JSONObject(message.getData()));
              } catch (JSONException | IllegalArgumentException ignored) {
                toast("Não foi possível concluir essa ação.");
              }
            }
          });
      view.postWebMessage(
          new WebMessage("rx-mobile-port-v1", new WebMessagePort[] {ports[1]}), Uri.parse(ORIGIN));
    }

    @Override
    public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
      if (view != web) return true;
      if (loaded && attempts++ == 0 && visible) {
        release();
        main.post(
            () -> {
              if (!isFinishing() && !isDestroyed()) startStudio(true);
            });
      } else recovery();
      return true;
    }
  }

  private void receive(JSONObject msg) {
    switch (msg.optString("type")) {
      case "seal":
        sessionMessage(msg, true);
        break;
      case "unseal":
        sessionMessage(msg, false);
        break;
      case "state":
        boolean first = !loaded;
        loaded = true;
        if (first) {
          clearStartupCheck();
          alerts.status(false);
        }
        deliverReply();
        lastPage = msg.optString("page", "inicio");
        controls.update(msg);
        if (first) revealPage(web);
        deliverGoogle();
        if (pending != null) {
          String action = pending;
          pending = null;
          channel.postMessage(new WebMessage(action));
        }
        break;
      case "lightMode":
        if (visible && ready() && "ajustes".equals(lastPage)) lightMode(false);
        break;
      case "login":
        controls.login(msg.optBoolean("register"), msg.optBoolean("google"), msg.optBoolean("mail"));
        break;
      case "enableLoginMail":
        controls.enableLoginMail();
        break;
      case "loginDone":
        controls.dismissLogin();
        break;
      case "loginError":
        controls.error(msg.optString("message"));
        break;
      case "recordVoice":
        recordVoice(msg.optString("id"));
        break;
      case "finishVoice":
      case "cancelVoice":
        if (voice != null && voice.id.equals(msg.optString("id"))) {
          if (msg.optString("type").equals("finishVoice")) voice.finish();
          else cancelVoice();
        }
        break;
      case "usePasskey":
        usePasskey(msg.optString("id"), msg.optBoolean("create"), msg.optString("options"));
        break;
      case "chooseGoogle":
        chooseGoogle(msg.optString("id"));
        break;
      case "cancelGoogle":
        cancelIdentity();
        break;
      case "google":
        // A browser dismissal must leave the same login panel usable.
        controls.error("");
        googleTab(msg.optString("challenge"));
        break;
      case "downloadApk":
        downloadRelease(msg.optString("version"));
        break;
      case "permissionSettings":
        if (visible) alerts.settings(msg.optBoolean("notifications"));
        break;
      case "requestAlerts":
        if (visible) alerts.request();
        else alerts.status(true);
        break;
      case "replyAlert":
        alerts.post(msg.optString("thread"), false, msg.optString("kind"), msg.optBoolean("working"));
        break;
      case "dismissProgress":
        alerts.dismissProgress(msg.optString("thread"));
        break;
      case "testAlert":
        if (visible) alerts.post("", true, "", false);
        break;
      case "clearReplies":
        alerts.clearReplies();
        break;
      case "scheduleUpdates":
        UpdateJob.configure(this, msg.optBoolean("enabled", false));
        break;
      case "updateAvailable":
        UpdateJob.alert(this, msg.optInt("code"), msg.optString("version"), msg.optInt("minSdk"));
        break;
      case "clearAlerts":
        UpdateJob.configure(this, false);
        alerts.clear();
        break;
      case "share":
        String text = msg.optString("text");
        if (text.length() > 120000) {
          toast("Selecione uma parte menor para compartilhar.");
          break;
        }
        startActivity(
            Intent.createChooser(
                new Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, text),
                "Compartilhar resposta"));
        break;
      case "print":
        PrintManager printer = (PrintManager) getSystemService(PRINT_SERVICE);
        if (printer != null)
          printer.print("RevolutX", web.createPrintDocumentAdapter("RevolutX"), null);
        else toast("Impressão indisponível.");
        break;
      case "save":
        save(msg);
        break;
      case "exit":
        moveTaskToBack(true);
        break;
      case "notice":
        toast(msg.optString("message"));
        break;
    }
  }

  private final class MediaClient extends WebChromeClient {
    @Override
    public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams params) {
      if (v != web || picker != null || !visible) {
        cb.onReceiveValue(null);
        return true;
      }
      picker = cb;
      Intent intent =
          new Intent(Intent.ACTION_OPEN_DOCUMENT)
              .addCategory(Intent.CATEGORY_OPENABLE)
              .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
              .setType("*/*");
      List<String> types = new ArrayList<>();
      for (String group : params.getAcceptTypes()) {
        for (String raw : group.split(",")) {
          String type = raw.trim().toLowerCase(Locale.ROOT);
          if (type.contains("/")) types.add(type);
        }
      }
      boolean multiple = params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE;
      if (!types.isEmpty() && types.stream().allMatch(t -> t.startsWith("image/"))) {
        try {
          PickVisualMediaRequest request = new PickVisualMediaRequest.Builder()
              .setMediaType(PickVisualMedia.ImageOnly.INSTANCE).build();
          Intent photos = multiple
              ? new PickMultipleVisualMedia(4).createIntent(StudioActivity.this, request)
              : new PickVisualMedia().createIntent(StudioActivity.this, request);
          startActivityForResult(photos, PICK);
          return true;
        } catch (ActivityNotFoundException | SecurityException unavailable) {
          // Older devices without a working photo provider can still attach a document.
        }
      }
      if (types.size() == 1) intent.setType(types.get(0));
      else if (!types.isEmpty()) intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toArray(new String[0]));
      intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple);
      try {
        startActivityForResult(intent, PICK);
      } catch (ActivityNotFoundException | SecurityException e) {
        try {
          startActivityForResult(intent.setAction(Intent.ACTION_GET_CONTENT), PICK);
        } catch (ActivityNotFoundException | SecurityException ignored) {
          picker = null;
          cb.onReceiveValue(null);
          toast("Seletor de arquivos indisponível.");
        }
      }
      return true;
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
      if (!visible
          || !(ORIGIN.equals(request.getOrigin().toString()) ||
               (ORIGIN + "/").equals(request.getOrigin().toString()))
          || microphone != null || voice != null
          || !Arrays.asList(request.getResources())
              .contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)) {
        request.deny();
        return;
      }
      microphone = request;
      if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
          == PackageManager.PERMISSION_GRANTED) completeAudio(true);
      else {
        try {
          requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, AUDIO);
        } catch (RuntimeException ex) {
          completeAudio(false);
        }
      }
    }

    @Override
    public void onPermissionRequestCanceled(PermissionRequest request) {
      if (microphone == request) microphone = null;
    }
  }

  private void completeAudio(boolean ok) {
    PermissionRequest pending = microphone;
    microphone = null;
    if (pending != null) {
      if (ok) pending.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
      else pending.deny();
    }
  }

  @Override
  public void onRequestPermissionsResult(int request, String[] list, int[] results) {
    super.onRequestPermissionsResult(request, list, results);
    if (request == ReplyNotifications.REQUEST) alerts.result();
    if (request == AUDIO)
      completeAudio(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
  }

  private void save(JSONObject msg) {
    if (exportData != null) {
      toast("Termine de salvar o arquivo anterior.");
      return;
    }
    String input = msg.optString("data");
    if (input.length() > 21400000) {
      toast("Máximo de 16 MB.");
      return;
    }
    String name = msg.optString("name").replaceAll("[\\\\/\\p{Cntrl}]", "_");
    String mime = msg.optString("mime");
    exportData = Base64.decode(input, Base64.DEFAULT);
    try {
      startActivityForResult(
          new Intent(Intent.ACTION_CREATE_DOCUMENT)
              .addCategory(Intent.CATEGORY_OPENABLE)
              .setType(mime.contains("/") ? mime : "application/octet-stream")
              .putExtra(Intent.EXTRA_TITLE, name),
          SAVE);
    } catch (ActivityNotFoundException e) {
      exportData = null;
      toast("Seletor de arquivos indisponível.");
    }
  }

  @Override
  protected void onActivityResult(int request, int result, Intent data) {
    super.onActivityResult(request, result, data);
    if (request == ReleaseDownload.SAVE_APK) {
      if (download != null) download.target(result == RESULT_OK && data != null ? data.getData() : null);
      else if (result == RESULT_OK) toast("Reabra a atualização para verificar o arquivo.");
      return;
    }
    if (request == PICK && picker != null) {
      ArrayList<Uri> safe = new ArrayList<>();
      if (result == RESULT_OK && data != null) {
        if (data.getClipData() != null) {
          ClipData items = data.getClipData();
          for (int n = 0; n < Math.min(items.getItemCount(), 12); n++)
            safe.add(items.getItemAt(n).getUri());
        } else safe.add(data.getData());
      }
      safe.removeIf(uri -> uri == null || !"content".equals(uri.getScheme()));
      ValueCallback<Uri[]> pendingPicker = picker;
      picker = null;
      pendingPicker.onReceiveValue(safe.isEmpty() ? null : safe.toArray(new Uri[0]));
    } else if (request == SAVE) {
      final byte[] bytes = exportData;
      exportData = null;
      if (result != RESULT_OK || data == null || data.getData() == null) return;
      Uri uri = data.getData();
      if (bytes == null || !"content".equals(uri.getScheme())) {
        toast("Selecione o arquivo de novo.");
        return;
      }
      new Thread(
              () -> {
                try (OutputStream out = getContentResolver().openOutputStream(uri, "wt")) {
                  if (out == null) throw new IOException();
                  out.write(bytes);
                } catch (Exception e) {
                  runOnUiThread(() -> toast("Não foi possível salvar."));
                  return;
                }
                runOnUiThread(() -> toast("Arquivo salvo."));
              })
          .start();
    }
  }

  @Override
  protected void onResume() {
    super.onResume();
    visible = true;
    if (web != null) web.onResume();
    if (alerts != null) alerts.status(false);
  }

  @Override
  protected void onPause() {
    visible = false;
    cancelVoice();
    if (web != null) web.onPause();
    super.onPause();
  }

  @Override
  protected void onDestroy() {
    if (download != null) download.close();
    vault.shutdownNow();
    main.removeCallbacksAndMessages(null);
    exportData = null;
    if (lite != null) lite.close();
    release();
    super.onDestroy();
  }
}
