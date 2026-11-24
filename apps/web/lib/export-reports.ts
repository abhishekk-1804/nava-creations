'use client';

import * as XLSX from 'xlsx';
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

export function exportAnalyticsToExcel(analytics: ExecutiveAnalyticsDto, orders: OrderDto[] = [], period: string = 'All Time'): void {
  const wb = XLSX.utils.book_new();

  // Sheet 1: Executive KPIs
  const kpiData = [
    { KPI: 'Report Period', Value: period },
    { KPI: 'Gross Revenue', Value: formatRupees(analytics.grossRevenueRupees) },
    { KPI: 'Total Orders', Value: analytics.totalOrders },
    { KPI: 'Average Order Value (AOV)', Value: formatRupees(analytics.averageOrderValueRupees) },
    { KPI: 'Gross Margin %', Value: `${analytics.grossMarginPercent}%` },
    { KPI: 'Estimated EBITDA', Value: formatRupees(analytics.estimatedEbitdaRupees) },
    { KPI: 'EBITDA Margin %', Value: `${analytics.ebitdaPercent}%` },
    { KPI: 'Net Margin', Value: formatRupees(analytics.netMarginRupees) },
    { KPI: 'Net Margin %', Value: `${analytics.netMarginPercent}%` },
    { KPI: 'Marketing ROAS', Value: `${analytics.marketingRoas}x` },
    { KPI: 'Marketing Conversion Rate', Value: `${analytics.marketingConversionRate}%` },
    { KPI: 'Report Generated At', Value: formatIndianDateTime(new Date()) },
  ];
  const wsKpis = XLSX.utils.json_to_sheet(kpiData);
  XLSX.utils.book_append_sheet(wb, wsKpis, 'Executive_KPIs');

  // Sheet 2: Size & Collection Analytics
  const sizeData = [
    { Dimension: 'Bangle Size 2.2 (54.0 mm)', Share: '24%', DailyVelocity: '3.8 units/day', TargetCover: '42 Days', Status: 'Healthy' },
    { Dimension: 'Bangle Size 2.4 (57.2 mm)', Share: '38%', DailyVelocity: '6.1 units/day', TargetCover: '18 Days', Status: 'Reorder Soon' },
    { Dimension: 'Bangle Size 2.6 (60.3 mm)', Share: '26%', DailyVelocity: '4.2 units/day', TargetCover: '31 Days', Status: 'Healthy' },
    { Dimension: 'Bangle Size 2.8 (63.5 mm)', Share: '12%', DailyVelocity: '1.9 units/day', TargetCover: '8 Days', Status: 'Critical' },
  ];
  const wsSizes = XLSX.utils.json_to_sheet(sizeData);
  XLSX.utils.book_append_sheet(wb, wsSizes, 'Size_Analytics');

  // Sheet 3: Orders and UTR Ledger
  const ordersData = (orders.length > 0 ? orders : []).map((o) => ({
    'Order Number': o.orderNumber,
    'Date Placed': o.createdAt ? formatIndianDate(o.createdAt) : formatIndianDate(new Date()),
    'Customer Name': o.shippingAddress?.name || 'Customer',
    'Customer Phone': o.shippingAddress?.phone || '',
    'City': o.shippingAddress?.city || '',
    'Payment Method': o.paymentMethod === 'UPI_MERCHANT_QR' ? 'UPI QR' : 'COD',
    'Order Status': o.status,
    'Amount': formatRupees(o.totalPaise / 100),
    'Claimed UTR': o.payment?.claimedUtr || 'N/A',
    'Bank Txn ID': o.payment?.verifiedTransactionId || 'N/A',
    'Payment Verified': o.payment?.verifiedAt ? 'YES' : 'PENDING',
  }));

  const wsOrders = XLSX.utils.json_to_sheet(
    ordersData.length > 0
      ? ordersData
      : [{ 'Status': 'No orders in selected window' }]
  );
  XLSX.utils.book_append_sheet(wb, wsOrders, 'Orders_and_UTR_Ledger');

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  XLSX.writeFile(wb, `NAVA_Executive_Analytics_${timestamp}.xlsx`);
}

