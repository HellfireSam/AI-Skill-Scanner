import type { DimensionAverageRow, HistogramBin } from "@/lib/analytics";
import type { FunctionSummary } from "@/lib/types";

interface FunctionRef {
  slug: string;
  name: string;
}

interface ColorMap {
  [slug: string]: string;
}

const RULE = "var(--rule)";
const RULE_STRONG = "var(--rule-strong)";
const MUTED = "var(--muted)";
const FAINT = "var(--faint)";
const INK = "var(--ink)";
const BAND_CUT = "var(--measure)";

export function HistogramChart({
  bins,
  functions,
  colors,
}: {
  bins: HistogramBin[];
  functions: FunctionRef[];
  colors: ColorMap;
}) {
  const width = 820;
  const height = 320;
  const padding = { left: 46, right: 14, top: 50, bottom: 58 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const maxCount = Math.max(4, ...bins.flatMap((bin) => functions.map((fn) => bin.counts[fn.slug] ?? 0)));
  const niceStep = Math.max(2, Math.ceil(maxCount / 4));
  const niceMax = niceStep * 4;
  const groupWidth = plotWidth / bins.length;
  const barGap = 3;
  const barWidth = Math.max(7, (groupWidth - 30) / Math.max(functions.length, 1) - barGap);
  const valueToX = (value: number) => padding.left + (value / 100) * plotWidth;

  const bandZones: { label: string; from: number; to: number; align: "start" | "middle" | "end" }[] = [
    { label: "Developing < 60", from: 0, to: 60, align: "middle" },
    { label: "Proficient 60–79", from: 60, to: 80, align: "middle" },
    { label: "Advanced 80+", from: 80, to: 100, align: "middle" },
  ];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full"
      role="img"
      aria-label={`Weighted total distribution by function across ${bins.length} score bands`}
    >
      <defs>
        <pattern id="hatch-series" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect width="5" height="5" fill="transparent" />
          <line x1="0" y1="0" x2="0" y2="5" stroke="var(--plate)" strokeWidth="2" opacity="0.55" />
        </pattern>
      </defs>

      {/* band labels in the top margin, with cut-lines through the plot */}
      <line x1={padding.left} x2={width - padding.right} y1={padding.top - 12} y2={padding.top - 12} stroke={RULE_STRONG} />
      {bandZones.map((zone) => {
        const x = valueToX(zone.from);
        const w = valueToX(zone.to) - x;
        return (
          <text
            key={zone.label}
            x={x + w / 2}
            y={padding.top - 20}
            textAnchor={zone.align}
            fontSize={12}
            letterSpacing="0.05em"
            fill={MUTED}
            fontFamily="var(--font-mono, monospace)"
          >
            {zone.label.toUpperCase()}
          </text>
        );
      })}
      {[60, 80].map((value) => (
        <g key={value}>
          <line
            x1={valueToX(value)}
            x2={valueToX(value)}
            y1={padding.top - 10}
            y2={padding.top + plotHeight}
            stroke={BAND_CUT}
            strokeWidth={1}
            strokeDasharray="3 3"
            opacity={0.55}
          />
          <text
            x={valueToX(value) + 3}
            y={padding.top + plotHeight + 15}
            fontSize={11}
            fill={BAND_CUT}
            fontFamily="var(--font-mono, monospace)"
          >
            {value}
          </text>
        </g>
      ))}

      {/* y grid */}
      {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
        const y = padding.top + plotHeight - fraction * plotHeight;
        const value = Math.round(niceMax * fraction);
        return (
          <g key={fraction}>
            <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke={RULE} strokeWidth={1} />
            <text
              x={padding.left - 8}
              y={y + 3.5}
              textAnchor="end"
              fontSize={12}
              fill={FAINT}
              fontFamily="var(--font-mono, monospace)"
            >
              {value}
            </text>
          </g>
        );
      })}

      {/* bars */}
      {bins.map((bin, binIndex) => {
        const groupX = padding.left + binIndex * groupWidth;
        const barsWidth = barWidth * functions.length + barGap * (functions.length - 1);
        let cursor = groupX + (groupWidth - barsWidth) / 2;
        return (
          <g key={bin.label}>
            {functions.map((fn, fnIndex) => {
              const count = bin.counts[fn.slug] ?? 0;
              const barHeight = (count / niceMax) * plotHeight;
              const x = cursor;
              cursor += barWidth + barGap;
              const fill = colors[fn.slug] ?? "var(--series-1)";
              return (
                <g key={fn.slug}>
                  <rect
                    x={x}
                    y={padding.top + plotHeight - barHeight}
                    width={barWidth}
                    height={Math.max(barHeight, count > 0 ? 2 : 0)}
                    fill={fill}
                  >
                    <title>{`${fn.name} · ${bin.label}: ${count} attempt${count === 1 ? "" : "s"}`}</title>
                  </rect>
                  {fnIndex % 2 === 1 ? (
                    <rect
                      x={x}
                      y={padding.top + plotHeight - barHeight}
                      width={barWidth}
                      height={Math.max(barHeight, count > 0 ? 2 : 0)}
                      fill="url(#hatch-series)"
                      pointerEvents="none"
                    />
                  ) : null}
                </g>
              );
            })}
            <text
              x={groupX + groupWidth / 2}
              y={height - padding.bottom + 24}
              textAnchor="middle"
              fontSize={13}
              fill={INK}
              fontFamily="var(--font-mono, monospace)"
            >
              {bin.label}
            </text>
            <text
              x={groupX + groupWidth / 2}
              y={height - padding.bottom + 38}
              textAnchor="middle"
              fontSize={12}
              fill={FAINT}
              fontFamily="var(--font-mono, monospace)"
            >
              n={bin.total}
            </text>
          </g>
        );
      })}

      <text
        x={padding.left}
        y={height - 6}
        fontSize={11}
        letterSpacing="0.08em"
        fill={MUTED}
        fontFamily="var(--font-mono, monospace)"
      >
        WEIGHTED TOTAL
      </text>
      <text
        transform={`rotate(-90 12 ${padding.top + plotHeight / 2})`}
        x={12}
        y={padding.top + plotHeight / 2}
        textAnchor="middle"
        fontSize={11}
        letterSpacing="0.08em"
        fill={MUTED}
        fontFamily="var(--font-mono, monospace)"
      >
        ATTEMPTS
      </text>
    </svg>
  );
}

