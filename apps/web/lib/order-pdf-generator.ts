import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, rgb, type PDFPage, type PDFFont } from 'pdf-lib';
import * as fontkitModule from 'fontkit';

const fontkit = (fontkitModule as unknown as { default?: typeof fontkitModule }).default || fontkitModule;

export interface OrderDocumentLineSnapshot {
  title: string;
  sku: string;
  bangleSize: string | null;
  hsnCode: string | null;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
  discountPaise: number;
  taxablePaise: number;
  taxRatePercent: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
}

export interface OrderDocumentSnapshot {
  schemaVersion: 1;
  documentType: 'ORDER_RECEIPT' | 'TAX_INVOICE' | 'CREDIT_NOTE';
  documentNumber: string;
  orderNumber: string;
  title: string;
  subtitle: string;
  footerNote: string;
  isTaxInvoice: boolean;
  isInterState: boolean;
  financialYear: string | null;
  issuedAtIso: string;
  issuedAtIst: string;
  seller: {
    studioName: string;
    studioAddress: string;
    studioCity: string;
    studioState: string;
    originStateCode: string;
    contactPhone: string;
    gstStatus: 'none' | 'composition' | 'regular';
    gstin: string | null;
    taxMode: 'UNREGISTERED' | 'COMPOSITION_SCHEME' | 'REGULAR_GST_REGISTERED';
    taxInvoiceCaConfirmed: boolean;
  };
  buyer: {
    name: string;
    phone: string;
    email: string | null;
    addressLine1: string;
    addressLine2: string | null;
    city: string;
    stateName: string;
    stateCode: string;
    postalCode: string;
    companyName: string | null;
    gstin: string | null;
  };
  items: OrderDocumentLineSnapshot[];
  totals: {
    subtotalPaise: number;
    discountPaise: number;
    shippingPaise: number;
    codFeePaise: number;
    taxableSubtotalPaise: number;
    cgstPaise: number;
    sgstPaise: number;
    igstPaise: number;
    totalTaxPaise: number;
    grandTotalPaise: number;
  };
  payment: {
    method: string;
    methodLabel: string;
    paymentStatus: string;
    maskedPaymentRef: string | null;
    verifiedAtIst: string | null;
  };
  fulfilment: {
    courierName: string | null;
    courierAwb: string | null;
  };
  gifting: {
    giftWrap: boolean;
    giftMessage: string | null;
    hidePriceOnPackingSlip: boolean;
  };
  creditNote?: {
    originalDocumentNumber: string;
    originalDocumentType: 'ORDER_RECEIPT' | 'TAX_INVOICE';
    reason: string;
    creditAmountPaise: number;
  } | null;
}

export interface GiftSlipData {
  orderNumber: string;
  studioName: string;
  studioCity: string;
  studioState: string;
  contactPhone: string;
  recipientName: string;
  recipientCity: string;
  recipientState: string;
  giftMessage: string | null;
  issuedAtIst: string;
  items: Array<{
    title: string;
    bangleSize: string | null;
    quantity: number;
  }>;
}

type ScriptKind = 'latin' | 'kannada' | 'devanagari';

interface FontKitGlyphChecker {
  hasGlyphForCodePoint(cp: number): boolean;
}

export interface PdfFontOptions {
  /** Optional explicit overrides for testing regional font fallback without modifying bundled assets. */
  regionalFontPaths?: {
    kannada?: string;
    devanagari?: string;
  };
  logger?: (line: string) => void;
}

interface LatinFontAssets {
  regularBytes: Uint8Array;
  boldBytes: Uint8Array;
  regularChecker: FontKitGlyphChecker;
  boldChecker: FontKitGlyphChecker;
}

interface RegionalFontAsset {
  bytes: Uint8Array;
  checker: FontKitGlyphChecker;
}

interface FontAssets extends LatinFontAssets {
  kannadaChecker?: FontKitGlyphChecker | null;
  devanagariChecker?: FontKitGlyphChecker | null;
}

interface EmbeddedFontSet {
  regular: PDFFont;
  bold: PDFFont;
  kannada: PDFFont | null;
  devanagari: PDFFont | null;
  assets: FontAssets;
}

const globalForFonts = globalThis as unknown as {
  __nava_pdf_latin_fonts__?: LatinFontAssets;
  __nava_pdf_regional_fonts__?: Partial<Record<'kannada' | 'devanagari', RegionalFontAsset>>;
};

function resolveFontsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'assets/fonts'),
    path.resolve(process.cwd(), 'apps/web/assets/fonts'),
    path.resolve(__dirname, '../assets/fonts'),
    path.resolve(__dirname, '../../assets/fonts'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'NotoSans-Regular.ttf'))) {
      return dir;
    }
  }
  throw new Error('Unable to locate bundled Noto Sans Latin fonts.');
}

function loadLatinFontAssets(): LatinFontAssets {
  if (globalForFonts.__nava_pdf_latin_fonts__) {
    return globalForFonts.__nava_pdf_latin_fonts__;
  }
  const dir = resolveFontsDir();
  const regularBytes = new Uint8Array(fs.readFileSync(path.join(dir, 'NotoSans-Regular.ttf')));
  const boldBytes = new Uint8Array(fs.readFileSync(path.join(dir, 'NotoSans-Bold.ttf')));
  const fk = fontkit as unknown as { create: (buf: Uint8Array) => FontKitGlyphChecker };
  const loaded: LatinFontAssets = {
    regularBytes,
    boldBytes,
    regularChecker: fk.create(regularBytes),
    boldChecker: fk.create(boldBytes),
  };
  globalForFonts.__nava_pdf_latin_fonts__ = loaded;
  return loaded;
}

