import { useEffect, useMemo, useRef, useState } from 'react';
import type { AbilityAxisId } from '../domain/abilities/types';
import type { AbilityRating } from '../domain/abilities/v2/types';
import styles from '../App.module.css';

interface AbilityRadarChartProps {
  abilities: readonly AbilityRating[];
  targetRating: number;
  selectedAxis: AbilityAxisId | null;
  onSelectAxis: (axis: AbilityAxisId) => void;
}

const CX = 200;
const CY = 172;
const RADIUS = 128;
const VIEW_W = 400;
const VIEW_H = 328;
const ANIM_MS = 280;

function polarPoint(
  index: number,
  total: number,
  ratio: number,
  maxRatio: number,
): { x: number; y: number } {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / total;
  const clamped = Math.max(0, Math.min(maxRatio, ratio));
  const r = (clamped / maxRatio) * RADIUS;
  return {
    x: CX + r * Math.cos(angle),
    y: CY + r * Math.sin(angle),
  };
}

function ringPolygonPoints(total: number, ratio: number, maxRatio: number): string {
  return Array.from({ length: total }, (_, i) => {
    const pt = polarPoint(i, total, ratio, maxRatio);
    return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
  }).join(' ');
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

interface RadarAnimState {
  ratios: ReadonlyArray<number | null>;
  maxRatio: number;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return true;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function AbilityRadarChart({
  abilities,
  targetRating,
  selectedAxis,
  onSelectAxis,
}: AbilityRadarChartProps) {
  const count = abilities.length;

  // Exact proportional ratios: internalRating / targetRating (never rounded, never capped below actual values)
  const targetState = useMemo<RadarAnimState>(() => {
    const ratios = abilities.map((a) =>
      a.rating !== null && targetRating > 0 ? Math.max(0, a.rating / targetRating) : null,
    );
    const maxObserved = ratios.reduce<number>(
      (acc, val) => (val !== null && val > acc ? val : acc),
      0,
    );
    // Default outer ring = 1.2x target so target ring sits boldly at 83% radius.
    // When any ability exceeds 1.12x target, expand scale smoothly so values remain strictly proportional without clipping.
    const maxRatio =
      maxObserved > 1.12 ? Math.ceil(maxObserved * 10.5) / 10 : 1.2;
    return { ratios, maxRatio };
  }, [abilities, targetRating]);

  const [displayState, setDisplayState] = useState<RadarAnimState>(targetState);
  const currentRef = useRef<RadarAnimState>(targetState);
  currentRef.current = displayState;

  useEffect(() => {
    const from = currentRef.current;
    const to = targetState;
    const unchanged =
      Math.abs(from.maxRatio - to.maxRatio) < 1e-4 &&
      from.ratios.length === to.ratios.length &&
      from.ratios.every((v, i) => {
        const next = to.ratios[i] ?? null;
        if (v === null && next === null) return true;
        if (v === null || next === null) return false;
        return Math.abs(v - next) < 1e-4;
      });
    if (unchanged) return;

    if (prefersReducedMotion()) {
      setDisplayState(to);
      return;
    }

    let rafId = 0;
    const start = performance.now();

    const step = (now: number) => {
      const progress = Math.min(1, (now - start) / ANIM_MS);
      const eased = easeOutCubic(progress);
      const nextRatios = to.ratios.map((toVal, idx) => {
        if (toVal === null) return null;
        const fromVal = from.ratios[idx];
        if (fromVal === null || fromVal === undefined) return toVal;
        return fromVal + (toVal - fromVal) * eased;
      });
      const nextMax = from.maxRatio + (to.maxRatio - from.maxRatio) * eased;
      setDisplayState({ ratios: nextRatios, maxRatio: nextMax });
      if (progress < 1) {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [targetState]);

  const { ratios, maxRatio } = displayState;
  const evaluatedIndices = ratios
    .map((v, idx) => (v !== null ? idx : -1))
    .filter((idx) => idx >= 0);
  const hasAnyUnmeasured = evaluatedIndices.length < count;
  const allEvaluated = evaluatedIndices.length === count;
  const noneEvaluated = evaluatedIndices.length === 0;

  // Full polygon when all 5 axes are measured; otherwise connect only adjacent measured vertices
  // so unmeasured axes are NEVER pulled to 0.
  const fullPolygonPoints = allEvaluated
    ? ratios
        .map((r, i) => {
          const pt = polarPoint(i, count, r!, maxRatio);
          return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
        })
        .join(' ')
    : '';

  const partialSegments: Array<{
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    key: string;
  }> = [];
  if (!allEvaluated && evaluatedIndices.length >= 2) {
    for (let i = 0; i < count; i++) {
      const next = (i + 1) % count;
      const r1 = ratios[i];
      const r2 = ratios[next];
      if (r1 !== null && r1 !== undefined && r2 !== null && r2 !== undefined) {
        const p1 = polarPoint(i, count, r1, maxRatio);
        const p2 = polarPoint(next, count, r2, maxRatio);
        partialSegments.push({
          x1: p1.x,
          y1: p1.y,
          x2: p2.x,
          y2: p2.y,
          key: `${i}-${next}`,
        });
      }
    }
  }

  // Vertex label geometry: positioned cleanly outside outer ring with zero overlap
  const labelOffsets: ReadonlyArray<{ dx: number; dy: number; anchor: 'middle' | 'start' | 'end' }> = [
    { dx: 0, dy: -16, anchor: 'middle' },
    { dx: 14, dy: 4, anchor: 'start' },
    { dx: 10, dy: 16, anchor: 'start' },
    { dx: -10, dy: 16, anchor: 'end' },
    { dx: -14, dy: 4, anchor: 'end' },
  ];

  return (
    <div className={styles.statusRadarWrap}>
      <svg
        viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
        className={styles.statusRadarSvg}
        role="img"
        aria-label={`5軸能力ステータスレーダーチャート（破線が目標レート${targetRating}の基準）`}
      >
        {/* Outer subtle boundary */}
        <polygon
          points={ringPolygonPoints(count, maxRatio, maxRatio)}
          fill="#fbfcfe"
          stroke="#e8eaf3"
          strokeWidth="1"
        />

        {/* Mid reference ring (0.5x target) */}
        <polygon
          points={ringPolygonPoints(count, 0.5, maxRatio)}
          fill="none"
          stroke="#eef0f7"
          strokeWidth="1"
        />

        {/* Axes spokes */}
        {abilities.map((a, i) => {
          const outer = polarPoint(i, count, maxRatio, maxRatio);
          const isMissing = a.rating === null;
          return (
            <line
              key={a.axis}
              x1={CX}
              y1={CY}
              x2={outer.x}
              y2={outer.y}
              stroke={isMissing ? '#dcdfec' : '#e4e7f2'}
              strokeDasharray={isMissing ? '3 3' : undefined}
              strokeWidth="1"
            />
          );
        })}

        {/* Target baseline pentagon (dashed) */}
        <polygon
          points={ringPolygonPoints(count, 1.0, maxRatio)}
          fill="none"
          stroke="#6b52d8"
          strokeWidth="1.5"
          strokeDasharray="5 4"
        />

        {/* Current ability filled area (all 5 evaluated) */}
        {allEvaluated && (
          <polygon
            points={fullPolygonPoints}
            fill="rgba(86, 55, 207, 0.20)"
            stroke="#5637cf"
            strokeWidth="2.4"
            strokeLinejoin="round"
          />
        )}

        {/* Partial segments when some axes are unmeasured */}
        {!allEvaluated &&
          partialSegments.map((seg) => (
            <line
              key={seg.key}
              x1={seg.x1}
              y1={seg.y1}
              x2={seg.x2}
              y2={seg.y2}
              stroke="#5637cf"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
          ))}

        {/* Empty center cue when all 5 axes are unmeasured */}
        {noneEvaluated && (
          <text
            x={CX}
            y={CY + 4}
            textAnchor="middle"
            fontSize="13"
            fontWeight="600"
            fill="#62667d"
          >
            未計測
          </text>
        )}

        {/* Vertices and ability-name-only labels */}
        {abilities.map((a, i) => {
          const outerPt = polarPoint(i, count, maxRatio, maxRatio);
          const ratio = ratios[i];
          const pt =
            ratio !== null && ratio !== undefined
              ? polarPoint(i, count, ratio, maxRatio)
              : null;
          const isSelected = a.axis === selectedAxis;
          const offset = labelOffsets[i] ?? { dx: 0, dy: 0, anchor: 'middle' as const };
          const exceedsTarget = ratio !== null && ratio !== undefined && ratio >= 1.0;

          return (
            <g
              key={a.axis}
              onClick={() => onSelectAxis(a.axis)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectAxis(a.axis);
                }
              }}
              role="button"
              tabIndex={0}
              aria-label={`${a.labelJa}の詳細を表示`}
              style={{ cursor: 'pointer' }}
            >
              {pt ? (
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isSelected ? 6.5 : 5}
                  fill={exceedsTarget ? '#5637cf' : '#ffffff'}
                  stroke="#5637cf"
                  strokeWidth="2.5"
                />
              ) : (
                <circle
                  cx={outerPt.x}
                  cy={outerPt.y}
                  r="4"
                  fill="#ffffff"
                  stroke="#9ba0b8"
                  strokeDasharray="2 2"
                  strokeWidth="1.5"
                />
              )}

              <text
                x={outerPt.x + offset.dx}
                y={outerPt.y + offset.dy}
                textAnchor={offset.anchor}
                fontSize="13.5"
                fontWeight={isSelected ? '700' : '600'}
                fill={
                  isSelected
                    ? '#5637cf'
                    : a.rating === null
                      ? '#62667d'
                      : '#1e2036'
                }
              >
                {a.labelJa}
              </text>
            </g>
          );
        })}
      </svg>

      <div className={styles.statusRadarLegend}>
        <span className={styles.legendChip}>
          <span className={styles.legendFillSwatch} aria-hidden="true" />
          現在
        </span>
        <span className={styles.legendChip}>
          <span className={styles.legendDashedSwatch} aria-hidden="true" />
          目標ライン
        </span>
        {hasAnyUnmeasured && (
          <span className={styles.legendChip}>
            <span className={styles.legendMissingSwatch} aria-hidden="true" />
            未計測
          </span>
        )}
      </div>
    </div>
  );
}
