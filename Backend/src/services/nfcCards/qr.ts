/**
 * QR code of a card's public link: an SVG string for the card page (the visitor whose phone has NFC switched off
 * scans it from another screen) and SVG / PNG downloads for the admin (print on the plastic card, stickers).
 * The QR always encodes the page link https://<site>/c/<token>, never the vCard.
 */
import QRCode from 'qrcode';

const DARK = '#0b0726'; // CDC night-blue on white keeps the code scannable on every theme

export async function qrSvg(url: string): Promise<string> {
  return QRCode.toString(url, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: DARK, light: '#ffffff' } });
}

export async function qrPng(url: string, widthPx = 1024): Promise<Buffer> {
  const width = Math.min(2048, Math.max(256, Math.round(widthPx)));
  return QRCode.toBuffer(url, { type: 'png', width, margin: 2, errorCorrectionLevel: 'M', color: { dark: DARK, light: '#ffffff' } });
}
