import type { Color } from '@deck.gl/core';

/**
 * Museum-grade architectural clay maquette palette for Toronto.
 *
 * Restraint rule: every geographic and architectural surface lives in warm
 * porcelain, travertine, sage-plaster, and slate-mist. Warm terracotta
 * (#C85A32) is the single chromatic accent, reserved exclusively for the
 * selected parcel and its 3D Permitted Envelope.
 */
export const CLAY_PALETTE = {
  // Architectural surfaces (hex for MapLibre / CSS)
  plinth: '#E5DFD5',
  horizonMist: '#EDE8DF',
  skyWarm: '#F2EDE4',
  water: '#D3DCE2',
  waterEdge: '#C2CDD5',
  parks: '#D7DED1',
  parksEdge: '#C8D0C2',
  roadsMajor: '#CFC7BA',
  roadsMinor: '#D4CDC1',
  transitSubway: '#ADA496',
  transitRail: '#BDB5A8',
  transitLrt: '#B8B0A3',
  neighbourhoodStroke: '#BDB5A7',
  neighbourhoodHover: '#9B9182',
  neighbourhoodActive: '#867B6B',

  // Single accent on clay: translucent warm terracotta
  terracottaHex: '#C85A32',
  terracottaEdgeHex: '#9E3F1D',

  // RGBA tuples for Deck.gl layers
  clayLight: [242, 238, 231, 255] as Color, // #F2EEE7
  clayBase: [238, 233, 224, 255] as Color,
  clayWarm: [234, 228, 218, 255] as Color, // #EAE4DA

  // Shadow-catcher plane: alpha=1/255 (~0.004) keeps the plane invisible while
  // avoiding 0/0 division in Deck.gl's shadow fragment shader.
  shadowCatcher: [229, 223, 213, 1] as Color,

  // Terracotta envelope fills & crisp architectural wireframes
  parcelFootprintFill: [200, 90, 50, 48] as Color,
  parcelFootprintStroke: [158, 63, 29, 235] as Color,
  inForceFill: [200, 90, 50, 142] as Color, // #C85A32 @ ~56% alpha
  inForceWireframe: [158, 63, 29, 235] as Color, // #9E3F1D
  draftFill: [216, 124, 88, 92] as Color, // lighter translucent terracotta for draft MTSA delta
  draftWireframe: [158, 63, 29, 175] as Color,
  pointMarkerFill: [200, 90, 50, 210] as Color,
  pointMarkerRing: [158, 63, 29, 235] as Color,
} as const;

/**
 * Unglazed bisque porcelain / matte plaster Phong material for extruded clay
 * buildings. High ambient bounce (0.58) keeps shaded vertical facades luminous
 * warm limestone (~#C8C0B4) rather than harsh charcoal, while directional
 * diffuse (0.46) preserves crisp gallery relief on sunlit roofs (#F2EEE7).
 */
export const CLAY_BUILDING_MATERIAL = {
  ambient: 0.58,
  diffuse: 0.46,
  shininess: 4,
  specularColor: [18, 16, 14] as [number, number, number],
};

/**
 * Satin translucent architectural terracotta material for the permitted envelope.
 */
export const ENVELOPE_MATERIAL = {
  ambient: 0.52,
  diffuse: 0.5,
  shininess: 10,
  specularColor: [52, 34, 26] as [number, number, number],
};

/**
 * Deterministic 2–3% plaster warmth variation per building so adjacent blocks
 * read as hand-cast porcelain/plaster without flickering across tile reloads.
 */
export function getClayBuildingColor(seed: number): Color {
  // Fast deterministic integer hash -> [0, 1)
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  const t = x - Math.floor(x);
  // Interpolate smoothly between #EAE4DA (234,228,218) and #F4F0E9 (244,240,233)
  const r = Math.round(234 + t * 10);
  const g = Math.round(228 + t * 12);
  const b = Math.round(218 + t * 15);
  return [r, g, b, 255];
}
