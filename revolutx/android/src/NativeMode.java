package app.revolutx.android;

import android.content.*;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

// A deliberately independent Android path. Even a missing system WebView must
// not prevent writing a file or completing a text conversation. No disk token.
final class NativeMode {
  private final StudioActivity a;
  private final LinearLayout root, body;
  private final ScrollView scroll;
  private final ArrayList<JSONObject> history = new ArrayList<>();
  private String token = "", draft = "";
  private int kind;
  private volatile boolean closed;
  private volatile HttpsURLConnection request;
  private boolean busy;
  private volatile boolean paid;
  private final int ink = 0xff202326, dim = 0xff53595e;
  private final String[] names = {"Texto", "Site", "Planilha", "Python"},
      ext = {"md", "html", "csv", "py"};
  private final String[] docs = {
    "# Meu projeto\n\n",
    "<!doctype html>\n"
        + "<html lang=\"pt-BR\">\n"
        + "<head>\n"
        + "<meta charset=\"utf-8\">\n"
        + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n"
        + "<title>Minha página</title>\n"
        + "<style>body{font:18px system-ui;margin:8%;background:#f6f5f0}</style>\n"
        + "</head><body>\n"
        + "<h1>Olá, mundo!</h1>\n"
        + "</body></html>",
    "Atividade;Duração\nLeitura;20\nRevisão;10",
    "print('Olá, mundo!')\n"
  };
  private EditText edit;
  private TextView status;
  private Button action, update;
  private String release = "";
  private void updateNotice() {
    if (closed || release.isEmpty() || update == null) return;
    update.setText("Atualização disponível · " + release);
    update.setVisibility(View.VISIBLE);
  }
  private int tab;

  private int dp(int n) {
    return Math.round(a.getResources().getDisplayMetrics().density * n);
  }

  private TextView text(String s, int size, boolean strong) {
    TextView t = new TextView(a);
    t.setText(s);
    t.setTextColor(strong ? ink : dim);
    t.setTextSize(size);
    t.setPadding(0, dp(6), 0, dp(6));
    if (strong) t.setTypeface(Typeface.DEFAULT_BOLD);
    t.setLineSpacing(dp(3), 1);
    return t;
  }

  private Button button(String name, boolean active, Runnable press) {
    Button b = new Button(a);
    b.setText(name);
    b.setAllCaps(false);
    b.setTextSize(14);
    b.setMinWidth(0);
    b.setMinimumWidth(0);
    b.setMinHeight(dp(48));
    b.setTextColor(active ? Color.WHITE : ink);
    b.setPadding(dp(8), dp(6), dp(8), dp(6));
    GradientDrawable g = new GradientDrawable();
    g.setColor(active ? ink : 0xffe9e9e5);
    g.setCornerRadius(dp(15));
    b.setBackground(
        new android.graphics.drawable.RippleDrawable(
            android.content.res.ColorStateList.valueOf(0x40777f91), g, null));
    b.setOnClickListener(
        v -> {
          if (busy) {
            a.toast("Aguarde o fim da solicitação.");
            return;
          }
          press.run();
        });
    return b;
  }

  private EditText input(String hint, int type, int limit) {
    EditText e =
        new EditText(new ContextThemeWrapper(a, android.R.style.Theme_Material_Light_NoActionBar));
    e.setBackgroundTintList(android.content.res.ColorStateList.valueOf(0xff78828c));
    e.setTextColor(ink);
    e.setHintTextColor(dim);
    e.setTextSize(16);
    e.setHint(hint);
    e.setInputType(type);
    e.setMinHeight(dp(52));
    e.setSaveEnabled(false);
    e.setFilters(new InputFilter[] {new InputFilter.LengthFilter(limit)});
    body.addView(e);
    return e;
  }