export function HistogramBands({
  bins,
  functions,
  colors,
}: {
  bins: HistogramBin[];
  functions: FunctionRef[];
  colors: ColorMap;
}) {
  const max = Math.max(1, ...bins.map((bin) => bin.total));
  return (
    <div className="space-y-3">
      {bins.map((bin) => (
        <div key={bin.label}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-graphite">{bin.label}</span>
            <span className="font-mono text-[11px] text-faint">n={bin.total}</span>
          </div>
          <div className="mt-1 flex h-3.5 w-full border border-rule bg-paper" role="img" aria-label={`${bin.label}: ${bin.total} attempts`}>
            {functions.map((fn) => {
              const count = bin.counts[fn.slug] ?? 0;
              return count > 0 ? (
                <div
                  key={fn.slug}
                  title={`${fn.name}: ${count}`}
                  style={{ width: `${(count / max) * 100}%`, backgroundColor: colors[fn.slug] }}
                />
              ) : null;
            })}
          </div>
        </div>
      ))}
      <p className="font-mono text-[11px] uppercase leading-relaxed tracking-[0.06em] text-faint">
        Bars scaled to the busiest band · band limits 60 / 80
      </p>
    </div>
  );
}

export function DimensionMatrix({
  rows,
  functions,
  colors,
}: {
  rows: DimensionAverageRow[];
  functions: FunctionRef[];
  colors: ColorMap;
}) {
  const bandColor = (value: number | null) =>
    value === null ? "transparent" : value >= 80 ? "var(--ready)" : value >= 60 ? "var(--measure)" : "var(--pending)";

  return (
    <div>
      <div className="divide-y divide-rule md:hidden">
        {functions.map((fn) => (
          <div key={fn.slug} className="px-4 py-3">
            <div className="flex items-center gap-2 text-[13px] font-medium text-ink">
              <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
              {fn.name}
            </div>
            <div className="mt-2 space-y-1.5">
              {rows.map((row) => {
                const value = row.byFunction[fn.slug];
                return value === null ? null : (
                  <div key={row.dimension} className="flex items-center gap-2">
                    <span className="w-[118px] shrink-0 font-mono text-[11px] uppercase tracking-[0.05em] text-muted">
                      {row.label}
                    </span>
                    <span className="relative h-[6px] flex-1 border border-rule bg-paper">
                      <span
                        className="absolute inset-y-0 left-0"
                        style={{ width: `${Math.max(value, 1)}%`, backgroundColor: bandColor(value) }}
                      />
                      <span className="absolute left-[60%] top-0 h-full w-px bg-ink/20" aria-hidden="true" />
                      <span className="absolute left-[80%] top-0 h-full w-px bg-ink/20" aria-hidden="true" />
                    </span>
                    <span className="num w-10 shrink-0 text-right text-[12px] font-medium">{value}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="table-wrap hidden md:block">
      <table className="data-table min-w-[680px]">
        <thead>
          <tr>
            <th className="w-[128px]">Function</th>
            {rows.map((row) => (
              <th key={row.dimension}>{row.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {functions.map((fn) => (
            <tr key={fn.slug}>
              <td>
                <span className="inline-flex items-center gap-2 font-medium text-ink">
                  <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
                  {fn.name}
                </span>
              </td>
              {rows.map((row) => {
                const value = row.byFunction[fn.slug];
                return (
                  <td key={row.dimension}>
                    {value === null ? (
                      <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">n/a</span>
                    ) : (
                      <div className="flex items-center gap-2">
                        <span className="num w-[42px] shrink-0 font-medium">{value}</span>
                        <span className="relative hidden h-[6px] flex-1 border border-rule bg-paper lg:block">
                          <span
                            className="absolute inset-y-0 left-0"
                            style={{ width: `${Math.max(value, 1)}%`, backgroundColor: bandColor(value) }}
                          />
                          <span className="absolute left-[60%] top-0 h-full w-px bg-ink/20" aria-hidden="true" />
                          <span className="absolute left-[80%] top-0 h-full w-px bg-ink/20" aria-hidden="true" />
                        </span>
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
          <span className="inline-flex items-center gap-1.5">
            <span className="swatch" style={{ backgroundColor: "var(--pending)" }} /> Developing
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="swatch" style={{ backgroundColor: "var(--measure)" }} /> Proficient
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="swatch" style={{ backgroundColor: "var(--ready)" }} /> Advanced
          </span>
        </div>
        <span className="font-mono text-[11px] uppercase tracking-[0.07em] text-faint">
          Dimension averages, 0–100 · metric questions carry only output and time
        </span>
      </div>
    </div>
  );
}

export function BandMiniBar({ bands, total }: { bands: FunctionSummary["bands"]; total: number }) {
  if (total === 0) {
    return <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-faint">No attempts</span>;
  }
  const segments = [
    { key: "Advanced", count: bands.Advanced, color: "var(--ready)" },
    { key: "Proficient", count: bands.Proficient, color: "var(--measure)" },
    { key: "Developing", count: bands.Developing, color: "var(--pending)" },
  ];
  return (
    <div
      className="flex h-2 w-full max-w-[170px] overflow-hidden border border-rule bg-paper"
      title={`${bands.Advanced} advanced · ${bands.Proficient} proficient · ${bands.Developing} developing`}
    >
      {segments.map((segment) =>
        segment.count > 0 ? (
          <div
            key={segment.key}
            style={{ width: `${(segment.count / total) * 100}%`, backgroundColor: segment.color }}
          />
        ) : null,
      )}
    </div>
  );
}

export function Legend({ functions, colors }: { functions: FunctionRef[]; colors: ColorMap }) {
  return (
    <div className="legend">
      {functions.map((fn) => (
        <span key={fn.slug} className="legend-item">
          <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
          {fn.name}
        </span>
      ))}
    </div>
  );
}
