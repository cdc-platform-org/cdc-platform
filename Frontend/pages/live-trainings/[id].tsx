import { useState, useEffect, useCallback } from 'react';
import { GetServerSideProps } from 'next';
import { useRouter } from 'next/router';
import { Calendar, Users, CheckCircle2 } from 'lucide-react';
import Link from 'next/link';
import SiteHeader from '../../src/components/layout/SiteHeader';
import BackButton from '../../src/components/common/BackButton';
import VideoEmbed, { parseVideoUrl } from '../../src/components/shared/VideoEmbed';
import SEOHead from '../../src/components/seo/SEOHead';
import { ogImagePath } from '../../src/utils/seo';
import SocialShareButtons from '../../src/components/shared/SocialShareButtons';
import GiftThisButton from '../../src/components/giftCards/GiftThisButton';
import { LiveTraining } from '../../src/types/liveTraining';
import { getLiveTraining, registerForLiveTraining, enrollInLiveTraining, checkoutLiveTraining } from '../../src/services/liveTrainingService';
import { checkoutLiveTrainingStripe, stripeWithBogFallback } from '../../src/services/stripePaymentService';
import CheckoutGatewayPicker, { useCheckoutGateway } from '../../src/components/payments/CheckoutGatewayPicker';
import { validatePromoCode, PromoValidationResult } from '../../src/services/paymentService';
import { resolveLocale } from '@/src/utils/locale';
import { courseLanguageBadge } from '@/src/utils/courseLanguage';
import { formatLiveTrainingPriceLabel } from '@/src/utils/liveTrainingPricing';
import { useAuth } from '../../src/context/AuthContext';
import { useAuthModal } from '../../src/context/AuthModalContext';
import LearningRatingsSection from '../../src/components/shared/LearningRatingsSection';
import LearningRatingSummary from '../../src/components/shared/LearningRatingSummary';
import { localizePromoError } from '../../src/components/shared/PromoCodeField';
import { formatPlatformDateTime } from '../../src/utils/dateTime';
import { localeImage } from '@/src/utils/courseImages';

const EN_STRINGS = {
  loading: 'Loading…',
  notFound: 'This live training could not be found.',
  seatsRemaining: (n: number, total: number) => `${n} seats left of ${total}`,
  registeredOf: (n: number, total: number) => `${n} / ${total} registered`,
  full: 'Fully Booked',
  ended: 'This training has ended. Registration is closed.',
  minMet: 'Minimum group reached — this session is confirmed to run',
  minNotMet: (n: number, min: number) => `${n} more needed to reach the minimum group of ${min}`,
  firstNameLabel: 'First name',
  lastNameLabel: 'Last name',
  phoneLabel: 'Phone number',
  register: 'Register',
  registering: 'Registering…',
  success: 'Thanks! We\'ll call you shortly to discuss the training. No payment has been taken.',
  interestHeading: 'Interested? Request a callback',
  interestDescription: 'Leave your details and we will help you with registration. No payment is required.',
  signInToEnroll: 'Sign in or create an account to register for this training.',
  genericError: 'Registration failed. Please try again.',
  free: 'Free',
  enroll: 'Enroll for free',
  enrolling: 'Enrolling…',
  enrollSuccess: 'You\'re enrolled! Find the join link and recording on your dashboard closer to the session.',
  goToDashboard: 'Go to My Live Trainings',
  orDivider: 'or',
  registerAndPay: (price: string) => `Register & Pay (${price})`,
  redirectingToPayment: 'Redirecting to secure payment…',
  alreadyEnrolled: 'You are already enrolled in this training.',
  refundGuarantee: '100% refund guarantee if the group doesn\'t fill or the training is cancelled',
  refundGuaranteeDetail: 'If the minimum group size isn\'t reached or the training is cancelled for any reason, you\'ll receive a 100% refund.',
  trainerVideoHeading: 'Meet the trainer',
  promoCode: 'Promo code', promoApplied: 'Promo applied', apply: 'Apply', removePromo: 'Remove promo code', invalidPromo: 'Invalid promo code.',
};

