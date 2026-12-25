import type { TimeDecayConfig } from './config';

export interface WeightedValue {
  value: number;
  weight: number;
}

export interface LogisticObservation {
  difficulty: number;
  /** Outcome in [0, 1] (binary 0/1 or continuous quality score) */
  outcome: number;
  weight: number;
}

/**
 * Continuous exponential time decay (no date-boundary cliffs).
 * w(ageDays) = floorWeight + (1 - floorWeight) * 2^(-ageDays / halfLifeDays)
 */
export function computeTimeWeight(
  eventEpochSecond: number | null,
  nowEpochSecond: number,
  config: TimeDecayConfig,
): number {
  if (eventEpochSecond === null || !Number.isFinite(eventEpochSecond)) {
    return config.floorWeight;
  }
  const ageDays = Math.max(0, (nowEpochSecond - eventEpochSecond) / 86400);
  const decay = Math.exp((-Math.LN2 * ageDays) / config.halfLifeDays);
  return config.floorWeight + (1 - config.floorWeight) * decay;
}

/**
 * Kish effective sample size: (sum w_i)^2 / sum(w_i^2).
 * Reflects both raw count and weight concentration (decay/confidence).
 */
export function computeEffectiveSampleSize(weights: readonly number[]): number {
  let sumW = 0;
  let sumW2 = 0;
  for (const w of weights) {
    if (w > 0 && Number.isFinite(w)) {
      sumW += w;
      sumW2 += w * w;
    }
  }
  if (sumW2 <= 0) return 0;
  return (sumW * sumW) / sumW2;
}

/**
 * Deterministic linearly interpolated weighted quantile for q in [0, 1].
 * Robust against single high-difficulty outliers.
 */
export function weightedQuantile(items: readonly WeightedValue[], q: number): number | null {
  const valid = items
    .filter((x) => Number.isFinite(x.value) && Number.isFinite(x.weight) && x.weight > 0)
    .sort((a, b) => a.value - b.value);

  if (valid.length === 0) return null;
  if (valid.length === 1) return valid[0]!.value;

  const totalWeight = valid.reduce((acc, x) => acc + x.weight, 0);
  if (totalWeight <= 0) return null;

  const clampedQ = Math.max(0, Math.min(1, q));
  const target = clampedQ * totalWeight;

  let cumulative = 0;
  for (let i = 0; i < valid.length; i++) {
    const item = valid[i]!;
    const prevMid = cumulative + item.weight * 0.5;
    if (target <= prevMid) {
      if (i === 0) return item.value;
      const prev = valid[i - 1]!;
      const prevCenter = cumulative - prev.weight * 0.5;
      const span = prevMid - prevCenter;
      const frac = span > 0 ? (target - prevCenter) / span : 0;
      return prev.value + frac * (item.value - prev.value);
    }
    cumulative += item.weight;
  }
  return valid[valid.length - 1]!.value;
}

/**
 * Top-support robust level estimator:
 * Keeps the highest-difficulty slice carrying `max(minWeight, totalWeight * topRatio)` weight mass,
 * then computes a robust weighted quantile (`q`, e.g. 0.65–0.70) inside that slice.
 *
 * Properties:
 * - Solving 200 trivial Diff-50 problems neither drags down a Diff-1200 solver NOR inflates a beginner.
 * - Solving 1 lucky Diff-2200 problem among Diff-800 problems barely moves the quantile.
 */
export function estimateTopSupportLevel(
  items: readonly WeightedValue[],
  topRatio: number,
  minWeight: number,
  q: number,
): number | null {
  const valid = items
    .filter((x) => Number.isFinite(x.value) && Number.isFinite(x.weight) && x.weight > 0)
    .sort((a, b) => b.value - a.value); // descending difficulty

  if (valid.length === 0) return null;

  const totalWeight = valid.reduce((acc, x) => acc + x.weight, 0);
  const keepWeight = Math.min(totalWeight, Math.max(minWeight, totalWeight * topRatio));

  const slice: WeightedValue[] = [];
  let acc = 0;
  for (const item of valid) {
    if (acc >= keepWeight) break;
    const take = Math.min(item.weight, keepWeight - acc);
    slice.push({ value: item.value, weight: take });
    acc += take;
  }

  return weightedQuantile(slice, q);
}

