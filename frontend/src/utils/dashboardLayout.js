// Order and visibility of the Dashboard's widgets, kept per device (localStorage).
// Rearranged in Settings → Dashboard layout. New widgets are appended to a saved layout.
export const WIDGETS = [
  { id: "rings", label: "Recovery & sleep" },
  { id: "vitals", label: "HRV, resting HR & steps" },
  { id: "calories", label: "Calories" },
  { id: "creatine", label: "Creatine" },
  { id: "training", label: "Training advice" },
  { id: "weight", label: "Weight" },
];

const KEY = "dashboardLayout";

// [{id, label, hidden}] in display order
export function getLayout() {
  let saved = [];
  try { saved = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* default */ }
  const known = new Map(WIDGETS.map((w) => [w.id, w]));
  const layout = saved.filter((s) => known.has(s.id)).map((s) => ({ ...known.get(s.id), hidden: !!s.hidden }));
  for (const w of WIDGETS) if (!layout.some((l) => l.id === w.id)) layout.push({ ...w, hidden: false });
  return layout;
}

export function saveLayout(layout) {
  try { localStorage.setItem(KEY, JSON.stringify(layout.map(({ id, hidden }) => ({ id, hidden })))); } catch { /* ignore */ }
}

export function resetLayout() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