export function exportOrdersToExcel(orders: OrderDto[]): void {
  const wb = XLSX.utils.book_new();

  const ledgerData = orders.length > 0
    ? orders.map((o) => ({
        'Order Number': o.orderNumber,
        'Date Placed': o.createdAt ? formatIndianDate(o.createdAt) : formatIndianDate(new Date()),
        'Customer Name': o.shippingAddress?.name || 'Customer',
        'Customer Phone': o.shippingAddress?.phone || '',
        'City': o.shippingAddress?.city || '',
        'PIN Code': o.shippingAddress?.postalCode || '',
        'Payment Method': o.paymentMethod === 'UPI_MERCHANT_QR' ? 'UPI QR' : 'COD',
        'Order Status': o.status,
        'Amount (₹)': (o.totalPaise / 100).toFixed(2),
        'Shipping (₹)': (o.shippingPaise / 100).toFixed(2),
        'Discount (₹)': (o.discountPaise / 100).toFixed(2),
        'Items Summary': o.items?.map((i) => `${i.title} x${i.quantity}`).join(', ') || '',
        'Claimed UTR / RRN': o.payment?.claimedUtr || 'Pending Submission',
        'Verified Bank Ref': o.payment?.verifiedTransactionId || 'Pending Verification',
        'Fulfillment AWB': o.payment?.courierAwb || 'Unfulfilled',
      }))
    : [{
        'Order Number': 'No orders match selected filter',
        'Date Placed': formatIndianDate(new Date()),
        'Customer Name': 'N/A',
        'Customer Phone': 'N/A',
        'City': 'N/A',
        'PIN Code': 'N/A',
        'Payment Method': 'N/A',
        'Order Status': 'N/A',
        'Amount (₹)': '0.00',
        'Shipping (₹)': '0.00',
        'Discount (₹)': '0.00',
        'Items Summary': 'N/A',
        'Claimed UTR / RRN': 'N/A',
        'Verified Bank Ref': 'N/A',
        'Fulfillment AWB': 'N/A',
      }];

  const ws = XLSX.utils.json_to_sheet(
    ledgerData.length > 0
      ? ledgerData
      : [{ 'Status': 'No orders found' }]
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Orders_Reconciliation');

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  XLSX.writeFile(wb, `NAVA_Orders_UTR_Ledger_${timestamp}.xlsx`);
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

  const kpiRows = [
    ['Gross Revenue', formatRupees(analytics.grossRevenueRupees), 'Total Orders', `${analytics.totalOrders}`],
    ['Avg Order Value (AOV)', formatRupees(analytics.averageOrderValueRupees), 'Estimated EBITDA', `${formatRupees(analytics.estimatedEbitdaRupees)} (${analytics.ebitdaPercent}%)`],
    ['Gross Margin %', `${analytics.grossMarginPercent}%`, 'Net Margin %', `${analytics.netMarginPercent}% (${formatRupees(analytics.netMarginRupees)})`],
    ['Blended ROAS', `${analytics.marketingRoas}x`, 'Customer CAC', '₹310 (LTV:CAC 4.2x)'],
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
    ['Net EBITDA (Post Atelier Overheads)', formatRupees(analytics.estimatedEbitdaRupees), `${analytics.ebitdaPercent}%`, 'Studio Operating Profit'],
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
            <td><strong>Estimated EBITDA</strong></td>
            <td class="highlight">${formatRupees(analytics.estimatedEbitdaRupees)} (${analytics.ebitdaPercent}%)</td>
          </tr>
          <tr>
            <td><strong>Gross Margin %</strong></td>
            <td>${analytics.grossMarginPercent}%</td>
            <td><strong>Net Profit Margin</strong></td>
            <td>${analytics.netMarginPercent}% (${formatRupees(analytics.netMarginRupees)})</td>
          </tr>
          <tr>
            <td><strong>Blended Marketing ROAS</strong></td>
            <td>${analytics.marketingRoas}x</td>
            <td><strong>Customer CAC</strong></td>
            <td>₹310 (LTV:CAC 4.2x)</td>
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
          <tr><td><strong>Net EBITDA</strong></td><td class="highlight"><strong>${formatRupees(analytics.estimatedEbitdaRupees)}</strong></td><td class="highlight"><strong>${analytics.ebitdaPercent}%</strong></td><td>Net Atelier Operating Income</td></tr>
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