function loadRegionalFontAssetLazy(
  script: 'kannada' | 'devanagari',
  options?: PdfFontOptions
): RegionalFontAsset | null {
  const overridePath = options?.regionalFontPaths?.[script];
  const fileName =
    script === 'kannada' ? 'NotoSansKannada-Regular.ttf' : 'NotoSansDevanagari-Regular.ttf';
  const cache = (globalForFonts.__nava_pdf_regional_fonts__ ||= {});
  if (!overridePath && cache[script]) {
    return cache[script] || null;
  }

  const logFn = options?.logger || ((line: string) => console.warn(line));
  try {
    const resolvedPath = overridePath || path.join(resolveFontsDir(), fileName);
    const bytes = new Uint8Array(fs.readFileSync(resolvedPath));
    const fk = fontkit as unknown as { create: (buf: Uint8Array) => FontKitGlyphChecker };
    const asset: RegionalFontAsset = { bytes, checker: fk.create(bytes) };
    if (!overridePath) {
      cache[script] = asset;
    }
    return asset;
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code || 'READ_ERROR')
        : 'READ_ERROR';
    logFn(`[OrderPdfGenerator] Regional font "${fileName}" unavailable (${code}); falling back to Latin font.`);
    return null;
  }
}

/**
 * Formats integer paise strictly using Indian digit grouping (e.g., ₹1,23,456 or ₹3,199).
 * Includes 2 decimals only when paise is not a whole rupee.
 */
export function formatInrIndian(paise: number): string {
  const safe = Math.round(Number(paise) || 0);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;

  const numStr = String(rupees);
  let grouped = numStr;
  if (numStr.length > 3) {
    const last3 = numStr.slice(-3);
    const rest = numStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    grouped = `${rest},${last3}`;
  }
  const frac = remPaise > 0 ? `.${String(remPaise).padStart(2, '0')}` : '';
  return `${negative ? '-' : ''}₹${grouped}${frac}`;
}

export function sanitizePdfText(
  input: unknown,
  maxLength = 240,
  options?: { allowNewlines?: boolean }
): string {
  if (input === null || input === undefined) return '';
  let str = String(input);
  // Strip ASCII control characters, zero-width bidi overrides, and PDF-hostile sequences
  str = str
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[\u202A-\u202E\u2066-\u2069]/g, '');

  if (options?.allowNewlines) {
    str = str.replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n');
  } else {
    str = str.replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ');
  }
  str = str.trim();

  // Remove characters that could crash font encoding (e.g., astral emoji planes)
  const chars = Array.from(str).filter((ch) => {
    const cp = ch.codePointAt(0) ?? 0;
    return cp <= 0xffff;
  });

  if (chars.length > maxLength) {
    return `${chars.slice(0, Math.max(1, maxLength - 1)).join('').trimEnd()}…`;
  }
  return chars.join('');
}

function classifyCodePoint(cp: number): ScriptKind {
  if ((cp >= 0x0c80 && cp <= 0x0cff) || cp === 0x200c || cp === 0x200d) return 'kannada';
  if (cp >= 0x0900 && cp <= 0x097f) return 'devanagari';
  return 'latin';
}

function splitTextByScript(text: string, allowKannada: boolean, allowDevanagari: boolean): Array<{ script: ScriptKind; text: string }> {
  const runs: Array<{ script: ScriptKind; text: string }> = [];
  let currentScript: ScriptKind = 'latin';
  let buffer = '';

  for (const ch of Array.from(text)) {
    const cp = ch.codePointAt(0) ?? 32;
    let kind = classifyCodePoint(cp);
    // Keep neutral joiners attached to previous Indic run or latin
    if (cp === 0x200c || cp === 0x200d) {
      kind = currentScript;
    }
    if (kind === 'kannada' && !allowKannada) kind = 'latin';
    if (kind === 'devanagari' && !allowDevanagari) kind = 'latin';

    if (buffer.length > 0 && kind !== currentScript) {
      runs.push({ script: currentScript, text: buffer });
      buffer = ch;
      currentScript = kind;
    } else {
      if (buffer.length === 0) currentScript = kind;
      buffer += ch;
    }
  }
  if (buffer.length > 0) {
    runs.push({ script: currentScript, text: buffer });
  }
  return runs;
}

function filterUnsupportedGlyphs(text: string, checker: FontKitGlyphChecker): string {
  let out = '';
  for (const ch of Array.from(text)) {
    const cp = ch.codePointAt(0) ?? 32;
    if (ch === '\n' || cp === 0x200c || cp === 0x200d) {
      out += ch;
      continue;
    }
    out += checker.hasGlyphForCodePoint(cp) ? ch : '';
  }
  return out;
}

function pickFontAndChecker(
  script: ScriptKind,
  bold: boolean,
  fonts: EmbeddedFontSet
): { font: PDFFont; checker: FontKitGlyphChecker } {
  if (script === 'kannada' && fonts.kannada && fonts.assets.kannadaChecker) {
    return { font: fonts.kannada, checker: fonts.assets.kannadaChecker };
  }
  if (script === 'devanagari' && fonts.devanagari && fonts.assets.devanagariChecker) {
    return { font: fonts.devanagari, checker: fonts.assets.devanagariChecker };
  }
  return bold
    ? { font: fonts.bold, checker: fonts.assets.boldChecker }
    : { font: fonts.regular, checker: fonts.assets.regularChecker };
}

function measureMixedWidth(text: string, size: number, bold: boolean, fonts: EmbeddedFontSet): number {
  const runs = splitTextByScript(text, Boolean(fonts.kannada), Boolean(fonts.devanagari));
  let total = 0;
  for (const run of runs) {
    const { font, checker } = pickFontAndChecker(run.script, bold, fonts);
    const safe = filterUnsupportedGlyphs(run.text, checker);
    if (safe.length === 0) continue;
    try {
      total += font.widthOfTextAtSize(safe, size);
    } catch {
      total += safe.length * size * 0.5;
    }
  }
  return total;
}

