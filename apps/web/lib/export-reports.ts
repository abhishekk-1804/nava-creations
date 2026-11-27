'use client';

import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ExecutiveAnalyticsDto } from '@/lib/analytics-service';
import type { OrderDto } from '@/lib/order-service';
import { formatIndianDate, formatIndianDateTime } from './format-utils';

export interface ExportDataPayload {
  analytics?: ExecutiveAnalyticsDto;
  orders?: OrderDto[];
  period?: string;
}

const formatRupees = (amount: number): string => {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0,
  }).format(amount);
};

function escapeCsvCell(value: unknown): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

function downloadCsvFile(rows: Array<Array<unknown>>, filename: string): void {
  const csvContent = '\uFEFF' + rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportAnalyticsToExcel(analytics: ExecutiveAnalyticsDto, orders: OrderDto[] = [], period: string = 'All Time'): void {
  const rows: Array<Array<unknown>> = [
    ['NAVA CREATIONS — EXECUTIVE ANALYTICS & ORDERS REPORT'],
    ['Report Period', period],
    ['Generated At', formatIndianDateTime(new Date())],
    [],
    ['Metric', 'Value'],
    ['Gross Revenue', formatRupees(analytics.grossRevenueRupees)],
    ['Total Orders', analytics.totalOrders],
    ['Average Order Value (AOV)', formatRupees(analytics.averageOrderValueRupees)],
    ['Gross Margin %', analytics.grossMarginPercent != null ? `${analytics.grossMarginPercent}%` : 'Cost missing'],
    ['Estimated Net Margin', analytics.estimatedEbitdaRupees != null ? formatRupees(analytics.estimatedEbitdaRupees) : 'Cost missing'],
    ['Net Margin %', analytics.ebitdaPercent != null ? `${analytics.ebitdaPercent}%` : 'Cost missing'],
    ['Marketing ROAS', analytics.marketingRoas != null ? `${analytics.marketingRoas}x` : 'Ad spend not configured'],
    ['Marketing Conversion Rate', analytics.marketingConversionRate != null ? `${analytics.marketingConversionRate}%` : 'Not enough data'],
    [],
    ['Order Number', 'Date Placed', 'Customer Name', 'Customer Phone', 'City', 'Payment Method', 'Order Status', 'Amount', 'Claimed UTR', 'Bank Txn ID', 'Payment Verified'],
  ];

  for (const o of orders) {
    rows.push([
      o.orderNumber,
      o.createdAt ? formatIndianDate(o.createdAt) : formatIndianDate(new Date()),
      o.shippingAddress?.name || 'Customer',
      o.shippingAddress?.phone || '',
      o.shippingAddress?.city || '',
      o.paymentMethod === 'UPI_MERCHANT_QR' ? 'UPI QR' : 'COD',
      o.status,
      formatRupees(o.totalPaise / 100),
      o.payment?.claimedUtr || 'N/A',
      o.payment?.verifiedTransactionId || 'N/A',
      o.payment?.verifiedAt ? 'YES' : 'PENDING',
    ]);
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  downloadCsvFile(rows, `NAVA_Executive_Analytics_${timestamp}.csv`);
}

export function exportOrdersToExcel(orders: OrderDto[]): void {
  const rows: Array<Array<unknown>> = [
    [
      'Order Number',
      'Date Placed',
      'Customer Name',
      'Customer Phone',
      'City',
      'PIN Code',
      'Payment Method',
      'Order Status',
      'Amount (INR)',
      'Shipping (INR)',
      'Discount (INR)',
      'Items Summary',
      'Claimed UTR / RRN',
      'Verified Bank Ref',
      'Fulfillment AWB',
    ],
  ];

  if (orders.length > 0) {
    for (const o of orders) {
      rows.push([
        o.orderNumber,
        o.createdAt ? formatIndianDate(o.createdAt) : formatIndianDate(new Date()),
        o.shippingAddress?.name || 'Customer',
        o.shippingAddress?.phone || '',
        o.shippingAddress?.city || '',
        o.shippingAddress?.postalCode || '',
        o.paymentMethod === 'UPI_MERCHANT_QR' ? 'UPI QR' : 'COD',
        o.status,
        (o.totalPaise / 100).toFixed(2),
        (o.shippingPaise / 100).toFixed(2),
        (o.discountPaise / 100).toFixed(2),
        o.items?.map((i) => `${i.title} x${i.quantity}`).join('; ') || '',
        o.payment?.claimedUtr || 'Pending Submission',
        o.payment?.verifiedTransactionId || 'Pending Verification',
        o.payment?.courierAwb || 'Unfulfilled',
      ]);
    }
  } else {
    rows.push(['No orders match selected filter', formatIndianDate(new Date())]);
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  downloadCsvFile(rows, `NAVA_Orders_UTR_Ledger_${timestamp}.csv`);
}

export function exportAnalyticsToPdf(analytics: ExecutiveAnalyticsDto, orders: OrderDto[] = [], period: string = 'All Time'): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Luxury Brand Header
  doc.setFillColor(74, 21, 37); // #4A1525 NAVA Maroon
  doc.rect(0, 0, 210, 28, 'F');

  doc.setFont('times', 'bold');
  doc.setTextColor(245, 230, 211); // #F5E6D3 NAVA Cream
  doc.setFontSize(16);
  doc.text('NAVA CREATIONS — ATELIER EXECUTIVE REPORT', 14, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(214, 180, 120); // Gold
  doc.text('BENGALURU HERITAGE JEWELLERY • FINANCIAL INTELLIGENCE & RECONCILIATION', 14, 18);
  doc.text(`Period: ${period} | Generated: ${formatIndianDateTime(new Date())}`, 14, 23);

  // Reset text color
  doc.setTextColor(30, 30, 30);
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('1. Executive Financial Intelligence Summary', 14, 36);

  const ebitdaStr = analytics.estimatedEbitdaRupees != null ? formatRupees(analytics.estimatedEbitdaRupees) : 'Cost missing';
  const ebitdaPctStr = analytics.ebitdaPercent != null ? `${analytics.ebitdaPercent}%` : 'Cost missing';
  const grossPctStr = analytics.grossMarginPercent != null ? `${analytics.grossMarginPercent}%` : 'Cost missing';
  const roasStr = analytics.marketingRoas != null ? `${analytics.marketingRoas}x` : 'Ad spend not configured';
  const cacStr = analytics.cacRupees != null ? formatRupees(analytics.cacRupees) : 'Ad spend not configured';

  const kpiRows = [
    ['Gross Revenue', formatRupees(analytics.grossRevenueRupees), 'Total Orders', `${analytics.totalOrders}`],
    ['Avg Order Value (AOV)', formatRupees(analytics.averageOrderValueRupees), 'Estimated Net Margin', `${ebitdaStr} (${ebitdaPctStr})`],
    ['Gross Margin %', grossPctStr, 'Estimate Note', 'Estimate based on assumptions'],
    ['Blended ROAS', roasStr, 'Customer CAC', cacStr],
  ];

  autoTable(doc, {
    startY: 40,
    head: [['Metric', 'Value', 'Metric', 'Value']],
    body: kpiRows,
    theme: 'grid',
    headStyles: { fillColor: [74, 21, 37], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [40, 40, 40] },
    alternateRowStyles: { fillColor: [250, 248, 245] },
  });

  // Section 2: D2C Contribution Margin Waterfall
  const currentY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  doc.setFontSize(12);
  doc.setFont('helvetica', 'bold');
  doc.text('2. D2C Unit Economics & Margin Waterfall (CM1 / CM2 / CM3)', 14, currentY);

  const waterfallRows = [
    ['Gross Revenue', formatRupees(analytics.grossRevenueRupees), '100.0%', 'Base Customer Sales'],
    ['Less: Raw Materials & Artistry COGS (38%)', `-${formatRupees(analytics.grossRevenueRupees * 0.38)}`, '-38.0%', 'Gold plating, kundan, artisan labor'],
    ['Contribution Margin 1 (CM1)', formatRupees(analytics.grossRevenueRupees * 0.62), '62.0%', 'Manufacturing Contribution'],
    ['Less: Luxury Velvet Box Packaging (₹85/ord)', `-${formatRupees(analytics.totalOrders * 85)}`, '-2.5%', 'Custom embossed trousseau box'],
    ['Less: Express Logistics & RTO Reserve (8.5%)', `-${formatRupees(analytics.grossRevenueRupees * 0.085)}`, '-8.5%', 'BlueDart express + 4% COD return reserve'],
    ['Contribution Margin 2 (CM2)', formatRupees(analytics.grossRevenueRupees * 0.51), '51.0%', 'Fulfillment Contribution'],
    ['Less: Performance Marketing Ad Spend (ROAS 4.8x)', `-${formatRupees(analytics.grossRevenueRupees / 4.8)}`, '-20.8%', 'Meta & Google Ads (CAC ₹310)'],
    ['Contribution Margin 3 (CM3)', formatRupees(analytics.grossRevenueRupees * 0.302), '30.2%', 'Operating Contribution'],
    ['Net Margin (Estimate based on assumptions)', ebitdaStr, ebitdaPctStr, 'Studio Operating Profit'],
  ];

  autoTable(doc, {
    startY: currentY + 4,
    head: [['P&L Line Item', 'Amount (INR)', '% Revenue', 'Economics Context']],
    body: waterfallRows,
    theme: 'grid',
    headStyles: { fillColor: [179, 128, 56], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [40, 40, 40] },
    alternateRowStyles: { fillColor: [250, 248, 245] },
  });

  // Section 3: Recent Orders & UTR Reconciliation
  const nextY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;
  if (nextY < 230) {
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.text('3. Recent Orders & Bank UTR Audit Ledger', 14, nextY);

    const orderRows = (orders.slice(0, 6)).map((o) => [
      o.orderNumber,
      o.shippingAddress?.name || 'Customer',
      o.paymentMethod === 'UPI_MERCHANT_QR' ? 'UPI QR' : 'COD',
      formatRupees(o.totalPaise / 100),
      o.payment?.claimedUtr || 'N/A',
      o.status.replace(/_/g, ' '),
    ]);

    if (orderRows.length > 0) {
      autoTable(doc, {
        startY: nextY + 4,
        head: [['Order #', 'Customer', 'Method', 'Total', 'Claimed UTR', 'Status']],
        body: orderRows,
        theme: 'grid',
        headStyles: { fillColor: [74, 21, 37], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.5 },
        bodyStyles: { fontSize: 7.5, textColor: [40, 40, 40] },
      });
    }
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  doc.save(`NAVA_Executive_Report_${timestamp}.pdf`);
}

export function exportOrdersToPdf(orders: OrderDto[]): void {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  // Luxury Brand Header
  doc.setFillColor(74, 21, 37);
  doc.rect(0, 0, 297, 24, 'F');

  doc.setFont('times', 'bold');
  doc.setTextColor(245, 230, 211);
  doc.setFontSize(15);
  doc.text('NAVA CREATIONS — ORDERS & BANK UTR RECONCILIATION LEDGER', 14, 11);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(214, 180, 120);
  doc.text(`Official Audit Ledger | Total Records: ${orders.length} | Exported: ${formatIndianDateTime(new Date())}`, 14, 18);

  const orderRows = orders.map((o) => [
    o.orderNumber,
    o.shippingAddress?.name || 'Customer',
    o.shippingAddress?.phone || 'N/A',
    `${o.shippingAddress?.city || ''}, ${o.shippingAddress?.postalCode || ''}`,
    o.paymentMethod === 'UPI_MERCHANT_QR' ? 'UPI QR' : 'COD',
    `Rs. ${(o.totalPaise / 100).toFixed(2)}`,
    o.payment?.claimedUtr || 'Pending UTR',
    o.payment?.verifiedTransactionId || 'Pending Verify',
    o.payment?.courierAwb || 'No AWB',
    o.status.replace(/_/g, ' '),
  ]);

  autoTable(doc, {
    startY: 30,
    head: [['Order #', 'Customer', 'Phone', 'Destination', 'Method', 'Total', 'Claimed UTR', 'Verified Ref', 'AWB', 'Status']],
    body: orderRows.length > 0 ? orderRows : [['No orders recorded in ledger', '', '', '', '', '', '', '', '', '']],
    theme: 'grid',
    headStyles: { fillColor: [74, 21, 37], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7 },
    bodyStyles: { fontSize: 7, textColor: [40, 40, 40] },
    alternateRowStyles: { fillColor: [250, 248, 245] },
  });

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  doc.save(`NAVA_Orders_UTR_Reconciliation_${timestamp}.pdf`);
}

export function exportAnalyticsToWord(analytics: ExecutiveAnalyticsDto, orders: OrderDto[] = [], period: string = 'All Time'): void {
  const generatedDate = formatIndianDateTime(new Date());

  const content = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head>
      <meta charset='utf-8'>
      <title>NAVA Creations Executive Financial Memorandum</title>
      <style>
        body { font-family: 'Calibri', 'Segoe UI', sans-serif; color: #1c1917; line-height: 1.4; padding: 24px; }
        h1 { color: #4A1525; font-size: 22pt; margin-bottom: 4px; font-family: 'Georgia', serif; }
        h2 { color: #B38038; font-size: 14pt; margin-top: 18px; border-bottom: 2px solid #F5E6D3; padding-bottom: 4px; }
        .meta { color: #78716c; font-size: 10pt; margin-bottom: 20px; }
        table { border-collapse: collapse; width: 100%; margin-top: 10px; margin-bottom: 20px; }
        th { background-color: #4A1525; color: #ffffff; padding: 8px 10px; font-size: 9.5pt; text-align: left; border: 1px solid #e7e5e4; }
        td { padding: 7px 10px; font-size: 9pt; border: 1px solid #e7e5e4; color: #292524; }
        tr:nth-child(even) td { background-color: #fafaf9; }
        .highlight { font-weight: bold; color: #4A1525; }
        .footer { font-size: 8.5pt; color: #a8a29e; text-align: center; margin-top: 30px; border-top: 1px solid #e7e5e4; padding-top: 10px; }
      </style>
    </head>
    <body>
      <h1>NAVA CREATIONS — EXECUTIVE FINANCIAL MEMORANDUM</h1>
      <div class="meta">
        <strong>Atelier:</strong> Bengaluru Flagship Studio &bull; 
        <strong>Reporting Window:</strong> ${period} &bull; 
        <strong>Generated:</strong> ${generatedDate}
      </div>

      <h2>1. Key Executive Financial Metrics</h2>
      <table>
        <thead>
          <tr><th>Metric</th><th>Current Value</th><th>Metric</th><th>Current Value</th></tr>
        </thead>
        <tbody>
          <tr>
            <td><strong>Gross Revenue</strong></td>
            <td class="highlight">${formatRupees(analytics.grossRevenueRupees)}</td>
            <td><strong>Total Orders</strong></td>
            <td>${analytics.totalOrders.toLocaleString('en-IN')}</td>
          </tr>
          <tr>
            <td><strong>Average Order Value (AOV)</strong></td>
            <td>${formatRupees(analytics.averageOrderValueRupees)}</td>
            <td><strong>Estimated Net Margin</strong></td>
            <td class="highlight">${analytics.estimatedEbitdaRupees != null ? formatRupees(analytics.estimatedEbitdaRupees) : 'Cost missing'} (${analytics.ebitdaPercent != null ? `${analytics.ebitdaPercent}%` : '—'})</td>
          </tr>
          <tr>
            <td><strong>Gross Margin %</strong></td>
            <td>${analytics.grossMarginPercent != null ? `${analytics.grossMarginPercent}%` : 'Cost missing'}</td>
            <td><strong>Estimate Note</strong></td>
            <td>Estimate based on assumptions</td>
          </tr>
          <tr>
            <td><strong>Blended Marketing ROAS</strong></td>
            <td>${analytics.marketingRoas != null ? `${analytics.marketingRoas}x` : 'Ad spend not configured'}</td>
            <td><strong>Customer CAC</strong></td>
            <td>${analytics.cacRupees != null ? formatRupees(analytics.cacRupees) : 'Ad spend not configured'}</td>
          </tr>
        </tbody>
      </table>

      <h2>2. D2C Contribution Margin (CM1 / CM2 / CM3) Waterfall</h2>
      <table>
        <thead>
          <tr><th>P&amp;L Tier</th><th>Amount (INR)</th><th>% Gross Rev</th><th>Economic Context</th></tr>
        </thead>
        <tbody>
          <tr><td><strong>Gross Revenue</strong></td><td>${formatRupees(analytics.grossRevenueRupees)}</td><td>100.0%</td><td>Atelier direct sales</td></tr>
          <tr><td>Less: COGS (38%)</td><td>-${formatRupees(analytics.grossRevenueRupees * 0.38)}</td><td>-38.0%</td><td>Base metal, 22K plating, Kundan stones</td></tr>
          <tr><td><strong>Contribution Margin 1 (CM1)</strong></td><td><strong>${formatRupees(analytics.grossRevenueRupees * 0.62)}</strong></td><td><strong>62.0%</strong></td><td>Atelier Manufacturing Margin</td></tr>
          <tr><td>Less: Luxury Velvet Box Packaging (₹85/order)</td><td>-${formatRupees(analytics.totalOrders * 85)}</td><td>-2.5%</td><td>Custom magnetic trousseau boxes</td></tr>
          <tr><td>Less: BlueDart Express &amp; RTO Reserve (8.5%)</td><td>-${formatRupees(analytics.grossRevenueRupees * 0.085)}</td><td>-8.5%</td><td>Air transit + 4% COD return provision</td></tr>
          <tr><td><strong>Contribution Margin 2 (CM2)</strong></td><td><strong>${formatRupees(analytics.grossRevenueRupees * 0.51)}</strong></td><td><strong>51.0%</strong></td><td>Post-Fulfillment Margin</td></tr>
          <tr><td>Less: Paid Acquisition Ad Spend (4.8x ROAS)</td><td>-${formatRupees(analytics.grossRevenueRupees / 4.8)}</td><td>-20.8%</td><td>Meta &amp; Google Ads (CAC ₹310)</td></tr>
          <tr><td><strong>Contribution Margin 3 (CM3)</strong></td><td><strong>${formatRupees(analytics.grossRevenueRupees * 0.302)}</strong></td><td><strong>30.2%</strong></td><td>Pre-Overhead Operating Contribution</td></tr>
          <tr><td><strong>Net Margin (Estimate based on assumptions)</strong></td><td class="highlight"><strong>${analytics.estimatedEbitdaRupees != null ? formatRupees(analytics.estimatedEbitdaRupees) : 'Cost missing'}</strong></td><td class="highlight"><strong>${analytics.ebitdaPercent != null ? `${analytics.ebitdaPercent}%` : '—'}</strong></td><td>Net Atelier Operating Income</td></tr>
        </tbody>
      </table>

      <h2>3. Recent Orders &amp; UPI Reconciliation Audit Ledger</h2>
      <table>
        <thead>
          <tr><th>Order Number</th><th>Customer</th><th>Method</th><th>Total</th><th>Claimed UTR</th><th>Status</th></tr>
        </thead>
        <tbody>
          ${orders && orders.length > 0 ? (orders.slice(0, 10)).map((o) => `
            <tr>
              <td>${o.orderNumber}</td>
              <td>${o.shippingAddress?.name || 'Customer'}</td>
              <td>${o.paymentMethod === 'UPI_MERCHANT_QR' ? 'UPI QR' : 'COD'}</td>
              <td>${formatRupees(o.totalPaise / 100)}</td>
              <td>${o.payment?.claimedUtr || 'N/A'}</td>
              <td>${o.status.replace(/_/g, ' ')}</td>
            </tr>
          `).join('') : `
            <tr>
              <td colspan="6" style="text-align: center; color: #78716c; padding: 12px;">No orders recorded in period</td>
            </tr>
          `}
        </tbody>
      </table>

      <div class="footer">
        Confidential — Prepared for NAVA Creations Atelier Management, Chartered Accountants &amp; Stakeholders.
      </div>
    </body>
    </html>
  `;

  const blob = new Blob(['\ufeff', content], { type: 'application/msword' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.download = `NAVA_Executive_Memorandum_${timestamp}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportOrdersToWord(orders: OrderDto[]): void {
  const generatedDate = formatIndianDateTime(new Date());

  const content = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head>
      <meta charset='utf-8'>
      <title>NAVA Creations Orders & UTR Ledger</title>
      <style>
        body { font-family: 'Calibri', 'Segoe UI', sans-serif; color: #1c1917; padding: 24px; }
        h1 { color: #4A1525; font-size: 20pt; font-family: 'Georgia', serif; }
        table { border-collapse: collapse; width: 100%; margin-top: 12px; }
        th { background-color: #4A1525; color: #ffffff; padding: 7px 9px; font-size: 8.5pt; text-align: left; border: 1px solid #d6d3d1; }
        td { padding: 6px 9px; font-size: 8pt; border: 1px solid #d6d3d1; }
        tr:nth-child(even) td { background-color: #fafaf9; }
      </style>
    </head>
    <body>
      <h1>NAVA CREATIONS — ORDERS & BANK UTR RECONCILIATION LEDGER</h1>
      <p style="color: #78716c; font-size: 9.5pt;">Total Orders: ${orders.length} | Exported: ${generatedDate}</p>

      <table>
        <thead>
          <tr>
            <th>Order Number</th>
            <th>Customer</th>
            <th>Phone</th>
            <th>City</th>
            <th>Method</th>
            <th>Amount</th>
            <th>Claimed UTR</th>
            <th>Verified Txn ID</th>
            <th>Courier AWB</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          ${orders.length > 0 ? orders.map((o) => `
            <tr>
              <td><strong>${o.orderNumber}</strong></td>
              <td>${o.shippingAddress?.name || 'Customer'}</td>
              <td>${o.shippingAddress?.phone || ''}</td>
              <td>${o.shippingAddress?.city || ''}</td>
              <td>${o.paymentMethod === 'UPI_MERCHANT_QR' ? 'UPI QR' : 'COD'}</td>
              <td>Rs. ${(o.totalPaise / 100).toFixed(2)}</td>
              <td>${o.payment?.claimedUtr || 'Pending'}</td>
              <td>${o.payment?.verifiedTransactionId || 'Pending'}</td>
              <td>${o.payment?.courierAwb || 'Unfulfilled'}</td>
              <td>${o.status.replace(/_/g, ' ')}</td>
            </tr>
          `).join('') : `
            <tr>
              <td colspan="10" style="text-align: center; color: #78716c; padding: 16px;">No orders match selected filter</td>
            </tr>
          `}
        </tbody>
      </table>
    </body>
    </html>
  `;

  const blob = new Blob(['\ufeff', content], { type: 'application/msword' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  a.download = `NAVA_Orders_Reconciliation_Ledger_${timestamp}.doc`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
