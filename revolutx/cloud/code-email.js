// Only local, generated codes are interpolated. No account details, tracking
// pixels, external fonts, or links that carry the code.
const site = "https://pyyrho.github.io/revolutx/";
export function codeEmail(kind, code) {
  const login = kind === "loginOtp";
  if ((!login && kind !== "reset") || !(login ? /^\d{6}$/ : /^[A-F0-9]{12}$/).test(code))
    throw Error("Invalid code format");
  const subject = login ? "Código de entrada no RevolutX" : "Redefinição de senha do RevolutX";
  const title = login ? "Seu código de acesso" : "Redefina sua senha";
  const instruction = login ? "Digite este código no RevolutX para entrar na sua conta." :
    "Digite este código no RevolutX para criar uma nova senha.";
  const minutes = login ? 10 : 15;
  const caution = "Nunca compartilhe este código. Se você não fez essa solicitação, ignore este e-mail.";
  const text = "Seu código de " + (login ? "entrada" : "recuperação") + " é " + code +
    ". Ele vale por " + minutes + " minutos e só pode ser usado uma vez.\n\n" + instruction + "\n\n" + caution;
  const link = (href, label) => '<a style="color:#615a77;text-decoration:underline" href="' + href + '">' + label + '</a>';
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${subject}</title></head>
<body style="margin:0;padding:0;background:#f5f5fa;color:#19182a;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden">${instruction} O código expira em ${minutes} minutos.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:504px;background:#ffffff;border-radius:20px;border:1px solid #e7e6ee">
<tr><td style="padding:26px 7% 0">
<table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
<td><img width="36" height="36" alt="" src="${site}icon-192.png" style="display:block;border:0;border-radius:10px"></td>
<td style="padding-left:9px;font-weight:bold;font-size:22px;letter-spacing:-.8px;color:#19182a">RevolutX</td>
</tr></table></td></tr>
<tr><td style="padding:26px 7% 24px;text-align:left">
<h1 style="font-size:25px;letter-spacing:-.7px;line-height:1.2;margin:0 0 12px;color:#19182a">${title}</h1>
<p style="margin:0 0 20px;font-size:16px;line-height:1.5;color:#49465b">${instruction}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
<tr><td align="center" style="padding:20px 0;background:#f1efff;border:1px solid #e3dfff;border-radius:14px;color:#402c94">
<span dir="ltr" style="font-family:Consolas,monospace;font-size:${login ? '34px' : '20px'};letter-spacing:${login ? '4px' : '1px'};font-weight:bold;line-height:1.4;white-space:nowrap;user-select:all">${code}</span>
<div style="font-size:14px;margin-top:6px;color:#554b77">Válido por <b>${minutes} minutos</b> · Uso único</div>
</td></tr></table>
<p style="margin:22px 0 0;font-size:14px;line-height:1.55;color:#555266">${caution}</p>
</td></tr>
<tr><td align="center" style="padding:20px 5%;border-top:1px solid #eceaf2;font-size:13px;line-height:1.9;color:#615a77">
${link(site+"privacidade.html","Privacidade")} &nbsp;·&nbsp; ${link(site+"termos.html","Termos de uso")} &nbsp;·&nbsp; ${link("mailto:revolutx.ai@gmail.com","Suporte")}
<br>© ${new Date().getUTCFullYear()} RevolutX
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}
