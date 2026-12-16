import { useEffect, useRef, useState } from "react";
import { API } from "../utils/api";
import { cachedFetch, getCached } from "../utils/cache";
import {
  BarChart, Bar, AreaChart, Area, XAxis, YAxis, ResponsiveContainer, CartesianGrid, Cell, LabelList, ReferenceLine,
} from "recharts";
import { WeekLine, weekData, xAxisFor } from "./WhoopDay";

// One metric from the Dashboard's rows: HRV, resting heart rate or steps. A big number,
// the last 7 days, and for steps the running total through the day.

const STEP_GOAL = 10000;
const SERIES = "#0ea5e9";
const GRID = "#f5f5f5";
const AXIS = "#9ca3af";

const METRICS = {
  hrv: { title: "Heart rate variability", key: "hrv_ms", better: "up" },
  rhr: { title: "Resting heart rate", key: "resting_hr", better: "down" },
  steps: { title: "Steps" },
};

const fmtSteps = (v) => Math.round(v).toLocaleString("en-GB");

function Header({ title, onBack }) {
  return (
    <div className="flex items-center gap-3">
      <button onClick={onBack} className="w-9 h-9 flex items-center justify-center rounded-full hover:bg-gray-100 text-gray-600 text-xl">←</button>
      <h1 className="text-xl font-bold text-gray-900">{title}</h1>
    </div>
  );
}

// Big value with an arrow against the 30-day average
function Headline({ value, avg, better, format = Math.round, sub }) {
  const diff = value != null && avg != null ? value - avg : null;
  const same = diff == null || format(value) === format(avg);
  const good = better ? (better === "up") === diff > 0 : null;
  const color = same || good == null ? "text-gray-300" : good ? "text-green-500" : "text-red-500";
  return (
    <div className="bg-white rounded-2xl p-5 shadow-sm flex items-center justify-between">
      <div>
        <p className="text-4xl font-bold text-gray-900 leading-none tabular-nums">{value != null ? format(value) : "—"}</p>
        <p className="text-xs text-gray-400 mt-2">{avg != null ? `30-day avg ${format(avg)}` : ""}{sub ? ` · ${sub}` : ""}</p>
      </div>
      {diff != null && better && <span className={`text-4xl leading-none ${color}`}>{same ? "–" : diff > 0 ? "▲" : "▼"}</span>}
    </div>
  );
}

function Card({ title, sub, children }) {
  return (
    <div className="bg-white rounded-2xl p-4 shadow-sm">
      <p className="text-xs font-semibold text-gray-600 uppercase tracking-wide">{title}</p>
      {sub && <p className="text-[11px] text-gray-400 mt-0.5">{sub}</p>}
      <div className="mt-2">{children}</div>
    </div>
  );
}

function StepsWeek({ week }) {
  const data = weekData(week, (d) => ({ value: d.steps ?? null }));
  return (
    <ResponsiveContainer width="100%" height={190}>
      <BarChart data={data} margin={{ top: 18, right: 4, bottom: 0, left: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        {xAxisFor(data)}
        <YAxis hide domain={[0, (max) => Math.max(max, STEP_GOAL) * 1.1]} />
        <ReferenceLine y={STEP_GOAL} stroke="#22c55e" strokeDasharray="4 3" />
        <Bar dataKey="value" radius={[4, 4, 0, 0]} isAnimationActive={false}>
          {data.map((d, i) => <Cell key={i} fill={(d.value || 0) >= STEP_GOAL ? "#22c55e" : SERIES} />)}
          <LabelList dataKey="value" position="top" offset={4}
            formatter={(v) => (v != null ? `${(v / 1000).toFixed(1)}k` : "")} style={{ fontSize: 10, fill: AXIS }} />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

// Running total through the day, from the step count saved at each sync
function StepsThroughDay({ samples }) {
  if (samples.length < 2) {
    return <p className="text-sm text-gray-400 py-6 text-center">Not enough data yet: the step count is saved at every sync (hourly from 06:00, and when you open the app).</p>;
  }
  const data = [{ h: 0, steps: 0 }, ...samples.map((s) => {
    const [hh, mm] = s.time.split(":").map(Number);
    return { h: hh + mm / 60, steps: s.steps };
  })];
  return (
    <ResponsiveContainer width="100%" height={180}>
      <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
        <defs>
          <linearGradient id="steps-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={SERIES} stopOpacity={0.25} />
            <stop offset="100%" stopColor={SERIES} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke={GRID} vertical={false} />
        <XAxis dataKey="h" type="number" domain={[0, 24]} ticks={[0, 6, 12, 18, 24]} tickFormatter={(h) => `${String(h).padStart(2, "0")}:00`}
          tick={{ fontSize: 10, fill: AXIS }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fontSize: 10, fill: AXIS }} tickLine={false} axisLine={false} width={36}
          tickFormatter={(v) => (v >= 1000 ? `${Math.round(v / 1000)}k` : v)} />
        <Area type="monotone" dataKey="steps" stroke={SERIES} strokeWidth={2} fill="url(#steps-fill)" isAnimationActive={false}
          dot={{ r: 2.5, fill: "#fff", stroke: SERIES, strokeWidth: 1.5 }} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export default function VitalHistory({ metric, date, onBack }) {
  const m = METRICS[metric];
  const isSteps = metric === "steps";
  const url = isSteps ? `${API}/api/whoop/steps?date=${date}` : `${API}/api/whoop/details?date=${date}`;
  const key = isSteps ? `whoop-steps-${date}` : `whoop-details-${date}`; // details: shared with the Recovery screen
  const [data, setData] = useState(() => getCached(key));
  const keyRef = useRef(key);

  useEffect(() => {
    keyRef.current = key;
    setData(getCached(key));
    cachedFetch(url, key, (d) => { if (keyRef.current === key) setData(d); });
  }, [key]);

  return (
    <div className="px-2.5 py-4 space-y-4 max-w-lg mx-auto">
      <Header title={m.title} onBack={onBack} />
      {!data ? (
        <p className="text-sm text-gray-400 text-center py-10">Loading…</p>
      ) : isSteps ? (
        <>
          <Headline value={data.steps} avg={data.avg_30} format={fmtSteps} />
          <Card title="Through the day" sub="Running total">
            <StepsThroughDay samples={data.samples || []} />
          </Card>
          <Card title="Last 7 days" sub={`Green: ${fmtSteps(STEP_GOAL)}+`}>
            <StepsWeek week={data.week || []} />
          </Card>
        </>
      ) : (
        <>
          <Headline value={data.day?.[m.key]} avg={data.baseline?.[m.key]} better={m.better} />
          <Card title="Last 7 days">
            <WeekLine week={data.week || []} dataKey={m.key} format={Math.round} />
          </Card>
        </>
      )}
    </div>
  );
}
