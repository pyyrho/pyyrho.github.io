package app.revolutx.android;

import android.animation.*;
import android.app.*;
import android.content.SharedPreferences;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.*;
import android.graphics.drawable.*;
import android.text.*;
import android.text.method.PasswordTransformationMethod;
import android.util.*;
import android.view.*;
import android.view.animation.PathInterpolator;
import android.webkit.WebView;
import android.widget.*;
import org.json.JSONObject;

final class StudioControls {
  final StudioActivity a;
  private final LinearLayout dock;
  private final LinearLayout[] tabs = new LinearLayout[5];
  private final String[] routes = {"inicio", "conversas", "new", "projetos", "ajustes"};
  private final String[] labels = {"Início", "Conversas", "Criar", "Projetos", "Ajustes"};
  private final int[] drawables = {
    R.drawable.home, R.drawable.chat, R.drawable.add, R.drawable.folder, R.drawable.settings
  };
  private boolean light, hidden = true, typing, motion;
  private int bg, ink, dim, fill, line, accent;
  private String page = "";
  private Dialog auth, sheet;
  private TextView error;
  private Button submit, oauth;
  private boolean busy;
  private final SharedPreferences prefs;

  StudioControls(
      StudioActivity activity, LinearLayout parent, FrameLayout holder, WebView content) {
    stack = holder;
    web = content;
    prefs = activity.getSharedPreferences("appearance", 0);
    paused = prefs.getBoolean("paused", false);
    a = activity;
    dock = linear(false);
    dock.setPadding(dp(4), dp(4), dp(4), dp(5));
    dock.setElevation(dp(9));
    dock.setVisibility(View.GONE);
    for (int i = 0; i < 5; i++) {
      LinearLayout tab = linear(true);
      tabs[i] = tab;
      tab.setGravity(Gravity.CENTER);
      tab.setPadding(0, dp(3), 0, dp(3));
      tab.setMinimumHeight(dp(54));
      ImageView img = icon(drawables[i], 0xffffffff);
      int size = dp(i == 2 ? 34 : 25);
      if (i == 2) img.setPadding(dp(5), dp(5), dp(5), dp(5));
      tab.addView(img, size, size);
      TextView text = label(labels[i], 11, 0xffffffff, true);
      text.setSingleLine();
      text.setEllipsize(TextUtils.TruncateAt.END);
      text.setAutoSizeTextTypeUniformWithConfiguration(9, 12, 1, TypedValue.COMPLEX_UNIT_SP);
      text.setGravity(Gravity.CENTER);
      tab.addView(text, -1, dp(18));
      tab.setContentDescription(labels[i]);
      final int n = i;
      tab.setOnClickListener(
          v -> {
            tap(v);
            if (n == 2) createSheet();
            else a.send("tab", "value", routes[n]);
          });
      tab.setFocusable(true);
      dock.addView(tab, new LinearLayout.LayoutParams(0, -2, 1));
    }
    parent.addView(dock, -1, -2);
    boolean system =
        (a.getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
            != Configuration.UI_MODE_NIGHT_YES;
    JSONObject initial =
        StudioActivity.obj(
            "initial",
            "page",
            "inicio",
            "light",
            String.valueOf(prefs.getBoolean("light", system)),
            "motion",
            String.valueOf(prefs.getBoolean("moves", true)),
            "guest",
            "true");
    update(initial);
  }

  private int dp(float x) {
    return Math.round(x * a.getResources().getDisplayMetrics().density);
  }

  private LinearLayout linear(boolean vertical) {
    LinearLayout l = new LinearLayout(a);
    l.setOrientation(vertical ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
    return l;
  }

  private TextView label(String text, int size, int color, boolean bold) {
    TextView t = new TextView(a);
    t.setText(text);
    t.setTextSize(size);
    t.setTextColor(color);
    t.setTypeface(Typeface.create(bold ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
    if (size >= 22) t.setLetterSpacing(-.04f);
    return t;
  }

  private ImageView icon(int id, int tint) {
    ImageView img = new ImageView(a);
    img.setImageResource(id);
    img.setColorFilter(tint);
    return img;
  }

  private GradientDrawable round(int color, int border, int radius) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(color);
    d.setCornerRadius(dp(radius));
    if (border != 0) d.setStroke(Math.max(dp(.65f), 1), border);
    return d;
  }

  private Drawable ripple(int color, int border, int radius) {
    return new RippleDrawable(
        ColorStateList.valueOf(light ? 0x28232323 : 0x32eeeeee),
        round(color, border, radius),
        round(Color.WHITE, 0, radius));
  }

  void keyboard(boolean up) {
    typing = up;
    visibility();
  }

  void visibility() {
    dock.setVisibility(hidden || typing ? View.GONE : View.VISIBLE);
  }

  void update(JSONObject msg) {
    String before = page;
    page = msg.optString("page");
    light = msg.optBoolean("light");
    boolean oldMotion = motion;
    motion = msg.optBoolean("motion") && ValueAnimator.areAnimatorsEnabled();
    hidden = msg.optBoolean("hidden");
    bg = light ? 0xfffcfbf8 : 0xff101113;
    ink = light ? 0xff202123 : 0xfff8f6f1;
    dim = light ? 0xff606266 : 0xffb6b6b9;
    fill = light ? 0xffefefed : 0xff202125;
    line = light ? 0xffdadad6 : 0xff343639;
    accent = light ? 0xff754222 : 0xffedbc8b;
    a.colors(light, bg);
    dock.setBackgroundColor(bg);
    for (int i = 0; i < 5; i++) {
      LinearLayout tab = tabs[i];
      boolean selected = routes[i].equals(page);
      int color = selected ? ink : dim;
      tab.setSelected(selected);
      tab.setBackground(ripple(selected ? fill : Color.TRANSPARENT, 0, 17));
      ImageView image = (ImageView) tab.getChildAt(0);
      image.setColorFilter(i == 2 ? bg : color);
      if (i == 2) image.setBackground(round(ink, 0, 18));
      ((TextView) tab.getChildAt(1)).setTextColor(color);
      if (selected && !page.equals(before) && motion && !hidden) {
        image.setCameraDistance(dp(320));
        ObjectAnimator.ofFloat(image, "rotationY", -82, 14, 0).setDuration(650).start();
      }
    }
    isGuest = msg.optBoolean("guest", true);
    if (a.ready())
      prefs.edit().putBoolean("light", light).putBoolean("moves", msg.optBoolean("motion")).apply();
    visibility();
    showHome(oldMotion != motion);
  }

  private ScrollView home;
  private boolean homeLight, paused;
  private ImageView metal;
  private Button account;
  private TextView greeting, tagline;
  private ObjectAnimator spin;
  private final FrameLayout stack;
  private final WebView web;
  private ProgressBar boot;
  private boolean isGuest = true;

  private void animateHero() {
    if (spin != null) {
      spin.cancel();
      spin = null;
    }
    if (metal == null) return;
    metal.setRotationY(0);
    if (!paused && motion && home.getVisibility() == View.VISIBLE) {
      metal.setCameraDistance(dp(1200));
      spin = ObjectAnimator.ofFloat(metal, "rotationY", -36, 28, 5, -36);
      spin.setDuration(5600);
      spin.setRepeatCount(ValueAnimator.INFINITE);
      spin.start();
    }
  }

  void pause() {
    if (spin != null) spin.pause();
  }

  void resume() {
    if (spin != null) spin.resume();
    greet();
  }

  private void greet() {
    if (greeting == null) return;
    int hour = java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY);
    greeting.setText(
        hour < 5
            ? "E aí, coruja!"
            : hour < 12 ? "Bom dia!" : hour < 18 ? "Boa tarde!" : "Boa noite!");
    tagline.setText(hour < 5 ? "Qual é o plano?" : "Como te ajudo?");
  }

  private ImageView action(int id, String desc, View.OnClickListener listener) {
    ImageView v = icon(id, ink);
    v.setBackground(ripple(Color.TRANSPARENT, 0, 24));
    v.setContentDescription(desc);
    v.setOnClickListener(listener);
    int p = dp(11);
    v.setPadding(p, p, p, p);
    v.setFocusable(true);
    return v;
  }

  private void buildHome() {
    if (home != null) stack.removeView(home);
    homeLight = light;
    home = new ScrollView(a);
    home.setFillViewport(true);
    home.setBackgroundColor(bg);
    home.setOverScrollMode(View.OVER_SCROLL_IF_CONTENT_SCROLLS);
    LinearLayout body = linear(true);
    body.setPadding(dp(15), dp(6), dp(15), dp(14));
    LinearLayout bar = linear(false);
    bar.setGravity(Gravity.CENTER_VERTICAL);
    bar.addView(
        action(R.drawable.menu, "Menu", v -> a.send("action", "value", "menu")), dp(44), dp(44));
    bar.addView(label("Revolutx", 22, ink, true), new LinearLayout.LayoutParams(0, -2, 1));
    bar.addView(
        action(R.drawable.search, "Buscar", v -> a.send("action", "value", "search")),
        dp(44),
        dp(44));
    account = button("Entrar", fill, ink, line);
    account.setTextSize(14);
    account.setMinHeight(dp(44));
    account.setMinimumHeight(dp(44));
    account.setOnClickListener(
        v -> {
          tap(v);
          a.send("action", "value", "account");
        });
    bar.addView(account);
    row(body, bar, 0);
    boot = new ProgressBar(a, null, android.R.attr.progressBarStyleHorizontal);
    boot.setIndeterminate(true);
    boot.setIndeterminateTintList(ColorStateList.valueOf(accent));
    body.addView(boot, -1, dp(5));
    FrameLayout card = new FrameLayout(a);
    GradientDrawable sky =
        new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            light
                ? new int[] {0xffe4e8ed, 0xfff7f6f3, 0xffe4e1da}
                : new int[] {0xff333b49, 0xff17191e, 0xff242123});
    sky.setCornerRadius(dp(26));
    sky.setStroke(1, line);
    card.setBackground(sky);
    LinearLayout inside = linear(true);
    inside.setGravity(Gravity.CENTER);
    inside.setPadding(dp(14), dp(12), dp(14), dp(23));
    metal = new ImageView(a);
    metal.setScaleType(ImageView.ScaleType.FIT_CENTER);
    try (java.io.InputStream in = a.getAssets().open("studio/art/emblem-studio.webp")) {
      BitmapFactory.Options opts = new BitmapFactory.Options();
      opts.inSampleSize = 2;
      metal.setImageBitmap(BitmapFactory.decodeStream(in, null, opts));
    } catch (java.io.IOException e) {
      metal.setImageResource(R.drawable.mark);
    }
    metal.setMinimumHeight(dp(120));
    inside.addView(
        metal,
        -1,
        dp(Math.min(225, Math.max(125, a.getResources().getConfiguration().screenHeightDp / 4))));
    greeting = label("", 31, ink, true);
    tagline = label("", 32, ink, false);
    tagline.setTypeface(Typeface.create("serif", Typeface.ITALIC));
    greet();
    greeting.setGravity(Gravity.CENTER);
    tagline.setGravity(Gravity.CENTER);
    inside.addView(greeting);
    inside.addView(tagline);
    card.addView(inside, -1, -2);
    if (motion) {
      Button toggle = button(paused ? "▶" : "Ⅱ", fill, ink, line);
      toggle.setMinimumWidth(dp(44));
      toggle.setMinWidth(dp(44));
      toggle.setMinimumHeight(dp(44));
      toggle.setMinHeight(dp(44));
      toggle.setContentDescription(paused ? "Animar emblema" : "Pausar emblema");
      toggle.setOnClickListener(
          v -> {
            paused = !paused;
            toggle.setText(paused ? "▶" : "Ⅱ");
            toggle.setContentDescription(paused ? "Animar emblema" : "Pausar emblema");
            animateHero();
            prefs.edit().putBoolean("paused", paused).apply();
          });
      FrameLayout.LayoutParams p =
          new FrameLayout.LayoutParams(dp(44), dp(44), Gravity.END | Gravity.TOP);
      p.setMargins(0, dp(12), dp(12), 0);
      card.addView(toggle, p);
    }
    row(body, card, 10);
    LinearLayout start = linear(false);
    start.setGravity(Gravity.CENTER_VERTICAL);
    start.setBackground(ripple(ink, 0, 21));
    start.setPadding(dp(18), dp(16), dp(18), dp(16));
    start.addView(icon(R.drawable.add, bg), dp(24), dp(24));
    TextView msg = label("Nova conversa", 17, bg, true);
    msg.setPadding(dp(12), 0, dp(12), 0);
    start.addView(msg, new LinearLayout.LayoutParams(0, -2, 1));
    start.addView(icon(R.drawable.next, bg), dp(18), dp(18));
    start.setOnClickListener(
        v -> {
          tap(v);
          a.send("create", "value", "chat");
        });
    start.setOnLongClickListener(
        v -> {
          a.lightMode(false);
          return true;
        });
    row(body, start, 13);
    LinearLayout title = linear(false);
    title.setGravity(Gravity.CENTER_VERTICAL);
    title.addView(label("Comece por aqui", 19, ink, true), new LinearLayout.LayoutParams(0, -2, 1));
    Button library = button("Biblioteca", Color.TRANSPARENT, dim, 0);
    library.setOnClickListener(v -> a.send("tab", "value", "biblioteca"));
    title.addView(library);
    row(body, title, 9);
    LinearLayout quick = linear(false);
    for (int i = 0; i < 2; i++) {
      final String kind = i == 0 ? "site" : "document";
      LinearLayout entry = linear(true);
      entry.setGravity(Gravity.START | Gravity.CENTER_VERTICAL);
      entry.setPadding(dp(15), dp(15), dp(14), dp(15));
      entry.setBackground(ripple(fill, line, 18));
      entry.addView(icon(i == 0 ? R.drawable.web : R.drawable.document, accent), dp(24), dp(24));
      row(entry, label(i == 0 ? "Criar site" : "Escrever", 16, ink, true), 12);
      row(entry, label(i == 0 ? "HTML e CSS" : "Word e PDF", 13, dim, false), 2);
      entry.setOnClickListener(
          v -> {
            tap(v);
            a.send("create", "value", kind);
          });
      LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -1, 1);
      p.leftMargin = i == 1 ? dp(6) : 0;
      p.rightMargin = i == 0 ? dp(6) : 0;
      quick.addView(entry, p);
    }
    quick.setBaselineAligned(false);
    row(body, quick, 3);
    home.addView(body, -1, -2);
    stack.addView(home, -1, -1);
  }

