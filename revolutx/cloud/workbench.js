// Stateless, closed arithmetic grammar. Never evaluate programs or interpolate
// untrusted strings into a privileged prompt. Operations have hard size caps.
const reject = () => {
  throw new RangeError("Expressão fora do domínio");
};
function fraction(n, d = 1n) {
  if (!d || n.toString().length > 150 || d.toString().length > 150) reject();
  if (d < 0n) {
    n = -n;
    d = -d;
  }
  let a = n < 0n ? -n : n,
    b = d;
  while (b) [a, b] = [b, a % b];
  return [n / a, d / a];
}
const add = ([n, d], [m, e]) => fraction(n * e + m * d, d * e);
const times = ([n, d], [m, e]) => fraction(n * m, d * e);
const div = (a, [n, d]) => times(a, [d, n]);
const decimal = /^([+-]?)(\d{1,30})(?:[.,](\d{1,16}))?$/;
function read(s) {
  const m = decimal.exec(s);
  if (!m) reject();
  return fraction(
    BigInt(m[1] + m[2] + (m[3] || "")),
    10n ** BigInt(m[3]?.length || 0),
  );
}
function format([n, d]) {
  if (d === 1n) return String(n);
  const ratio = n + "/" + d;
  let rest = n < 0n ? -n : n;
  let dec = (n < 0n ? "-" : "") + rest / d + ",";
  rest %= d;
  for (let i = 0; i < 16 && rest; i++) {
    rest *= 10n;
    dec += rest / d;
    rest %= d;
  }
  return rest ? ratio : dec;
}
export function calculate(raw) {
  if (typeof raw !== "string" || !raw.length || raw.length > 240) reject();
  const tokens =
    raw
      .replace(/[×·]/g, "*")
      .replace(/÷/g, "/")
      .replace(/−/g, "-")
      .match(/\d+(?:[.,]\d+)?|[^\s]/gu) || [];
  if (tokens.length > 80) reject();
  let pos = 0;
  const eat = (s) => tokens[pos] === s && ++pos;
  function unary() {
    if (eat("-")) return times([-1n, 1n], unary());
    if (eat("+")) return unary();
    let x;
    if (eat("(")) {
      x = expression();
      if (!eat(")")) reject();
    } else x = read(tokens[pos++]);
    if (eat("%")) x = div(x, [100n, 1n]);
    if (eat("^")) {
      const [n, d] = unary();
      if (d !== 1n || n > 24n || n < -24n || (!x[0] && n === 0n)) reject();
      if (n < 0n) x = div([1n, 1n], x);
      const p = n < 0n ? -n : n;
      x = fraction(x[0] ** p, x[1] ** p);
    }
    return x;
  }
  function product() {
    let x = unary();
    while (true) {
      if (eat("*")) x = times(x, unary());
      else if (eat("/")) x = div(x, unary());
      else break;
    }
    return x;
  }
  function expression() {
    let x = product();
    while (true) {
      if (eat("+")) x = add(x, product());
      else if (eat("-")) x = add(x, times([-1n, 1n], product()));
      else break;
    }
    return x;
  }
  const answer = expression();
  if (pos !== tokens.length) reject();
  return format(answer);
}
function summary(values) {
  if (!Array.isArray(values) || values.length < 1 || values.length > 500)
    reject();
  const v = values.map((val) =>
    read(
      typeof val === "string" || typeof val === "number"
        ? String(val).trim()
        : "",
    ),
  );
  const total = v.reduce(add, [0n, 1n]);
  v.sort(([n, d], [m, e]) => (n * e > m * d ? 1 : n * e < m * d ? -1 : 0));
  const mid = v.length >> 1;
  const center = v.length % 2 ? v[mid] : div(add(v[mid - 1], v[mid]), [2n, 1n]);
  return {
    n: v.length,
    soma: format(total),
    media: format(div(total, [BigInt(v.length), 1n])),
    mediana: format(center),
    min: format(v[0]),
    max: format(v.at(-1)),
  };
}
function date(s) {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) reject();
  const time = Date.parse(s + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== s)
    reject();
  return time;
}
export function evaluateJobs(batch) {
  if (!Array.isArray(batch) || !batch.length || batch.length > 5) reject();
  return batch.map((item) => {
    try {
      if (item.op === "calc") return { valor: calculate(item.expr) };
      if (item.op === "stats" && item.values?.length <= 96)
        return summary(item.values);
      if (item.op === "days")
        return { dias: (date(item.end) - date(item.start)) / 86400000 };
    } catch {}
    return { erro: "operação inválida, indefinida ou fora dos limites" };
  });
}
// Simple, unquoted CSV/TSV with a header. Don't silently ignore bad cells,
// decimal groupings, extra tables or line breaks inside quoted values.
function tabular(body) {
  if (
    !body ||
    body.length > 48000 ||
    /["‘“”]|\n\nAnexos da mensagem/.test(body)
  )
    return;
  const lines = body.trim().split(/\r?\n/);
  if (lines.length < 3 || lines.length > 501) return;
  const sep = ["\t", ";", ","].find((s) => lines[0].includes(s));
  if (!sep) return;
  const rows = lines.map((s) => s.split(sep).map((x) => x.trim()));
  const headers = rows.shift();
  if (
    headers.length > 20 ||
    headers.some((x) => !x) ||
    rows.some((r) => r.length !== headers.length)
  )
    return;
  const stats = [];
  for (let i = 0; i < headers.length && stats.length < 6; i++) {
    const values = rows.map((r) => r[i]);
    if (
      !values.every((v) => decimal.test(v)) ||
      values.some((v) => /^[+-]?\d{1,3}[.,]\d{3}$/.test(v))
    )
      continue;
    try {
      stats.push({ coluna: i + 1, ...summary(values) });
    } catch {}
  }
  return stats.length ? stats : undefined;
}
export function observations(text) {
  const [q, attachment] = text.split(
    /\n\nAnexos da mensagem\n\nTexto do arquivo \([^\n]+\)\n/,
  );
  const info = {};
  const input = q
    .trim()
    .replace(
      /^(?:(?:calcule|resolva|quanto (?:é|e|dá|da|fica)|qual (?:o|é o) resultado (?:de|da)|calculate|what is)\s*:?\s*)/i,
      "",
    )
    .replace(/[?=!. ]+$/, "");
  if (
    input.length < 240 &&
    /^[\d.,+*/%^()−×÷·\s-]+$/.test(input) &&
    /[+*/%^×÷·−-]/.test(input) &&
    !/(?:\b\d{1,3}[.,]\d{3}\b|\d\s*[+-]\s*\d+(?:[.,]\d+)?\s*%|^\d{4}-\d\d-\d\d$)/.test(
      input,
    )
  ) {
    try {
      info.resultado = calculate(input);
    } catch {}
  }
  const pct = q
    .trim()
    .match(
      /^(?:(?:calcule|quanto (?:é|e|dá|da))\s+)?(\d+(?:[.,]\d{1,2})?)\s*%\s+(?:de|of)\s+(?:R\$\s*)?(\d+(?:[.,]\d{1,2})?)\s*[?!.]?$/i,
    );
  if (pct)
    try {
      info.resultado = calculate(pct[1] + "%*" + pct[2]);
    } catch {}
  if (attachment) info.tabela = tabular(attachment);
  if (!attachment && q.includes("\n"))
    info.tabela = tabular(q.slice(q.indexOf("\n") + 1));
  return info.resultado || info.tabela ? info : null;
}
