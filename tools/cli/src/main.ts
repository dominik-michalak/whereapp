#!/usr/bin/env -S npx tsx
import { parseArgs } from 'node:util';
import { loadOpenCV, opencvVersion } from '@where/cv-core';
import { UsageError } from './args';
import { benchCommand } from './commands/bench';
import { calibrateCommand } from './commands/calibrate';
import { addCommand, appearanceCommand, listCommand, migrateCommand } from './commands/library';
import { seedCommand } from './commands/seed';

const USAGE = `Usage: where <command> [options]

Library (folder from LIBRARY_DIR, default ./library):
  migrate                                   Create library.db / apply pending migrations
  add-scene <file...> [--name N] [--source S]
                                            Import PNG/JPEG scenes
  add-character <file...> [--name N] [--source S] [--scene ID --bbox x,y,w,h]
                                            Import characters (optionally with a known location)
  add-appearance --scene ID --character ID --bbox x,y,w,h
                                            Record where a character appears in a scene
  list                                      List scenes and characters
  seed                                      Add a deterministic synthetic demo library

Quality:
  bench [--sprites N] [--scenes N] [--width W] [--height H] [--seed S] [--params file.json] [--label L]
                                            Synthetic benchmark → bench-results/*.json, *.csv
  calibrate [--sprites N] [--scenes N] [--seed S]
                                            Grid-search parameters → bench-results/calibration.json
  doctor                                    Load OpenCV.js in Node and print its version`;

async function doctor(): Promise<void> {
  const started = performance.now();
  const cv = await loadOpenCV();
  const ms = Math.round(performance.now() - started);
  console.log(`OpenCV.js ${opencvVersion(cv)} loaded in ${ms} ms (node ${process.version})`);
}

const { positionals, values } = parseArgs({
  allowPositionals: true,
  strict: true,
  options: {
    name: { type: 'string' },
    source: { type: 'string' },
    scene: { type: 'string' },
    character: { type: 'string' },
    bbox: { type: 'string' },
    sprites: { type: 'string' },
    scenes: { type: 'string' },
    width: { type: 'string' },
    height: { type: 'string' },
    seed: { type: 'string' },
    params: { type: 'string' },
    label: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
});
const [command, ...rest] = positionals;

try {
  switch (values.help ? undefined : command) {
    case 'doctor':
      await doctor();
      break;
    case 'migrate':
      migrateCommand();
      break;
    case 'add-scene':
      await addCommand('scene', rest, values);
      break;
    case 'add-character':
      await addCommand('character', rest, values);
      break;
    case 'add-appearance':
      appearanceCommand(values);
      break;
    case 'list':
      listCommand();
      break;
    case 'seed':
      await seedCommand();
      break;
    case 'bench':
      await benchCommand(values);
      break;
    case 'calibrate':
      await calibrateCommand(values);
      break;
    default:
      console.error(USAGE);
      process.exitCode = command && !values.help ? 1 : 0;
  }
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  if (err instanceof UsageError) console.error(`\n${USAGE}`);
  process.exitCode = 1;
}
