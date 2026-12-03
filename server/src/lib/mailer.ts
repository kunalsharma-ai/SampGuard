import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config/index.js';
import { logger } from './logger.js';

let transport: Transporter | undefined;

function getTransport(): Transporter | undefined {
  const c = config();
  if (!c.SMTP_HOST) return undefined;
  transport ??= nodemailer.createTransport({
    host: c.SMTP_HOST,
    port: c.SMTP_PORT,
    secure: c.SMTP_PORT === 465,
    auth: c.SMTP_USER ? { user: c.SMTP_USER, pass: c.SMTP_PASS } : undefined,
  });
  return transport;
}

export interface Mail {
  to: string;
  subject: string;
  heading: string;
  lines: string[];
  action?: { label: string; url: string };
  footer?: string;
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

export function renderMail(m: Mail): { html: string; text: string } {
  const button = m.action
    ? `<p style="margin:28px 0"><a href="${escape(m.action.url)}" style="background:#4f46e5;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:600">${escape(m.action.label)}</a></p>
       <p style="color:#64748b;font-size:13px">If the button does not work, copy this link:<br>${escape(m.action.url)}</p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
  <table width="560" cellpadding="0" cellspacing="0" style="background:#fff;border-radius:12px;padding:32px">
  <tr><td><div style="font-size:20px;font-weight:700;color:#0f172a">SampGuard <span style="color:#64748b;font-weight:400;font-size:13px">by Sampledge</span></div>
  <h1 style="font-size:22px;color:#0f172a;margin:24px 0 12px">${escape(m.heading)}</h1>
  ${m.lines.map((l) => `<p style="color:#334155;font-size:15px;line-height:1.6;margin:0 0 12px">${escape(l)}</p>`).join('')}
  ${button}
  <p style="color:#94a3b8;font-size:12px;margin-top:28px">${escape(m.footer ?? 'This is an automated message from SampGuard. If you did not expect it, you can ignore it.')}</p>
  </td></tr></table></td></tr></table></body></html>`;
  const text = [m.heading, '', ...m.lines, '', m.action ? `${m.action.label}: ${m.action.url}` : '', '', m.footer ?? ''].join('\n');
  return { html, text };
}

export async function sendMail(m: Mail): Promise<void> {
  const t = getTransport();
  if (!t) {
    if (config().NODE_ENV === 'development') {
      // Development only: lets developers click the link without an SMTP server.
      logger.info({ to: m.to, subject: m.subject, devLink: m.action?.url }, 'SMTP not configured — email not sent (dev)');
    } else {
      logger.warn({ subject: m.subject }, 'SMTP not configured — email not sent');
    }
    return;
  }
  const { html, text } = renderMail(m);
  await t.sendMail({ from: config().MAIL_FROM, to: m.to, subject: m.subject, html, text });
}
