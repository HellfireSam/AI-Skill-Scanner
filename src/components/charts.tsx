import type { DimensionAverageRow } from "@/lib/analytics";
import type { FunctionSummary } from "@/lib/types";

interface FunctionRef {
  slug: string;
  name: string;
}

interface ColorMap {
  [slug: string]: string;
}

/**
 * Two small data marks used by the dashboard inside flat tables: a proficiency
 * mix bar and the dimension matrix. The measured charts are drawn in plain
 * markup on the dashboard itself, so no chart library is introduced.
 */
export function DimensionMatrix({
  rows,
  functions,
  colors,
}: {
  rows: DimensionAverageRow[];
  functions: FunctionRef[];
  colors: ColorMap;
}) {
  return (
    <div>
      <div className="md:hidden">
        {functions.map((fn) => (
          <div key={fn.slug} className="border-b border-hairline py-4">
            <div className="flex items-center gap-2 text-[14px] font-bold text-ink">
              <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
              {fn.name}
            </div>
            <div className="mt-2 space-y-1.5">
              {rows.map((row) => {
                const value = row.byFunction[fn.slug];
                return value === null ? null : (
                  <div key={row.dimension} className="flex items-center gap-2">
                    <span className="w-[118px] shrink-0 text-[13px] text-muted">{row.label}</span>
                    <span className="relative h-[6px] flex-1 bg-track">
                      <span
                        className="absolute inset-y-0 left-0 bg-ink"
                        style={{ width: `${Math.max(value, 1)}%` }}
                      />
                      <span className="absolute left-[60%] top-0 h-full w-px bg-faint" aria-hidden="true" />
                      <span className="absolute left-[80%] top-0 h-full w-px bg-faint" aria-hidden="true" />
                    </span>
                    <span className="num w-10 shrink-0 text-right text-[13px] font-bold">{value}</span>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="table-wrap hidden md:block">
        <table className="data min-w-[680px]">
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
                  <span className="inline-flex items-center gap-2 font-bold text-ink">
                    <span className="swatch" style={{ backgroundColor: colors[fn.slug] }} />
                    {fn.name}
                  </span>
                </td>
                {rows.map((row) => {
                  const value = row.byFunction[fn.slug];
                  return (
                    <td key={row.dimension}>
                      {value === null ? (
                        <span className="text-[13px] text-faint">n/a</span>
                      ) : (
                        <div className="flex items-center gap-2">
                          <span className="num w-[42px] shrink-0 font-bold">{value}</span>
                          <span className="relative hidden h-[6px] flex-1 bg-track lg:block">
                            <span
                              className="absolute inset-y-0 left-0 bg-ink"
                              style={{ width: `${Math.max(value, 1)}%` }}
                            />
                            <span className="absolute left-[60%] top-0 h-full w-px bg-faint" aria-hidden="true" />
                            <span className="absolute left-[80%] top-0 h-full w-px bg-faint" aria-hidden="true" />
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
      <div className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="legend">
          <span className="legend-item">
            <span className="swatch bg-ink" /> Dimension score
          </span>
          <span className="legend-item">
            <span className="swatch bg-faint" /> Band limits 60 / 80
          </span>
        </div>
        <span className="text-[13px] text-faint">
          Dimension averages, 0–100 · metric questions carry only output and time
        </span>
      </div>
    </div>
  );
}

export function BandMiniBar({ bands, total }: { bands: FunctionSummary["bands"]; total: number }) {
  if (total === 0) {
    return <span className="text-[13px] text-faint">No attempts</span>;
  }
  const segments = [
    { key: "Advanced", count: bands.Advanced, color: "var(--series-1)" },
    { key: "Proficient", count: bands.Proficient, color: "var(--series-2)" },
    { key: "Developing", count: bands.Developing, color: "var(--series-3)" },
  ];
  return (
    <div
      className="flex h-2 w-full max-w-[170px] bg-track"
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
