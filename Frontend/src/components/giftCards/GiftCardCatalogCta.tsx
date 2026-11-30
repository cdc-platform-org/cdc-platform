import Link from 'next/link';
import { useTranslation } from 'next-i18next';
import { Gift } from 'lucide-react';

export default function GiftCardCatalogCta() {
  const { t } = useTranslation('giftCards');

  return (
    <aside className="my-6 flex flex-col gap-4 rounded-2xl border border-cdc-border bg-cdc-surface p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="flex items-center gap-3">
        <Gift className="h-5 w-5 shrink-0 text-cdc-primary-ink" aria-hidden="true" />
        <p className="text-base font-semibold text-cdc-ink">{t('title')}</p>
      </div>
      <Link
        href="/gift-cards"
        className="inline-flex min-h-[44px] shrink-0 items-center justify-center self-start rounded-xl border border-cdc-border px-4 py-2 text-sm font-bold text-cdc-primary-ink no-underline transition-colors hover:bg-cdc-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cdc-primary sm:self-auto"
      >
        {t('tabs.buy')}
      </Link>
    </aside>
  );
}
