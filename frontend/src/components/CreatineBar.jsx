import { useEffect, useState } from "react";
import { API } from "../utils/api";
import { cachedFetch, setCache } from "../utils/cache";

// Daily creatine check-off for the date the Dashboard shows, with the 7 days up to it
export default function CreatineBar({ date, onOpen }) {
  const [s, setS] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    cachedFetch(`${API}/api/creatine?date=${date}`, `creatine_${date}`, setS, console.error);
  }, [date]);

  if (!s) return null;

  const toggle = () => {
    const taken = !s.taken;
    // Optimistic: flip the check and today's dot right away
    setS({ ...s, taken, last7: s.last7.map((d) => (d.date === date ? { ...d, taken } : d)) });
    setSaving(true);
    fetch(`${API}/api/creatine`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date, taken }),
    })
      .then((r) => r.json())
      .then((data) => { setS(data); setCache(`creatine_${date}`, data); })
      .catch((err) => { console.error(err); setS(s); })
      .finally(() => setSaving(false));
  };

  return (
    <div className="bg-white rounded-2xl shadow-sm px-4 py-3 flex items-center gap-3">
      {/* Everything but the check opens the Creatine page */}
      <button onClick={onOpen} className="flex-1 min-w-0 flex items-center gap-3 text-left">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-900">💊 Creatine</p>
          {s.streak > 1 && <p className="text-[11px] text-gray-400">{s.streak}-day streak</p>}
        </div>
        <div className="flex-1 flex justify-end items-center gap-1.5">
          {s.last7.slice(0, 6).map((d) => (
            <span key={d.date} title={d.date}
              className={`w-2 h-2 rounded-full ${d.taken ? "bg-green-500" : "bg-gray-200"}`} />
          ))}
        </div>
      </button>
      <button onClick={toggle} disabled={saving} aria-label={s.taken ? "Mark creatine not taken" : "Mark creatine taken"}
        className={`w-9 h-9 rounded-full flex items-center justify-center text-base font-bold shrink-0 transition-colors ${
          s.taken ? "bg-green-500 text-white" : "border-2 border-gray-200 text-gray-300"}`}>
        ✓
      </button>
    </div>
  );
}
