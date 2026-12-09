/**
 * Render a playbook to a real PDF file, in the browser, with no server.
 *
 * jsPDF is loaded on demand so the ~350 kB it weighs never touches the first
 * paint. The document is laid out for A4, with page breaks, a footer and page
 * numbers, so a reading can be sent to a client as one attachment.
 */

const PAGE = { w: 210, h: 297, m: 16 };
const RIGHT = PAGE.w - PAGE.m;
const WIDTH = RIGHT - PAGE.m;
const BOTTOM = PAGE.h - 18;

const INK = [32, 30, 28];
const MUTED = [110, 104, 96];
const GOLD = [150, 116, 54];

/** jsPDF's built-in fonts are WinAnsi; fold typographic punctuation to ASCII. */
const clean = (s) => String(s ?? '')
  .replace(/[\u2018\u2019]/g, "'")
  .replace(/[\u201C\u201D]/g, '"')
  .replace(/[\u2013\u2014]/g, '-')
  .replace(/\u2026/g, '...');

const slug = (s) => clean(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'chart';

/**
 * @param {object} args
 * @param {object} args.profile  The birth profile the chart belongs to.
 * @param {string} args.born     The formatted birth line.
 * @param {object} args.data     The result of buildPlaybook().
 * @param {string} [args.generated] ISO date the PDF was made.
 */
export async function buildPlaybookPdf({ profile, born, data, generated }) {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = PAGE.m + 6;

  const set = (rgb) => doc.setTextColor(rgb[0], rgb[1], rgb[2]);

  const newPage = () => {
    doc.addPage();
    y = PAGE.m + 6;
  };
  const ensure = (h) => {
    if (y + h > BOTTOM) newPage();
  };

  const para = (text, size, rgb, gap = 1.6, lead = 1.45) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(size);
    set(rgb);
    const lines = doc.splitTextToSize(clean(text), WIDTH);
    const lh = (size * lead) / 2.83465;
    for (const l of lines) {
      ensure(lh);
      doc.text(l, PAGE.m, y);
      y += lh;
    }
    y += gap;
  };

  const heading = (text) => {
    ensure(14);
    y += 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12.5);
    set(INK);
    doc.text(clean(text), PAGE.m, y);
    y += 2.4;
    doc.setDrawColor(210, 200, 180);
    doc.setLineWidth(0.3);
    doc.line(PAGE.m, y, RIGHT, y);
    y += 5.5;
  };

  /* Header ---------------------------------------------------------- */
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setCharSpace(0.9);
  set(GOLD);
  doc.text('COSMORYTH  |  COSMIC PLAYBOOK', PAGE.m, y);
  doc.setCharSpace(0);
  y += 10;

  doc.setFontSize(22);
  set(INK);
  doc.text(clean(profile.name || 'Your chart'), PAGE.m, y);
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  set(MUTED);
  doc.text(clean(born), PAGE.m, y);
  y += 4.6;
  if (profile.place) {
    doc.text(clean(`${profile.place}${profile.timeUnknown ? ' | birth time unknown, cast for noon' : ''}`), PAGE.m, y);
    y += 4.6;
  }

  y += 2;
  doc.setDrawColor(210, 200, 180);
  doc.setLineWidth(0.3);
  doc.line(PAGE.m, y, RIGHT, y);
  y += 6;

  para('Every placement and every alignment in this chart, with what to do and what to leave alone while it is being triggered.', 9.5, MUTED, 2);

  /* Five rules ------------------------------------------------------ */
  heading('Five rules that hold');
  data.rules.forEach((rule, i) => {
    ensure(12);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    set(GOLD);
    doc.text(`${i + 1}.`, PAGE.m, y);
    doc.setFont('helvetica', 'normal');
    set(INK);
    const lines = doc.splitTextToSize(clean(rule), WIDTH - 6);
    const lh = (9.5 * 1.45) / 2.83465;
    lines.forEach((l, k) => {
      if (k > 0) ensure(lh);
      doc.text(l, PAGE.m + 6, y);
      y += lh;
    });
    y += 2.6;
  });

  /* Placements ------------------------------------------------------ */
  heading('Placements');
  for (const p of data.placements) {
    ensure(34);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    set(INK);
    doc.text(clean(`${p.name} in ${p.signName}`), PAGE.m, y);
    y += 4.4;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    set(MUTED);
    doc.text(clean(p.pos), PAGE.m, y);
    y += 5;

    para(p.reading, 9.5, INK, 1.4);
    para(p.gift, 8.5, MUTED, 1.6);

    if (p.now.length) {
      para(`Triggered now: ${p.now.join(', ')}`, 8.5, GOLD, 1.6);
    }

    const doText = p.do.map((d) => `- ${d}`).join('\n');
    const dontText = p.dont.map((d) => `- ${d}`).join('\n');
    ensure(10);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    set(INK);
    doc.text('Do', PAGE.m, y);
    doc.text("Don't", PAGE.m + WIDTH / 2, y);
    y += 4.2;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    set(MUTED);
    const doLines = doc.splitTextToSize(clean(doText), WIDTH / 2 - 4);
    const dontLines = doc.splitTextToSize(clean(dontText), WIDTH / 2 - 4);
    const lh = (8.5 * 1.4) / 2.83465;
    const rows = Math.max(doLines.length, dontLines.length);
    for (let i = 0; i < rows; i += 1) {
      ensure(lh);
      if (doLines[i]) doc.text(doLines[i], PAGE.m, y);
      if (dontLines[i]) doc.text(dontLines[i], PAGE.m + WIDTH / 2, y);
      y += lh;
    }
    y += 5;
  }

  /* Aspects --------------------------------------------------------- */
  heading('Your aspects');
  for (const a of data.aspects) {
    ensure(26);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    set(INK);
    doc.text(clean(a.name), PAGE.m, y);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    set(MUTED);
    doc.text(clean(a.orb), RIGHT, y, { align: 'right' });
    y += 4.4;

    para(a.line, 9, INK, 1.2);
    para(`Gift: ${a.gift}  Cost: ${a.friction}.`, 8.5, MUTED, 1.2);
    para(`Do: ${a.do}  Don't: ${a.dont}.`, 8.5, MUTED, 3.2);
  }

  /* Footer and page numbers ----------------------------------------- */
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    doc.setDrawColor(210, 200, 180);
    doc.setLineWidth(0.3);
    doc.line(PAGE.m, PAGE.h - 14, RIGHT, PAGE.h - 14);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    set(MUTED);
    doc.text('COSMORYTH | natal intelligence', PAGE.m, PAGE.h - 9);
    doc.text(`Page ${i} of ${pages}`, RIGHT, PAGE.h - 9, { align: 'right' });
    if (i === pages) {
      doc.setFontSize(7);
      doc.text(`Generated ${clean(generated || new Date().toISOString().slice(0, 10))} | a timing tool, not a verdict.`, PAGE.m, PAGE.h - 5.5);
    }
  }

  doc.setProperties({
    title: `Cosmoryth playbook - ${clean(profile.name || 'chart')}`,
    subject: 'Natal chart playbook',
    creator: 'Cosmoryth',
  });

  return doc;
}

/** Build the PDF and hand it to the browser as a download. */
export async function downloadPlaybookPdf(args) {
  const doc = await buildPlaybookPdf(args);
  doc.save(`cosmoryth-playbook-${slug(args.profile?.name)}.pdf`);
}