  private void showHome(boolean rebuild) {
    boolean show = "inicio".equals(page) && !hidden;
    if (show && (home == null || homeLight != light || rebuild)) buildHome();
    if (home == null) return;
    boolean was = home.getVisibility() == View.VISIBLE;
    home.setVisibility(show ? View.VISIBLE : View.GONE);
    web.setImportantForAccessibility(
        show
            ? View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
            : View.IMPORTANT_FOR_ACCESSIBILITY_AUTO);
    if (show) {
      account.setText(isGuest ? "Entrar" : "Conta");
      boot.setVisibility(a.ready() ? View.INVISIBLE : View.VISIBLE);
      greet();
    }
    if (was != show || rebuild || spin == null) animateHero();
  }

  private void tap(View v) {
    v.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
  }

  private void enter(View v) {
    if (!motion) return;
    v.setCameraDistance(dp(1500));
    v.setPivotY(v.getHeight());
    v.setRotationX(27f);
    v.setTranslationY(dp(90));
    v.setAlpha(.3f);
    v.animate()
        .rotationX(0)
        .translationY(0)
        .alpha(1)
        .setDuration(580)
        .setInterpolator(new PathInterpolator(.18f, .82f, .24f, 1f))
        .start();
  }

  private Dialog panel(LinearLayout body) {
    Dialog d =
        new Dialog(
            a,
            light
                ? android.R.style.Theme_Material_Light_Dialog_NoActionBar
                : android.R.style.Theme_Material_Dialog_NoActionBar);
    Window w = d.getWindow();
    w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
    w.setDimAmount(.57f);
    w.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
    ScrollView scroll = new ScrollView(a);
    scroll.setBackground(round(bg, line, 25));
    scroll.setClipToOutline(true);
    body.setPadding(dp(21), dp(14), dp(21), dp(19));
    scroll.addView(body, -1, -2);
    d.setContentView(scroll);
    d.setCanceledOnTouchOutside(true);
    d.setOnShowListener(
        ignore -> {
          int width = a.getResources().getDisplayMetrics().widthPixels;
          w.setLayout(Math.min(dp(466), width - dp(20)), -2);
          if (width < dp(590)) {
            w.setGravity(Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
            WindowManager.LayoutParams p = w.getAttributes();
            p.y = dp(12);
            w.setAttributes(p);
          }
          scroll.post(() -> enter(scroll));
        });
    return d;
  }

  private void row(LinearLayout parent, View child, int gap) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
    p.topMargin = dp(gap);
    parent.addView(child, p);
  }

