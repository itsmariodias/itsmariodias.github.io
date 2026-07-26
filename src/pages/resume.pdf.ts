import type { APIRoute } from 'astro';
import PDFDocument from 'pdfkit';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resume } from '../profile/resume';
import { publications } from '../profile/projects';

// Build-time resume PDF at /resume.pdf (linked from the About page).
// Rendered with pdfkit from the same data as the site, so it can't drift.
// Layout mirrors the long-standing CV: centered header, black text,
// ruled section headings, bold entry titles with right-aligned dates.

const require = createRequire(import.meta.url);
const inter = (file: string) =>
  readFileSync(require.resolve(`@fontsource/inter/files/inter-latin-${file}.woff`));

const BLACK = '#000000';
const MARGIN = 36;
const BODY = 10.5;
const DATE_W = 90; // reserved for the right-aligned period column

const display = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

export const GET: APIRoute = async () => {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 40, bottom: 42, left: MARGIN, right: MARGIN },
    info: { Title: `${resume.name} - Resume`, Author: resume.name },
  });
  doc.registerFont('sans', inter('400-normal'));
  doc.registerFont('sans-bold', inter('700-normal'));
  doc.registerFont('sans-italic', inter('400-italic'));

  const chunks: Buffer[] = [];
  doc.on('data', (c) => chunks.push(c));
  const rendered = new Promise<Buffer>((resolve) =>
    doc.on('end', () => resolve(Buffer.concat(chunks))),
  );

  const CW = doc.page.width - MARGIN * 2;
  const ensureSpace = (h: number) => {
    if (doc.y + h > doc.page.height - doc.page.margins.bottom) doc.addPage();
  };

  // Sentence-case heading with a full-width rule directly beneath it.
  const section = (label: string) => {
    ensureSpace(90);
    doc.y += 13;
    doc.font('sans').fontSize(14).fillColor(BLACK).text(label, MARGIN, doc.y);
    doc.y += 3;
    doc.moveTo(MARGIN, doc.y).lineTo(MARGIN + CW, doc.y).lineWidth(0.75).strokeColor(BLACK).stroke();
    doc.y += 12;
  };

  // Bold title (with optional regular continuation) and a right-aligned date.
  const entryHeader = (boldPart: string, regularPart: string | null, right: string) => {
    ensureSpace(40);
    const y = doc.y;
    doc
      .font('sans-bold')
      .fontSize(BODY)
      .fillColor(BLACK)
      .text(boldPart, MARGIN, y, { width: CW - DATE_W, continued: !!regularPart });
    if (regularPart) doc.font('sans').text(regularPart);
    const after = doc.y;
    doc.font('sans').fontSize(BODY).text(right, MARGIN, y, { width: CW, align: 'right' });
    doc.y = Math.max(after, doc.y);
    doc.x = MARGIN;
  };

  const bullet = (text: string) => {
    ensureSpace(26);
    const y = doc.y;
    doc.circle(MARGIN + 9, y + 5.4, 2.1).fill(BLACK);
    doc
      .font('sans')
      .fontSize(BODY)
      .fillColor(BLACK)
      .text(text, MARGIN + 20, y, { width: CW - 20, lineGap: 1.6 });
    doc.x = MARGIN;
    doc.y += 2.5;
  };

  // Centered contact line of "text | text | ..." segments, each hyperlinked.
  const contactLine = (items: { text: string; url: string }[]) => {
    const sep = ' | ';
    doc.font('sans').fontSize(BODY).fillColor(BLACK);
    const total = items.reduce(
      (w, c, i) => w + doc.widthOfString(c.text) + (i ? doc.widthOfString(sep) : 0),
      0,
    );
    let x = MARGIN + (CW - total) / 2;
    const y = doc.y;
    items.forEach((c, i) => {
      if (i) {
        doc.text(sep, x, y, { lineBreak: false });
        x += doc.widthOfString(sep);
      }
      // pdfkit emits a NaN-sized annotation for `link` with lineBreak: false,
      // so place the annotation rect by hand.
      doc.text(c.text, x, y, { lineBreak: false });
      const w = doc.widthOfString(c.text);
      doc.link(x, y, w, doc.currentLineHeight(), c.url);
      x += w;
    });
    doc.x = MARGIN;
    doc.y = y + doc.currentLineHeight() + 2;
  };

  // Header
  doc.font('sans').fontSize(26).fillColor(BLACK).text(resume.name, MARGIN, doc.y, {
    width: CW,
    align: 'center',
  });
  doc.y += 4;
  const socialLinks = ['LinkedIn', 'GitHub']
    .map((label) => resume.socials.find((s) => s.label === label))
    .filter((s) => s !== undefined);
  contactLine([
    { text: resume.email, url: `mailto:${resume.email}` },
    ...socialLinks.map((s) => ({ text: display(s.url), url: s.url })),
  ]);

  // Education: university degrees only; school certificates stay web-only.
  section('Education');
  const degrees = resume.education.filter((e) => !e.qualification.endsWith('Certificate'));
  degrees.forEach((e, i) => {
    entryHeader(e.qualification, e.affiliation ? `, ${e.affiliation}` : null, e.period);
    doc.font('sans').fontSize(BODY).text(e.institution, MARGIN, doc.y + 1, { width: CW });
    if (e.result) doc.font('sans-bold').text(e.result, MARGIN, doc.y + 1);
    if (i < degrees.length - 1) doc.y += 9;
  });

  // Work Experience
  section('Work Experience');
  resume.experience.forEach((job, i) => {
    entryHeader(job.role, null, job.period);
    doc.font('sans').fontSize(BODY).text(`${job.org} – ${job.location}`, MARGIN, doc.y + 1);
    doc.y += 3;
    for (const b of job.bullets) bullet(b);
    if (i < resume.experience.length - 1) doc.y += 7;
  });

  // Research & Publications
  section('Research & Publications');
  publications.forEach((p, i) => {
    ensureSpace(70);
    const m = p.authors.match(/^([^,]+, [A-Z]\.),\s*(.*)$/);
    doc.font('sans-bold').fontSize(BODY).fillColor(BLACK);
    if (m) {
      doc.text(`${m[1]}, `, MARGIN, doc.y, { continued: true });
      doc.font('sans').text(m[2]);
    } else {
      doc.font('sans').text(p.authors, MARGIN, doc.y, { width: CW });
    }
    doc.font('sans-italic').text(`${p.title}.`, MARGIN, doc.y, { width: CW });
    doc.font('sans').text(`${p.venue}, ${p.year}.`, MARGIN, doc.y, { width: CW });
    doc.text('DOI: ', MARGIN, doc.y, { continued: true });
    doc.text(p.doi, { link: p.doi });
    if (i < publications.length - 1) doc.y += 9;
  });

  // Technical Skills
  section('Technical Skills');
  for (const [category, items] of Object.entries(resume.skills)) {
    ensureSpace(18);
    doc
      .font('sans-bold')
      .fontSize(BODY)
      .fillColor(BLACK)
      .text(`${category}: `, MARGIN, doc.y, { width: CW, continued: true });
    doc.font('sans').text(items.join(', '));
    doc.y += 1.5;
  }

  // Awards
  section('Awards');
  resume.awards.forEach((a, i) => {
    ensureSpace(34);
    doc
      .font('sans-bold')
      .fontSize(BODY)
      .fillColor(BLACK)
      .text(a.title, MARGIN, doc.y, { width: CW, continued: true });
    doc.font('sans').text(` – ${a.issuer}, ${a.year}`);
    if (a.note) doc.font('sans').text(a.note, MARGIN, doc.y + 1, { width: CW });
    if (i < resume.awards.length - 1) doc.y += 9;
  });

  // Certifications
  section('Certifications');
  for (const c of resume.certifications.slice(0, 4)) {
    ensureSpace(18);
    doc
      .font('sans')
      .fontSize(BODY)
      .fillColor(BLACK)
      .text(c.title, MARGIN, doc.y, { width: CW, continued: true, link: c.url });
    doc.text(` – ${c.issuer}, ${c.year}`, { link: null as unknown as string });
    doc.y += 2;
  }

  doc.end();
  const pdf = await rendered;
  const filename = 'Mario Dias - Resume.pdf';
  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
};