// Real short translations for the refund-guarantee badge specifically
// (unlike the rest of this file's de/es/fr/uk, which alias EN_STRINGS
// wholesale) — see live-trainings/[id].tsx's own git history/PR
// description for why: this is money-back-guarantee copy, worth the extra
// per-language accuracy even though the surrounding page stays
// English-fallback for now.
const DE_REFUND_GUARANTEE = {
  refundGuarantee: '100 % Geld-zurück-Garantie bei Nichterreichen der Mindestteilnehmerzahl oder Absage',
  refundGuaranteeDetail: 'Falls die Mindestteilnehmerzahl nicht erreicht wird oder die Schulung aus irgendeinem Grund abgesagt wird, erhalten Sie eine 100%ige Rückerstattung.',
};
const ES_REFUND_GUARANTEE = {
  refundGuarantee: 'Garantía de reembolso del 100 % si no se completa el grupo o se cancela',
  refundGuaranteeDetail: 'Si no se alcanza el número mínimo de participantes o la capacitación se cancela por cualquier motivo, recibirá un reembolso del 100 %.',
};
const FR_REFUND_GUARANTEE = {
  refundGuarantee: 'Garantie de remboursement à 100 % en cas de groupe incomplet ou d\'annulation',
  refundGuaranteeDetail: 'Si le nombre minimum de participants n\'est pas atteint ou si la formation est annulée pour une raison quelconque, vous serez remboursé à 100 %.',
};
const UK_REFUND_GUARANTEE = {
  refundGuarantee: '100% гарантія повернення коштів у разі недобору групи або скасування',
  refundGuaranteeDetail: 'Якщо не набереться мінімальна група або тренінг буде скасовано з будь-якої причини, кошти повертаються в розмірі 100%.',
};

