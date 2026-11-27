import { ValidationError } from '@nava/shared';

export const MAX_BANK_CSV_BYTES = 2 * 1024 * 1024; // 2 MB
export const MAX_BANK_CSV_ROWS = 5000;

export interface ParsedStatementRow {
  rowNumber: number;
  reference: string;
  amountPaise: number;
  date?: string;
}

export interface PendingPaymentCandidate {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  amountPaise: number;
  claimedUtr: string | null;
}

export interface StatementMatchResult {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  amountPaise: number;
  claimedUtr: string | null;
  statementRef: string;
  statementDate?: string;
  rowNumber: number;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function assertSafeCell(value: string, colName: string, rowNum: number): void {
  if (/^[=+\-@\t\r]/.test(value)) {
    throw new ValidationError(
      `Unsafe formula-like value rejected in column "${colName}" at row ${rowNum}.`
    );
  }
}

export function parseBankStatementCsv(
  csvText: string,
  mapping: { amountColumn: string; referenceColumn: string; dateColumn?: string }
): ParsedStatementRow[] {
  if (!csvText || !csvText.trim()) {
    throw new ValidationError('Bank statement CSV is empty.');
  }
  if (Buffer.byteLength(csvText, 'utf8') > MAX_BANK_CSV_BYTES) {
    throw new ValidationError('Bank statement CSV exceeds maximum allowed size of 2 MB.');
  }
  if (csvText.includes('\u0000')) {
    throw new ValidationError('Invalid binary content detected in CSV upload.');
  }

  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    throw new ValidationError('CSV must include a header row and at least one transaction row.');
  }
  if (lines.length - 1 > MAX_BANK_CSV_ROWS) {
    throw new ValidationError(`CSV exceeds maximum allowed ${MAX_BANK_CSV_ROWS} rows.`);
  }

  const headers = splitCsvLine(lines[0]!).map((h) => h.trim());
  const amtIdx = headers.findIndex((h) => h.toLowerCase() === mapping.amountColumn.trim().toLowerCase());
  const refIdx = headers.findIndex((h) => h.toLowerCase() === mapping.referenceColumn.trim().toLowerCase());
  const dateIdx = mapping.dateColumn
    ? headers.findIndex((h) => h.toLowerCase() === mapping.dateColumn!.trim().toLowerCase())
    : -1;

  if (amtIdx === -1 || refIdx === -1) {
    throw new ValidationError(
      `Mapped columns not found in CSV header. Found: [${headers.join(', ')}].`
    );
  }

  const rows: ParsedStatementRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitCsvLine(lines[i]!);
    if (cells.length !== headers.length) {
      throw new ValidationError(`Malformed CSV row ${i + 1}: expected ${headers.length} columns, got ${cells.length}.`);
    }
    const rawRef = (cells[refIdx] || '').trim();
    const rawAmt = (cells[amtIdx] || '').trim();
    const rawDate = dateIdx >= 0 ? (cells[dateIdx] || '').trim() : undefined;

    assertSafeCell(rawRef, mapping.referenceColumn, i + 1);
    if (rawDate) assertSafeCell(rawDate, mapping.dateColumn || 'Date', i + 1);
    // For amount, allow digits, commas, dots, optional leading currency; reject formula prefixes
    if (/^[=+\-@\t\r]/.test(rawAmt)) {
      throw new ValidationError(`Unsafe formula-like value rejected in amount column at row ${i + 1}.`);
    }

    const cleanedAmt = rawAmt.replace(/[₹,\s]/g, '').replace(/^INR/i, '');
    const rupees = Number(cleanedAmt);
    if (!Number.isFinite(rupees) || rupees <= 0) {
      continue; // Skip non-credit or zero rows
    }
    if (!rawRef) {
      continue;
    }

    rows.push({
      rowNumber: i + 1,
      reference: rawRef,
      amountPaise: Math.round(rupees * 100),
      date: rawDate,
    });
  }

  return rows;
}

/**
 * Matches parsed statement rows against pending payment candidates.
 * NEVER mutates order or payment status; returns suggestions for manual admin review only.
 */
export function matchStatementToPendingPayments(
  rows: ParsedStatementRow[],
  candidates: PendingPaymentCandidate[]
): StatementMatchResult[] {
  const matches: StatementMatchResult[] = [];
  for (const cand of candidates) {
    const utr = (cand.claimedUtr || '').trim().toUpperCase();
    const ordNum = cand.orderNumber.trim().toUpperCase();
    for (const row of rows) {
      if (row.amountPaise !== cand.amountPaise) continue;
      const refUpper = row.reference.toUpperCase();
      const refMatches =
        (utr.length >= 6 && refUpper.includes(utr)) || refUpper.includes(ordNum);
      if (refMatches) {
        matches.push({
          paymentId: cand.paymentId,
          orderId: cand.orderId,
          orderNumber: cand.orderNumber,
          amountPaise: cand.amountPaise,
          claimedUtr: cand.claimedUtr,
          statementRef: row.reference,
          statementDate: row.date,
          rowNumber: row.rowNumber,
        });
        break;
      }
    }
  }
  return matches;
}
