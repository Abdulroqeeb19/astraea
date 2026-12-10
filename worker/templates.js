/* Email templates. Deliberately table-based and inline-styled: mail clients
   ignore stylesheets, flexbox and half of what the app itself uses. */

const PALETTE = {
  green: { ink: '#58c993', bg: '#0d1a16', edge: '#1d3d33' },
  yellow: { ink: '#e2b455', bg: '#1a1710', edge: '#3d3420' },
  red: { ink: '#e06f6f', bg: '#1a1012', edge: '#3d2226' },
};

const INK = '#e8eaf2';
const MUTED = '#9aa0b8';
const GOLD = '#7c3aed';
const GOLD2 = '#a78bfa';
const BG = '#0a0e1f';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const DOW = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function shortDate(d) {
  return `${DOW[d.getDay()].slice(0, 3)} ${d.getDate()} ${MON[d.getMonth()]}`;
}

function shell({ preheader, body, unsubUrl, footer }) {
  return `<!doctype html><html><body style="margin:0;padding:0;background:${BG}">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${BG}">
<tr><td align="center" style="padding:28px 14px 34px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#0b0912;border:1px solid #241f31;border-radius:14px">
    <tr><td style="padding:26px 28px 0">
      <div style="font-family:Inter,sans-serif;font-size:13px;letter-spacing:.34em;color:${GOLD2}">COSMORYTH</div>
    </td></tr>
    <tr><td style="padding:18px 28px 28px">${body}</td></tr>
    <tr><td style="padding:0 28px 26px;border-top:1px solid #1c1827">
      <p style="margin:16px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:11px;line-height:1.7;color:${MUTED}">
        ${footer || `You asked for one email each morning with the day's colour.
        <a href="${esc(unsubUrl)}" style="color:${MUTED};text-decoration:underline">Unsubscribe</a> in one click.`}
      </p>
    </td></tr>
  </table>
</td></tr></table></body></html>`;
}

export function digestEmail({ day, reason, profile, appUrl, unsubUrl }) {
  const p = PALETTE[day.color] || PALETTE.yellow;
  const subject = `${shortDate(day.date)}: ${day.label} ${day.score}`;
  const moonLine = `Moon in ${day.moon.signName}, ${day.moon.phase}, ${Math.round(day.moon.illum * 100)}% lit`;
  const firstName = String(profile?.name || '').trim().split(/\s+/)[0];

  const body = `
    <div style="font-family:Helvetica,Arial,sans-serif;font-size:11px;letter-spacing:.2em;text-transform:uppercase;color:${MUTED};margin-bottom:10px">
      ${esc(shortDate(day.date))}${firstName ? `, for ${esc(firstName)}` : ''}
    </div>
    <div style="background:${p.bg};border:1px solid ${p.edge};border-radius:10px;padding:20px 22px">
      <div style="font-family:Inter,sans-serif;font-size:28px;line-height:1.1;color:${p.ink};text-transform:capitalize">${esc(day.label)}</div>
      <div style="font-family:Helvetica,Arial,sans-serif;font-size:12px;color:${INK};opacity:.8;margin-top:6px">${day.score} out of 100${day.sub ? `. ${esc(day.sub)}` : ''}</div>
    </div>

    ${reason ? `
    <div style="margin-top:22px;font-family:Helvetica,Arial,sans-serif;font-size:9.5px;letter-spacing:.22em;text-transform:uppercase;color:${MUTED}">Why this score</div>
    <p style="margin:8px 0 0;font-family:Inter,sans-serif;font-size:16px;line-height:1.65;color:${INK}">${esc(reason.text)}</p>` : ''}

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:22px">
      <tr>
        <td width="50%" valign="top" style="padding-right:10px">
          <div style="font-family:Helvetica,Arial,sans-serif;font-size:9.5px;letter-spacing:.22em;text-transform:uppercase;color:${p.ink}">Do</div>
          <p style="margin:6px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:${INK}">${esc(day.do?.[0] || '')}</p>
        </td>
        <td width="50%" valign="top" style="padding-left:10px">
          <div style="font-family:Helvetica,Arial,sans-serif;font-size:9.5px;letter-spacing:.22em;text-transform:uppercase;color:${MUTED}">Don't</div>
          <p style="margin:6px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:${MUTED}">${esc(day.dont?.[0] || '')}</p>
        </td>
      </tr>
    </table>

    <p style="margin:22px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:11.5px;letter-spacing:.04em;color:${MUTED}">${esc(moonLine)}</p>

    <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px">
      <tr><td style="border-radius:8px;background:${GOLD}">
        <a href="${esc(appUrl)}" style="display:inline-block;padding:11px 20px;font-family:Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:.06em;color:#fff;text-decoration:none">Open your calendar</a>
      </td></tr>
    </table>`;

  const text = [
    `COSMORYTH: ${shortDate(day.date)}`,
    ``,
    `${day.label.toUpperCase()} ${day.score}/100`,
    day.sub || '',
    ``,
    reason ? `Why this score: ${reason.text}` : '',
    ``,
    `Do: ${day.do?.[0] || ''}`,
    `Don't: ${day.dont?.[0] || ''}`,
    ``,
    moonLine,
    ``,
    `Open your calendar: ${appUrl}`,
    ``,
    `Unsubscribe: ${unsubUrl}`,
  ].filter((l) => l !== undefined).join('\n');

  return { subject, html: shell({ preheader: `${day.label}: ${reason ? reason.text : day.sub}`, body, unsubUrl }), text };
}