const dict = {
  ka: {
    loading: 'იტვირთება…',
    notFound: 'ტრენინგი ვერ მოიძებნა.',
    seatsRemaining: (n: number, total: number) => `დარჩენილია ${n} ადგილი ${total}-დან`,
    registeredOf: (n: number, total: number) => `${n} / ${total} დარეგისტრირებულია`,
    full: 'ადგილები შევსებულია',
    ended: 'ტრენინგი დასრულებულია. რეგისტრაცია დახურულია.',
    minMet: 'მინიმალური ჯგუფი შევსებულია — სესია დადასტურებულია',
    // Explicitly names the minimum-group threshold (a separate, usually
    // much smaller number from maxCapacity/room size above) — without it,
    // "აკლია 3" read next to "0 / 15" looked like a contradiction, when
    // it's actually two independent thresholds (e.g. "need 3 to run the
    // session" vs. "room holds 15") both correctly derived from the same
    // live registeredCount.
    minNotMet: (n: number, min: number) => `მინიმალური ${min}-კაციანი ჯგუფისთვის აკლია ${n} ადამიანი`,
    firstNameLabel: 'სახელი',
    lastNameLabel: 'გვარი',
    phoneLabel: 'ტელეფონის ნომერი',
    register: 'რეგისტრაცია',
    registering: 'იგზავნება…',
    success: 'გმადლობთ! მალე დაგიკავშირდებით ტრენინგის დეტალებზე. თანხა არ ჩამოგჭრიათ.',
    interestHeading: 'გაინტერესებს? დაგვიტოვე ნომერი',
    interestDescription: 'დატოვე საკონტაქტო ინფორმაცია და რეგისტრაციაში დაგეხმარებით. გადახდა არ არის საჭირო.',
    signInToEnroll: 'ტრენინგზე რეგისტრაციისთვის შედით ან შექმენით ანგარიში.',
    genericError: 'რეგისტრაცია ვერ მოხერხდა. სცადეთ თავიდან.',
    free: 'უფასო',
    enroll: 'უფასო ჩარიცხვა',
    enrolling: 'ჩარიცხვა მიმდინარეობს…',
    enrollSuccess: 'თქვენ ჩარიცხული ხართ! მიერთების ბმული და ჩანაწერი სესიასთან ახლოს დაშბორდზე გამოჩნდება.',
    goToDashboard: 'ჩემი ლაივ ტრენინგები',
    orDivider: 'ან',
    registerAndPay: (price: string) => `რეგისტრაცია და გადახდა (${price})`,
    redirectingToPayment: 'გადამისამართება უსაფრთხო გადახდაზე…',
    alreadyEnrolled: 'თქვენ უკვე ჩარიცხული ხართ ამ ტრენინგზე.',
    refundGuarantee: '100% თანხის დაბრუნების გარანტია ჯგუფის შეუვსებლობის ან ჩაშლის შემთხვევაში',
    refundGuaranteeDetail: 'თუ ლაივ ტრენინგზე არ შეგროვდა მინიმალური ჯგუფი ან ტრენინგი ჩაიშალა რაიმე მიზეზით, გადახდილი თანხა მომხმარებელს დაუბრუნდება 100%-ით.',
    trainerVideoHeading: 'გაიცანი ტრენერი',
    promoCode: 'პრომო კოდი', promoApplied: 'პრომო კოდი გააქტიურდა', apply: 'გამოყენება', removePromo: 'პრომო კოდის გაუქმება', invalidPromo: 'პრომო კოდი არასწორია.',
  },
  en: EN_STRINGS,
  de: { ...EN_STRINGS, ...DE_REFUND_GUARANTEE, ended: 'Diese Schulung ist beendet. Die Anmeldung ist geschlossen.' },
  es: { ...EN_STRINGS, ...ES_REFUND_GUARANTEE, ended: 'Esta capacitación ha finalizado. La inscripción está cerrada.' },
  fr: { ...EN_STRINGS, ...FR_REFUND_GUARANTEE, ended: 'Cette formation est terminée. Les inscriptions sont closes.' },
  uk: { ...EN_STRINGS, ...UK_REFUND_GUARANTEE, ended: 'Тренінг завершився. Реєстрацію закрито.' },
};