  private Button button(String text, int background, int textColor, int border) {
    Button b = new Button(a);
    b.setText(text);
    b.setTextColor(textColor);
    b.setTextSize(15);
    b.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
    b.setLetterSpacing(0);
    b.setAllCaps(false);
    b.setMinHeight(dp(48));
    b.setMinimumHeight(dp(48));
    b.setBackground(ripple(background, border, 16));
    b.setPadding(dp(13), dp(8), dp(13), dp(8));
    b.setStateListAnimator(null);
    return b;
  }

  private TextView heading(LinearLayout card, Dialog dialog, String title) {
    LinearLayout row = linear(false);
    row.setGravity(Gravity.CENTER_VERTICAL);
    TextView titleText = label(title, 24, ink, true);
    row.addView(titleText, new LinearLayout.LayoutParams(0, -2, 1));
    ImageView close = icon(R.drawable.close, ink);
    close.setContentDescription("Fechar");
    close.setBackground(ripple(fill, 0, 24));
    close.setPadding(dp(12), dp(12), dp(12), dp(12));
    close.setOnClickListener(v -> dialog.cancel());
    row.addView(close, dp(44), dp(44));
    row(card, row, 0);
    return titleText;
  }

  private void createSheet() {
    if (sheet != null && sheet.isShowing()) return;
    LinearLayout card = linear(true);
    sheet = panel(card);
    heading(card, sheet, "O que vamos criar?");
    String[] kinds = {
      "chat",
      "site",
      "document",
      "sheet",
      "slides",
      "python",
      "mini",
      "science",
      "logic",
      "visual",
      "report",
      "lite"
    };
    String[] captions = {
      "Nova conversa",
      "Site",
      "Documento",
      "Planilha",
      "Apresentação",
      "Python",
      "Miniapp",
      "Cálculo científico",
      "Lógica",
      "Visualização",
      "Relatório de pesquisa",
      "Modo leve"
    };
    String[] hints = {
      "Comece com uma pergunta",
      "HTML e CSS com prévia",
      "Texto, fórmulas e PDF",
      "Dados, gráficos e Excel",
      "Slides e PowerPoint",
      "Código e execução local",
      "Quiz, jogo da memória ou tarefas",
      "SymPy, NumPy e SciPy",
      "Fórmulas e verificação com Z3",
      "Diagramas, gráficos e cenas 3D",
      "Evidências e fontes em Word",
      "Texto e arquivos sem WebView"
    };
    int[] images = {
      R.drawable.chat,
      R.drawable.web,
      R.drawable.document,
      R.drawable.grid,
      R.drawable.screen,
      R.drawable.code,
      R.drawable.grid,
      R.drawable.code,
      R.drawable.code,
      R.drawable.screen,
      R.drawable.search,
      R.drawable.document
    };
    for (int i = 0; i < kinds.length; i++) {
      final String value = kinds[i];
      LinearLayout entry = linear(false);
      entry.setGravity(Gravity.CENTER_VERTICAL);
      entry.setPadding(dp(14), dp(10), dp(14), dp(10));
      entry.setBackground(ripple(fill, 0, 16));
      entry.addView(icon(images[i], accent), dp(23), dp(23));
      LinearLayout caption = linear(true);
      caption.setPadding(dp(14), 0, dp(8), 0);
      caption.addView(label(captions[i], 16, ink, true));
      caption.addView(label(hints[i], 13, dim, false));
      entry.addView(caption, new LinearLayout.LayoutParams(0, -2, 1));
      entry.addView(icon(R.drawable.next, dim), dp(16), dp(16));
      entry.setOnClickListener(
          v -> {
            tap(v);
            sheet.dismiss();
            if (value.equals("lite")) a.lightMode(false);
            else a.send("create", "value", value);
          });
      row(card, entry, 7);
    }
    sheet.show();
  }

