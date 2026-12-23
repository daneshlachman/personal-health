// Least-squares linear trend over weight points ({ iso: "YYYY-MM-DD", kg }).
// Fits on the real dates, so gaps between weigh-ins don't skew the slope.
// Returns the points with a `trend` value added, plus the slope in kg per week.
export function withTrend(points) {
  const valid = points.filter(p => p.kg != null && p.iso);
  if (valid.length < 2) return { data: points, perWeek: null };

  const dayOf = iso => Date.UTC(...iso.split("-").map((n, i) => (i === 1 ? n - 1 : +n))) / 86400000;
  const xs = valid.map(p => dayOf(p.iso));
  const ys = valid.map(p => p.kg);
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  if (sxx === 0) return { data: points, perWeek: null };
  const slope = sxy / sxx;

  const data = points.map(p =>
    p.iso ? { ...p, trend: +(my + slope * (dayOf(p.iso) - mx)).toFixed(2) } : p
  );
  return { data, perWeek: +(slope * 7).toFixed(2) };
}