export function confirmEmail({ confirmUrl, appUrl }) {
  const body = `
    <p style="margin:0 0 14px;font-family:Inter,sans-serif;font-size:22px;color:${INK}">Confirm your email address</p>
    <p style="margin:0 0 22px;font-family:Helvetica,Arial,sans-serif;font-size:13.5px;line-height:1.7;color:${MUTED}">
      Confirm your address and tomorrow morning you will get the day's colour, the score, and the single strongest reason behind it. One email a day, at 06:00 your local time.
    </p>
    <table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="border-radius:8px;background:${GOLD}">
      <a href="${esc(confirmUrl)}" style="display:inline-block;padding:12px 22px;font-family:Helvetica,Arial,sans-serif;font-size:12.5px;letter-spacing:.06em;color:#fff;text-decoration:none">Confirm my email</a>
    </td></tr></table>
    <p style="margin:22px 0 0;font-family:Helvetica,Arial,sans-serif;font-size:11px;line-height:1.7;color:${MUTED}">
      If this was not you, ignore this message and nothing further will be sent.
    </p>`;
  return {
    subject: 'Confirm your daily colour',
    html: shell({ preheader: 'Confirm your address to start the daily email.', body, unsubUrl: appUrl }),
    text: `Confirm your daily colour: ${confirmUrl}\n\nIf this was not you, ignore this message.`,
  };
}

/** The owner's alert when a buyer files a direct bank transfer claim. */
export function claimEmail({ payerName, featureLabel, amountLabel, transferRef, chartKey, note, createdAt, appUrl }) {
  const subject = `Bank transfer to confirm: ${amountLabel} from ${payerName}`;
  const when = String(createdAt || '').slice(0, 10);
  const rows = [
    ['Payer', payerName],
    ['Feature', featureLabel],
    ['Amount', amountLabel],
    ['Reference', transferRef],
    ['Chart', chartKey],
    ['Filed', when],
  ].filter(([, value]) => value);

  const body = `
    <div style="font-family:Helvetica,Arial,sans-serif;font-size:10px;letter-spacing:.22em;text-transform:uppercase;color:${MUTED};margin-bottom:10px">A bank transfer claim is waiting</div>
    <div style="font-family:Inter,sans-serif;font-size:26px;line-height:1.2;color:${INK}">${esc(amountLabel)} from ${esc(payerName)}</div>
    <p style="margin:10px 0 20px;font-family:Helvetica,Arial,sans-serif;font-size:13px;line-height:1.7;color:${MUTED}">
      Somebody says they sent ${esc(amountLabel)} for ${esc(featureLabel)}. Check the reference against your bank statement before you approve it.
    </p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #241f31;border-radius:10px">
      ${rows.map(([key, value]) => `<tr>
        <td style="padding:8px 14px;width:34%;border-bottom:1px solid #1c1827;font-family:Helvetica,Arial,sans-serif;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:${MUTED}">${esc(key)}</td>
        <td style="padding:8px 14px;border-bottom:1px solid #1c1827;font-family:Helvetica,Arial,sans-serif;font-size:13px;color:${INK};overflow-wrap:anywhere">${esc(value)}</td>
      </tr>`).join('')}
    </table>
    ${note ? `<p style="margin:18px 0 0;font-family:Inter,sans-serif;font-size:15px;line-height:1.6;color:${INK}">${esc(note)}</p>` : ''}
    <table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:24px"><tr><td style="border-radius:8px;background:${GOLD}">
      <a href="${esc(appUrl)}" style="display:inline-block;padding:11px 20px;font-family:Helvetica,Arial,sans-serif;font-size:12px;letter-spacing:.06em;color:#fff;text-decoration:none">Open the owner menu</a>
    </td></tr></table>`;

  const text = [
    `${amountLabel} from ${payerName}`,
    `Feature: ${featureLabel}`,
    `Reference: ${transferRef}`,
    chartKey ? `Chart: ${chartKey}` : '',
    when ? `Filed: ${when}` : '',
    note ? `Note: ${note}` : '',
    '',
    `Check it against your bank statement, then approve it from ${appUrl}`,
  ].filter((line) => line !== '').join('\n');

  return {
    subject,
    html: shell({
      preheader: `Confirm ${amountLabel} from ${payerName} against your statement.`,
      body,
      footer: 'A buyer filed a bank transfer claim on Cosmoryth. Approve or decline it from the owner menu.',
    }),
    text,
  };
}

