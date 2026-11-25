// Studio Pipeline "Trends today" tab: the daily trend & bestseller brief
// (Backend/src/services/trendIntel/) — top trends, styles, price ranges,
// bestseller structure, 13-tag sets with a copy button, source status,
// last refresh and "Refresh now". Prices are hidden by the API for
// non-SUPER_ADMIN tiers, so every price field is optional here.
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, LoaderCircle, RefreshCw, TrendingUp, Wand2 } from "lucide-react";
import { adminLocale, at, atf } from "../../../i18n/admin";
import {
  ComposedCommand,
  DailyTrend,
  TrendsToday,
  composeTrendCommand,
  getTrendsToday,
  refreshTrendsNow,
} from "../../../services/adminStudioPipelineService";

const SOURCE_LABEL: Record<string, string> = {
  store: "CDC store",
  etsy: "Etsy API",
  pinterest: "Pinterest Trends",
  calendar: "Calendar",
  model: "AI knowledge",
};
const CONFIDENCE_CLS: Record<DailyTrend["confidence"], string> = {
  high: "bg-emerald-50 text-emerald-700",
  medium: "bg-amber-50 text-amber-700",
  low: "bg-gray-100 text-gray-600",
};

const range = (r: { min: number; max: number } | undefined, unit: string) =>
  r ? `${r.min}–${r.max} ${unit}` : null;

