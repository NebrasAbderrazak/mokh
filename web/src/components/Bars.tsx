/** A tiny 14-day bar chart (server-rendered SVG). Values come from statsOf(). */
export function Bars({ series, tone = "dark", height = 64, decorative = false }: { series: { day: string; value: number }[]; tone?: "dark" | "paper" | "lime"; height?: number; decorative?: boolean }) {
  const max = Math.max(...series.map((s) => s.value), 0);
  const w = 100 / series.length;
  const on = tone === "lime" ? "#0b0b0b" : "#cdf564";
  const off = tone === "paper" ? "#ececec" : tone === "lime" ? "rgba(11,11,11,0.15)" : "#2a2a2a";
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" width="100%" height={height} {...(decorative ? { "aria-hidden": true } : { role: "img", "aria-label": `Last 14 days: ${series.map((s) => s.value).join(", ")}` })}>
      {series.map((s, i) => {
        const h = max ? Math.max(3, (s.value / max) * (height - 4)) : 3;
        return <rect key={s.day} x={i * w + w * 0.18} y={height - h} width={w * 0.64} height={h} rx={1.5} fill={s.value ? on : off} />;
      })}
    </svg>
  );
}
