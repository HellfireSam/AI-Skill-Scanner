import styles from "./Dashboard.module.css";
import {
  AREAS,
  AREA_TARGET,
  BENCHMARKS,
  HEAT_LEGEND,
  HEAT_ROWS,
  LEVEL_BANDS,
  LEVEL_PILLS,
  RING_STATS,
  SCORE_AXIS,
  SCORE_BUCKET_SUMMARY,
  SCORE_DOTS,
  type AreaProgress,
  type HeatRow,
  type LevelName,
  type RingStat,
} from "./demo-data";

/**
 * The server-rendered cards of the Organisation overview. The plot, the gauges
 * and the heat map are static HTML/SVG/CSS exactly as the approved proposal: no
 * chart library, no client JavaScript, and they render with JS disabled.
 */

/** Dot colour steps by level band; the tone only supports the labelled bands. */
const DOT_LEVEL_CLASS: Record<LevelName, string> = {
  Novice: styles.dotNovice,
  Explorer: styles.dotExplorer,
  Practitioner: styles.dotPractitioner,
  Advanced: styles.dotAdvanced,
  Expert: styles.dotExpert,
};

/** Symmetric stack offsets 1–3 map to the module's up/down classes. */
function dotOffsetClass(offset: number): string {
  if (offset === 0) return "";
  const step = Math.abs(offset);
  return offset > 0 ? styles[`dotUp${step}`] : styles[`dotDown${step}`];
}

function RingStatTile({ stat }: { stat: RingStat }) {
  return (
    <div className={styles.tile}>
      <span className={`${styles.tileValue} ${stat.isName ? styles.tileValueName : ""}`}>{stat.value}</span>
      <span className={styles.tileCopy}>
        <span className={styles.tileLabel}>{stat.label}</span>
        <span className={styles.tileMeta}>{stat.meta}</span>
      </span>
      <span className={styles.ringWrap}>
        <svg className={styles.ring} viewBox="0 0 40 40" aria-hidden="true">
          <circle className={styles.ringTrack} cx="20" cy="20" r="16.5" pathLength={100} />
          <circle
            className={styles.ringValueArc}
            cx="20"
            cy="20"
            r="16.5"
            pathLength={100}
            strokeDasharray={`${stat.percent} 100`}
          />
        </svg>
        <span className={styles.ringValue}>{stat.percent}%</span>
      </span>
    </div>
  );
}

/** The plot's accessible description: one dot per assessed employee, the bands,
 *  the pattern-coded benchmarks and the documented ten-point distribution. */
const PLOT_LABEL = [
  "Individual scores and key benchmarks.",
  `${SCORE_DOTS.length} assessed employees, one dot per person, grouped in five-point score intervals and stacked symmetrically up and down from the plot centre.`,
  `Level bands: ${LEVEL_BANDS.map(
    (band) => `${band.name} (${band.from} to ${band.to > 100 ? 100 : band.to - 1})`,
  ).join(", ")}.`,
  `Company average ${BENCHMARKS[0].average} is the solid line, Business average ${BENCHMARKS[1].average} the dashed line and IT average ${BENCHMARKS[2].average} the dotted line.`,
  `Distribution by ten-point bucket: ${SCORE_BUCKET_SUMMARY}.`,
].join(" ");

