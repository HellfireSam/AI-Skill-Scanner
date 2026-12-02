import type { DimensionAverageRow, HistogramBin } from "@/lib/analytics";
import type { FunctionSummary } from "@/lib/types";

interface FunctionRef {
  slug: string;
  name: string;
}

interface ColorMap {
  [slug: string]: string;
}

export function HistogramChart({
  bins,
  functions,
  colors,
}: {
  bins: HistogramBin[];
  functions: FunctionRef[];
  colors: ColorMap;
}) {
  const width = 760;
  const height = 290;
  const padding = { left: 38, right: 12, top: 16, bottom: 42 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;
  const maxCount = Math.max(
    4,
    ...bins.flatMap((bin) => functions.map((fn) => bin.counts[fn.slug] ?? 0)),
  );
  const niceMax = Math.ceil(maxCount / 2) * 2;
  const groupWidth = plotWidth / bins.length;
  const barGap = 3;
  const barWidth = Math.max(6, (groupWidth - 26) / Math.max(functions.length, 1) - barGap);

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Score distribution by function">
      {[0, 0.25, 0.5, 0.75, 1].map((fraction) => {
        const y = padding.top + plotHeight - fraction * plotHeight;
        const value = Math.round(niceMax * fraction);
        return (
          <g key={fraction}>
            <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="#e3e8f3" strokeWidth={1} />
            <text x={padding.left - 8} y={y + 4} textAnchor="end" fontSize={10} fill="#9aa9cc">
              {value}
            </text>
          </g>
        );
      })}
      {bins.map((bin, binIndex) => {
        const groupX = padding.left + binIndex * groupWidth;
        const barsWidth = barWidth * functions.length + barGap * (functions.length - 1);
        let cursor = groupX + (groupWidth - barsWidth) / 2;
        return (
          <g key={bin.label}>
            {functions.map((fn) => {
              const count = bin.counts[fn.slug] ?? 0;
              const barHeight = (count / niceMax) * plotHeight;
              const x = cursor;
              cursor += barWidth + barGap;
              return (
                <rect
                  key={fn.slug}
                  x={x}
                  y={padding.top + plotHeight - barHeight}
                  width={barWidth}
                  height={Math.max(barHeight, count > 0 ? 2 : 0)}
                  rx={3}
                  fill={colors[fn.slug] ?? "#4f6dff"}
                  opacity={0.92}
                >
                  <title>{`${fn.name} · ${bin.label}: ${count} attempt${count === 1 ? "" : "s"}`}</title>
                </rect>
              );
            })}
            <text
              x={groupX + groupWidth / 2}
              y={height - padding.bottom + 18}
              textAnchor="middle"
              fontSize={10.5}
              fill="#7385b0"
            >
              {bin.label}
            </text>
            <text
              x={groupX + groupWidth / 2}
              y={height - padding.bottom + 32}
              textAnchor="middle"
              fontSize={9.5}
              fill="#9aa9cc"
            >
              {bin.total} attempt{bin.total === 1 ? "" : "s"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function DimensionBars({
  rows,
  functions,
  colors,
}: {
  rows: DimensionAverageRow[];
  functions: FunctionRef[];
  colors: ColorMap;
}) {
  const width = 760;
  const rowHeight = 52;
  const labelWidth = 150;
  const trackWidth = width - labelWidth - 20;
  const height = rows.length * rowHeight + 12;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Average dimension score by function">
      {rows.map((row, rowIndex) => {
        const y = rowIndex * rowHeight + 8;
        return (
          <g key={row.dimension}>
            <text x={0} y={y + 14} fontSize={11.5} fill="#263356" fontWeight={600}>
              {row.label}
            </text>
            {functions.map((fn, fnIndex) => {
              const value = row.byFunction[fn.slug];
              const barY = y + 22 + fnIndex * 11;
              return (
                <g key={fn.slug}>
                  <rect x={labelWidth} y={barY} width={trackWidth} height={7} rx={3.5} fill="#eef1f8" />
                  {value !== null ? (
                    <rect
                      x={labelWidth}
                      y={barY}
                      width={Math.max((value / 100) * trackWidth, 2)}
                      height={7}
                      rx={3.5}
                      fill={colors[fn.slug] ?? "#4f6dff"}
                    >
                      <title>{`${fn.name} · ${row.label}: ${value}`}</title>
                    </rect>
                  ) : null}
                  <text x={labelWidth + trackWidth + 6} y={barY + 6.5} fontSize={9.5} fill="#7385b0">
                    {value === null ? "n/a" : value}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}
    </svg>
  );
}

export function BandMiniBar({ bands, total }: { bands: FunctionSummary["bands"]; total: number }) {
  if (total === 0) {
    return <span className="text-xs text-ink-300">No attempts</span>;
  }
  const segments = [
    { key: "Advanced", count: bands.Advanced, color: "#12b886" },
    { key: "Proficient", count: bands.Proficient, color: "#4f6dff" },
    { key: "Developing", count: bands.Developing, color: "#f2a900" },
  ];
  return (
    <div className="flex h-2.5 w-full max-w-[190px] overflow-hidden rounded-full bg-ink-100" title={`${bands.Advanced} advanced · ${bands.Proficient} proficient · ${bands.Developing} developing`}>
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
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
      {functions.map((fn) => (
        <span key={fn.slug} className="inline-flex items-center gap-1.5 text-xs text-ink-500">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: colors[fn.slug] }} />
          {fn.name}
        </span>
      ))}
    </div>
  );
}