export default function LiveTrainingDetailPage({ initialTraining }: { initialTraining: LiveTraining | null }) {
  const router = useRouter();
  const id = typeof router.query.id === 'string' ? router.query.id : null;
  const lang = resolveLocale(router.locale);
  const { gateway, setGateway, stripeEnabled } = useCheckoutGateway(lang);
  const t = dict[lang];
  const contentLang = lang === 'ka' ? 'ka' : 'en';
  const { isAuthenticated } = useAuth();
  const { openAuthModal } = useAuthModal();

  const [training, setTraining] = useState<LiveTraining | null>(initialTraining);
  const [loading, setLoading] = useState(!initialTraining);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [website, setWebsite] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [enrolling, setEnrolling] = useState(false);
  const [enrollError, setEnrollError] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<PromoValidationResult | null>(null);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [applyingPromo, setApplyingPromo] = useState(false);

  const load = useCallback(async () => {
    if (!id) return;
    if (!initialTraining) setLoading(true);
    try {
      setTraining(await getLiveTraining(id));
    } catch {
      setTraining(null);
    } finally {
      setLoading(false);
    }
  }, [id, initialTraining, isAuthenticated]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    setAppliedPromo(null);
    setPromoInput('');
    setPromoError(null);
    setSuccess(false);
    setError(null);
    setEnrollError(null);
  }, [id]);

  const handleApplyPromo = async () => {
    if (!id || !promoInput.trim()) return;
    // Shown to guests too (same as the course and store pages); the
    // validate endpoint needs a signed-in user, so sign in first.
    if (!isAuthenticated) {
      openAuthModal({ message: t.signInToEnroll, redirectPath: router.asPath, onSuccess: () => { void load(); } });
      return;
    }
    setPromoError(null);
    setApplyingPromo(true);
    try {
      const result = await validatePromoCode(promoInput.trim(), 'LIVE_TRAINING', id);
      setAppliedPromo(result);
    } catch (err: any) {
      setPromoError(localizePromoError(err?.response?.data?.message, contentLang) ?? t.invalidPromo);
    } finally {
      setApplyingPromo(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setError(null);
    setSubmitting(true);
    try {
      await registerForLiveTraining(id, { firstName: firstName.trim(), lastName: lastName.trim(), phone: phone.trim(), website, locale: lang });
      setSuccess(true);
      load(); // refresh capacity counters
    } catch (err: any) {
      setError(err?.response?.data?.message ?? t.genericError);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnroll = async () => {
    if (!id || !training) return;
    if (!isAuthenticated) {
      openAuthModal({ message: t.signInToEnroll, redirectPath: router.asPath, onSuccess: () => { void load(); } });
      return;
    }
    setEnrollError(null);
    setEnrolling(true);
    try {
      if (training.price && training.price > 0) {
        // Priced training — real payment required. Gateway is the buyer's
        // choice in CheckoutGatewayPicker (BOG/GEL or Stripe/USD), same as
        // courses/[id]/index.tsx's startCheckout. Never sets `enrolled`
        // locally here — the real LiveTrainingEnrollment is only created
        // once the gateway confirms payment (see
        // liveTrainingSaleService.completeLiveTrainingPurchase), so the
        // success banner is only ever shown from training.isEnrolled
        // (server-verified) after that round-trip, not from this click.
        const result =
          gateway === 'bog'
            ? await checkoutLiveTraining(id, appliedPromo?.code, lang === 'ka' ? 'ka' : 'en')
            : await stripeWithBogFallback(
                () => checkoutLiveTrainingStripe(id, appliedPromo?.code, 'usd'),
                () => checkoutLiveTraining(id, appliedPromo?.code, 'en'),
              );
        if (result.redirectUrl) {
          window.location.href = result.redirectUrl;
        } else if (result.enrolled) {
          // A zero-price checkout may complete directly. Refresh the
          // enrollment from the server before showing any success state.
          await load();
        } else {
          setEnrollError(t.genericError);
        }
        return;
      }
      await enrollInLiveTraining(id, lang);
      await load();
    } catch (err: any) {
      if (err?.response?.status === 400 && err.response.data?.message?.includes('already enrolled')) {
        await load();
      } else {
        setEnrollError(err?.response?.data?.message ?? t.genericError);
      }
    } finally {
      setEnrolling(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 -mx-4 sm:-mx-6 px-4 sm:px-6 py-16">
        <SiteHeader />
        <p className="text-slate-400 text-sm max-w-3xl mx-auto">{t.loading}</p>
      </div>
    );
  }

  if (!training) {
    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 -mx-4 sm:-mx-6 px-4 sm:px-6 py-16">
        <SiteHeader />
        <p className="text-slate-400 text-sm max-w-3xl mx-auto">{t.notFound}</p>
      </div>
    );
  }

  const title = (contentLang === 'en' && training.titleEn) || training.title;
  const description = (contentLang === 'en' && training.descriptionEn) || training.description;
  const currentPrice = training.currentPrice ?? training.price ?? 0;
  const checkoutPrice = appliedPromo?.discountedAmount ?? currentPrice;
  const requiresCheckout = (training.price ?? 0) > 0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 -mx-4 sm:-mx-6 px-4 sm:px-6 pb-16">
      <SEOHead
        title={title}
        description={description.replace(/\s+/g, ' ').trim().slice(0, 200)}
        ogImage={ogImagePath(`/api/og/live-training/${training.id}`, contentLang)}
        ogImageWidth={1200}
        ogImageHeight={630}
        ogType="website"
      />
      <SiteHeader />
      <div className="pt-8 sm:pt-12 max-w-5xl mx-auto">
        <div className="mb-4">
          <BackButton fallbackHref="/live-trainings" className="text-slate-400 hover:text-slate-100" />
        </div>

        {localeImage(training.thumbnailUrl, training.thumbnailUrlEn, contentLang) && (
          <div className="relative w-full aspect-video overflow-hidden rounded-2xl bg-slate-900 mb-6">
            {training.saleActive && (
              <span className="absolute top-3 right-3 z-10 text-xs font-black text-white px-2.5 py-1 rounded-full bg-gradient-to-r from-pink-500 to-rose-500 shadow-lg shadow-rose-500/30">
                {training.discountBadgeText || `-${training.discountPercent}%`}
              </span>
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={localeImage(training.thumbnailUrl, training.thumbnailUrlEn, contentLang)} alt={title} className="w-full h-full object-cover object-center" />
          </div>
        )}

        <div className="flex flex-wrap gap-1.5 mb-4">
          <span className="text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-md border text-cyan-300 bg-cyan-500/10 border-cyan-500/20 inline-block">
            {training.category}
          </span>
          <span className="text-[10px] font-black uppercase tracking-widest px-3 py-1.5 rounded-md border text-slate-300 bg-slate-500/10 border-slate-500/20 inline-block">
            {courseLanguageBadge(training.language, lang === 'ka' ? 'ka' : 'en')}
          </span>
        </div>
        <h1 className="blog-heading-safe text-3xl font-black mb-3">{title}</h1>
        <LearningRatingSummary {...training} lang={contentLang} />
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <SocialShareButtons title={title} lang={lang} variant="dark" />
          <GiftThisButton priceMinor={currentPrice} itemTitle={title} itemPath={`/live-trainings/${training.id}`} lang={lang} variant="dark" />
        </div>
        {training.videoUrl && parseVideoUrl(training.videoUrl) && (
          <div className="w-full mb-8">
            <VideoEmbed url={training.videoUrl} title={title} />
          </div>
        )}

        <p className="text-slate-400 leading-relaxed mb-6 whitespace-pre-line">{description}</p>

        <div className="flex flex-wrap items-center gap-4 mb-6 text-sm text-slate-300">
          <span className="flex items-center gap-1.5">
            <Calendar size={15} className="text-cyan-400" />
            {formatPlatformDateTime(training.scheduledAt, lang)}
          </span>
          <span className="font-bold text-cyan-400">
            {training.saleActive && training.currentPrice != null ? (
              <>
                <s className="text-slate-500 font-normal mr-1.5">{formatLiveTrainingPriceLabel(training, contentLang)}</s>
                <span className="text-rose-400">{formatLiveTrainingPriceLabel({ ...training, price: training.currentPrice }, contentLang)}</span>
              </>
            ) : (
              formatLiveTrainingPriceLabel(training, contentLang)
            )}
          </span>
          {training.scheduleDays && (
            <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full border text-purple-300 border-purple-500/30 bg-purple-500/10">
              {training.scheduleDays}
            </span>
          )}
        </div>

        {training.trainerVideoUrl && parseVideoUrl(training.trainerVideoUrl) && (
          <div className="mb-6">
            <h2 className="text-sm font-black uppercase tracking-widest text-slate-400 mb-3">{t.trainerVideoHeading}</h2>
            <VideoEmbed url={training.trainerVideoUrl} title={`${t.trainerVideoHeading} — ${title}`} />
          </div>
        )}

        {/* Capacity block — seat counter, min-threshold badge, and the
            auto-cap that disables the form once isFull flips true (derived
            server-side from the live lead count, see liveTrainingService.ts). */}
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 backdrop-blur-sm p-5 mb-8">
          <div className="flex items-center justify-between mb-2">
            <span className={`flex items-center gap-1.5 text-sm font-bold ${training.isFull ? 'text-red-400' : 'text-cyan-400'}`}>
              <Users size={15} />
              {training.isFull ? t.full : t.seatsRemaining(training.seatsRemaining, training.maxCapacity)}
            </span>
            <span className="text-xs text-slate-500">{t.registeredOf(training.registeredCount, training.maxCapacity)}</span>
          </div>
          <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden mb-3">
            <div
              className={`h-full rounded-full ${training.isFull ? 'bg-red-500' : 'bg-cyan-500'}`}
              style={{ width: `${Math.min(100, (training.registeredCount / training.maxCapacity) * 100)}%` }}
            />
          </div>
          {training.minCapacity > 0 && (
            <span
              className={`inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1 rounded-full border ${
                training.minThresholdMet
                  ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                  : 'text-amber-400 border-amber-500/30 bg-amber-500/10'
              }`}
            >
              {training.minThresholdMet ? <CheckCircle2 size={12} /> : null}
              {training.minThresholdMet
                ? t.minMet
                : t.minNotMet(Math.max(0, training.minCapacity - training.registeredCount), training.minCapacity)}
            </span>
          )}
        </div>

        {training.isEnrolled ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center">
            <CheckCircle2 className="mx-auto mb-2 text-emerald-400" size={28} />
            <p className="text-sm text-emerald-300">{t.enrollSuccess}</p>
              <Link
                href="/dashboard/live-trainings"
                className="inline-block mt-4 text-xs font-bold px-4 py-2.5 rounded-lg bg-emerald-500/20 text-emerald-300 no-underline"
              >
                {t.goToDashboard}
              </Link>
          </div>
        ) : training.isEnded ? (
          <button
            type="button"
            disabled
            className="w-full rounded-lg bg-slate-800 px-4 py-3 text-sm font-bold text-slate-500 cursor-not-allowed"
          >
            {t.ended}
          </button>
        ) : training.isFull && !success ? (
          <button
            type="button"
            disabled
            className="w-full rounded-lg bg-slate-800 px-4 py-3 text-sm font-bold text-slate-500 cursor-not-allowed"
          >
            {t.full}
          </button>
        ) : (
          <>
              <div className="mb-4">
                {enrollError && (
                  <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300 mb-3">{enrollError}</div>
                )}
                {requiresCheckout && currentPrice > 0 && (
                  <div className="mb-3" data-testid="live-training-promo" data-signed-in={isAuthenticated ? 'true' : 'false'}>
                    {appliedPromo ? (
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <p role="status" className="font-bold text-emerald-400">✓ {t.promoApplied}: {appliedPromo.code}</p>
                        <button type="button" disabled={enrolling} className="underline text-slate-300 disabled:opacity-60" onClick={() => { setAppliedPromo(null); setPromoInput(''); setPromoError(null); }}>{t.removePromo}</button>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          value={promoInput}
                          aria-label={t.promoCode}
                          disabled={applyingPromo || enrolling}
                          maxLength={50}
                          onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                          placeholder={t.promoCode}
                          className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-transparent px-3 py-2 text-xs text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={handleApplyPromo}
                          disabled={applyingPromo || enrolling || !promoInput.trim()}
                          className="shrink-0 text-xs font-bold px-3.5 py-2 rounded-lg border border-slate-700 text-slate-200 hover:bg-slate-800 disabled:opacity-60"
                        >
                          {applyingPromo ? '…' : t.apply}
                        </button>
                      </div>
                    )}
                    {promoError && <p role="alert" className="text-xs text-red-400 mt-1">{promoError}</p>}
                  </div>
                )}
                {!!training.price && training.price > 0 && (
                  <div className="text-left"><CheckoutGatewayPicker lang={lang} gateway={gateway} onChange={setGateway} stripeEnabled={stripeEnabled} disabled={enrolling} /></div>
                )}
                <button
                  type="button"
                  onClick={handleEnroll}
                  disabled={enrolling || applyingPromo || training.isFull}
                  className="w-full rounded-lg bg-gradient-to-r from-cyan-500 to-purple-600 px-4 py-3 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60"
                >
                  {enrolling
                    ? requiresCheckout
                      ? t.redirectingToPayment
                      : t.enrolling
                    : requiresCheckout
                    ? t.registerAndPay(`${(checkoutPrice / 100).toFixed(2)} ₾`)
                    : t.enroll}
                </button>
                {requiresCheckout && (
                  <p
                    className="mt-2.5 flex items-center justify-center gap-1.5 text-center text-[11px] font-bold text-emerald-400"
                    title={t.refundGuaranteeDetail}
                  >
                    {t.refundGuarantee}
                  </p>
                )}
                <div className="flex items-center gap-3 my-4 text-slate-600 text-xs">
                  <div className="flex-1 h-px bg-slate-800" />
                  {t.orDivider}
                  <div className="flex-1 h-px bg-slate-800" />
                </div>
              </div>
            {success ? (
              <div role="status" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center">
                <CheckCircle2 className="mx-auto mb-2 text-emerald-400" size={28} />
                <p className="text-sm text-emerald-300">{t.success}</p>
              </div>
            ) : (
            <form onSubmit={handleSubmit} className="rounded-2xl border border-slate-800 bg-slate-900/60 backdrop-blur-sm p-6 space-y-4">
            <div>
              <h2 className="text-lg font-bold text-slate-100">{t.interestHeading}</h2>
              <p className="text-sm text-slate-400 mt-1">{t.interestDescription}</p>
            </div>
            {error && (
              <div role="alert" className="rounded-lg bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-300">{error}</div>
            )}
            <div>
              <label htmlFor="lead-first-name" className="block text-xs font-medium text-slate-400 mb-1.5">{t.firstNameLabel}</label>
              <input
                id="lead-first-name"
                name="firstName"
                autoComplete="given-name"
                required
                maxLength={100}
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-800/60 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>
            <div>
              <label htmlFor="lead-last-name" className="block text-xs font-medium text-slate-400 mb-1.5">{t.lastNameLabel}</label>
              <input
                id="lead-last-name"
                name="lastName"
                autoComplete="family-name"
                required
                maxLength={100}
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-slate-800/60 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>
            <div>
              <label htmlFor="lead-phone" className="block text-xs font-medium text-slate-400 mb-1.5">{t.phoneLabel}</label>
              <input
                id="lead-phone"
                name="phone"
                autoComplete="tel"
                inputMode="tel"
                required
                type="tel"
                maxLength={40}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+995 5XX XX XX XX"
                className="w-full rounded-lg border border-slate-700 bg-slate-800/60 px-3.5 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-cyan-500"
              />
            </div>
            <div aria-hidden="true" className="hidden">
              <label htmlFor="lead-website">Website</label>
              <input id="lead-website" name="website" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </div>
            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-gradient-to-r from-cyan-500 to-purple-600 px-4 py-3 text-sm font-bold text-white hover:opacity-90 disabled:opacity-60"
            >
              {submitting ? t.registering : t.register}
            </button>
            </form>
            )}
          </>
        )}
        <div className="dark">
          <LearningRatingsSection target="live-trainings" targetId={training.id} lang={contentLang} enrollmentVersion={training.isEnrolled} onChange={(summary) => setTraining((current) => current ? { ...current, averageRating: summary.averageRating, reviewCount: summary.reviewCount } : current)} />
        </div>
      </div>
    </div>
  );
}

export const getServerSideProps: GetServerSideProps = async ({ params }) => {
  const id = typeof params?.id === 'string' ? params.id : null;
  // Fetched here (not just client-side via `load()`) so SEOHead below renders
  // real og:title/og:description/og:image in the initial server HTML —
  // social-media crawlers don't execute client JS, so a client-only fetch
  // left every share preview blank/generic.
  const initialTraining = id ? await getLiveTraining(id).catch(() => null) : null;
  return { props: { initialTraining } };
};