export function CapabilityOverviewCard() {
  return (
    <section className={`${styles.card} ${styles.capability}`} aria-labelledby="capability-overview-title">
      <div className={styles.cardHead}>
        <h2 id="capability-overview-title" className={styles.cardTitle}>
          Capability overview
        </h2>
      </div>

      <div className={styles.tiles}>
        {RING_STATS.map((stat) => (
          <RingStatTile key={stat.label} stat={stat} />
        ))}
      </div>

      <div className={styles.chart}>
        <div className={styles.chartHead}>
          <span className={styles.chartTitle}>Individual scores and key benchmarks</span>
          <span className={styles.keys} aria-hidden="true">
            {BENCHMARKS.map((benchmark) => (
              <span
                key={benchmark.id}
                className={`${styles.key} ${
                  benchmark.id === "company"
                    ? styles.keyCompany
                    : benchmark.id === "business"
                      ? styles.keyBusiness
                      : styles.keyIt
                }`}
              >
                <i />
                {benchmark.label} {benchmark.average}
              </span>
            ))}
          </span>
        </div>

        <div className={styles.levels} aria-hidden="true">
          {LEVEL_PILLS.map((pill) => (
            <span key={pill.name} className={styles.levelChip} style={{ left: `${pill.left}%` }}>
              {pill.name}
            </span>
          ))}
        </div>

        <div className={styles.plot}>
          <div className={styles.plotArea} role="img" aria-label={PLOT_LABEL}>
            {/* Shaded Novice → Expert level bands, threshold-true (40/20/20/10/10). */}
            {LEVEL_BANDS.map((band, index) => (
              <div
                key={band.name}
                className={`${styles.band} ${styles[`band${index + 1}`]}`}
                style={{
                  left: `${band.from}%`,
                  width: `${Math.min(band.to, 100) - band.from}%`,
                }}
              />
            ))}

            {/* Pattern-coded benchmark lines: solid company, dashed Business,
                dotted IT. Each carries its own title for pointer users. */}
            {BENCHMARKS.map((benchmark) => (
              <div
                key={benchmark.id}
                className={`${styles.bench} ${
                  benchmark.id === "company"
                    ? styles.benchCompany
                    : benchmark.id === "business"
                      ? styles.benchBusiness
                      : styles.benchIt
                }`}
                style={{ left: `${benchmark.average}%` }}
                title={`${benchmark.label} ${benchmark.average}`}
              />
            ))}

            {SCORE_DOTS.map((dot, index) => (
              <span
                key={`${dot.left}-${index}`}
                className={`${styles.dot} ${DOT_LEVEL_CLASS[dot.level]} ${dotOffsetClass(dot.offset)}`}
                style={{ left: `${dot.left}%` }}
              />
            ))}
          </div>
          <div className={styles.xaxis} aria-hidden="true">
            {SCORE_AXIS.map((tick) => (
              <span key={tick} style={{ left: `${tick}%` }}>
                {tick}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}

/**
 * One 270° gauge (open at the bottom, 7:30 → 4:30 sweep) with the dark target
 * tick fixed at the shared 60% target. The tick coordinates are the proposal's
 * static geometry: r 17.5 at the 60% point, r 14.2 → 20.8.
 */
function Gauge({ area }: { area: AreaProgress }) {
  // The 270° track is 270 of the normalised 360 path units; the value arc is the
  // area's share of it. Only the target tick is a shared static position.
  const arc = (area.share * 2.7).toFixed(1);
  return (
    <li className={styles.area}>
      <span className={styles.gauge}>
        <svg viewBox="0 0 40 40" aria-hidden="true">
          <circle
            className={styles.gaugeTrack}
            cx="20"
            cy="20"
            r="17.5"
            pathLength={360}
            strokeDasharray="270 360"
            transform="rotate(135 20 20)"
          />
          <circle
            className={styles.gaugeArc}
            cx="20"
            cy="20"
            r="17.5"
            pathLength={360}
            strokeDasharray={`${arc} 360`}
            transform="rotate(135 20 20)"
          />
          <line className={styles.gaugeTick} x1="26.45" y1="7.35" x2="29.44" y2="1.47" />
        </svg>
        <span className={styles.gaugeValue}>{area.share}%</span>
      </span>
      <span className={`${styles.areaState} ${area.onTrack ? "" : styles.areaStateLow}`}>
        {area.onTrack ? "On track" : "Below target"}
      </span>
      <span className={styles.areaName}>{area.name}</span>
    </li>
  );
}

export function AreaProgressCard() {
  return (
    <section className={styles.card} aria-labelledby="area-progress-title">
      <div className={styles.cardHead}>
        <h2 id="area-progress-title" className={styles.cardTitle}>
          Area progress at a glance
        </h2>
      </div>
      <p className={styles.cardSub}>Share of employees at Practitioner or above.</p>
      <ul className={styles.areaRings}>
        {AREAS.map((area) => (
          <Gauge key={area.name} area={area} />
        ))}
      </ul>
      <p className={styles.progressFoot}>
        Target: <b>{AREA_TARGET}%</b>
      </p>
    </section>
  );
}

const HEAT_COLUMNS = ["AI Essentials", "Role-based Simulations", "Prompting", "Overall"] as const;

function HeatRowView({ row }: { row: HeatRow }) {
  const isTotal = row.kind === "total";
  return (
    <tr className={styles[row.kind]}>
      <td className={styles.label}>{row.label}</td>
      <td className={styles.num}>{row.assessed}</td>
      {row.cells.map((cell, index) => (
        <td key={HEAT_COLUMNS[index]} className={isTotal ? styles.num : undefined}>
          {isTotal ? (
            cell.value
          ) : (
            <span className={`${styles.cell} ${styles[`heatCell${cell.step}`]}`}>{cell.value}</span>
          )}
        </td>
      ))}
    </tr>
  );
}

export function HeatMapCard() {
  return (
    <section className={`${styles.card} ${styles.heat}`} aria-labelledby="heat-map-title">
      <div className={styles.cardHead}>
        <h2 id="heat-map-title" className={styles.cardTitle}>
          Heat map by function and team
        </h2>
        <span className={styles.heatLegend}>
          {HEAT_LEGEND.low}
          <span className={styles.heatScale} aria-hidden="true">
            {Array.from({ length: HEAT_LEGEND.steps }, (_, step) => (
              <i key={step} className={`${styles.heatSwatch} ${styles[`heatSwatch${step}`]}`} />
            ))}
          </span>
          {HEAT_LEGEND.high}
        </span>
      </div>
      <div className={styles.heatWrap}>
        <table className={styles.heatTable}>
          <caption className="sr-only">
            Share of employees at Practitioner or above, by Function and team, across AI Essentials,
            Role-based Simulations, Prompting and Overall. The colour scale runs from under 35% to 65% and
            over; every cell prints its value.
          </caption>
          <colgroup>
            <col style={{ width: "21%" }} />
            <col style={{ width: "11%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "17%" }} />
            <col style={{ width: "17%" }} />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">Team</th>
              <th scope="col" className={styles.num}>
                Assessed
              </th>
              <th scope="col">AI Essentials</th>
              <th scope="col">
                Role-based
                <br />
                Simulations
              </th>
              <th scope="col">Prompting</th>
              <th scope="col">Overall</th>
            </tr>
          </thead>
          <tbody>
            {HEAT_ROWS.map((row) => (
              <HeatRowView key={row.label} row={row} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
