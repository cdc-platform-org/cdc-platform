/**
 * Trend source (a) — our own store: completed purchases by store category
 * and price band over the last 7 and 30 days, plus the top sellers.
 * Exports: collectStoreSignals, StoreSignals.
 *
 * Product page views are not tracked in the DB, so conversion cannot be
 * computed yet; the brief is told that explicitly instead of guessing.
 */
import { prisma } from '../../../lib/prisma';
import { normalizeProductCategory } from '../../marketplace/productCategories';

export interface StoreSignals {
  windowDays: [7, 30];
  viewsTracked: false;
  byCategory: Array<{ category: string; sales7: number; sales30: number; revenueGel30: number; avgPriceGel: number }>;
  priceBands: Array<{ band: string; sales30: number }>;
  topProducts: Array<{ title: string; category: string; priceGel: number; sales30: number }>;
}

const BANDS: Array<[string, number, number]> = [
  ['0-5 GEL', 0, 500],
  ['5-15 GEL', 500, 1500],
  ['15-30 GEL', 1500, 3000],
  ['30+ GEL', 3000, Infinity],
];

export async function collectStoreSignals(now = new Date()): Promise<StoreSignals> {
  const since30 = new Date(now.getTime() - 30 * 86_400_000);
  const since7 = new Date(now.getTime() - 7 * 86_400_000);
  const purchases = await prisma.productPurchase.findMany({
    where: { paymentStatus: 'COMPLETED', createdAt: { gte: since30 } },
    select: { amount: true, createdAt: true, product: { select: { id: true, title: true, titleEn: true, category: true, price: true } } },
    take: 5000,
  });
  const cats = new Map<string, { sales7: number; sales30: number; revenue: number; priceSum: number }>();
  const products = new Map<string, { title: string; category: string; priceGel: number; sales30: number }>();
  const bands = BANDS.map(([band]) => ({ band, sales30: 0 }));
  for (const p of purchases) {
    const category = normalizeProductCategory(p.product.category) ?? p.product.category;
    const c = cats.get(category) ?? { sales7: 0, sales30: 0, revenue: 0, priceSum: 0 };
    c.sales30 += 1;
    if (p.createdAt >= since7) c.sales7 += 1;
    c.revenue += p.amount;
    c.priceSum += p.product.price;
    cats.set(category, c);
    const band = BANDS.findIndex(([, lo, hi]) => p.product.price >= lo && p.product.price < hi);
    if (band >= 0) bands[band].sales30 += 1;
    const prod = products.get(p.product.id) ?? { title: p.product.titleEn || p.product.title, category, priceGel: p.product.price / 100, sales30: 0 };
    prod.sales30 += 1;
    products.set(p.product.id, prod);
  }
  return {
    windowDays: [7, 30],
    viewsTracked: false,
    byCategory: [...cats.entries()]
      .map(([category, c]) => ({ category, sales7: c.sales7, sales30: c.sales30, revenueGel30: Math.round(c.revenue) / 100, avgPriceGel: Math.round(c.priceSum / c.sales30) / 100 }))
      .sort((a, b) => b.sales30 - a.sales30),
    priceBands: bands,
    topProducts: [...products.values()].sort((a, b) => b.sales30 - a.sales30).slice(0, 10),
  };
}