  private EditText field(String hint, int type) {
    EditText e = new EditText(a);
    e.setHint(hint);
    e.setSingleLine();
    e.setInputType(type);
    e.setTextSize(16);
    e.setTextColor(ink);
    e.setHintTextColor(dim);
    e.setMinHeight(dp(52));
    e.setPadding(dp(14), dp(9), dp(14), dp(9));
    e.setBackground(round(fill, line, 15));
    e.setSaveEnabled(false);
    e.setOnFocusChangeListener((v, f) -> v.setBackground(round(fill, f ? accent : line, 15)));
    return e;
  }

  void login(boolean register, boolean google) {
    dismissLogin();
    LinearLayout card = linear(true);
    auth = panel(card);
    auth.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
    auth.setOnCancelListener(
        d -> {
          a.send("cancelLogin");
          busy = false;
        });
    final boolean[] signup = {register};
    TextView badge = label("REVOLUTX", 12, accent, true);
    badge.setLetterSpacing(.17f);
    row(card, badge, 8);
    TextView title = heading(card, auth, "");
    EditText email =
        field(
            "seu@email.com",
            InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS);
    email.setAutofillHints(View.AUTOFILL_HINT_EMAIL_ADDRESS);
    row(card, label("E-mail", 14, dim, true), 14);
    row(card, email, 5);
    EditText password =
        field("Sua senha", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
    password.setAutofillHints(View.AUTOFILL_HINT_PASSWORD);
    row(card, label("Senha", 14, dim, true), 12);
    LinearLayout pass = linear(false);
    pass.setGravity(Gravity.CENTER_VERTICAL);
    pass.addView(password, new LinearLayout.LayoutParams(0, -2, 1));
    Button reveal = button("Mostrar", Color.TRANSPARENT, dim, 0);
    reveal.setOnClickListener(
        v -> {
          boolean show = password.getTransformationMethod() != null;
          password.setTransformationMethod(
              show ? null : PasswordTransformationMethod.getInstance());
          password.setSelection(password.length());
          reveal.setText(show ? "Ocultar" : "Mostrar");
        });
    pass.addView(reveal);
    row(card, pass, 5);
    Button forgot = button("Esqueci minha senha", Color.TRANSPARENT, dim, 0);
    forgot.setOnClickListener(
        v -> {
          if (!busy) {
            dismissLogin();
            a.send("forgot", "email", email.getText().toString().trim());
          }
        });
    row(card, forgot, 1);
    error = label("", 14, light ? 0xffa22b20 : 0xffffa398, false);
    error.setVisibility(View.GONE);
    row(card, error, 5);
    submit = button("", ink, bg, 0);
    submit.setOnClickListener(
        v -> {
          if (busy) return;
          String address = email.getText().toString().trim(), pw = password.getText().toString();
          if (!Patterns.EMAIL_ADDRESS.matcher(address).matches()) {
            email.setError("Confira o e-mail.");
            email.requestFocus();
            return;
          }
          if (pw.length() < (signup[0] ? 10 : 1)) {
            password.setError(signup[0] ? "Use pelo menos 10 caracteres." : "Digite sua senha.");
            password.requestFocus();
            return;
          }
          tap(v);
          busy = true;
          error.setVisibility(View.GONE);
          submit.setEnabled(false);
          submit.setText("Conectando…");
          auth.setCancelable(false);
          if (oauth != null) oauth.setEnabled(false);
          a.send(
              "auth", "method", signup[0] ? "register" : "login", "email", address, "password", pw);
        });
    row(card, submit, 6);
    password.setOnEditorActionListener(
        (v, id, event) -> {
          submit.performClick();
          return true;
        });
    if (google) {
      oauth = button("Continuar com o Google", Color.WHITE, 0xff1f1f1f, 0xff747775);
      oauth.setCompoundDrawablesRelativeWithIntrinsicBounds(R.drawable.google, 0, 0, 0);
      oauth.setCompoundDrawablePadding(dp(6));
      oauth.setOnClickListener(
          v -> {
            tap(v);
            a.send("beginGoogle");
          });
      row(card, oauth, 10);
    }
    Button change = button("", Color.TRANSPARENT, ink, 0);
    row(card, change, 3);
    Runnable refresh =
        () -> {
          title.setText(signup[0] ? "Criar uma conta" : "Boas-vindas");
          submit.setText(signup[0] ? "Criar conta" : "Entrar");
          submit.setTag(submit.getText());
          change.setText(signup[0] ? "Já tenho conta" : "Criar uma conta");
          forgot.setVisibility(signup[0] ? View.GONE : View.VISIBLE);
          password.setHint(signup[0] ? "Mínimo de 10 caracteres" : "Sua senha");
          error.setVisibility(View.GONE);
        };
    change.setOnClickListener(
        v -> {
          if (!busy) {
            signup[0] = !signup[0];
            password.setText("");
            refresh.run();
          }
        });
    refresh.run();
    TextView legal = label("Ao continuar, você aceita os termos de uso.", 12, dim, false);
    legal.setGravity(Gravity.CENTER);
    row(card, legal, 0);
    LinearLayout links = linear(false);
    for (String link : new String[] {"Termos", "Privacidade"}) {
      Button l = button(link, Color.TRANSPARENT, dim, 0);
      l.setOnClickListener(
          v ->
              a.browse(
                  "https://pyyrho.github.io/revolutx/"
                      + link.toLowerCase(java.util.Locale.ROOT)
                      + ".html"));
      links.addView(l, new LinearLayout.LayoutParams(0, -2, 1));
    }
    row(card, links, 0);
    auth.show();
  }

  void error(String message) {
    busy = false;
    if (auth == null || !auth.isShowing()) {
      a.toast(message);
      return;
    }
    submit.setEnabled(true);
    submit.setText((CharSequence) submit.getTag());
    auth.setCancelable(true);
    if (oauth != null) oauth.setEnabled(true);
    error.setText(message);
    error.setVisibility(View.VISIBLE);
  }

  void dismissLogin() {
    if (auth != null) auth.dismiss();
    auth = null;
    busy = false;
    oauth = null;
  }

  void close() {
    if (spin != null) spin.cancel();
    if (sheet != null) sheet.dismiss();
    dismissLogin();
  }
}
