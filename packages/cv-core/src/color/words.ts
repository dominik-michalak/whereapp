import { rgbToLab, type Lab, type Rgb } from './lab';
import type { ColorSpec } from '../types';

const BASE_COLORS: Record<string, Rgb> = {
  red: [220, 30, 30],
  orange: [245, 140, 20],
  yellow: [250, 220, 30],
  green: [40, 170, 60],
  lime: [150, 220, 40],
  olive: [128, 128, 0],
  teal: [0, 128, 128],
  cyan: [30, 210, 230],
  turquoise: [64, 224, 208],
  blue: [30, 80, 220],
  navy: [20, 30, 110],
  purple: [130, 50, 170],
  violet: [150, 90, 220],
  magenta: [220, 40, 180],
  pink: [245, 150, 190],
  brown: [130, 80, 40],
  beige: [225, 205, 165],
  tan: [210, 180, 140],
  gold: [215, 175, 40],
  white: [245, 245, 245],
  black: [20, 20, 20],
  gray: [128, 128, 128],
  grey: [128, 128, 128],
  silver: [192, 192, 192],
  skin: [235, 190, 160],
};

const MODIFIERS: Record<string, { dL: number; chroma: number; tolerance: number }> = {
  dark: { dL: -22, chroma: 0.85, tolerance: 1 },
  deep: { dL: -15, chroma: 1.1, tolerance: 1 },
  light: { dL: 20, chroma: 0.75, tolerance: 1 },
  pale: { dL: 25, chroma: 0.45, tolerance: 1.1 },
  pastel: { dL: 22, chroma: 0.5, tolerance: 1.1 },
  bright: { dL: 8, chroma: 1.2, tolerance: 1 },
  vivid: { dL: 0, chroma: 1.3, tolerance: 1 },
  dull: { dL: -5, chroma: 0.55, tolerance: 1.1 },
  muted: { dL: -5, chroma: 0.55, tolerance: 1.1 },
};

const WORD_TOLERANCE_FACTOR = 1.6;
const MAX_COLORS = 4;

export class ColorWordError extends Error {}

function baseWord(word: string): { rgb: Rgb; vague: boolean } | undefined {
  const exact = BASE_COLORS[word];
  if (exact) return { rgb: exact, vague: false };
  for (const suffix of ['ish', 'dish', 'y']) {
    const stem = word.endsWith(suffix) ? word.slice(0, -suffix.length) : undefined;
    const rgb = stem && (BASE_COLORS[stem] ?? BASE_COLORS[`${stem}e`]);
    if (rgb) return { rgb, vague: true };
  }
  return undefined;
}

function applyModifier(lab: Lab, mod: (typeof MODIFIERS)[string]): Lab {
  return {
    L: Math.max(0, Math.min(100, lab.L + mod.dL)),
    a: lab.a * mod.chroma,
    b: lab.b * mod.chroma,
  };
}

export function parseColorPhrase(phrase: string, baseTolerance: number): ColorSpec {
  const words = phrase
    .toLowerCase()
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  const last = words.pop();
  const base = last ? baseWord(last) : undefined;
  if (!last || !base) throw new ColorWordError(`Unknown colour "${phrase.trim()}"`);

  let lab = rgbToLab(base.rgb);
  let tolerance = baseTolerance * WORD_TOLERANCE_FACTOR * (base.vague ? 1.25 : 1);
  for (const word of words) {
    const mod = MODIFIERS[word];
    if (!mod) throw new ColorWordError(`Unknown modifier "${word}" in "${phrase.trim()}"`);
    lab = applyModifier(lab, mod);
    tolerance *= mod.tolerance;
  }
  return { lab, tolerance, label: phrase.trim().toLowerCase() };
}

export function parseColorWords(input: string, baseTolerance: number): ColorSpec[] {
  const phrases = input
    .split(/,|;|\band\b|\+|\//i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (phrases.length === 0) throw new ColorWordError('Type at least one colour');
  if (phrases.length > MAX_COLORS) throw new ColorWordError(`At most ${MAX_COLORS} colours`);
  return phrases.map((p) => parseColorPhrase(p, baseTolerance));
}

export const KNOWN_COLOR_WORDS = Object.keys(BASE_COLORS);
export const KNOWN_MODIFIERS = Object.keys(MODIFIERS);
