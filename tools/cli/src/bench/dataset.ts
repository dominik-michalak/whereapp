import { seededRandom, type CV, type Rect, type RgbaImage } from '@where/cv-core';
import {
  makeCase,
  makeScene,
  makeSprite,
  type Distortions,
  type Placement,
} from '../synth/generate';

export interface BenchCase {
  id: string;
  spriteSeed: number;
  sceneSeed: number;
  scene: RgbaImage;
  reference: RgbaImage;
  truth: Rect | null;
  placement: Placement | null;
  distortions: Distortions | null;
}

export interface DatasetOptions {
  sprites: number;
  scenes: number;
  width: number;
  height: number;
  negatives: number;
  seed: number;
}

export function* generateDataset(cv: CV, o: DatasetOptions): Generator<BenchCase> {
  const rand = seededRandom(o.seed);
  for (let sp = 0; sp < o.sprites; sp++) {
    for (let sc = 0; sc < o.scenes; sc++) {
      const spriteSeed = o.seed * 1000 + sp;
      const sceneSeed = o.seed * 1000 + 500 + sc;
      const id = `s${sp}-c${sc}`;
      if (rand() < o.negatives) {
        yield {
          id,
          spriteSeed,
          sceneSeed,
          scene: makeScene(cv, sceneSeed, o.width, o.height, spriteSeed),
          reference: makeSprite(spriteSeed),
          truth: null,
          placement: null,
          distortions: null,
        };
        continue;
      }
      const placement: Placement = {
        scale: Math.exp(Math.log(0.2) + rand() * (Math.log(3) - Math.log(0.2))),
        rotationDeg: Math.round(rand() * 360) % 360,
        flipped: rand() < 0.5,
      };
      const distortions: Distortions = {
        brightness: 0.85 + rand() * 0.3,
        occlusion: rand() < 0.3 ? rand() * 0.3 : 0,
        jpegQuality: rand() < 0.7 ? Math.round(60 + rand() * 35) : null,
      };
      const c = makeCase(cv, {
        spriteSeed,
        sceneSeed,
        width: o.width,
        height: o.height,
        placement,
        distortions,
      });
      yield { id, spriteSeed, sceneSeed, ...c };
    }
  }
}
