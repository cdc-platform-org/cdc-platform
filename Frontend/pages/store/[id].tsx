import { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { GetServerSideProps } from 'next';
import { useTranslation } from 'next-i18next';
import { serverSideTranslations } from 'next-i18next/serverSideTranslations';
import { Download, FolderOpen, Sparkles, ChevronDown, ShoppingBag, Zap, Upload, Code2, ShieldCheck, Tag, ExternalLink, ShieldAlert, PenTool } from 'lucide-react';
import SiteHeader from '../../src/components/layout/SiteHeader';
import SEOHead from '../../src/components/seo/SEOHead';
import { ogImagePath } from '../../src/utils/seo';
import SocialShareButtons from '../../src/components/shared/SocialShareButtons';
import GiftThisButton from '../../src/components/giftCards/GiftThisButton';
import SiteFooter from '../../src/components/layout/SiteFooter';
import BackButton from '../../src/components/common/BackButton';
import MarkdownContent from '../../src/components/shared/MarkdownContent';
import ProductGallery from '../../src/components/shared/ProductGallery';
import VideoEmbed, { parseVideoUrl } from '../../src/components/shared/VideoEmbed';
import ProductPreviewVideo from '../../src/components/store/ProductPreviewVideo';
import TutorialVideoSection from '../../src/components/videoTutorials/TutorialVideoSection';
import ProductReviewsSection from '../../src/components/store/ProductReviewsSection';
import ProductDownloadList from '../../src/components/store/ProductDownloadList';
import MobileBuyBar from '../../src/components/store/MobileBuyBar';
import { useAuth } from '../../src/context/AuthContext';
import { useAuthModal } from '../../src/context/AuthModalContext';
import StarRating from '../../src/components/community/StarRating';
import { designEditorDict } from '../../src/components/designEditor/i18n';
import {
  getProduct,
  claimFreeProduct,
  getProductDownload,
  ProductDownload,
  productTitle,
  productDescription,
  DigitalProduct,
  LICENSE_LABELS,
  HowItWorksIcon,
} from '../../src/services/productService';
import { checkoutProduct, validatePromoCode, PromoValidationResult } from '../../src/services/paymentService';
import { checkoutProductStripe, stripeWithBogFallback } from '../../src/services/stripePaymentService';
import CheckoutGatewayPicker, { useCheckoutGateway } from '../../src/components/payments/CheckoutGatewayPicker';
import { formatPrice } from '../../src/utils/coursePricing';
import { resolveLocale } from '@/src/utils/locale';
import { localizePromoError } from '../../src/components/shared/PromoCodeField';
import { productCategoryLabel } from '../../src/data/productCategories';

// Fixed id of the seeded "AI Business Assistant" trial listing (see
// Backend's 20260807010000_seed_ai_business_trial_product migration) — a
// web-based SaaS tool represented as a $0 marketplace product, not a real
// downloadable file (its fileUrl points at /dashboard/ai-tools, but that
// field is deliberately never sent to this public page — see
// DigitalProduct's own comment in productService.ts — so matching by id is
// the only safe discriminator here). Other Business Tools category products
// are real downloads and keep the generic steps below.
const AI_BUSINESS_TRIAL_PRODUCT_ID = 'a5f877bb-6875-448a-ac00-40f09d3e2ca3';

// Must cover every name in Backend's adminProducts.ts HOW_IT_WORKS_ICONS —
// that's the actual enforcement point (an admin can't save a name outside
// it), this is just the render-side lookup for whichever one they picked.
const HOW_IT_WORKS_ICON_MAP: Record<HowItWorksIcon, typeof Download> = {
  Download, FolderOpen, Sparkles, Zap, Upload, Code2, ShieldCheck, Tag,
};

function StoreProductContent({ initialProduct }: { initialProduct: DigitalProduct | null }) {
  const { t } = useTranslation('marketplace');
  const router = useRouter();
  const { id } = router.query;
  const lang = resolveLocale(router.locale);
  // Products only store ka/en text (title/titleEn etc.) — collapse for content lookups.
  const contentLang = lang === 'ka' ? 'ka' : 'en';
  const { gateway, setGateway, stripeEnabled } = useCheckoutGateway(lang);
  const { user, isAuthenticated } = useAuth();
  const { openAuthModal } = useAuthModal();

  const [product, setProduct] = useState<DigitalProduct | null>(initialProduct);
  const [loading, setLoading] = useState(!initialProduct);
  const [notFound, setNotFound] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [downloadList, setDownloadList] = useState<ProductDownload | null>(null);
  const [guideOpen, setGuideOpen] = useState(true);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoValidationResult | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [applyingPromo, setApplyingPromo] = useState(false);
  // Observe the actual action: a visible price alone must not hide the mobile CTA.
  const purchaseButtonRef = useRef<HTMLButtonElement>(null);
  const isAiBusinessTrial = product?.id === AI_BUSINESS_TRIAL_PRODUCT_ID;

  useEffect(() => {
    if (typeof id !== 'string') return;
    // Resets stale flags from whatever the PREVIOUS id showed — without
    // this, client-navigating from a deleted/invalid product straight to a
    // valid one left notFound stuck true (and the old product's stale
    // title/price rendered until the new fetch resolved).
    if (!initialProduct) setLoading(true);
    setNotFound(false);
    getProduct(id)
      .then(setProduct)
      .catch(() => setNotFound(true))
      .finally(() => setLoading(false));
  }, [id, initialProduct]);

  // Pure actions — no auth check inside, unlike the gated handleBuy/
  // handleClaim below that call these. Passed directly as openAuthModal's
  // onSuccess so a guest who logs in mid-purchase resumes straight into
  // checkout instead of landing back on the page with nothing continued —
  // same "sign in, then resume" pattern as courses/[id]/index.tsx's
  // startCheckout/handleEnroll. A function checking `isAuthenticated` itself
  // would still see the stale pre-login value from the closure that was
  // captured when openAuthModal was first called, so the check has to live
  // only in the outer gate, never in the part onSuccess invokes.
  const startCheckout = async () => {
    if (!product) return;
    setActionError(null);
    setSubmitting(true);
    try {
      // Buyer-chosen gateway (CheckoutGatewayPicker): BOG/GEL or Stripe/USD.
      const result =
        gateway === 'bog'
          ? await checkoutProduct(product.id, appliedPromo?.code, lang === 'ka' ? 'ka' : 'en')
          : await stripeWithBogFallback(
              () => checkoutProductStripe(product.id, appliedPromo?.code, 'usd'),
              () => checkoutProduct(product.id, appliedPromo?.code, 'en'),
            );
      if (result.purchased) {
        // Admin test-mode bypass fired server-side — already owned, no
        // gateway redirect to follow. Reload so the page's own
        // already-purchased state (download button, etc.) picks it up.
        window.location.reload();
        return;
      }
      window.location.href = result.redirectUrl!;
    } catch (err: any) {
      setActionError(err?.response?.data?.message ?? t('checkoutFailed'));
      setSubmitting(false);
    }
  };

  const startClaim = async () => {
    if (!product) return;
    setActionError(null);
    setSubmitting(true);
    try {
      await claimFreeProduct(product.id);
      setProduct({ ...product, purchased: true });
    } catch (err: any) {
      setActionError(err?.response?.data?.message ?? t('checkoutFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleBuy = () => {
    if (!product) return;
    if (!isAuthenticated) {
      openAuthModal({ onSuccess: startCheckout });
      return;
    }
    startCheckout();
  };

  const handleApplyPromo = async () => {
    if (!product || !promoInput.trim()) return;
    if (!isAuthenticated) {
      openAuthModal({});
      return;
    }
    setPromoError(null);
    setApplyingPromo(true);
    try {
      const result = await validatePromoCode(promoInput.trim(), 'DIGITAL_PRODUCT', product.id);
      setAppliedPromo(result);
    } catch (err: any) {
      setPromoError(localizePromoError(err?.response?.data?.message, contentLang) ?? (lang === 'ka' ? 'პრომო კოდი არასწორია.' : 'Invalid promo code.'));
    } finally {
      setApplyingPromo(false);
    }
  };

  const handleClaim = () => {
    if (!product) return;
    if (!isAuthenticated) {
      openAuthModal({ onSuccess: startClaim });
      return;
    }
    startClaim();
  };

  const handleDownload = async () => {
    if (!product) return;
    setActionError(null);
    setSubmitting(true);
    try {
      const download = await getProductDownload(product.id);
      // More than one file → let the buyer click each one from a list
      // (opening several tabs after an await gets popup-blocked).
      if (download.files.length > 1) setDownloadList(download);
      else window.open(download.fileUrl, '_blank', 'noopener,noreferrer');
    } catch (err: any) {
      setActionError(err?.response?.data?.message ?? t('downloadFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 min-h-dvh flex items-center justify-center bg-slate-100 dark:bg-slate-950">
        <p className="text-sm text-slate-400">…</p>
      </div>
    );
  }

  if (notFound || !product) {
    return (
      <div className="-mx-4 sm:-mx-6 px-4 sm:px-6 min-h-dvh flex items-center justify-center bg-slate-100 dark:bg-slate-950">
        <p className="text-sm text-slate-500 dark:text-slate-400">{t('productNotFound')}</p>
      </div>
    );
  }

  const displayPrice = appliedPromo ? appliedPromo.discountedAmount : product.currentPrice;
  // Admins get AdminModeBar on the bottom edge instead; buyers who own it need no Buy bar.
  const showMobileBuyBar = !product.purchased && !user?.adminRole;

  return (
    <div className={`-mx-4 sm:-mx-6 px-4 sm:px-6 min-h-dvh ${showMobileBuyBar ? 'pb-16 md:pb-0' : ''} bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col`}>
      <SEOHead
        title={productTitle(product, contentLang)}
        description={productDescription(product, contentLang).replace(/[#*`_>[\]()-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200)}
        ogImage={ogImagePath(`/api/og/product/${product.id}`, contentLang)}
        ogImageWidth={1200}
        ogImageHeight={630}
        ogType="product"
      />
      <SiteHeader />

      {/* Mobile: the app shell already pads 16px per side, so no extra inner
          padding (it doubled the left gap), and a tight top so the gallery,
          title and price reach the first screen. */}
      <div className="max-w-4xl mx-auto sm:px-6 pt-2 pb-10 sm:pt-10 md:py-12 flex-1 w-full min-w-0">
        <div className="mb-1 sm:mb-6">
          <BackButton fallbackHref="/marketplace" className="dark:text-slate-400 dark:hover:text-slate-100" />
        </div>

        {/* grid-cols-1 + min-w-0: an implicit `auto` track grows to its widest
            child's min-content, so the thumbnail strip stretched the column
            (and the main image) past the right edge on phones. */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-8 mb-10">
          <div className="min-w-0 md:col-start-1 md:row-start-1">
            <ProductGallery images={[product.imageUrl, ...product.previewImages]} alt={productTitle(product, contentLang)} />
            {/* Direct MP4 previews (incl. the auto-made mockup video) play inline under the gallery. */}
            {product.previewVideoUrl && parseVideoUrl(product.previewVideoUrl)?.kind === 'file' && (
              <div className="mt-4">
                <ProductPreviewVideo src={product.previewVideoUrl} poster={product.imageUrl} title={productTitle(product, contentLang)} />
              </div>
            )}
          </div>
          <div className="flex flex-col min-w-0 md:col-start-2 md:row-start-1 md:row-span-2">
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-cyan-600 dark:text-cyan-400 w-fit">
                <ShoppingBag className="w-3 h-3" />
                {productCategoryLabel(product.category, contentLang, product.title)}
              </span>
              {product.fileFormat && (
                <span className="inline-flex items-center text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full border border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                  {product.fileFormat}
                </span>
              )}
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-widest px-2 py-0.5 rounded-full border border-indigo-300 dark:border-indigo-700 text-indigo-600 dark:text-indigo-400">
                <ShieldCheck className="w-3 h-3" />
                {LICENSE_LABELS[product.licenseType][contentLang]}
              </span>
              {product.saleActive && (
                <span className="inline-flex items-center text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full text-white bg-gradient-to-r from-pink-500 to-rose-500 shadow-lg shadow-rose-500/30">
                  -{Math.round((1 - product.currentPrice / product.price) * 100)}%
                </span>
              )}
              {product.salesCount > 0 && (
                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                  <Tag className="w-3 h-3" />
                  {t(product.salesCount === 1 ? 'salesCount' : 'salesCountPlural', { count: product.salesCount })}
                </span>
              )}
            </div>
            <h1 className="blog-heading-safe text-2xl md:text-3xl font-black tracking-wide mb-3">{productTitle(product, contentLang)}</h1>
            <div className="order-1 md:order-none mb-3 flex flex-wrap items-center gap-3">
              <SocialShareButtons title={productTitle(product, contentLang)} lang={lang} />
              <GiftThisButton priceMinor={product.currentPrice} itemTitle={productTitle(product, contentLang)} itemPath={`/store/${product.id}`} lang={lang} />
            </div>
            {product.reviewCount > 0 && (
              <div className="flex items-center gap-2 mb-3">
                <StarRating value={product.averageRating ?? 0} size="sm" />
                <span className="text-sm font-bold">{product.averageRating?.toFixed(1)}</span>
                <span className="text-xs text-slate-400">({product.reviewCount})</span>
              </div>
            )}
            <MarkdownContent content={productDescription(product, contentLang)} className="order-2 md:order-none mb-6 flex-1" />
            {product.licenseType === 'PERSONAL_USE' ? (
              <div className="order-3 md:order-none -mt-3 mb-6 flex gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-500/40 px-3 py-2.5 text-xs font-medium text-amber-800 dark:text-amber-200">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{LICENSE_LABELS.PERSONAL_USE[contentLang === 'ka' ? 'descriptionKa' : 'descriptionEn']}</span>
              </div>
            ) : (
              <p className="order-3 md:order-none text-xs text-slate-500 dark:text-slate-400 -mt-4 mb-6">{LICENSE_LABELS[product.licenseType][contentLang === 'ka' ? 'descriptionKa' : 'descriptionEn']}</p>
            )}

            {actionError && (
              <div className="mb-4 rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-600 dark:text-red-300">{actionError}</div>
            )}

            {product.purchased ? (
              product.toolRoute ? (
                <Link
                  href={product.toolRoute}
                  className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-cyan-600 text-white font-black text-sm px-6 py-3.5 rounded-xl no-underline hover:shadow-lg hover:shadow-emerald-500/30 transition-all"
                >
                  <ExternalLink className="w-4 h-4" />
                  {t('launchTool')}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={handleDownload}
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-emerald-500 to-cyan-600 text-white font-black text-sm px-6 py-3.5 rounded-xl border-none cursor-pointer hover:shadow-lg hover:shadow-emerald-500/30 transition-all disabled:opacity-60"
                >
                  <Download className="w-4 h-4" />
                  {submitting ? t('processing') : t('download')}
                </button>
              )
            ) : null}
            {product.purchased && product.hasEditableTemplate && (
              <Link
                href={`/dashboard/designs?product=${product.id}`}
                className="mt-3 inline-flex items-center justify-center gap-2 border border-emerald-500 text-emerald-700 dark:text-emerald-300 font-black text-sm px-6 py-3.5 rounded-xl no-underline hover:bg-emerald-500/10 transition-all"
              >
                <PenTool className="w-4 h-4" />
                {designEditorDict(router.locale).editInEditor}
              </Link>
            )}
            {!product.purchased && product.hasEditableTemplate && (
              <p className="mb-3 inline-flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                <PenTool className="w-3.5 h-3.5" />
                {designEditorDict(router.locale).editableBadge}
              </p>
            )}
            {product.purchased ? null : (
              <div className="space-y-3 mb-4 md:mb-0">
                <div className="flex items-baseline gap-2">
                  {(product.saleActive || appliedPromo) && <s className="text-base text-slate-500">{formatPrice(product.price)}</s>}
                  <span className="text-2xl font-black block">
                    {displayPrice === 0 ? t('free') : formatPrice(displayPrice)}
                  </span>
                </div>

                {product.price > 0 && (
                  <div>
                    {appliedPromo ? (
                      <p className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                        ✓ {lang === 'ka' ? 'პრომო კოდი გააქტიურდა' : 'Promo applied'}: {appliedPromo.code}
                      </p>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          value={promoInput}
                          onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                          placeholder={lang === 'ka' ? 'პრომო კოდი' : 'Promo code'}
                          className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                        />
                        <button
                          type="button"
                          onClick={handleApplyPromo}
                          disabled={applyingPromo || !promoInput.trim()}
                          className="shrink-0 text-xs font-bold px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-60"
                        >
                          {applyingPromo ? '…' : lang === 'ka' ? 'გამოყენება' : 'Apply'}
                        </button>
                      </div>
                    )}
                    {promoError && <p className="text-xs text-red-500 mt-1">{promoError}</p>}
                  </div>
                )}

                {product.price > 0 && (
                  <CheckoutGatewayPicker lang={lang} gateway={gateway} onChange={setGateway} stripeEnabled={stripeEnabled} disabled={submitting} />
                )}

                <button
                  type="button"
                  ref={purchaseButtonRef}
                  data-product-buy
                  onClick={product.price === 0 ? handleClaim : handleBuy}
                  disabled={submitting}
                  className="inline-flex items-center justify-center gap-2 bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-black text-sm px-6 py-3.5 rounded-xl border-none cursor-pointer hover:shadow-lg hover:shadow-cyan-500/30 transition-all disabled:opacity-60"
                >
                  <Sparkles className="w-4 h-4" />
                  {submitting ? t('processing') : product.price === 0 ? t('claim') : t('buy')}
                </button>
              </div>
            )}
          </div>
          {/* The admin-made video walkthrough (no quiz); renders nothing until one exists. A grid child of its own, not part of
              the gallery column: on a phone the single column then reads gallery -> title/price/buy -> walkthrough, so the title
              and the buy action stay on the first screen (the mobile-layout e2e asserts it); from md up it still sits under the gallery. */}
          <TutorialVideoSection itemKey={`product:${product.id}`} className="min-w-0 md:col-start-1 md:row-start-2" />
        </div>

        {product.previewVideoUrl && parseVideoUrl(product.previewVideoUrl)?.kind !== 'file' && (
          <div className="mb-10">
            <VideoEmbed url={product.previewVideoUrl} title={productTitle(product, contentLang)} />
          </div>
        )}

        {/* HOW TO USE — expandable premium card under the buy/download button */}
        <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white/90 dark:bg-slate-900/60 backdrop-blur-md shadow-md shadow-slate-200/40 dark:shadow-none transition-all duration-300 hover:border-cyan-400/50 dark:hover:border-cyan-400/40 hover:shadow-lg hover:shadow-cyan-500/10 overflow-hidden">
          <button
            type="button"
            onClick={() => setGuideOpen((open) => !open)}
            className="w-full flex items-center justify-between px-6 py-4 bg-transparent border-none cursor-pointer text-left"
          >
            <span className="text-sm font-black tracking-wide">{t('howToUse')}</span>
            <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform ${guideOpen ? 'rotate-180' : ''}`} />
          </button>
          {guideOpen && (
            <div className="px-6 pb-6 grid sm:grid-cols-3 gap-5">
              {(product.howItWorksSteps && product.howItWorksSteps.length === 3
                ? product.howItWorksSteps.map((s, i) => ({
                    icon: HOW_IT_WORKS_ICON_MAP[s.icon],
                    step: String(i + 1),
                    title: contentLang === 'ka' ? s.titleKa : s.titleEn,
                    body: contentLang === 'ka' ? s.bodyKa : s.bodyEn,
                  }))
                : isAiBusinessTrial
                ? [
                    { icon: Zap, step: '1', title: t('aiStep1Title'), body: t('aiStep1Body') },
                    { icon: Upload, step: '2', title: t('aiStep2Title'), body: t('aiStep2Body') },
                    { icon: Code2, step: '3', title: t('aiStep3Title'), body: t('aiStep3Body') },
                  ]
                : [
                    { icon: Download, step: '1', title: t('step1Title'), body: t('step1Body') },
                    { icon: FolderOpen, step: '2', title: t('step2Title'), body: t('step2Body') },
                    { icon: Sparkles, step: '3', title: t('step3Title'), body: t('step3Body') },
                  ]
              ).map(({ icon: Icon, step, title, body }) => (
                <div key={step} className="rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                  <div className="flex items-center gap-2 mb-2.5">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-cyan-500 to-purple-600 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-white" />
                    </div>
                    <span className="text-xs font-black text-slate-400">STEP {step}</span>
                  </div>
                  <h3 className="text-xs font-black tracking-wide mb-1.5">{title}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">{body}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <ProductReviewsSection productId={product.id} />
      </div>

      <SiteFooter />
      {showMobileBuyBar && (
        <MobileBuyBar
          targetRef={purchaseButtonRef}
          oldPriceLabel={product.saleActive || appliedPromo ? formatPrice(product.price) : undefined}
          priceLabel={displayPrice === 0 ? t('free') : formatPrice(displayPrice)}
          buttonLabel={submitting ? t('processing') : product.price === 0 ? t('claim') : t('buy')}
          onClick={product.price === 0 ? handleClaim : handleBuy}
          disabled={submitting}
        />
      )}
      {downloadList && (
        <ProductDownloadList
          files={downloadList.files}
          licenseType={downloadList.licenseType ?? product.licenseType}
          lang={contentLang}
          onClose={() => setDownloadList(null)}
        />
      )}
    </div>
  );
}

export default function StoreProductPage({ initialProduct }: { initialProduct: DigitalProduct | null }) {
  return <StoreProductContent initialProduct={initialProduct} />;
}

export const getServerSideProps: GetServerSideProps = async ({ locale, params }) => {
  const id = typeof params?.id === 'string' ? params.id : null;
  // Fetched here (not just client-side via the effect above) so SEOHead
  // below renders real og:title/og:description/og:image in the initial
  // server HTML — social-media crawlers don't execute client JS, so a
  // client-only fetch left every share preview blank/generic.
  const initialProduct = id ? await getProduct(id).catch(() => null) : null;
  return {
    props: {
      initialProduct,
      ...(await serverSideTranslations(locale ?? 'ka', ['marketplace', 'videoTutorial'])),
    },
  };
};