function page(title, body, appUrl) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" /><title>${esc(title)} | Cosmoryth</title></head>
<body style="margin:0;background:${BG};color:${INK};font-family:Helvetica,Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px">
<div style="max-width:440px;text-align:center">
  <div style="font-family:Inter,sans-serif;font-size:12px;letter-spacing:.34em;color:${GOLD2};margin-bottom:22px">COSMORYTH</div>
  <h1 style="font-family:Inter,sans-serif;font-weight:400;font-size:26px;margin:0 0 12px">${esc(title)}</h1>
  <p style="font-size:14px;line-height:1.7;color:${MUTED};margin:0 0 26px">${body}</p>
  <a href="${esc(appUrl)}" style="color:${GOLD2};font-size:13px">Open your calendar</a>
</div></body></html>`;
}

export function alreadySubscribedEmail({ appUrl }) {
  const body = `
    <p style="margin:0 0 14px;font-family:Inter,sans-serif;font-size:22px;color:${INK}">You are already subscribed</p>
    <p style="margin:0 0 22px;font-family:Helvetica,Arial,sans-serif;font-size:13.5px;line-height:1.7;color:${MUTED}">
      This address already receives Cosmoryth's daily colour. No second signup was needed, so nothing changed.
    </p>
    <p style="margin:0 0 0;font-family:Helvetica,Arial,sans-serif;font-size:11px;line-height:1.7;color:${MUTED}">
      If this was not you, you can stop the mail in one click.
    </p>`;
  return {
    subject: 'You are already subscribed to Cosmoryth',
    html: shell({ preheader: 'This address already receives the daily email.', body, unsubUrl: appUrl }),
    text: `This address already receives Cosmoryth's daily email.\n\nUnsubscribe: ${appUrl}`,
  };
}

export const confirmPage = (appUrl) => page('You are confirmed', 'Your first colour arrives tomorrow at 06:00 your local time. You can stop it any time from the link in the email.', appUrl);
export const unsubscribePage = (appUrl) => page('You are unsubscribed', 'No more daily emails. Your chart is still there whenever you want it.', appUrl);

/* The GET landing page, which changes nothing: a mail scanner that opens the
   link sees a question, not an unsubscribe. The button posts the token back to
   the same route, which is where the state changes. */
export const unsubscribeConfirmPage = ({ appUrl, token }) => `<!doctype html><html lang="en"><head><meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" /><title>Unsubscribe | Cosmoryth</title></head>
<body style="margin:0;background:${BG};color:${INK};font-family:Helvetica,Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;padding:24px">
<div style="max-width:440px;text-align:center">
  <div style="font-family:Inter,sans-serif;font-size:12px;letter-spacing:.34em;color:${GOLD2};margin-bottom:22px">COSMORYTH</div>
  <h1 style="font-family:Inter,sans-serif;font-weight:400;font-size:26px;margin:0 0 12px">Stop the daily email?</h1>
  <p style="font-size:14px;line-height:1.7;color:${MUTED};margin:0 0 26px">One click and no more messages. Your chart stays in your browser.</p>
  <form method="post" action="/api/unsubscribe" style="margin:0 0 22px">
    <input type="hidden" name="t" value="${esc(token)}" />
    <button type="submit" style="display:inline-block;padding:12px 22px;border:0;border-radius:8px;background:${GOLD};color:#fff;font-family:Helvetica,Arial,sans-serif;font-size:12.5px;letter-spacing:.06em;cursor:pointer">Unsubscribe me</button>
  </form>
  <a href="${esc(appUrl)}" style="color:${GOLD2};font-size:13px">Keep the email</a>
</div></body></html>`;
export const invalidPage = (appUrl) => page('That link has expired', 'Ask for a new confirmation from the calendar page and it will arrive shortly.', appUrl);
