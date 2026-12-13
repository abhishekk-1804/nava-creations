import React from 'react';
import { OrderService } from '@/lib/order-service';
import { SettingsService } from '@/lib/settings-service';
import { authorizeOrderPageRender } from '@/lib/order-access';
import { OrderDetailClient } from '@/components/orders/order-detail-client';
import { OrderAccessGate } from '@/components/orders/order-access-gate';

export const dynamic = 'force-dynamic';

interface OrderPageProps {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<{ token?: string }>;
}

export default async function OrderTrackingPage({ params, searchParams }: OrderPageProps) {
  const { orderNumber } = await params;
  const resolvedSearch = await searchParams;
  const cleanOrderNumber = (orderNumber || '').trim();
  const queryToken = typeof resolvedSearch?.token === 'string' ? resolvedSearch.token.trim() : null;

  if (!cleanOrderNumber) {
    return <OrderAccessGate orderNumber="INVALID" />;
  }

  // Strictly lookup by public random orderNumber — never by legacy sequential IDs.
  const order = await OrderService.getOrder(cleanOrderNumber);

  const access = await authorizeOrderPageRender({
    order,
    orderNumber: cleanOrderNumber,
    queryToken,
  });

  if (!access.authorized || !order) {
    return <OrderAccessGate orderNumber={cleanOrderNumber} />;
  }

  const { guestAccessToken: _stripToken, ...sanitized } = order;
  const serializableOrder = JSON.parse(JSON.stringify(sanitized));
  const settings = await SettingsService.getSettings();

  return (
    <OrderDetailClient
      orderNumber={order.orderNumber}
      initialOrder={serializableOrder}
      signedToken={access.actorType === 'signed_link' ? queryToken : null}
      studioSettings={{
        standardLeadTimeDays: settings.standardLeadTimeDays,
        underReviewEtaText: settings.underReviewEtaText,
        gstStatus: settings.gstStatus,
        paymentWindowMinutes: settings.paymentWindowMinutes,
        alreadyPaidDelaySeconds: settings.alreadyPaidDelaySeconds,
        referralFriendRewardPaise: settings.referralFriendRewardPaise,
        referralAdvocateRewardPaise: settings.referralAdvocateRewardPaise,
        upiVpa: settings.upiVpa,
        upiMode: settings.upiMode || 'STANDARD_VPA',
        merchantCategoryCode: settings.upiMode === 'VERIFIED_MERCHANT' ? settings.merchantCategoryCode || '' : '',
        upiInstructions: settings.upiInstructions || '',
        whatsappNumber: settings.whatsappNumber,
        whatsappDisplay: settings.whatsappDisplay,
        merchantName: settings.merchantName,
        bankTransferAccountName: settings.bankTransferAccountName,
        bankTransferBankName: settings.bankTransferBankName,
        bankTransferAccountNumber: settings.bankTransferAccountNumber,
        bankTransferIfsc: settings.bankTransferIfsc,
      }}
    />
  );
}