export function sigmoid(x: number): number {
  if (x >= 35) return 1;
  if (x <= -35) return 0;
  return 1 / (1 + Math.exp(-x));
}

/**
 * 1D Regularized Weighted Logistic Capability Estimator (Rasch / IRT style).
 *
 * Solves for R maximizing:
 *   sum_i w_i * [ y_i * log(p_i) + (1 - y_i) * log(1 - p_i) ] - priorWeight * ((R - priorCenter) / (2 * scale))^2
 * where p_i = sigmoid((R - d_i) / scale).
 *
 * Strictly concave in R -> unique deterministic global optimum via bisection on its derivative.
 * Naturally bounded against single-problem outliers and easy-problem grinding.
 */
export function estimateLogisticCapability(
  observations: readonly LogisticObservation[],
  scale: number,
  priorWeight: number,
): number | null {
  const valid = observations.filter(
    (o) =>
      Number.isFinite(o.difficulty) &&
      Number.isFinite(o.outcome) &&
      Number.isFinite(o.weight) &&
      o.weight > 0,
  );
  if (valid.length === 0) return null;

  const totalWeight = valid.reduce((acc, o) => acc + o.weight, 0);
  const priorCenter =
    weightedQuantile(
      valid.map((o) => ({ value: o.difficulty, weight: o.weight })),
      0.5,
    ) ?? 400;

  // Scale prior mildly with sqrt(totalWeight) so grinding hundreds of trivial y=1 problems
  // cannot extrapolate indefinitely beyond observed difficulties.
  const effectivePriorWeight = priorWeight * Math.max(1, Math.sqrt(totalWeight / 8));

  // Derivative of regularized log-likelihood with respect to R (monotonically strictly decreasing in R)
  const derivative = (R: number): number => {
    let grad = 0;
    for (const o of valid) {
      const p = sigmoid((R - o.difficulty) / scale);
      grad += (o.weight * (o.outcome - p)) / scale;
    }
    grad -= (effectivePriorWeight * (R - priorCenter)) / (2 * scale * scale);
    return grad;
  };

  let lo = -500;
  let hi = 4500;
  for (let iter = 0; iter < 50; iter++) {
    const mid = (lo + hi) * 0.5;
    if (derivative(mid) > 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  let estimate = (lo + hi) * 0.5;

  // Smooth extrapolation ceiling based on observed upper demonstrated difficulty (weighted p90 of positive outcomes).
  // Prevents all-pass easy-problem sets from claiming capability far above any attempted difficulty.
  const positiveObs = valid
    .filter((o) => o.outcome >= 0.5)
    .map((o) => ({ value: o.difficulty, weight: o.weight * o.outcome }));
  const observedUpperP90 = weightedQuantile(positiveObs, 0.9);
  if (observedUpperP90 !== null) {
    const extrapolationCeiling = observedUpperP90 + scale * 0.9;
    if (estimate > extrapolationCeiling) {
      estimate = extrapolationCeiling;
    }
  }

  return Math.max(0, Math.round(estimate));
}

export function computeRecencyMetrics(
  datedWeights: ReadonlyArray<{ epochSecond: number | null; weight: number }>,
  nowEpochSecond: number,
  recentWindowDays: number = 90,
): { recentShare: number | null; weightedMeanAgeDays: number | null } {
  let totalW = 0;
  let recentW = 0;
  let ageSumW = 0;
  const recentCutoff = nowEpochSecond - recentWindowDays * 86400;

  for (const item of datedWeights) {
    if (item.epochSecond === null || item.weight <= 0) continue;
    totalW += item.weight;
    const ageDays = Math.max(0, (nowEpochSecond - item.epochSecond) / 86400);
    ageSumW += ageDays * item.weight;
    if (item.epochSecond >= recentCutoff) {
      recentW += item.weight;
    }
  }

  if (totalW <= 0) return { recentShare: null, weightedMeanAgeDays: null };
  return {
    recentShare: recentW / totalW,
    weightedMeanAgeDays: ageSumW / totalW,
  };
}
