/**
 * Mail through Resend from a Worker. A Worker has no filesystem, so unlike the
 * local service there is no outbox fallback: without a key the send is refused
 * and the API answers with a configuration error instead of pretending.
 */
export async function sendMail(env, { to, subject, html, text, headers = {} }) {
  const key = env.RESEND_API_KEY;
  if (!key) throw new Error('RESEND_API_KEY is not set on this deployment');

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.MAIL_FROM || 'Astraea <daily@astraea.example>',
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
