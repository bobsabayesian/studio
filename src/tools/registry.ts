import type { Tool } from './contract';
import { circlePacking } from './generators/circles';
import { flowField } from './generators/flowfield';
import { moireCurtain } from './generators/moire';
import { spirograph } from './generators/spirograph';
import { ribbonGrid } from './generators/ribbongrid';
import { tilePattern } from './generators/tilepattern';
import { truchet } from './generators/truchet';
import { orbitalWeave } from './generators/weave';
import { contourBloom, gravityWell, ribbonFold } from './generators/curves';
import { dataChart } from './generators/data';
import { doubleTake } from './generators/doubletake';
import { fractalAtlas } from './generators/fractals';
import { organicFronds } from './generators/fronds';
import { controlPanel } from './generators/panel';
import { cellularAutomata, cellularMosaic, patternMaker, pebbleGarden, pixelDrift } from './generators/patterns';
import { lightRays } from './generators/rays';
import { textSequence } from './generators/sequence';
import { signalFlow } from './generators/signal';
import { technicalLayout } from './generators/technical';
import { aperiodicTiles, rosetteTiles } from './generators/tilings';
import { duplicator, followPath, kaleidoscope, packShape, seamlessTile, spiral } from './modifiers/arrange';
import { blend, softMerge, stitch } from './modifiers/combine';
import { decoderWheel, knife, split } from './modifiers/cuts';
import { fill, lineModifier } from './modifiers/lines';
import { linear, mirror, radial } from './modifiers/repeat';
import { distress, imageOverlay, lineFilter, recolor } from './modifiers/select';
import { shatter } from './modifiers/shatter';
import { lens, polarWrap, ripples, vortex, warp } from './modifiers/warp';

/** Every tool, once. The menus, the search and the settings panels are all made from this list. */
export const TOOLS: readonly Tool[] = [
  spirograph, orbitalWeave, flowField, lightRays, contourBloom, ribbonFold, gravityWell, organicFronds, fractalAtlas,
  moireCurtain, truchet, circlePacking, patternMaker, cellularMosaic, pebbleGarden, pixelDrift, cellularAutomata, ribbonGrid,
  tilePattern, aperiodicTiles, rosetteTiles,
  textSequence, dataChart, technicalLayout, signalFlow, controlPanel, doubleTake,
  linear, radial, spiral, mirror, kaleidoscope, duplicator, followPath, packShape, seamlessTile,
  lineModifier, fill, recolor, lineFilter, distress, imageOverlay,
  blend, stitch, softMerge,
  warp, lens, polarWrap, vortex, ripples,
  shatter, knife, split, decoderWheel,
];
const byId = new Map(TOOLS.map((t) => [t.id, t]));
export const toolById = (id: string): Tool | undefined => byId.get(id);

/** Tools whose name, description or keywords hold every word typed; names first. */
export function searchTools(query: string): Tool[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const text = (t: Tool) => `${t.name} ${t.category} ${t.description} ${t.keywords ?? ''}`.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const plain = words.map((w) => w.normalize('NFD').replace(/\p{M}/gu, ''));
  const named = (t: Tool) => (plain.length && t.name.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').startsWith(plain[0]!) ? 0 : 1);
  return TOOLS.filter((t) => plain.every((w) => text(t).includes(w))).sort((a, b) => named(a) - named(b));
}
