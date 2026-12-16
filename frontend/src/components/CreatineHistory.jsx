import { useEffect, useState } from "react";
import { API } from "../utils/api";
import { cachedFetch, invalidateCachePrefix } from "../utils/cache";

const MONTH_NAMES = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const WINDOW_WEEKS = 4;

function toLocalISO(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const todayISO = toLocalISO(new Date());
const shortDate = (d) => `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;

// Monday of the first week in the 4-week window `page` windows back (0 = ending this week)
function windowStart(page) {
  const d = new Date(todayISO + "T12:00:00");
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - 7 * (WINDOW_WEEKS - 1) - 7 * WINDOW_WEEKS * page);
  return d;
}

function KPI({ label, value, sub }) {
  return (
    <div className="bg-white rounded-xl p-3 shadow-sm">
      <span className="text-[10px] text-gray-400 uppercase tracking-wide block mb-0.5">{label}</span>
      <span className="text-lg font-bold text-gray-900">{value ?? "—"}</span>
      {sub && <span className="text-[10px] text-gray-400 block mt-0.5">{sub}</span>}
    </div>
  );
}

export default function CreatineHistory({ onBack }) {
  const [page, setPage] = useState(0);
  const [data, setData] = useState(null); // {taken: Set, streak, dose_g}
  const [last30, setLast30] = useState(null);

  const start = windowStart(page);
  const cells = Array.from({ length: 7 * WINDOW_WEEKS }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
  const end = cells[cells.length - 1];

  const load = () => {
    cachedFetch(
      `${API}/api/creatine/history?start=${toLocalISO(start)}&end=${toLocalISO(end)}`,
      `creatine-history-${toLocalISO(start)}`,
      (d) => setData({ ...d, taken: new Set(d.taken) }),
    );
    const from = new Date(todayISO + "T12:00:00");
    from.setDate(from.getDate() - 29);
    cachedFetch(
      `${API}/api/creatine/history?start=${toLocalISO(from)}&end=${todayISO}`,
      "creatine-last30",
      (d) => setLast30(d.taken.length),
    );
  };

  useEffect(load, [page]);

  const toggle = (iso) => {
    const taken = !data.taken.has(iso);
    const next = new Set(data.taken);
    taken ? next.add(iso) : next.delete(iso);
    setData({ ...data, taken: next });
    fetch(`${API}/api/creatine`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ date: iso, taken }),
    })
      .then(() => { invalidateCachePrefix("creatine"); load(); })
      .catch((err) => { console.error(err); load(); });
  };

  return (
    <div className="px-2.5 py-4 space-y-4 max-w-lg mx-auto">
      <div className="flex items-center gap-3">
        <button onClick={onBack} className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-600 text-xl">←</button>
        <h1 className="text-xl font-bold text-gray-900">Creatine</h1>
        {data && <span className="text-xs text-gray-400">{data.dose_g} g per day</span>}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <KPI label="Streak" value={data ? `${data.streak} ${data.streak === 1 ? "day" : "days"}` : null} />
        <KPI label="Last 30 days" value={last30 != null ? `${last30} / 30` : null}
          sub={last30 != null ? `${Math.round((last30 / 30) * 100)}% of days` : null} />
      </div>

      <div className="bg-white rounded-2xl p-4 shadow-sm">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-1">
            <button onClick={() => setPage(page + 1)} className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-500">‹</button>
            <span className="text-sm font-semibold text-gray-800 w-28 text-center">{shortDate(start)} – {shortDate(end)}</span>
            <button onClick={() => setPage(Math.max(0, page - 1))} disabled={page === 0}
              className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-500 disabled:opacity-20">›</button>
          </div>
          <div className="flex items-center gap-2 text-[10px] text-gray-400">
            <span className="w-3 h-3 rounded-sm bg-green-500 inline-block" /> Taken
            <span className="w-3 h-3 rounded-sm bg-gray-100 inline-block ml-1" /> Not
          </div>
        </div>
        <div className="grid grid-cols-7 mb-1">
          {["Mo","Tu","We","Th","Fr","Sa","Su"].map((d) => (
            <div key={d} className="text-center text-[10px] text-gray-400 font-medium py-1">{d}</div>
          ))}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {cells.map((d) => {
            const iso = toLocalISO(d);
            const isFuture = iso > todayISO;
            const taken = data?.taken.has(iso);
            return (
              <button
                key={iso}
                disabled={isFuture || !data}
                onClick={() => toggle(iso)}
                className={`rounded-lg text-xs py-1 font-medium flex flex-col items-center justify-center transition-colors ${
                  isFuture ? "text-gray-200" : taken ? "bg-green-500 text-white" : "bg-gray-100 text-gray-400"}`}
              >
                <span>{d.getDate() === 1 ? shortDate(d) : d.getDate()}</span>
                {iso === todayISO
                  ? <span className="block w-1 h-1 rounded-full mt-0.5" style={{ backgroundColor: taken ? "rgba(255,255,255,0.8)" : "#0ea5e9" }} />
                  : <span className="block w-1 h-1 mt-0.5" />}
              </button>
            );
          })}
        </div>
        <p className="text-[10px] text-gray-400 text-center mt-3">Tap a day to mark it taken or not</p>
      </div>
    </div>
  );
}
