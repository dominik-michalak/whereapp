import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  buildReferenceModel,
  confidenceOf,
  iou,
  loadOpenCV,
  resolveParams,
  searchScene,
  type SearchParams,
  type VerifiedCandidate,
} from '@where/cv-core';
import { generateDataset, type BenchCase } from '../bench/dataset';
import { IOU_HIT } from '../bench/metrics';
import { datasetOptions, RESULTS_DIR, type BenchFlags } from './bench';

const SEARCH_GRID = {
  deltaE: [10, 14, 18],
  ratioScale: [0.01, 0.02, 0.05],
};

const THRESHOLDS = [0.5, 0.55, 0.6, 0.65, 0.7, 0.75, 0.8];
const WEIGHTS: Array<SearchParams['weights']> = [
  { color: 0.25, proportion: 0.35, shape: 0.4 },
  { color: 0.2, proportion: 0.4, shape: 0.4 },
  { color: 0.3, proportion: 0.4, shape: 0.3 },
  { color: 0.2, proportion: 0.3, shape: 0.5 },
  { color: 0.15, proportion: 0.5, shape: 0.35 },
];
const MIN_PROPORTION = [0.3, 0.45, 0.6];

const STRUCTURAL_REJECTIONS = new Set(['ranked below the shape-check limit']);

interface Recorded {
  truth: BenchCase['truth'];
  verified: VerifiedCandidate[];
}

function evaluate(runs: Recorded[], params: SearchParams): { accuracy: number; meanIoU: number } {
  let correct = 0;
  let iouSum = 0;
  let positives = 0;
  for (const run of runs) {
    let best: { conf: number; bbox: VerifiedCandidate['bbox'] } | null = null;
    for (const v of run.verified) {
      if (v.rejectReason && STRUCTURAL_REJECTIONS.has(v.rejectReason)) continue;
      if (v.scores.proportion < params.minProportionScore) continue;
      const conf = confidenceOf(v.scores, v.partial, false, params);
      if (conf >= params.acceptThreshold && (!best || conf > best.conf))
        best = { conf, bbox: v.bbox };
    }
    if (run.truth) {
      positives++;
      const overlap = best ? iou(best.bbox, run.truth) : 0;
      iouSum += overlap;
      if (overlap >= IOU_HIT) correct++;
    } else if (!best) {
      correct++;
    }
  }
  return { accuracy: correct / runs.length, meanIoU: positives ? iouSum / positives : 0 };
}

export async function calibrateCommand(flags: BenchFlags): Promise<void> {
  const cv = await loadOpenCV();
  const opts = datasetOptions(flags, { sprites: 6, scenes: 6 });
  const cases = [...generateDataset(cv, opts)];
  const combos = SEARCH_GRID.deltaE.flatMap((deltaE) =>
    SEARCH_GRID.ratioScale.map((ratioScale) => ({ deltaE, ratioScale })),
  );

  let best: { params: SearchParams; accuracy: number; meanIoU: number } | null = null;
  const tried: Array<Record<string, unknown>> = [];
  for (const [i, combo] of combos.entries()) {
    const searchParams = resolveParams({ ...combo, acceptThreshold: 0, minProportionScore: 0 });
    const runs: Recorded[] = cases.map((c) => {
      let verified: VerifiedCandidate[] = [];
      const model = buildReferenceModel(cv, c.reference, searchParams);
      searchScene(cv, c.scene, model, {
        params: searchParams,
        onDebug: (d) => {
          if (d.stage === 'verification') verified = d.verified;
        },
      });
      return { truth: c.truth, verified };
    });

    for (const weights of WEIGHTS)
      for (const acceptThreshold of THRESHOLDS)
        for (const minProportionScore of MIN_PROPORTION) {
          const params = resolveParams({ ...combo, weights, acceptThreshold, minProportionScore });
          const score = evaluate(runs, params);
          tried.push({ ...combo, weights, acceptThreshold, minProportionScore, ...score });
          const better =
            !best ||
            score.accuracy > best.accuracy ||
            (score.accuracy === best.accuracy && score.meanIoU > best.meanIoU);
          if (better) best = { params, ...score };
        }
    console.log(
      `${i + 1}/${combos.length} ΔE=${combo.deltaE} ρ=${combo.ratioScale} → best so far ${(best!.accuracy * 100).toFixed(1)}%`,
    );
  }

  const baseline = resolveParams();
  const changed = Object.fromEntries(
    (['deltaE', 'ratioScale', 'weights', 'acceptThreshold', 'minProportionScore'] as const).map(
      (k) => [k, best!.params[k]],
    ),
  );
  await mkdir(RESULTS_DIR, { recursive: true });
  const out = join(RESULTS_DIR, 'calibration.json');
  await writeFile(
    out,
    JSON.stringify(
      {
        dataset: opts,
        accuracy: best!.accuracy,
        meanIoU: best!.meanIoU,
        params: changed,
        baseline: evaluateBaseline(),
        tried,
      },
      null,
      2,
    ),
  );
  console.log(
    `Best: accuracy ${(best!.accuracy * 100).toFixed(1)}%, mean IoU ${best!.meanIoU.toFixed(3)}`,
  );
  console.log(JSON.stringify(changed, null, 2));
  console.log(`Saved ${out}. Compare with: npm run bench -- --params ${out}`);
  console.log('Copy the values into packages/cv-core/src/defaults.ts to adopt them.');

  function evaluateBaseline() {
    return tried.find(
      (t) =>
        t.deltaE === baseline.deltaE &&
        t.ratioScale === baseline.ratioScale &&
        t.acceptThreshold === baseline.acceptThreshold &&
        t.minProportionScore === baseline.minProportionScore &&
        JSON.stringify(t.weights) === JSON.stringify(baseline.weights),
    );
  }
}
