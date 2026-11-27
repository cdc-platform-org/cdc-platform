import { useEffect, useState } from 'react';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { ShieldCheck, Calendar } from 'lucide-react';
import SiteHeader from '../../src/components/layout/SiteHeader';
import SiteFooter from '../../src/components/layout/SiteFooter';
import api from '../../src/services/apiClient';

// Mirrors GET /passport/public/:code — the deliberately small public view (no per-pillar
// scores, grader names, e-mails or internal ids). Anything richer lives on /dashboard/passport.
interface PublicPassport {
  passportCode: string;
  student: { name: string; isVerifiedGraduate: boolean };
  certificates: { code: string; courseTitle: string; issuedAt: string }[];
  courseHistory: { courseId: string; courseTitle: string; evaluatedAt: string; totalScore: number }[];
}

export default function PublicPassportVerificationPage() {
  const router = useRouter();
  const code = typeof router.query.code === 'string' ? router.query.code : '';
  const isKa = router.locale === 'ka';
  const [data, setData] = useState<PublicPassport | null>(null);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!code) return;
    let active = true;
    setData(null);
    setNotFound(false);
    api
      .get(`/passport/public/${encodeURIComponent(code)}`)
      .then((res) => { if (active) setData(res.data); })
      .catch(() => { if (active) setNotFound(true); });
    return () => { active = false; };
  }, [code]);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <Head>
        <title>{`CDC Digital Passport ${code}`}</title>
        {/* Shared by link/QR only — keep personal records out of search engines. */}
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <SiteHeader />
      <main className="max-w-4xl mx-auto w-full px-4 py-12 flex-1 space-y-6">
        {notFound ? (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 text-center text-sm text-rose-300">
            {isKa
              ? 'ციფრული პასპორტი ვერ მოიძებნა. ბმული შეიძლება ძველია — სთხოვე მფლობელს ახალი ბმულის გაზიარება მისი პასპორტის გვერდიდან.'
              : 'Digital Passport not found. The link may be outdated — ask the holder to share the current link from their passport page.'}
          </div>
        ) : !data ? (
          <p className="text-center text-sm text-slate-400">{isKa ? 'იტვირთება ვერიფიცირებული პასპორტი...' : 'Verifying passport...'}</p>
        ) : (
          <div className="rounded-3xl border border-cyan-400/40 bg-gradient-to-br from-slate-900 via-[#0b192c] to-slate-950 p-6 sm:p-8 space-y-6 shadow-2xl">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
              <div className="flex items-center gap-2 text-cyan-400 font-black tracking-widest text-xs uppercase">
                <ShieldCheck className="w-5 h-5" /> CDC VERIFIED DIGITAL SKILL PASSPORT
              </div>
              <span className="font-mono text-xs text-slate-400">{data.passportCode}</span>
            </div>
            <div>
              <h1 className="text-2xl sm:text-3xl font-black text-white">{data.student.name}</h1>
              <p className="text-xs text-emerald-400 font-semibold mt-1">
                {isKa ? '✓ ოფიციალურად დადასტურებული სასწავლო გამოცდილება' : '✓ Officially Verified Academic & Practical Record'}
              </p>
            </div>
            {data.certificates?.length > 0 && <div className="space-y-3">
              <h2 className="font-bold">{isKa ? 'სერტიფიკატები' : 'Certificates'}</h2>
              {data.certificates.map((certificate) => <a key={certificate.code} href={`/verify/${encodeURIComponent(certificate.code)}`} className="block rounded-xl border border-cyan-500/30 p-4 text-cyan-300 hover:underline">{certificate.courseTitle} · {certificate.code}</a>)}
            </div>}
            <div className="space-y-3">
              {data.courseHistory?.map((item) => (
                <div key={item.courseId} className="rounded-2xl border border-white/10 bg-white/5 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="font-bold text-white text-sm">{item.courseTitle}</h2>
                    <p className="text-xs text-slate-400 mt-1 flex items-center gap-3">
                      <span className="inline-flex items-center gap-1"><Calendar className="w-3.5 h-3.5 text-cyan-400" /> {new Date(item.evaluatedAt).toLocaleDateString()}</span>
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-500/20 border border-emerald-500/40 px-3 py-1 text-xs font-black text-emerald-300">
                    {item.totalScore}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
