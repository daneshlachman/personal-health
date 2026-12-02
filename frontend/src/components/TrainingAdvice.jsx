import { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { API } from "../utils/api";
import { getCached, setCache } from "../utils/cache";

const toLocalISO = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const md = {
  p: ({ children }) => <p className="mb-2 last:mb-0">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-gray-900">{children}</strong>,
  ul: ({ children }) => <ul className="list-disc pl-5 mb-2 space-y-0.5">{children}</ul>,
  ol: ({ children }) => <ol className="list-decimal pl-5 mb-2 space-y-0.5">{children}</ol>,
  li: ({ children }) => <li>{children}</li>,
  h1: ({ children }) => <p className="font-semibold text-gray-900 mt-3 mb-1">{children}</p>,
  h2: ({ children }) => <p className="font-semibold text-gray-900 mt-3 mb-1">{children}</p>,
  h3: ({ children }) => <p className="font-semibold text-gray-900 mt-3 mb-1">{children}</p>,
};

const INTENSITY = {
  rust: { label: "Rust", cls: "text-gray-600" },
  laag: { label: "Laag", cls: "text-green-600" },
  gemiddeld: { label: "Gemiddeld", cls: "text-amber-600" },
  hoog: { label: "Hoog", cls: "text-orange-600" },
};

function Tile({ label, children, className = "text-gray-900" }) {
  return (
    <div className="flex flex-col gap-1 min-w-0">
      <span className="text-[10px] text-gray-500 uppercase tracking-wide">{label}</span>
      <span className={`text-sm font-bold leading-tight break-words ${className}`}>{children}</span>
    </div>
  );
}

// Generate requests still running, by date. Outside the component so switching pages (which
// unmounts it, on Dashboard and Workouts alike) doesn't lose track: on return it picks the
// request up again and keeps showing "Denken…" until the advice is in.
const pending = {};

export default function TrainingAdvice() {
  const today = toLocalISO(new Date());
  const cacheKey = `training-advice-${today}`;
  // Cached advice shows instantly; the backend may be asleep for ~20 s on open
  const cached = getCached(cacheKey);
  const [advice, setAdvice] = useState(cached?.recommendation || null);
  const [summary, setSummary] = useState(cached?.summary || null);
  const [checked, setChecked] = useState(Boolean(cached?.recommendation)); // backend answered (or cache hit)
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const apply = (data) => {
    if (data?.recommendation) {
      setAdvice(data.recommendation);
      setSummary(data.summary);
      setCache(cacheKey, { recommendation: data.recommendation, summary: data.summary });
    }
  };

  const follow = async (request) => {
    setLoading(true);
    setError(null);
    try {
      const { ok, data } = await request;
      apply(data);
      if (!ok) setError(data.error || "Er ging iets mis");
    } catch {
      setError("Kon de server niet bereiken");
    } finally {
      setLoading(false);
    }
  };

  // Only on an explicit tap: syncs Whoop/Hevy/Garmin and asks Claude (never automatic)
  const generate = () => {
    pending[today] ||= fetch(`${API}/api/workouts/recommendation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: today }),
    })
      .then(async (res) => {
        const data = await res.json();
        // Cache here too: the component that asked may be gone by now
        if (data?.recommendation) setCache(cacheKey, { recommendation: data.recommendation, summary: data.summary });
        return { ok: res.ok, data };
      })
      .finally(() => { delete pending[today]; });
    follow(pending[today]);
  };

  // Show today's advice if there is one; generating is up to the user
  useEffect(() => {
    if (pending[today]) follow(pending[today]);
    fetch(`${API}/api/workouts/recommendation?date=${today}`)
      .then((r) => r.json())
      .then(apply)
      .catch(() => setError("Kon de server niet bereiken"))
      .finally(() => setChecked(true));
  }, [today]);

  const intensity = summary && (INTENSITY[summary.intensity] || INTENSITY.gemiddeld);

  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-900">Training advies</p>
        <button
          onClick={generate}
          disabled={loading || !checked}
          className="text-xs text-brand-600 px-2 py-1 rounded-lg font-medium shrink-0 disabled:text-gray-400"
        >
          {loading ? "Denken…" : !checked ? "Laden…" : advice ? "Opnieuw" : "Genereer"}
        </button>
      </div>

      {loading && !advice && (
        <p className="text-sm text-gray-400 mt-3">Data syncen en Claude laten kijken, ongeveer een halve minuut…</p>
      )}
      {!checked && !advice && !error && (
        <p className="text-sm text-gray-400 mt-3">Advies van vandaag ophalen…</p>
      )}
      {checked && !loading && !advice && !error && (
        <p className="text-sm text-gray-400 mt-3">Nog geen advies voor vandaag. Druk op Genereer.</p>
      )}
      {error && <p className="text-sm text-red-500 mt-3">{error}</p>}

      {advice && (
        <button
          onClick={() => setExpanded((e) => !e)}
          className={`w-full text-left mt-3 ${loading ? "opacity-50" : ""}`}
          aria-expanded={expanded}
        >
          {summary ? (
            <>
              <div className="grid grid-cols-3 gap-3">
                <Tile label="Type">{summary.type}</Tile>
                <Tile label="Duur">{summary.duration_min > 0 ? `${summary.duration_min} min` : "—"}</Tile>
                <Tile label="Intensiteit" className={intensity.cls}>{intensity.label}</Tile>
              </div>
              <p className="text-sm text-gray-600 mt-3">{summary.headline}</p>
            </>
          ) : (
            !expanded && <p className="text-sm text-gray-600 line-clamp-2">{advice.replace(/[*_#>]/g, "")}</p>
          )}
          <span className="text-xs text-brand-600 font-medium mt-2 inline-block">
            {expanded ? "Verberg analyse ▴" : "Toon analyse ▾"}
          </span>
        </button>
      )}

      {advice && expanded && (
        <div className="text-sm text-gray-700 mt-3 pt-3 border-t border-gray-100">
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={md}>{advice}</ReactMarkdown>
        </div>
      )}
    </div>
  );
}
