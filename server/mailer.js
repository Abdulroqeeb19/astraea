import fs from 'node:fs';
import path from 'node:path';

const outboxDir = () => path.join(process.env.DATA_DIR || 'data', 'outbox');

/**
 * Sends through Resend when RESEND_API_KEY is present. Without a key the message
 * is written to data/outbox/ instead, so the whole loop is testable offline and
 * nothing silently "succeeds".
 */
export async function send({ to, subject, html, text, headers = {} }) {
  const key = process.env.RESEND_API_KEY;

  if (!key) {
    fs.mkdirSync(outboxDir(), { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const safe = String(to).replace(/[^a-z0-9@._-]/gi, '_');
    const base = path.join(outboxDir(), `${stamp}-${safe}`);
    fs.writeFileSync(`${base}.html`, html);
    fs.writeFileSync(`${base}.txt`, `To: ${to}\nSubject: ${subject}\n\n${text}`);
    return { delivered: false, outbox: base };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: process.env.MAIL_FROM || 'Astraea <daily@astraea.example>',
      to: [to],
      subject,
      html,
      text,
      headers,
    }),
  });

  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`resend rejected the send (${res.status}): ${body.message || 'no message'}`);
  return { delivered: true, id: body.id };
}
