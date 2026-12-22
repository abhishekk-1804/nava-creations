import { NextRequest, NextResponse } from 'next/server';
import { OrderService } from '@/lib/order-service';
import { authorizeOrderApiRequest } from '@/lib/order-access';
import { verifyAdminSession } from '@/lib/auth';
import { SettingsService } from '@/lib/settings-service';
import {
  OrderDocumentService,
  isOrderEligibleForOfficialReceipt,
} from '@/lib/order-document-service';
import {
  generateGiftSlipPdf,
  generateOrderReceiptPdf,
  type OrderDocumentSnapshot,
} from '@/lib/order-pdf-generator';

function maskPaymentRef(ref?: string | null): string | null {
  if (!ref || typeof ref !== 'string') return null;
  const clean = ref.trim();
  if (!clean) return null;
  if (clean.length <= 4) return clean;
  return `••••${clean.slice(-4)}`;
}

function safeFileSegment(input: string): string {
  return input.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'order';
}

function pdfResponse(bytes: Uint8Array, filename: string) {
  return new NextResponse(Buffer.from(bytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store',
      'Referrer-Policy': 'no-referrer',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ orderNumber: string }> }
) {
  try {
    const { orderNumber } = await params;
    const cleanOrderNumber = (orderNumber || '').trim();
    if (!cleanOrderNumber) {
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const order = await OrderService.getOrder(cleanOrderNumber);
    if (!order) {
      const isAdmin = Boolean(await verifyAdminSession(request));
      if (isAdmin) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }
      return NextResponse.json(
        { error: 'Unauthorized', message: 'Authentication required.' },
        { status: 401 }
      );
    }

    const access = await authorizeOrderApiRequest(request, order, {
      requiredScope: 'FULL',
      isMutation: false,
    });
    if (!access.authorized) {
      return NextResponse.json(
        {
          error: access.statusCode === 403 ? 'Forbidden' : 'Unauthorized',
          message:
            access.statusCode === 403
              ? 'You do not have permission to access this invoice.'
              : 'Authentication required.',
        },
        { status: access.statusCode }
      );
    }

    const url = new URL(request.url);
    const format = (url.searchParams.get('format') || '').trim().toLowerCase();
    const docTypeParam = (url.searchParams.get('type') || '').trim().toLowerCase();
    const docIdParam = (url.searchParams.get('docId') || '').trim();
    const safeOrder = safeFileSegment(order.orderNumber);

    // Price-free Gift / Packing Slip PDF
    if (format === 'pdf' && docTypeParam === 'gift') {
      if (order.status === 'CANCELLED') {
        return NextResponse.json(
          { error: 'Conflict', message: 'Gift slip is unavailable for cancelled orders.' },
          { status: 409 }
        );
      }
      const giftData = await OrderDocumentService.getGiftSlipData(order.orderNumber);
      if (!giftData) {
        return NextResponse.json({ error: 'Order not found' }, { status: 404 });
      }
      const bytes = await generateGiftSlipPdf(giftData);
      return pdfResponse(bytes, `NAVA-Gift-Slip-${safeOrder}.pdf`);
    }

    const canDownload = isOrderEligibleForOfficialReceipt(order);
    const allDocs = await OrderDocumentService.listDocumentsForOrder(order.orderNumber);
    const issuedPrimary = allDocs.find(
      (d) => d.documentType === 'ORDER_RECEIPT' || d.documentType === 'TAX_INVOICE'
    );
    const creditNotes = allDocs.filter((d) => d.documentType === 'CREDIT_NOTE');

    // Official Receipt / Tax Invoice / Credit Note PDF
    if (format === 'pdf') {
      if (docTypeParam === 'credit-note' || docIdParam) {
        const targetCredit = docIdParam
          ? creditNotes.find((c) => c.id === docIdParam)
          : creditNotes[creditNotes.length - 1];
        if (!targetCredit) {
          return NextResponse.json(
            { error: 'Not Found', message: 'No credit note has been issued for this order.' },
            { status: 404 }
          );
        }
        const cnSnap = targetCredit.snapshotJson as unknown as OrderDocumentSnapshot;
        const cnBytes = await generateOrderReceiptPdf(cnSnap);
        return pdfResponse(cnBytes, `NAVA-Credit-Note-${safeOrder}.pdf`);
      }

      if (!issuedPrimary && !canDownload) {
        return NextResponse.json(
          {
            error: 'Conflict',
            code: 'RECEIPT_NOT_ISSUED',
            message:
              'Official receipt is issued only after payment verification (or COD dispatch).',
          },
          { status: 409 }
        );
      }

      const activeDoc =
        issuedPrimary ?? (await OrderDocumentService.issueOrderDocumentIfEligible(order.orderNumber));
      if (!activeDoc) {
        return NextResponse.json(
          {
            error: 'Conflict',
            code: 'RECEIPT_NOT_ISSUED',
            message: 'Official receipt is not yet available for this order.',
          },
          { status: 409 }
        );
      }

      const snapshot = activeDoc.snapshotJson as unknown as OrderDocumentSnapshot;
      const bytes = await generateOrderReceiptPdf(snapshot);
      const prefix = activeDoc.documentType === 'TAX_INVOICE' ? 'NAVA-Tax-Invoice' : 'NAVA-Receipt';
      return pdfResponse(bytes, `${prefix}-${safeOrder}.pdf`);
    }

    // Default JSON response: preserve HTTP 403 for unpaid / pre-dispatch orders (backward compatibility)
    if (!issuedPrimary && !canDownload) {
      return NextResponse.json(
        {
          error: 'Forbidden',
          message:
            'Invoice is available only after payment verification or COD dispatch/collection.',
        },
        { status: 403 }
      );
    }

    const activeDoc =
      issuedPrimary ??
      (canDownload ? await OrderDocumentService.issueOrderDocumentIfEligible(order.orderNumber) : null);
    const settings = await SettingsService.getSettings();
    const gstNote =
      settings.gstStatus === 'regular'
        ? 'GST Inclusive Handcrafted Jewellery Receipt'
        : settings.gstStatus === 'composition'
        ? 'GST Composition Scheme — Regular Order Receipt'
        : 'Handcrafted Atelier Order Receipt';

    const docSnapshot = activeDoc?.snapshotJson as unknown as OrderDocumentSnapshot | undefined;

    return NextResponse.json(
      {
        success: true,
        invoice: {
          orderNumber: order.orderNumber,
          documentNumber: activeDoc?.documentNumber ?? `RCPT-${order.orderNumber}`,
          documentType: activeDoc?.documentType ?? 'ORDER_RECEIPT',
          title: docSnapshot?.title ?? 'Order Receipt',
          issuedAt: docSnapshot?.issuedAtIso ?? order.createdAt,
          issuedAtIst: docSnapshot?.issuedAtIst ?? null,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.payment?.status || order.status,
          maskedPaymentRef:
            docSnapshot?.payment?.maskedPaymentRef ??
            maskPaymentRef(order.payment?.verifiedTransactionId || order.payment?.claimedUtr),
          gstNote: docSnapshot?.subtitle ?? gstNote,
          subtotalPaise: docSnapshot?.totals?.subtotalPaise ?? order.subtotalPaise,
          shippingPaise: docSnapshot?.totals?.shippingPaise ?? order.shippingPaise,
          discountPaise: docSnapshot?.totals?.discountPaise ?? order.discountPaise,
          totalPaise: docSnapshot?.totals?.grandTotalPaise ?? order.totalPaise,
          items: order.items,
          shippingAddress: docSnapshot?.buyer ?? order.shippingAddress,
          courierName: order.courierName || null,
          courierAwb: order.courierAwb || order.payment?.courierAwb || null,
          pdfUrl: `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf`,
          giftSlipUrl: `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf&type=gift`,
          creditNotes: creditNotes.map((cn) => ({
            id: cn.id,
            documentNumber: cn.documentNumber,
            reason: cn.reason,
            issuedAt: cn.issuedAt.toISOString(),
            pdfUrl: `/api/orders/${encodeURIComponent(order.orderNumber)}/invoice?format=pdf&type=credit-note&docId=${encodeURIComponent(cn.id)}`,
          })),
        },
      },
      {
        status: 200,
        headers: {
          'Referrer-Policy': 'no-referrer',
          'Cache-Control': 'private, no-store',
        },
      }
    );
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Failed to generate invoice';
    return NextResponse.json({ error: 'Internal Server Error', message }, { status: 500 });
  }
}
