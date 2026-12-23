const MONTH_NAMES = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

// Shows the selected point above a weight chart. It stays after the finger
// leaves the chart, so the value is never hidden under the finger.
export default function WeightReadout({ point }) {
  const [m, d] = (point?.date || "").split("-").map(Number);
  return (
    <div className="h-5 flex items-baseline justify-end gap-1.5 mb-1">
      {point && (
        <>
          <span className="text-xs text-gray-400">{d} {MONTH_NAMES[m - 1]}</span>
          <span className="text-sm font-bold text-gray-900">{point.kg} kg</span>
        </>
      )}
    </div>
  );
}

// LineChart onMouseMove (also fires on touch move) → index of the point under the finger
export const activeIndex = (state) =>
  state?.isTooltipActive && state.activeTooltipIndex != null ? state.activeTooltipIndex : null;