function drawMixedText(
  page: PDFPage,
  text: string,
  opts: {
    x: number;
    y: number;
    size: number;
    color: ReturnType<typeof rgb>;
    bold?: boolean;
    align?: 'left' | 'right' | 'center';
    maxWidth?: number;
  },
  fonts: EmbeddedFontSet
): void {
  if (!text) return;
  const bold = Boolean(opts.bold);
  const fullWidth = measureMixedWidth(text, opts.size, bold, fonts);
  let startX = opts.x;
  if (opts.align === 'right' && opts.maxWidth !== undefined) {
    startX = opts.x + Math.max(0, opts.maxWidth - fullWidth);
  } else if (opts.align === 'right') {
    startX = opts.x - fullWidth;
  } else if (opts.align === 'center' && opts.maxWidth !== undefined) {
    startX = opts.x + Math.max(0, (opts.maxWidth - fullWidth) / 2);
  }

  const runs = splitTextByScript(text, Boolean(fonts.kannada), Boolean(fonts.devanagari));
  let cursorX = startX;
  for (const run of runs) {
    const { font, checker } = pickFontAndChecker(run.script, bold, fonts);
    const safe = filterUnsupportedGlyphs(run.text, checker);
    if (!safe) continue;
    page.drawText(safe, {
      x: cursorX,
      y: opts.y,
      size: opts.size,
      font,
      color: opts.color,
    });
    try {
      cursorX += font.widthOfTextAtSize(safe, opts.size);
    } catch {
      cursorX += safe.length * opts.size * 0.5;
    }
  }
}

