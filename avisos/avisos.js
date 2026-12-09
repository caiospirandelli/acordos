import admin from "firebase-admin";
import nodemailer from "nodemailer";

const sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
admin.initializeApp({ credential: admin.credential.cert(sa) });
const db = admin.firestore();

const hoje = new Date().toLocaleDateString("sv", { timeZone: "America/Sao_Paulo" });
const bd = s => (s ? s.split("-").reverse().join("/") : "-");
const brl = n => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const dias = due => Math.floor((Date.parse(hoje) - Date.parse(due)) / 86400000);
const TIPOS = { cobranca: "Cobrança", titulo: "Título executivo extrajudicial" };

const snap = await db.collectionGroup("acordos").get();
const atrasados = [];
snap.forEach(doc => {
  const d = doc.data();
  if (d.arq) return;
  const ps = (d.parcelas || []).filter(p => !p.paid && p.label !== "Entrada" && p.due < hoje);
  if (ps.length) atrasados.push({ nome: d.nome, proc: d.proc, tipo: d.tipo, ps });
});

if (!atrasados.length) {
  console.log("Sem parcelas em atraso em", hoje);
  process.exit(0);
}

const nPar = atrasados.reduce((a, d) => a + d.ps.length, 0);
const soma = atrasados.reduce((a, d) => a + d.ps.reduce((s, p) => s + p.valor, 0), 0);
const plural = (n, u, p) => `${n} ${n === 1 ? u : p}`;
const resumo = `${plural(nPar, "parcela", "parcelas")} em ${plural(atrasados.length, "devedor", "devedores")}`;

const texto =
  `Parcelas em atraso em ${bd(hoje)} (${resumo}, total ${brl(soma)}):\n\n` +
  atrasados.map(d =>
    `${d.nome} - proc. ${d.proc || "-"}\n` +
    d.ps.map(p => `  ${p.label}, venc. ${bd(p.due)}, ${brl(p.valor)} (${plural(dias(p.due), "dia", "dias")} de atraso)`).join("\n")
  ).join("\n\n");

const bloco = d => `
<table role="presentation" width="100%" style="margin:0 0 14px;border:1px solid #f0c9c8;border-left:4px solid #d6322f;border-radius:10px;background:#fffafa">
  <tr><td style="padding:12px 14px 6px">
    <div style="font-size:15px;font-weight:bold;color:#1c2430">${esc(d.nome)}</div>
    <div style="font-size:12px;color:#6b7686;margin-top:2px">Proc. ${esc(d.proc || "-")} &nbsp;|&nbsp; ${TIPOS[d.tipo] || ""}</div>
  </td></tr>
  ${d.ps.map(p => `<tr><td style="padding:6px 14px 8px;border-top:1px solid #f6e1e0">
    <table role="presentation" width="100%"><tr>
      <td style="font-size:13px;color:#1c2430"><b>${esc(p.label)}</b><br><span style="color:#6b7686;font-size:12px">venc. ${bd(p.due)}</span></td>
      <td align="right" style="font-size:14px;font-weight:bold;color:#1c2430">${brl(p.valor)}<br>
        <span style="display:inline-block;margin-top:3px;padding:2px 8px;border-radius:99px;background:#fdecec;color:#d6322f;font-size:11px;font-weight:bold">${plural(dias(p.due), "dia", "dias")} de atraso</span></td>
    </tr></table></td></tr>`).join("")}
</table>`;

const botao = process.env.APP_URL
  ? `<div style="text-align:center;margin:18px 0 4px"><a href="${esc(process.env.APP_URL)}" style="background:#2f4fd0;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-size:14px;font-weight:bold;display:inline-block">Abrir o app</a></div>`
  : "";

const html = `<div style="background:#f6f7f9;padding:24px 12px;font-family:Arial,Helvetica,sans-serif;color:#1c2430">
<table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e6e9ef;border-radius:16px;overflow:hidden">
  <tr><td style="background:#2f4fd0;padding:22px 24px;color:#fff">
    <div style="font-size:11px;letter-spacing:1.5px;opacity:.8">CONTROLE DE ACORDOS</div>
    <div style="font-size:22px;font-weight:bold;margin-top:4px">Parcelas em atraso</div>
    <div style="font-size:13px;opacity:.85;margin-top:4px">${bd(hoje)}</div>
  </td></tr>
  <tr><td style="padding:20px 24px">
    <p style="margin:0 0 16px;font-size:14px;line-height:1.5"><b>${resumo}</b> estão em atraso, somando <b style="color:#d6322f">${brl(soma)}</b>.</p>
    ${atrasados.map(bloco).join("")}
    ${botao}
  </td></tr>
  <tr><td style="padding:14px 24px;background:#f6f7f9;font-size:11px;color:#6b7686;text-align:center">
    Mensagem automática, enviada todos os dias às 8h quando há parcelas em atraso.
  </td></tr>
</table></div>`;

if (process.env.SMTP_USER && process.env.SMTP_PASS && process.env.EMAIL_TO) {
  const tr = nodemailer.createTransport({
    service: "gmail",
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
  });
  await tr.sendMail({
    from: `Controle de Acordos <${process.env.SMTP_USER}>`,
    to: process.env.EMAIL_TO,
    subject: `Acordos em atraso: ${resumo}`,
    text: texto,
    html,
  });
  console.log("E-mail enviado");
}
