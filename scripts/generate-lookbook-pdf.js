/**
 * NAVA CREATIONS — Bridal Edit 2026 Lookbook PDF Generator
 * Produces a valid multi-page PDF 1.4 document at apps/web/public/nava-bridal-edit-2026.pdf
 * without external binary dependencies.
 */

const fs = require('fs');
const path = require('path');

function escapePdfText(str) {
  return String(str)
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .replace(/[^\x20-\x7E]/g, ' ');
}

function buildTextOps(lines) {
  const ops = [];
  for (const item of lines) {
    const font = item.font || 'F1';
    const size = item.size || 11;
    const x = item.x ?? 56;
    const y = item.y ?? 750;
    const r = item.color?.[0] ?? 0.14;
    const g = item.color?.[1] ?? 0.11;
    const b = item.color?.[2] ?? 0.11;
    ops.push(`BT /${font} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 1 0 0 1 ${x} ${y} Tm (${escapePdfText(item.text)}) Tj ET`);
  }
  return ops.join('\n');
}

function generatePdfBuffer() {
  const page1Stream = [
    // Deep maroon header banner
    '0.290 0.082 0.145 rg 0 655 595 187 re f',
    // Gold rule under header
    '0.741 0.569 0.220 rg 48 648 499 2 re f',
    // Soft ivory card for sizing
    '0.980 0.969 0.949 rg 48 280 499 340 re f',
    '0.840 0.770 0.650 RG 0.8 w 48 280 499 340 re S',
    // Footer band
    '0.290 0.082 0.145 rg 0 0 595 64 re f',
    buildTextOps([
      { font: 'F2', size: 10, x: 56, y: 805, color: [0.89, 0.79, 0.56], text: 'NAVA CREATIONS  |  BENGALURU ATELIER' },
      { font: 'F2', size: 26, x: 56, y: 760, color: [1, 1, 1], text: 'Bridal Edit 2026 Lookbook' },
      { font: 'F1', size: 13, x: 56, y: 732, color: [0.95, 0.89, 0.78], text: 'Heirloom Trousseau Guide & Bespoke Bangle Collection' },
      { font: 'F1', size: 10.5, x: 56, y: 696, color: [0.92, 0.90, 0.88], text: 'Custom-sized handcrafted bangles, Jadau Kundan kadas & curated return gifts.' },
      { font: 'F1', size: 10, x: 56, y: 676, color: [0.89, 0.79, 0.56], text: 'Crafted in Bengaluru  |  Pan-India Dispatch  |  Free 7-Day Size Exchange' },

      { font: 'F2', size: 15, x: 64, y: 590, color: [0.29, 0.08, 0.145], text: '2026 Bridal Trousseau Highlights' },
      { font: 'F2', size: 11.5, x: 64, y: 558, color: [0.15, 0.12, 0.12], text: 'I. Regal Kundan Bridal Chuda & Kada Sets' },
      { font: 'F1', size: 10.5, x: 64, y: 540, color: [0.30, 0.27, 0.26], text: 'Hand-set faceted Kundan motifs paired with rich velvet and silk-thread bangles.' },

      { font: 'F2', size: 11.5, x: 64, y: 506, color: [0.15, 0.12, 0.12], text: 'II. Temple Nakshi & Kemp Heirloom Kadas' },
      { font: 'F1', size: 10.5, x: 64, y: 488, color: [0.30, 0.27, 0.26], text: 'Sculpted temple motifs in antique gold finish, tailored in sizes 2.2 to 2.10.' },

      { font: 'F2', size: 11.5, x: 64, y: 454, color: [0.15, 0.12, 0.12], text: 'III. Silk-Thread Wedding & Sangeet Favours' },
      { font: 'F1', size: 10.5, x: 64, y: 436, color: [0.30, 0.27, 0.26], text: 'Colour-matched silk-wrapped sets packaged individually in keepsake gift boxes.' },

      { font: 'F2', size: 11.5, x: 64, y: 402, color: [0.15, 0.12, 0.12], text: 'IV. Floral Jadas, Matha Patti & Haldi Accents' },
      { font: 'F1', size: 10.5, x: 64, y: 384, color: [0.30, 0.27, 0.26], text: 'Lightweight pearl hairpins, chotis, and festive yellow-ivory bangle stacks.' },

      { font: 'F1', size: 10, x: 64, y: 318, color: [0.42, 0.34, 0.20], text: 'Note: Custom bridal orders are handcrafted over 7-14 business days; in-stock' },
      { font: 'F1', size: 10, x: 64, y: 303, color: [0.42, 0.34, 0.20], text: 'pieces dispatch within 4 business days from our Bengaluru studio.' },

      { font: 'F2', size: 13, x: 56, y: 230, color: [0.29, 0.08, 0.145], text: 'Book a Personal Bridal Styling Session' },
      { font: 'F1', size: 10.5, x: 56, y: 208, color: [0.22, 0.20, 0.20], text: 'Share photos of your bridal saree or lehenga for exact silk-thread colour matching.' },
      { font: 'F1', size: 10.5, x: 56, y: 186, color: [0.22, 0.20, 0.20], text: 'WhatsApp Concierge: +91 72046 28513   |   Studio Consultation: +91 63612 00493' },
      { font: 'F1', size: 10.5, x: 56, y: 164, color: [0.22, 0.20, 0.20], text: 'Hours: Mon - Sat, 10:00 AM - 7:30 PM IST   |   Sunday: By Bridal Appointment' },
      { font: 'F1', size: 10.5, x: 56, y: 142, color: [0.22, 0.20, 0.20], text: 'Instagram: @nava__creationsss   |   Web: https://navacreations.com' },

      { font: 'F1', size: 9.5, x: 56, y: 28, color: [0.95, 0.90, 0.82], text: 'NAVA CREATIONS Bengaluru  |  Bridal Edit 2026 Lookbook  |  Page 1 of 2' },
    ]),
  ].join('\n');

  const page2Stream = [
    '0.290 0.082 0.145 rg 0 770 595 72 re f',
    '0.980 0.969 0.949 rg 48 425 499 310 re f',
    '0.840 0.770 0.650 RG 0.8 w 48 425 499 310 re S',
    '0.290 0.082 0.145 rg 0 0 595 64 re f',
    buildTextOps([
      { font: 'F2', size: 18, x: 56, y: 798, color: [1, 1, 1], text: 'Indian Bangle Sizing & Atelier Care Guide' },

      { font: 'F2', size: 13.5, x: 64, y: 706, color: [0.29, 0.08, 0.145], text: 'Standard Indian Bangle Size Chart (2.2 - 2.10)' },
      { font: 'F2', size: 10, x: 64, y: 676, color: [0.20, 0.17, 0.16], text: 'Size          Inner Diameter          Circumference          Typical Fit Guide' },
      { font: 'F1', size: 10.5, x: 64, y: 648, color: [0.25, 0.22, 0.22], text: '2.2            54.0 mm (2.125 in)       ~17.0 cm               Petite / Narrow Knuckles' },
      { font: 'F1', size: 10.5, x: 64, y: 622, color: [0.25, 0.22, 0.22], text: '2.4            57.2 mm (2.250 in)       ~18.0 cm               Medium-Small Wrist' },
      { font: 'F1', size: 10.5, x: 64, y: 596, color: [0.25, 0.22, 0.22], text: '2.6            60.3 mm (2.375 in)       ~19.0 cm               Standard Most Common Bridal Fit' },
      { font: 'F1', size: 10.5, x: 64, y: 570, color: [0.25, 0.22, 0.22], text: '2.8            63.5 mm (2.500 in)       ~20.0 cm               Medium-Large Wrist' },
      { font: 'F1', size: 10.5, x: 64, y: 544, color: [0.25, 0.22, 0.22], text: '2.10           66.7 mm (2.625 in)       ~21.0 cm               Extended / Statement Fit' },
      { font: 'F1', size: 10, x: 64, y: 492, color: [0.42, 0.22, 0.22], text: 'Tip: Between two sizes? Pick the larger size so the bangle glides comfortably over your knuckles.' },
      { font: 'F1', size: 10, x: 64, y: 468, color: [0.20, 0.40, 0.28], text: 'Free 7-day size exchange on unworn bangles with original keepsake box intact.' },

      { font: 'F2', size: 13.5, x: 56, y: 375, color: [0.29, 0.08, 0.145], text: 'Heirloom Finish & Care Checklist' },
      { font: 'F1', size: 10.5, x: 56, y: 348, color: [0.24, 0.21, 0.20], text: '1. Wear bangles after applying perfume, hairspray, or lotion so lacquer stays bright.' },
      { font: 'F1', size: 10.5, x: 56, y: 326, color: [0.24, 0.21, 0.20], text: '2. Wipe gently with a soft dry muslin cloth after each celebration.' },
      { font: 'F1', size: 10.5, x: 56, y: 304, color: [0.24, 0.21, 0.20], text: '3. Store flat inside your cushioned NAVA keepsake box away from moisture.' },

      { font: 'F2', size: 13.5, x: 56, y: 245, color: [0.29, 0.08, 0.145], text: 'Corporate & Wedding Bulk Gifting (10 - 500+ Boxes)' },
      { font: 'F1', size: 10.5, x: 56, y: 220, color: [0.24, 0.21, 0.20], text: 'Custom mixed-size assortments (2.4, 2.6, 2.8) and GST/Proforma quotes available at:' },
      { font: 'F1', size: 10.5, x: 56, y: 200, color: [0.24, 0.21, 0.20], text: 'https://navacreations.com/corporate-gifting   |   WhatsApp: +91 72046 28513' },

      { font: 'F1', size: 9.5, x: 56, y: 28, color: [0.95, 0.90, 0.82], text: 'NAVA CREATIONS Bengaluru  |  Bridal Edit 2026 Lookbook  |  Page 2 of 2' },
    ]),
  ].join('\n');

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 7 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 8 0 R >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `7 0 obj\n<< /Length ${Buffer.byteLength(page1Stream, 'utf8')} >>\nstream\n${page1Stream}\nendstream\nendobj\n`,
    `8 0 obj\n<< /Length ${Buffer.byteLength(page2Stream, 'utf8')} >>\nstream\n${page2Stream}\nendstream\nendobj\n`,
  ];

  let body = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }
  const xrefOffset = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'utf8');
}

function main() {
  const outPath = path.resolve(__dirname, '../apps/web/public/nava-bridal-edit-2026.pdf');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const buf = generatePdfBuffer();
  fs.writeFileSync(outPath, buf);
  console.log(`[PASS] Generated lookbook PDF (${buf.length} bytes): ${outPath}`);
}

if (require.main === module) {
  main();
}

module.exports = { generatePdfBuffer };