function wrapTextToLines(
  text: string,
  maxWidth: number,
  size: number,
  bold: boolean,
  fonts: EmbeddedFontSet
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const paragraphs = clean.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureMixedWidth(candidate, size, bold, fonts) <= maxWidth) {
        current = candidate;
      } else {
        if (current) {
          lines.push(current);
          current = '';
        }
        // Break oversized single tokens cleanly so nothing overflows page width
        if (measureMixedWidth(word, size, bold, fonts) <= maxWidth) {
          current = word;
        } else {
          let chunk = '';
          for (const ch of Array.from(word)) {
            const next = chunk + ch;
            if (chunk && measureMixedWidth(next, size, bold, fonts) > maxWidth) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk = next;
            }
          }
          current = chunk;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

async function prepareEmbeddedFonts(
  pdfDoc: PDFDocument,
  allTextCorpus: string,
  options?: PdfFontOptions
): Promise<EmbeddedFontSet> {
  pdfDoc.registerFontkit(fontkit as unknown as Parameters<PDFDocument['registerFontkit']>[0]);
  const latin = loadLatinFontAssets();

  // subset: false is required with fontkit v2 for compatibility with pdf-lib 1.17.x
  const regular = await pdfDoc.embedFont(latin.regularBytes, { subset: false });
  const bold = await pdfDoc.embedFont(latin.boldBytes, { subset: false });

  const needsKannada = /[\u0C80-\u0CFF]/.test(allTextCorpus);
  const needsDevanagari = /[\u0900-\u097F]/.test(allTextCorpus);
  const logFn = options?.logger || ((line: string) => console.warn(line));

  let kannada: PDFFont | null = null;
  let kannadaChecker: FontKitGlyphChecker | null = null;
  if (needsKannada) {
    const asset = loadRegionalFontAssetLazy('kannada', options);
    if (asset) {
      try {
        kannada = await pdfDoc.embedFont(asset.bytes, { subset: false });
        kannadaChecker = asset.checker;
      } catch {
        logFn('[OrderPdfGenerator] Failed to embed Kannada font; falling back to Latin.');
        kannada = null;
        kannadaChecker = null;
      }
    }
  }

  let devanagari: PDFFont | null = null;
  let devanagariChecker: FontKitGlyphChecker | null = null;
  if (needsDevanagari) {
    const asset = loadRegionalFontAssetLazy('devanagari', options);
    if (asset) {
      try {
        devanagari = await pdfDoc.embedFont(asset.bytes, { subset: false });
        devanagariChecker = asset.checker;
      } catch {
        logFn('[OrderPdfGenerator] Failed to embed Devanagari font; falling back to Latin.');
        devanagari = null;
        devanagariChecker = null;
      }
    }
  }

  return {
    regular,
    bold,
    kannada,
    devanagari,
    assets: { ...latin, kannadaChecker, devanagariChecker },
  };
}

const PAGE_W = 595.28; // A4 width (pt)
const PAGE_H = 841.89; // A4 height (pt)
const MARGIN_X = 40;
const CONTENT_W = PAGE_W - MARGIN_X * 2;

const COL_MAROON = rgb(0.36, 0.11, 0.16); // #5C1D28
const COL_GOLD = rgb(0.77, 0.63, 0.35); // #C5A059
const COL_CREAM = rgb(0.985, 0.969, 0.941); // #FBF7F0
const COL_STONE_BG = rgb(0.965, 0.957, 0.945);
const COL_BORDER = rgb(0.86, 0.83, 0.79);
const COL_INK = rgb(0.16, 0.145, 0.14); // #292524
const COL_MUTED = rgb(0.45, 0.42, 0.40);

export async function generateOrderReceiptPdf(
  snapshot: OrderDocumentSnapshot,
  options?: PdfFontOptions
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${snapshot.title} - ${snapshot.documentNumber}`);
  doc.setAuthor(sanitizePdfText(snapshot.seller.studioName, 80));
  doc.setCreator('NAVA Creations');
  doc.setProducer('NAVA Creations');

  const corpusParts = [
    snapshot.title,
    snapshot.subtitle,
    snapshot.footerNote,
    snapshot.seller.studioName,
    snapshot.seller.studioAddress,
    snapshot.buyer.name,
    snapshot.buyer.addressLine1,
    snapshot.buyer.addressLine2 || '',
    snapshot.buyer.city,
    snapshot.buyer.stateName,
    snapshot.buyer.companyName || '',
    snapshot.creditNote?.reason || '',
    ...snapshot.items.map((i) => `${i.title} ${i.sku} ${i.bangleSize || ''}`),
  ];
  const fonts = await prepareEmbeddedFonts(doc, corpusParts.join(' '), options);

  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - 36;

  const ensureSpace = (needed: number) => {
    if (y - needed < 64) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - 44;
    }
  };

  // Header band
  page.drawRectangle({
    x: 0,
    y: PAGE_H - 118,
    width: PAGE_W,
    height: 118,
    color: COL_CREAM,
  });
  page.drawRectangle({
    x: 0,
    y: PAGE_H - 6,
    width: PAGE_W,
    height: 6,
    color: COL_MAROON,
  });
  page.drawRectangle({
    x: 0,
    y: PAGE_H - 118,
    width: PAGE_W,
    height: 1.5,
    color: COL_GOLD,
  });

  // Left: Brand & Seller
  drawMixedText(
    page,
    sanitizePdfText(snapshot.seller.studioName || 'NAVA CREATIONS', 60).toUpperCase(),
    { x: MARGIN_X, y: PAGE_H - 42, size: 18, bold: true, color: COL_MAROON },
    fonts
  );
  drawMixedText(
    page,
    sanitizePdfText(snapshot.subtitle || 'Handcrafted Jewellery Atelier', 90),
    { x: MARGIN_X, y: PAGE_H - 59, size: 9, color: COL_MUTED },
    fonts
  );
  const sellerAddrLines = wrapTextToLines(
    sanitizePdfText(
      [snapshot.seller.studioAddress, snapshot.seller.contactPhone ? `Phone: ${snapshot.seller.contactPhone}` : '']
        .filter(Boolean)
        .join(' • '),
      240
    ),
    290,
    8.5,
    false,
    fonts
  ).slice(0, 2);
  sellerAddrLines.forEach((ln, idx) => {
    drawMixedText(
      page,
      ln,
      { x: MARGIN_X, y: PAGE_H - 76 - idx * 12, size: 8.5, color: COL_INK },
      fonts
    );
  });
  if (snapshot.isTaxInvoice && snapshot.seller.gstin) {
    drawMixedText(
      page,
      `GSTIN: ${sanitizePdfText(snapshot.seller.gstin, 20)} • State Code: ${sanitizePdfText(snapshot.seller.originStateCode || '29', 4)}`,
      { x: MARGIN_X, y: PAGE_H - 104, size: 8.5, bold: true, color: COL_MAROON },
      fonts
    );
  }

  // Right: Document title badge & numbers
  const badgeTitle = sanitizePdfText(snapshot.title || 'Order Receipt', 40).toUpperCase();
  const badgeW = Math.min(200, Math.max(120, measureMixedWidth(badgeTitle, 10, true, fonts) + 24));
  page.drawRectangle({
    x: PAGE_W - MARGIN_X - badgeW,
    y: PAGE_H - 49,
    width: badgeW,
    height: 22,
    color: COL_MAROON,
  });
  drawMixedText(
    page,
    badgeTitle,
    {
      x: PAGE_W - MARGIN_X - badgeW,
      y: PAGE_H - 42,
      size: 10,
      bold: true,
      color: rgb(1, 1, 1),
      align: 'center',
      maxWidth: badgeW,
    },
    fonts
  );
  drawMixedText(
    page,
    `${snapshot.documentType === 'TAX_INVOICE' ? 'Invoice No' : snapshot.documentType === 'CREDIT_NOTE' ? 'Credit Note No' : 'Receipt No'}: ${sanitizePdfText(snapshot.documentNumber, 32)}`,
    { x: PAGE_W - MARGIN_X - 210, y: PAGE_H - 66, size: 8.5, bold: true, color: COL_INK, align: 'right', maxWidth: 210 },
    fonts
  );
  drawMixedText(
    page,
    `Order Number: ${sanitizePdfText(snapshot.orderNumber, 32)}`,
    { x: PAGE_W - MARGIN_X - 210, y: PAGE_H - 80, size: 8.5, color: COL_INK, align: 'right', maxWidth: 210 },
    fonts
  );
  drawMixedText(
    page,
    `Issued: ${sanitizePdfText(snapshot.issuedAtIst, 44)}`,
    { x: PAGE_W - MARGIN_X - 210, y: PAGE_H - 94, size: 8, color: COL_MUTED, align: 'right', maxWidth: 210 },
    fonts
  );
  if (snapshot.financialYear) {
    drawMixedText(
      page,
      `FY ${sanitizePdfText(snapshot.financialYear, 12)}`,
      { x: PAGE_W - MARGIN_X - 210, y: PAGE_H - 107, size: 8, color: COL_MUTED, align: 'right', maxWidth: 210 },
      fonts
    );
  }

  y = PAGE_H - 138;

  // Credit Note reference banner
  if (snapshot.documentType === 'CREDIT_NOTE' && snapshot.creditNote) {
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 34,
      width: CONTENT_W,
      height: 36,
      color: rgb(0.99, 0.94, 0.94),
      borderColor: rgb(0.84, 0.56, 0.56),
      borderWidth: 0.75,
    });
    drawMixedText(
      page,
      `Issued against ${snapshot.creditNote.originalDocumentType === 'TAX_INVOICE' ? 'Tax Invoice' : 'Order Receipt'}: ${sanitizePdfText(snapshot.creditNote.originalDocumentNumber, 32)}`,
      { x: MARGIN_X + 10, y: y - 14, size: 8.5, bold: true, color: COL_MAROON },
      fonts
    );
    drawMixedText(
      page,
      `Reason: ${sanitizePdfText(snapshot.creditNote.reason, 110)}`,
      { x: MARGIN_X + 10, y: y - 27, size: 8, color: COL_INK },
      fonts
    );
    y -= 48;
  }

  // Buyer + Payment info two-column box
  const boxGap = 14;
  const colW = (CONTENT_W - boxGap) / 2;
  const fullAddr = [
    snapshot.buyer.addressLine1,
    snapshot.buyer.addressLine2,
    `${snapshot.buyer.city}, ${snapshot.buyer.stateName} - ${snapshot.buyer.postalCode}`,
  ]
    .filter(Boolean)
    .join(', ');
  const addrLines = wrapTextToLines(sanitizePdfText(fullAddr, 240, { allowNewlines: false }), colW - 20, 8.5, false, fonts);
  const buyerBoxH = Math.max(84, 52 + addrLines.length * 12 + (snapshot.buyer.gstin ? 12 : 0));

  page.drawRectangle({
    x: MARGIN_X,
    y: y - buyerBoxH,
    width: colW,
    height: buyerBoxH,
    color: COL_STONE_BG,
    borderColor: COL_BORDER,
    borderWidth: 0.6,
  });
  page.drawRectangle({
    x: MARGIN_X + colW + boxGap,
    y: y - buyerBoxH,
    width: colW,
    height: buyerBoxH,
    color: COL_STONE_BG,
    borderColor: COL_BORDER,
    borderWidth: 0.6,
  });

  // Left card: Buyer
  drawMixedText(page, 'BILL TO / SHIP TO', { x: MARGIN_X + 10, y: y - 15, size: 7.5, bold: true, color: COL_MAROON }, fonts);
  let by = y - 30;
  drawMixedText(page, sanitizePdfText(snapshot.buyer.name || 'Customer', 80), { x: MARGIN_X + 10, y: by, size: 9.5, bold: true, color: COL_INK }, fonts);
  by -= 13;
  if (snapshot.buyer.companyName) {
    drawMixedText(page, sanitizePdfText(snapshot.buyer.companyName, 80), { x: MARGIN_X + 10, y: by, size: 8.5, color: COL_INK }, fonts);
    by -= 12;
  }
  for (const ln of addrLines) {
    drawMixedText(page, ln, { x: MARGIN_X + 10, y: by, size: 8.5, color: COL_INK }, fonts);
    by -= 12;
  }
  if (snapshot.buyer.phone) {
    drawMixedText(page, `Mobile: ${sanitizePdfText(snapshot.buyer.phone, 24)}`, { x: MARGIN_X + 10, y: by, size: 8, color: COL_MUTED }, fonts);
    by -= 11;
  }
  if (snapshot.buyer.gstin) {
    drawMixedText(page, `Buyer GSTIN: ${sanitizePdfText(snapshot.buyer.gstin, 20)}`, { x: MARGIN_X + 10, y: by, size: 8, bold: true, color: COL_INK }, fonts);
  }

  // Right card: Payment & Fulfilment
  const rx = MARGIN_X + colW + boxGap + 10;
  drawMixedText(page, 'PAYMENT & FULFILMENT', { x: rx, y: y - 15, size: 7.5, bold: true, color: COL_MAROON }, fonts);
  let py = y - 30;
  drawMixedText(page, `Method: ${sanitizePdfText(snapshot.payment.methodLabel, 40)}`, { x: rx, y: py, size: 8.5, color: COL_INK }, fonts);
  py -= 13;
  if (snapshot.payment.maskedPaymentRef) {
    drawMixedText(page, `Payment Ref: ${sanitizePdfText(snapshot.payment.maskedPaymentRef, 24)}`, { x: rx, y: py, size: 8.5, bold: true, color: COL_INK }, fonts);
    py -= 13;
  }
  if (snapshot.payment.verifiedAtIst) {
    drawMixedText(page, `Verified: ${sanitizePdfText(snapshot.payment.verifiedAtIst, 40)}`, { x: rx, y: py, size: 8, color: COL_MUTED }, fonts);
    py -= 12;
  }
  if (snapshot.isTaxInvoice) {
    drawMixedText(
      page,
      `Place of Supply: ${sanitizePdfText(snapshot.buyer.stateName, 36)} (${sanitizePdfText(snapshot.buyer.stateCode, 4)})`,
      { x: rx, y: py, size: 8, color: COL_INK },
      fonts
    );
    py -= 12;
  }
  drawMixedText(
    page,
    `Courier: ${sanitizePdfText(snapshot.fulfilment.courierName || 'Studio dispatch', 36)}${snapshot.fulfilment.courierAwb ? ` • AWB ${sanitizePdfText(snapshot.fulfilment.courierAwb, 28)}` : ''}`,
    { x: rx, y: py, size: 8, color: COL_MUTED },
    fonts
  );

  y = y - buyerBoxH - 22;

  // Items table columns
  const cols = snapshot.isTaxInvoice
    ? {
        itemX: MARGIN_X + 8,
        itemW: 196,
        sizeX: MARGIN_X + 208,
        sizeW: 40,
        hsnX: MARGIN_X + 250,
        hsnW: 42,
        qtyX: MARGIN_X + 294,
        qtyW: 30,
        unitX: MARGIN_X + 328,
        unitW: 86,
        totalX: MARGIN_X + 422,
        totalW: 86,
      }
    : {
        itemX: MARGIN_X + 8,
        itemW: 238,
        sizeX: MARGIN_X + 250,
        sizeW: 48,
        hsnX: 0,
        hsnW: 0,
        qtyX: MARGIN_X + 302,
        qtyW: 34,
        unitX: MARGIN_X + 340,
        unitW: 82,
        totalX: MARGIN_X + 424,
        totalW: 84,
      };

  const drawTableHeader = () => {
    page.drawRectangle({
      x: MARGIN_X,
      y: y - 22,
      width: CONTENT_W,
      height: 22,
      color: COL_MAROON,
    });
    drawMixedText(page, 'Item Description', { x: cols.itemX, y: y - 14.5, size: 8, bold: true, color: rgb(1, 1, 1) }, fonts);
    drawMixedText(page, 'Size', { x: cols.sizeX, y: y - 14.5, size: 8, bold: true, color: rgb(1, 1, 1), align: 'center', maxWidth: cols.sizeW }, fonts);
    if (snapshot.isTaxInvoice) {
      drawMixedText(page, 'HSN', { x: cols.hsnX, y: y - 14.5, size: 8, bold: true, color: rgb(1, 1, 1), align: 'center', maxWidth: cols.hsnW }, fonts);
    }
    drawMixedText(page, 'Qty', { x: cols.qtyX, y: y - 14.5, size: 8, bold: true, color: rgb(1, 1, 1), align: 'center', maxWidth: cols.qtyW }, fonts);
    drawMixedText(page, 'Unit Price', { x: cols.unitX, y: y - 14.5, size: 8, bold: true, color: rgb(1, 1, 1), align: 'right', maxWidth: cols.unitW }, fonts);
    drawMixedText(page, 'Amount', { x: cols.totalX, y: y - 14.5, size: 8, bold: true, color: rgb(1, 1, 1), align: 'right', maxWidth: cols.totalW }, fonts);
    y -= 22;
  };

  drawTableHeader();

  snapshot.items.forEach((item, idx) => {
    const titleLines = wrapTextToLines(sanitizePdfText(item.title, 140), cols.itemW - 6, 8.5, true, fonts);
    const rowH = Math.max(30, 18 + titleLines.length * 11);
    if (y - rowH < 72) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - 44;
      drawTableHeader();
    }
    if (idx % 2 === 1) {
      page.drawRectangle({
        x: MARGIN_X,
        y: y - rowH,
        width: CONTENT_W,
        height: rowH,
        color: COL_STONE_BG,
      });
    }
    page.drawLine({
      start: { x: MARGIN_X, y: y - rowH },
      end: { x: MARGIN_X + CONTENT_W, y: y - rowH },
      thickness: 0.5,
      color: COL_BORDER,
    });

    titleLines.forEach((ln, li) => {
      drawMixedText(page, ln, { x: cols.itemX, y: y - 12 - li * 11, size: 8.5, bold: true, color: COL_INK }, fonts);
    });
    drawMixedText(
      page,
      `SKU: ${sanitizePdfText(item.sku, 40)}`,
      { x: cols.itemX, y: y - 13 - titleLines.length * 11, size: 7.5, color: COL_MUTED },
      fonts
    );
    // Preserve exact bangle size string (e.g., "2.10")
    drawMixedText(
      page,
      item.bangleSize ? sanitizePdfText(item.bangleSize, 16) : '—',
      { x: cols.sizeX, y: y - 14, size: 8.5, color: COL_INK, align: 'center', maxWidth: cols.sizeW },
      fonts
    );
    if (snapshot.isTaxInvoice) {
      drawMixedText(
        page,
        sanitizePdfText(item.hsnCode || '7117', 10),
        { x: cols.hsnX, y: y - 14, size: 8, color: COL_MUTED, align: 'center', maxWidth: cols.hsnW },
        fonts
      );
    }
    drawMixedText(
      page,
      String(item.quantity),
      { x: cols.qtyX, y: y - 14, size: 8.5, color: COL_INK, align: 'center', maxWidth: cols.qtyW },
      fonts
    );
    drawMixedText(
      page,
      formatInrIndian(item.unitPricePaise),
      { x: cols.unitX, y: y - 14, size: 8.5, color: COL_INK, align: 'right', maxWidth: cols.unitW },
      fonts
    );
    drawMixedText(
      page,
      formatInrIndian(item.lineTotalPaise),
      { x: cols.totalX, y: y - 14, size: 8.5, bold: true, color: COL_INK, align: 'right', maxWidth: cols.totalW },
      fonts
    );

    y -= rowH;
  });

  y -= 18;

  // Totals block
  const summaryRows: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: 'Subtotal', value: formatInrIndian(snapshot.totals.subtotalPaise) },
  ];
  if (snapshot.totals.discountPaise > 0) {
    summaryRows.push({ label: 'Discount', value: `-${formatInrIndian(snapshot.totals.discountPaise)}` });
  }
  summaryRows.push({
    label: 'Shipping',
    value: snapshot.totals.shippingPaise > 0 ? formatInrIndian(snapshot.totals.shippingPaise) : 'Free',
  });
  if (snapshot.totals.codFeePaise > 0) {
    summaryRows.push({ label: 'Cash on Delivery Fee', value: formatInrIndian(snapshot.totals.codFeePaise) });
  }
  if (snapshot.isTaxInvoice) {
    summaryRows.push({ label: 'Taxable Value (incl. MRP split)', value: formatInrIndian(snapshot.totals.taxableSubtotalPaise) });
    if (snapshot.isInterState) {
      summaryRows.push({ label: 'IGST', value: formatInrIndian(snapshot.totals.igstPaise) });
    } else {
      summaryRows.push({ label: 'CGST', value: formatInrIndian(snapshot.totals.cgstPaise) });
      summaryRows.push({ label: 'SGST', value: formatInrIndian(snapshot.totals.sgstPaise) });
    }
    summaryRows.push({ label: 'Total GST', value: formatInrIndian(snapshot.totals.totalTaxPaise) });
  }

  const grandLabel = snapshot.documentType === 'CREDIT_NOTE' ? 'Credit / Refund Amount' : 'Grand Total';
  const grandVal =
    snapshot.documentType === 'CREDIT_NOTE' && snapshot.creditNote
      ? formatInrIndian(snapshot.creditNote.creditAmountPaise)
      : formatInrIndian(snapshot.totals.grandTotalPaise);

  const summaryBoxW = 246;
  const summaryBoxH = 38 + summaryRows.length * 16;
  ensureSpace(summaryBoxH + 54);
  const sx = PAGE_W - MARGIN_X - summaryBoxW;
  page.drawRectangle({
    x: sx,
    y: y - summaryBoxH,
    width: summaryBoxW,
    height: summaryBoxH,
    color: COL_CREAM,
    borderColor: COL_GOLD,
    borderWidth: 0.75,
  });

  let sy = y - 16;
  for (const row of summaryRows) {
    drawMixedText(page, row.label, { x: sx + 12, y: sy, size: 8.5, color: COL_MUTED }, fonts);
    drawMixedText(page, row.value, { x: sx + 12, y: sy, size: 8.5, color: COL_INK, align: 'right', maxWidth: summaryBoxW - 24 }, fonts);
    sy -= 16;
  }
  page.drawLine({
    start: { x: sx + 10, y: sy + 7 },
    end: { x: sx + summaryBoxW - 10, y: sy + 7 },
    thickness: 0.8,
    color: COL_MAROON,
  });
  drawMixedText(page, grandLabel, { x: sx + 12, y: sy - 8, size: 10, bold: true, color: COL_MAROON }, fonts);
  drawMixedText(page, grandVal, { x: sx + 12, y: sy - 8, size: 10.5, bold: true, color: COL_MAROON, align: 'right', maxWidth: summaryBoxW - 24 }, fonts);

  // Left side compliance note
  const complianceNote = snapshot.isTaxInvoice
    ? 'Issued as a GST Tax Invoice under registered GSTIN. Prices are inclusive of applicable GST.'
    : snapshot.seller.gstStatus === 'composition'
    ? 'Composition scheme seller. Not eligible to collect GST on this receipt.'
    : 'Non-GST Order Receipt issued by NAVA Creations Bengaluru. No GST is charged separately.';
  const compLines = wrapTextToLines(complianceNote, CONTENT_W - summaryBoxW - 20, 8, false, fonts);
  compLines.forEach((ln, li) => {
    drawMixedText(page, ln, { x: MARGIN_X, y: y - 18 - li * 12, size: 8, color: COL_MUTED }, fonts);
  });

  // Footer across all pages
  const pages = doc.getPages();
  const footerText = sanitizePdfText(snapshot.footerNote, 200);
  const footerLines = wrapTextToLines(footerText, CONTENT_W - 70, 7.5, false, fonts).slice(0, 2);
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: 48 },
      end: { x: PAGE_W - MARGIN_X, y: 48 },
      thickness: 0.5,
      color: COL_BORDER,
    });
    footerLines.forEach((ln, li) => {
      drawMixedText(p, ln, { x: MARGIN_X, y: 36 - li * 10, size: 7.5, color: COL_MUTED }, fonts);
    });
    drawMixedText(
      p,
      `Page ${idx + 1} of ${pages.length}`,
      { x: PAGE_W - MARGIN_X - 70, y: 36, size: 7.5, color: COL_MUTED, align: 'right', maxWidth: 70 },
      fonts
    );
  });

  return doc.save();
}

/**
 * Generates a price-free luxury Gift / Packing Slip PDF.
 * STRICT GUARANTEE: zero prices, totals, discounts, currency symbols, taxes, or payment details.
 */
export async function generateGiftSlipPdf(
  data: GiftSlipData,
  options?: PdfFontOptions
): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`Gift Slip - ${data.orderNumber}`);
  doc.setAuthor(sanitizePdfText(data.studioName, 80));
  doc.setCreator('NAVA Creations');
  doc.setProducer('NAVA Creations');

  const corpus = [
    data.studioName,
    data.recipientName,
    data.recipientCity,
    data.recipientState,
    data.giftMessage || '',
    ...data.items.map((i) => `${i.title} ${i.bangleSize || ''}`),
  ].join(' ');
  const fonts = await prepareEmbeddedFonts(doc, corpus, options);

  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - 36;

  // Header
  page.drawRectangle({ x: 0, y: PAGE_H - 122, width: PAGE_W, height: 122, color: COL_CREAM });
  page.drawRectangle({ x: 0, y: PAGE_H - 6, width: PAGE_W, height: 6, color: COL_MAROON });
  page.drawRectangle({ x: 0, y: PAGE_H - 122, width: PAGE_W, height: 1.5, color: COL_GOLD });

  drawMixedText(
    page,
    sanitizePdfText(data.studioName || 'NAVA CREATIONS', 60).toUpperCase(),
    { x: MARGIN_X, y: PAGE_H - 46, size: 20, bold: true, color: COL_MAROON, align: 'center', maxWidth: CONTENT_W },
    fonts
  );
  drawMixedText(
    page,
    'COMPLIMENTARY GIFT SLIP',
    { x: MARGIN_X, y: PAGE_H - 68, size: 10, bold: true, color: COL_GOLD, align: 'center', maxWidth: CONTENT_W },
    fonts
  );
  drawMixedText(
    page,
    `Handcrafted with care in ${sanitizePdfText(data.studioCity || 'Bengaluru', 36)}, ${sanitizePdfText(data.studioState || 'Karnataka', 36)}`,
    { x: MARGIN_X, y: PAGE_H - 86, size: 8.5, color: COL_MUTED, align: 'center', maxWidth: CONTENT_W },
    fonts
  );
  drawMixedText(
    page,
    `Order Ref: ${sanitizePdfText(data.orderNumber, 32)}  •  ${sanitizePdfText(data.issuedAtIst, 40)}`,
    { x: MARGIN_X, y: PAGE_H - 104, size: 8, color: COL_MUTED, align: 'center', maxWidth: CONTENT_W },
    fonts
  );

  y = PAGE_H - 152;

  // Recipient line
  drawMixedText(
    page,
    `Prepared for: ${sanitizePdfText(data.recipientName || 'Valued Guest', 90)}`,
    { x: MARGIN_X, y, size: 11, bold: true, color: COL_INK },
    fonts
  );
  if (data.recipientCity || data.recipientState) {
    drawMixedText(
      page,
      sanitizePdfText([data.recipientCity, data.recipientState].filter(Boolean).join(', '), 80),
      { x: MARGIN_X, y: y - 15, size: 9, color: COL_MUTED },
      fonts
    );
    y -= 36;
  } else {
    y -= 24;
  }

  // Optional Gift Note Card
  const cleanGiftNote = sanitizePdfText(data.giftMessage || '', 420, { allowNewlines: true });
  if (cleanGiftNote) {
    const noteLines = wrapTextToLines(cleanGiftNote, CONTENT_W - 44, 10.5, false, fonts).slice(0, 10);
    const noteH = Math.max(66, 36 + noteLines.length * 16);
    page.drawRectangle({
      x: MARGIN_X,
      y: y - noteH,
      width: CONTENT_W,
      height: noteH,
      color: COL_CREAM,
      borderColor: COL_GOLD,
      borderWidth: 0.9,
    });
    drawMixedText(page, 'PERSONAL NOTE', { x: MARGIN_X + 22, y: y - 18, size: 8, bold: true, color: COL_MAROON }, fonts);
    noteLines.forEach((ln, li) => {
      drawMixedText(page, ln, { x: MARGIN_X + 22, y: y - 36 - li * 16, size: 10.5, color: COL_INK }, fonts);
    });
    y = y - noteH - 26;
  }

  // Gift Pieces table (NO prices, NO ₹, NO payment details)
  const drawGiftHeader = () => {
    page.drawRectangle({ x: MARGIN_X, y: y - 24, width: CONTENT_W, height: 24, color: COL_MAROON });
    drawMixedText(page, 'Jewellery Piece', { x: MARGIN_X + 12, y: y - 15.5, size: 8.5, bold: true, color: rgb(1, 1, 1) }, fonts);
    drawMixedText(page, 'Bangle Size', { x: MARGIN_X + 350, y: y - 15.5, size: 8.5, bold: true, color: rgb(1, 1, 1), align: 'center', maxWidth: 80 }, fonts);
    drawMixedText(page, 'Qty', { x: MARGIN_X + 440, y: y - 15.5, size: 8.5, bold: true, color: rgb(1, 1, 1), align: 'center', maxWidth: 60 }, fonts);
    y -= 24;
  };

  drawGiftHeader();

  data.items.forEach((item, idx) => {
    const cleanTitle = sanitizePdfText(item.title, 150);
    const lines = wrapTextToLines(cleanTitle, 326, 9.5, true, fonts);
    const rowH = Math.max(30, 14 + lines.length * 13);
    if (y - rowH < 120) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - 44;
      drawGiftHeader();
    }
    if (idx % 2 === 1) {
      page.drawRectangle({ x: MARGIN_X, y: y - rowH, width: CONTENT_W, height: rowH, color: COL_STONE_BG });
    }
    page.drawLine({
      start: { x: MARGIN_X, y: y - rowH },
      end: { x: MARGIN_X + CONTENT_W, y: y - rowH },
      thickness: 0.5,
      color: COL_BORDER,
    });
    lines.forEach((ln, li) => {
      drawMixedText(page, ln, { x: MARGIN_X + 12, y: y - 16 - li * 13, size: 9.5, bold: true, color: COL_INK }, fonts);
    });
    drawMixedText(
      page,
      item.bangleSize ? sanitizePdfText(item.bangleSize, 16) : '—',
      { x: MARGIN_X + 350, y: y - 16, size: 9.5, color: COL_INK, align: 'center', maxWidth: 80 },
      fonts
    );
    drawMixedText(
      page,
      String(item.quantity),
      { x: MARGIN_X + 440, y: y - 16, size: 9.5, color: COL_INK, align: 'center', maxWidth: 60 },
      fonts
    );
    y -= rowH;
  });

  // Jewellery Care Instructions
  y -= 30;
  if (y < 140) {
    page = doc.addPage([PAGE_W, PAGE_H]);
    y = PAGE_H - 60;
  }
  const careH = 98;
  page.drawRectangle({
    x: MARGIN_X,
    y: y - careH,
    width: CONTENT_W,
    height: careH,
    color: COL_STONE_BG,
    borderColor: COL_BORDER,
    borderWidth: 0.6,
  });
  drawMixedText(page, 'JEWELLERY CARE INSTRUCTIONS', { x: MARGIN_X + 14, y: y - 18, size: 8.5, bold: true, color: COL_MAROON }, fonts);
  const careBullets = [
    '• Keep bangles away from water, perfumes, hairsprays, and direct moisture.',
    '• Wear your pieces after completing skincare and makeup.',
    '• Wipe gently with a soft, dry cotton cloth after each wear.',
    '• Store individually in your NAVA velvet pouch or box to preserve shine.',
  ];
  careBullets.forEach((line, idx) => {
    drawMixedText(page, line, { x: MARGIN_X + 14, y: y - 36 - idx * 14, size: 8.5, color: COL_INK }, fonts);
  });

  // Footer
  const pages = doc.getPages();
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN_X, y: 48 },
      end: { x: PAGE_W - MARGIN_X, y: 48 },
      thickness: 0.5,
      color: COL_BORDER,
    });
    const supportStr = data.contactPhone ? `Studio Assistance: ${sanitizePdfText(data.contactPhone, 28)}` : 'With warm wishes from NAVA Creations';
    drawMixedText(p, supportStr, { x: MARGIN_X, y: 34, size: 8, color: COL_MUTED }, fonts);
    drawMixedText(
      p,
      `Page ${idx + 1} of ${pages.length}`,
      { x: PAGE_W - MARGIN_X - 70, y: 34, size: 8, color: COL_MUTED, align: 'right', maxWidth: 70 },
      fonts
    );
  });

  return doc.save();
}