function SourceStatus({ data }: { data: TrendsToday }) {
  const status = (data.today?.sources ?? data.latest?.sources ?? {}) as Record<
    string,
    unknown
  >;
  return (
    <div className="flex flex-wrap gap-2">
      {(["store", "etsy", "pinterest", "calendar"] as const).map((key) => {
        const s =
          typeof status[key] === "string"
            ? (status[key] as string)
            : data.sourcesConfigured[key]
              ? "on"
              : "off";
        const cls =
          s === "on"
            ? "bg-emerald-50 text-emerald-700"
            : s === "error"
              ? "bg-red-50 text-red-700"
              : "bg-gray-100 text-gray-500";
        return (
          <span
            key={key}
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${cls}`}
          >
            {SOURCE_LABEL[key]}:{" "}
            {s === "on" ? at("on") : s === "error" ? at("error") : at("off")}
          </span>
        );
      })}
    </div>
  );
}

function TagSet({ tags }: { tags: string[] }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(tags.join(", "));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked — the tags stay visible to copy by hand */
    }
  };
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs text-gray-500">
          {atf("{0} tags", tags.length)}
        </span>
        <button
          type="button"
          onClick={copy}
          className="inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline"
        >
          {copied ? (
            <Check className="w-3.5 h-3.5" />
          ) : (
            <Copy className="w-3.5 h-3.5" />
          )}
          {copied ? at("Copied") : at("Copy tags")}
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {tags.map((t) => (
          <span
            key={t}
            className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-700"
          >
            {t}
          </span>
        ))}
      </div>
    </div>
  );
}

// "Compose task": asks the backend for a ready command for this trend and
// hands it to the page (which switches to the pipeline tab). Nothing runs.
function ComposeButton({ rank, onComposed, onError }: { rank: number; onComposed: (c: ComposedCommand) => void; onError: (m: string) => void }) {
  const [count, setCount] = useState(3);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      onComposed(await composeTrendCommand(rank, count));
    } catch (err) {
      onError((err as { response?: { data?: { message?: string } } })?.response?.data?.message || at("Could not compose the task."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex items-center gap-2 pt-1">
      <button
        type="button"
        onClick={go}
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700 disabled:opacity-60"
      >
        {busy ? <LoaderCircle className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
        {at("Compose task")}
      </button>
      <label className="sr-only" htmlFor={`compose-count-${rank}`}>
        {at("How many products")}
      </label>
      <select
        id={`compose-count-${rank}`}
        value={count}
        onChange={(e) => setCount(Number(e.target.value))}
        disabled={busy}
        className="rounded-md border border-gray-300 px-1.5 py-1 text-xs text-gray-700"
      >
        {[3, 5, 10].map((n) => (
          <option key={n} value={n}>
            {atf("{0} products", n)}
          </option>
        ))}
      </select>
    </div>
  );
}

export default function TrendsPanel({ onComposed }: { onComposed?: (c: ComposedCommand) => void }) {
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);
  const [data, setData] = useState<TrendsToday | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await getTrendsToday());
      setError(null);
    } catch {
      setError(at("Could not load the trends."));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const running = refreshing || data?.today?.status === "RUNNING";
  useEffect(() => {
    if (!running) return;
    const t = setInterval(load, 5_000);
    return () => clearInterval(t);
  }, [running, load]);
  useEffect(() => {
    if (refreshing && data?.today?.status && data.today.status !== "RUNNING")
      setRefreshing(false);
  }, [refreshing, data]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await refreshTrendsNow();
      await load();
    } catch (err) {
      setRefreshing(false);
      setError(
        (err as { response?: { data?: { message?: string } } })?.response?.data
          ?.message || at("Could not start the refresh."),
      );
    }
  };

  const brief = data?.latest?.brief;
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <TrendingUp className="w-5 h-5 text-indigo-600" />{" "}
            {at("Trends today")}
          </h2>
          {data && <SourceStatus data={data} />}
          {data?.latest && (
            <p className="text-xs text-gray-500">
              {atf(
                "Brief for {0}, updated {1}",
                data.latest.day,
                new Date(data.latest.updatedAt).toLocaleString(adminLocale()),
              )}
            </p>
          )}
          <p className="text-xs text-gray-400">
            {at(
              "Etsy numbers are ranking and favourites proxies, not sales. Etsy does not share sales data.",
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={refresh}
          disabled={running}
          className="inline-flex items-center gap-2 rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 hover:bg-gray-50 disabled:opacity-50"
        >
          {running ? (
            <LoaderCircle className="w-4 h-4 animate-spin" />
          ) : (
            <RefreshCw className="w-4 h-4" />
          )}
          {running ? at("Refreshing…") : at("Refresh now")}
        </button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}
      {data?.today?.status === "FAILED" && (
        <p className="text-sm text-red-600">
          {atf("Today’s brief failed: {0}", data.today.error ?? "")}
        </p>
      )}
      {data?.today?.status === "DEGRADED" && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3">
          <span className="font-medium">{at("Partial data")}</span> —{" "}
          {at("today’s AI answer had no usable trends; the source data is saved and the brief will be retried. Showing the latest usable brief.")}
        </p>
      )}
      {data && !brief && (
        <p className="text-sm text-gray-500">
          {at("No brief yet. It is written once a day, or press Refresh now.")}
        </p>
      )}

      {brief && (
        <>
          {brief.degraded && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 inline-block">
              <span className="font-medium">{at("Partial data")}</span> ·{" "}
              {atf("{0} trends; {1} malformed item(s) skipped", brief.trends.length, brief.droppedTrends ?? 0)}
            </p>
          )}
          {brief.summary && (
            <p className="text-sm text-gray-700 bg-indigo-50/60 border border-indigo-100 rounded-lg p-3">
              {brief.summary}
            </p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {brief.trends.map((t) => (
              <article
                key={t.rank}
                className="bg-white border border-gray-200 rounded-xl p-4 space-y-2 text-sm"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs text-gray-400">#{t.rank}</div>
                    <h3 className="font-semibold text-gray-900">{t.name}</h3>
                    <div className="text-xs text-indigo-700">{t.styleName}</div>
                  </div>
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs ${CONFIDENCE_CLS[t.confidence]}`}
                  >
                    {at(`confidence: ${t.confidence}`)}
                  </span>
                </div>
                <p className="text-gray-700">{t.themeKa}</p>
                <p className="text-xs text-gray-500">{t.why}</p>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-gray-400">{at("Format")}</dt>
                    <dd className="text-gray-700">{t.formats.join(", ")}</dd>
                  </div>
                  {(t.priceUsd || t.priceGel) && (
                    <div>
                      <dt className="text-gray-400">{at("Price range")}</dt>
                      <dd className="text-gray-700">
                        {[range(t.priceUsd, "USD"), range(t.priceGel, "₾")]
                          .filter(Boolean)
                          .join(" · ")}
                      </dd>
                    </div>
                  )}
                  <div className="col-span-2">
                    <dt className="text-gray-400">
                      {at("Top-seller structure")}
                    </dt>
                    <dd className="text-gray-700">{t.bestsellerStructure}</dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-gray-400">{at("Keywords")}</dt>
                    <dd className="text-gray-700">{t.keywords.join(", ")}</dd>
                  </div>
                </dl>
                <TagSet tags={t.tags} />
                {onComposed && <ComposeButton rank={t.rank} onComposed={onComposed} onError={setToast} />}
                <div className="text-[11px] text-gray-400">
                  {atf(
                    "Sources: {0}",
                    t.sources.map((s) => SOURCE_LABEL[s] ?? s).join(", "),
                  )}
                </div>
              </article>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <div className="bg-white border border-gray-200 rounded-xl p-4">
              <h3 className="font-medium text-gray-900 mb-2">{at("Styles")}</h3>
              <ul className="space-y-1 text-sm">
                {brief.styles.map((s) => (
                  <li key={s.name}>
                    <span className="font-medium text-gray-800">{s.name}</span>{" "}
                    <span className="text-gray-500">— {s.description}</span>
                  </li>
                ))}
              </ul>
            </div>
            {brief.priceRanges?.length > 0 && (
              <div className="bg-white border border-gray-200 rounded-xl p-4 overflow-x-auto">
                <h3 className="font-medium text-gray-900 mb-2">
                  {at("Price ranges by format")}
                </h3>
                <table className="w-full text-sm">
                  <tbody>
                    {brief.priceRanges.map((p) => (
                      <tr key={p.format} className="border-b last:border-0">
                        <td className="py-1 pr-2 text-gray-800">{p.format}</td>
                        <td className="py-1 pr-2 text-gray-600 whitespace-nowrap">
                          {range(p.usd, "USD")}
                        </td>
                        <td className="py-1 text-gray-600 whitespace-nowrap">
                          {range(p.gel, "₾")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
          {toast && (
        <div role="alert" className="fixed bottom-4 right-4 z-50 max-w-sm rounded-lg bg-red-600 px-4 py-3 text-sm text-white shadow-lg">
          {toast}
        </div>
      )}
    </section>
  );
}
