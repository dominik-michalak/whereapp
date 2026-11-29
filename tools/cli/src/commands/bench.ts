import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  buildReferenceModel,
  iou,
  liveTrackedCount,
  loadOpenCV,
  resolveParams,
  searchScene,
  wasmHeapBytes,
  type SearchParams,
} from '@where/cv-core';
import { REPO_ROOT } from '@where/library';
import { intOption, userPath } from '../args';
import { generateDataset, type DatasetOptions } from '../bench/dataset';
import { caseFields, IOU_HIT, summarize, toCsv, type CaseResult } from '../bench/metrics';

export const RESULTS_DIR = join(REPO_ROOT, 'bench-results');

export interface BenchFlags {
  sprites?: string;
  scenes?: string;
  width?: string;
  height?: string;
  seed?: string;
  params?: string;
  label?: string;
}

export function datasetOptions(
  f: BenchFlags,
  defaults: { sprites: number; scenes: number },
): DatasetOptions {
  return {
    sprites: intOption(f.sprites, 'sprites', defaults.sprites, 1, 100),
    scenes: intOption(f.scenes, 'scenes', defaults.scenes, 1, 100),
    width: intOption(f.width, 'width', 1600, 200, 10000),
    height: intOption(f.height, 'height', 1000, 200, 10000),
    seed: intOption(f.seed, 'seed', 1, 1),
    negatives: 0.15,
  };
}

export async function loadParams(path: string | undefined): Promise<Partial<SearchParams>> {
  if (!path) return {};
  const parsed = JSON.parse(await readFile(userPath(path), 'utf8')) as {
    params?: Partial<SearchParams>;
  };
  return parsed.params ?? (parsed as Partial<SearchParams>);
}

export async function benchCommand(flags: BenchFlags): Promise<void> {
  const cv = await loadOpenCV();
  const opts = datasetOptions(flags, { sprites: 10, scenes: 10 });
  const params = resolveParams(await loadParams(flags.params));
  const total = opts.sprites * opts.scenes;
  const results: CaseResult[] = [];
  let heapAfterFirst = 0;

  for (const c of generateDataset(cv, opts)) {
    const model = buildReferenceModel(cv, c.reference, params);
    const started = performance.now();
    const r = searchScene(cv, c.scene, model, { params });
    const ms = performance.now() - started;
    if (results.length === 0) heapAfterFirst = wasmHeapBytes(cv);
    const overlap = c.truth && r.match ? iou(r.match.bbox, c.truth) : 0;
    results.push({
      ...caseFields(c),
      found: r.found,
      correct: c.truth ? overlap >= IOU_HIT : !r.found,
      iou: overlap,
      confidence: r.match?.confidence ?? null,
      others: r.others.length,
      ms,
    });
    process.stdout.write(`\r${results.length}/${total} cases`);
  }
  process.stdout.write('\n');

  const summary = summarize(results);
  const memory = {
    liveMatsAfterRun: liveTrackedCount(),
    wasmHeapGrowthBytes: wasmHeapBytes(cv) - heapAfterFirst,
  };
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `bench-${flags.label ? `${flags.label}-` : ''}${stamp}`;
  await mkdir(RESULTS_DIR, { recursive: true });
  await writeFile(
    join(RESULTS_DIR, `${name}.json`),
    JSON.stringify({ dataset: opts, params, summary, memory, results }, null, 2),
  );
  await writeFile(join(RESULTS_DIR, `${name}.csv`), toCsv(results));

  console.log(JSON.stringify({ summary, memory }, null, 2));
  console.log(`Report: ${join(RESULTS_DIR, name)}.{json,csv}`);
}
