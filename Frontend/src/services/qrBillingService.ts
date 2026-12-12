// API client for the 1 GEL LEGO QR code (paid from 2027-04-01): status, spending a bought credit and starting the
// BOG checkout. The server decides what is free and what it costs (Backend services/payments/qrCodeCredits.ts);
// the date here is only the fallback shown until the status answer arrives.
import { isAxiosError } from 'axios';
import apiClient from './apiClient';

export const QR_PAID_STARTS_AT = new Date('2027-04-01T00:00:00+04:00');

export interface QrBillingStatus {
  isFreePeriod: boolean;
  priceTetri: number;
  availableCredits: number;
}

export async function getQrBillingStatus(): Promise<QrBillingStatus> {
  const { data } = await apiClient.get<QrBillingStatus>('/payments/qr-code/status', { silent401: true });
  return data;
}

/** True when this download is allowed (free, or one credit spent); false when it has to be bought first. */
export async function consumeQrCredit(): Promise<boolean> {
  try {
    await apiClient.post('/payments/qr-code/consume');
    return true;
  } catch (err) {
    if (isAxiosError(err) && err.response?.status === 402) return false;
    throw err;
  }
}

/** Opens a BOG order for one code and returns the bank page to send the buyer to. */
export async function startQrCheckout(lang?: string): Promise<string> {
  const { data } = await apiClient.post<{ redirectUrl: string }>('/payments/qr-code/checkout', { lang });
  return data.redirectUrl;
}