  private void half(LinearLayout row, View v) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -2, 1);
    p.setMargins(dp(2), dp(4), dp(2), dp(4));
    row.addView(v, p);
  }

  NativeMode(StudioActivity host, LinearLayout parent, boolean failed) {
    a = host;
    root = parent;
    root.removeAllViews();
    a.colors(true, 0xfff7f6f3);
    scroll = new ScrollView(a);
    scroll.setFillViewport(true);
    body = new LinearLayout(a);
    body.setOrientation(LinearLayout.VERTICAL);
    body.setFocusableInTouchMode(true);
    body.requestFocus();
    body.setPadding(dp(19), dp(12), dp(19), dp(28));
    scroll.addView(body, -1, -2);
    root.addView(scroll, -1, -1);
    if (failed)
      a.toast("O editor completo não abriu. Atualize o Android System WebView quando puder.");
    render(0);
    new Thread(() -> {
      JSONObject latest = UpdateJob.available(a.getApplicationContext());
      if (latest == null || closed) return;
      UpdateJob.alert(a, latest.optInt("versionCode"), latest.optString("versionName"),
          latest.optInt("minSdk"));
      a.runOnUiThread(() -> {
        if (closed || a.isDestroyed() || a.isFinishing()) return;
        release = latest.optString("versionName");
        updateNotice();
      });
    }, "Revolutx-light-release").start();
  }

  private void capture() {
    if (edit == null) return;
    if (tab == 0) docs[kind] = edit.getText().toString();
    else draft = edit.getText().toString();
    edit = null;
  }

  private void render(int next) {
    capture();
    body.requestFocus();
    tab = next;
    body.removeAllViews();
    LinearLayout bar = new LinearLayout(a);
    bar.setGravity(Gravity.CENTER_VERTICAL);
    bar.addView(text("Revolutx", 23, true), new LinearLayout.LayoutParams(0, -2, 1));
    bar.addView(
        button(
            "Estúdio completo",
            false,
            () -> {
              capture();
              new android.app.AlertDialog.Builder(a)
                  .setTitle("Voltar ao estúdio?")
                  .setMessage("Salve antes de sair. O modo leve usa apenas a memória desta sessão.")
                  .setNegativeButton("Ficar", null)
                  .setPositiveButton(
                      "Voltar",
                      (d, w) -> {
                        if (!busy) {
                          close();
                          a.retryStudio();
                        }
                      })
                  .show();
            }));
    body.addView(bar);
    update = button("", true, () -> new android.app.AlertDialog.Builder(a)
        .setTitle("Revolutx " + release)
        .setMessage("Salve os rascunhos antes de instalar. O navegador abrirá o APK oficial. O Android vai pedir a confirmação da instalação.")
        .setNegativeButton("Agora não", null)
        .setPositiveButton("Baixar APK", (d, w) -> a.browse(
            "https://pyyrho.github.io/revolutx/downloads/Revolutx-" + release + ".apk"))
        .show());
    update.setVisibility(View.GONE);
    body.addView(update);
    updateNotice();
    body.addView(text("Modo leve  /  Android", 14, false));
    LinearLayout tabs = new LinearLayout(a);
    half(tabs, button("Arquivos", tab == 0, () -> render(0)));
    half(tabs, button("Conversa", tab == 1, () -> render(1)));
    body.addView(tabs);
    if (tab == 0) {
      body.addView(text("Rascunhos locais", 21, true));
      body.addView(
          text("Edite sem internet. Salve no aparelho para manter uma cópia ao sair.", 15, false));
      Context theme = new ContextThemeWrapper(a, android.R.style.Theme_Material_Light_NoActionBar);
      Spinner list = new Spinner(theme);
      list.setContentDescription("Tipo de arquivo");
      if (!paid) {
        kind=0;
        body.addView(text("Para abrir modelos de site, planilha ou Python, entre em Conversa com Prisma ou Ápice.", 14, false));
      }
      list.setAdapter(
          new ArrayAdapter<String>(theme, android.R.layout.simple_spinner_dropdown_item, paid ? names : new String[]{names[0]}));
      list.setSelection(kind);
      body.addView(list, -1, dp(52));
      edit =
          input(
              "Escreva aqui",
              InputType.TYPE_CLASS_TEXT
                  | InputType.TYPE_TEXT_FLAG_MULTI_LINE
                  | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS,
              36000);
      edit.setGravity(Gravity.TOP);
      edit.setTypeface(Typeface.MONOSPACE);
      edit.setMinLines(7);
      edit.setMaxLines(16);
      edit.setText(docs[kind]);
      list.setOnItemSelectedListener(
          new AdapterView.OnItemSelectedListener() {
            public void onNothingSelected(AdapterView<?> v) {}

            public void onItemSelected(AdapterView<?> v, View child, int i, long id) {
              if (tab != 0 || kind == i || edit == null || list.getParent() == null) return;
              docs[kind] = edit.getText().toString();
              kind = i;
              edit.setText(docs[kind]);
            }
          });
      body.addView(
          button(
              "Salvar no aparelho",
              true,
              () -> a.saveText("Revolutx." + ext[kind], edit.getText().toString())));
    } else {
      if (token.isEmpty()) {
        body.addView(text("Entrar na conversa", 21, true));
        body.addView(
            text(
                "Use sua conta com senha. O histórico deste modo é temporário. O acesso pelo Google"
                    + " fica no estúdio completo.",
                15,
                false));
        EditText
            email =
                input(
                    "E-mail",
                    InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_EMAIL_ADDRESS,
                    254),
            pass =
                input(
                    "Senha",
                    InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD,
                    256);
        action =
            button(
                "Entrar",
                true,
                () -> {
                  String addr = email.getText().toString().trim(), pw = pass.getText().toString();
                  if (addr.isEmpty() || pw.isEmpty()) {
                    status.setText("Preencha os dois campos.");
                    return;
                  }
                  pass.setText("");
                  send(addr, pw, null);
                });
      } else {
        body.addView(
            button(
                "Sair da conta",
                false,
                () -> {
                  logout();
                  render(1);
                }));
        body.addView(text("Conversa temporária · Cota normal do plano", 14, false));
        for (JSONObject message : history) {
          boolean reply = message.optString("role").equals("assistant");
          body.addView(text(reply ? "Revolutx" : "Você", 15, true));
          String s = message.optString("content");
          TextView label = text(s, 16, false);
          label.setTextIsSelectable(true);
          body.addView(label);
          if (reply) {
            LinearLayout row = new LinearLayout(a);
            half(
                row,
                button(
                    "Copiar",
                    false,
                    () ->
                        a.getSystemService(android.content.ClipboardManager.class)
                            .setPrimaryClip(ClipData.newPlainText("Resposta", s))));
            half(
                row,
                button(
                    "Compartilhar",
                    false,
                    () ->
                        a.startActivity(
                            Intent.createChooser(
                                new Intent(Intent.ACTION_SEND)
                                    .setType("text/plain")
                                    .putExtra(Intent.EXTRA_TEXT, s),
                                "Compartilhar"))));
            body.addView(row);
            JSONArray refs = message.optJSONArray("links");
            if (refs != null && refs.length() > 0)
              body.addView(
                  button(
                      "Fontes",
                      false,
                      () -> {
                        String[] links = new String[refs.length()];
                        for (int i = 0; i < links.length; i++) links[i] = refs.optString(i);
                        new android.app.AlertDialog.Builder(a)
                            .setTitle("Fontes")
                            .setItems(links, (d, i) -> a.browse(links[i]))
                            .show();
                      }));
          }
        }
        edit =
            input(
                "Mensagem", InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE, 6000);
        edit.setMaxLines(5);
        edit.setText(draft);
        action =
            button(
                "Enviar",
                true,
                () -> {
                  String s = edit.getText().toString().trim();
                  if (!s.isEmpty()) send(null, null, s);
                });
      }
      body.addView(action);
      status = text("", 15, false);
      body.addView(status);
    }
    scroll.post(
        () -> scroll.fullScroll(tab == 1 && !token.isEmpty() ? View.FOCUS_DOWN : View.FOCUS_UP));
  }

  private HttpsURLConnection post(String path, JSONObject json, String key) throws Exception {
    HttpsURLConnection c =
        (HttpsURLConnection)
            new URL("https://revolutx-studio.isabellesophi77.workers.dev/api/" + path)
                .openConnection();
    if (!path.equals("auth/logout")) {
      request = c;
      if (closed) throw new IOException();
    }
    c.setInstanceFollowRedirects(false);
    c.setUseCaches(false);
    c.setConnectTimeout(12000);
    c.setReadTimeout(path.equals("chat") ? 90000 : 15000);
    c.setRequestMethod("POST");
    c.setDoOutput(true);
    c.setRequestProperty("Content-Type", "application/json");
    if (!key.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + key);
    try (OutputStream out = c.getOutputStream()) {
      out.write(json.toString().getBytes(StandardCharsets.UTF_8));
    }
    return c;
  }

  private void logout() {
    String key = token;
    token = "";
    paid = false;
    kind = 0;
    history.clear();
    draft = "";
    edit = null;
    if (!key.isEmpty())
      new Thread(
              () -> {
                try {
                  HttpsURLConnection c = post("auth/logout", new JSONObject(), key);
                  try {
                    c.getResponseCode();
                  } finally {
                    c.disconnect();
                  }
                } catch (Exception ignored) {
                }
              })
          .start();
  }

  void close() {
    closed = true;
    logout();
    HttpsURLConnection c = request;
    if (c != null) new Thread(c::disconnect).start();
  }

  private boolean hasProjects(String key) {
    HttpsURLConnection connection = null;
    try {
      connection = (HttpsURLConnection)new URL(
          "https://revolutx-studio.isabellesophi77.workers.dev/api/account").openConnection();
      connection.setConnectTimeout(4500);
      connection.setReadTimeout(5000);
      connection.setInstanceFollowRedirects(false);
      connection.setUseCaches(false);
      connection.setRequestProperty("Authorization", "Bearer " + key);
      if (connection.getResponseCode() != 200) return false;
      try (BufferedReader reader = new BufferedReader(
          new InputStreamReader(connection.getInputStream(), StandardCharsets.UTF_8))) {
        String tier = new JSONObject(reader.readLine()).optString("tier");
        return "prisma".equals(tier) || "apex".equals(tier);
      }
    } catch(Exception unavailable) {
      return false;
    } finally {
      if (connection != null) connection.disconnect();
    }
  }

  private void send(String email, String password, String question) {
    boolean chat = question != null;
    busy = true;
    action.setEnabled(false);
    if (edit != null) edit.setEnabled(false);
    status.setText(chat ? "Aguardando resposta…" : "Entrando…");
    String key = token;
    ArrayList<JSONObject> snapshot = new ArrayList<>(history);
    new Thread(
            () -> {
              String session = "", answer = "", error = "";
              JSONArray links = new JSONArray();
              try {
                JSONObject body = new JSONObject();
                if (chat) {
                  JSONArray messages = new JSONArray();
                  messages.put(
                      new JSONObject()
                          .put("role", "system")
                          .put(
                              "content",
                              "Você é o Revolutx no modo leve Android, com conversa em texto e"
                                  + " pesquisa. Responda em português se não houver pedido em outro"
                                  + " idioma. Não alegue acesso a arquivos ou ferramentas do editor"
                                  + " neste modo."));
                  for (int i = Math.max(0, snapshot.size() - 12); i < snapshot.size(); i++) {
                    JSONObject m = snapshot.get(i);
                    messages.put(
                        new JSONObject()
                            .put("role", m.getString("role"))
                            .put("content", m.getString("content")));
                  }
                  messages.put(new JSONObject().put("role", "user").put("content", question));
                  while (messages.toString().length() > 90000 && messages.length() > 3) {
                    messages.remove(1);
                    messages.remove(1);
                  }
                  body.put("id", UUID.randomUUID().toString())
                      .put("messages", messages)
                      .put("search", "auto")
                      .put("memoryEnabled", false);
                } else body.put("email", email).put("password", password);
                HttpsURLConnection c = post(chat ? "chat" : "auth/login", body, key);
                int code = c.getResponseCode();
                if (code != 200)
                  error =
                      code == 401
                          ? "Confira a conta e a senha."
                          : code == 403 ? "Confira se a ação está disponível no seu plano."
                          : code == 429
                              ? "Limite atingido. Tente mais tarde."
                              : "Serviço indisponível (" + code + ").";
                else
                  try (BufferedReader in =
                      new BufferedReader(
                          new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                    if (!chat) {
                      session = new JSONObject(in.readLine()).getString("token");
                      if (!session.startsWith("rx1.")) throw new IOException();
                      paid = hasProjects(session);
                    } else {
                      String tier = c.getHeaderField("X-Revolutx-Plan");
                      paid = "prisma".equals(tier) || "apex".equals(tier);
                      boolean done = false;
                      String line;
                      StringBuilder out = new StringBuilder();
                      while ((line = in.readLine()) != null && !closed) {
                        if (!line.startsWith("data:")) continue;
                        String raw = line.substring(5).trim();
                        if (raw.equals("[DONE]")) {
                          done = true;
                          break;
                        }
                        if (raw.isEmpty()) continue;
                        JSONObject msg = new JSONObject(raw);
                        if (msg.has("error")) {
                          error = msg.optString("error");
                          break;
                        }
                        out.append(msg.optString("response", ""));
                        if (out.length() > 60000) throw new IOException();
                        JSONArray refs = msg.optJSONArray("sources");
                        if (refs != null)
                          for (int i = 0; i < refs.length() && links.length() < 10; i++) {
                            JSONObject r = refs.optJSONObject(i);
                            String u = r == null ? "" : r.optString("url");
                            if (u.startsWith("https://")) links.put(u);
                          }
                      }
                      answer = out.toString().trim();
                      if (error.isEmpty() && (!done || answer.isEmpty())) throw new IOException();
                    }
                  }
              } catch (Exception ex) {
                error = "A conexão foi interrompida. Confira sua internet e tente novamente.";
              } finally {
                HttpsURLConnection c = request;
                request = null;
                if (c != null) c.disconnect();
              }
              String result = answer, issue = error, newKey = session;
              a.runOnUiThread(
                  () -> {
                    if (closed) return;
                    busy = false;
                    action.setEnabled(true);
                    if (edit != null) edit.setEnabled(true);
                    if (!issue.isEmpty()) {
                      status.setText(issue);
                      return;
                    }
                    if (!chat) token = newKey;
                    else {
                      history.add(StudioActivity.obj("user", "role", "user", "content", question));
                      JSONObject reply =
                          StudioActivity.obj("assistant", "role", "assistant", "content", result);
                      try {
                        reply.put("links", links);
                      } catch (JSONException ignored) {
                      }
                      history.add(reply);
                      if (history.size() > 40) {
                        history.remove(0);
                        history.remove(0);
                      }
                      edit.setText("");
                    }
                    render(1);
                  });
            })
        .start();
  }
}
