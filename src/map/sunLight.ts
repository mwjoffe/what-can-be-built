import { AmbientLight, LightingEffect, _SunLight as SunLight } from '@deck.gl/core';

/**
 * Converts a local Toronto solar hour (e.g. 7.0 to 19.5 EDT) into a UTC timestamp
 * on June 21 (summer solstice) or late summer (August 15 — ideal crisp shadow
 * length for Toronto at 43.6532° N, -79.3832° W).
 *
 * August 15 in Toronto (EDT = UTC-4):
 * - Sunrise ~06:21 EDT, Solar Noon ~13:22 EDT (alt ~60°), Sunset ~20:20 EDT
 * - Dragging 7.0 -> 19.5 sweeps dramatic, readable gallery shadows from
 *   west (morning) through north (midday) to east (late afternoon).
 */
export function sunHourToUtcTimestamp(sunHour: number): number {
  const clamped = Math.max(5.5, Math.min(20.5, sunHour));
  const wholeHours = Math.floor(clamped);
  const minutes = Math.round((clamped - wholeHours) * 60);
  // Toronto EDT is UTC-4 during August
  const utcHours = wholeHours + 4;
  return Date.UTC(2025, 7, 15, utcHours, minutes, 0);
}

function computeClayLightingParams(sunHour: number) {
  const timestamp = sunHourToUtcTimestamp(sunHour);

  // Distance from solar noon (~13.3h EDT), normalized to [0, 1]
  const noonDelta = Math.min(1, Math.abs(sunHour - 13.3) / 6.0);
  // Smooth golden-hour factor (0 at midday, 1 near 7:00 or 19:30)
  const golden = noonDelta * noonDelta;

  // Warm sunlit key light: crisp gallery cream at noon, gentle amber-cream at morning/late afternoon
  const sunColor: [number, number, number] = [
    255,
    Math.round(248 - golden * 22),
    Math.round(236 - golden * 44),
  ];

  // Calibrated with CLAY_BUILDING_MATERIAL (ambient 0.58, diffuse 0.46) so sunlit roofs
  // glow warm porcelain (#F2EEE7) and shaded walls hold luminous limestone relief
  const sunIntensity = 1.02 - golden * 0.12;

  // Soft warm-neutral bounced gallery skylight fill
  const ambientColor: [number, number, number] = [
    Math.round(244 - golden * 10),
    Math.round(241 - golden * 12),
    Math.round(236 - golden * 10),
  ];
  const ambientIntensity = 0.96 - golden * 0.08;

  // Normalized RGBA [0..1]: soft architectural umber shadow tint (~22-25% opacity)
  const shadowOpacity = 0.25 - golden * 0.03;
  const shadowColor: [number, number, number, number] = [0.22, 0.2, 0.18, shadowOpacity];

  return {
    timestamp,
    sunColor,
    sunIntensity,
    ambientColor,
    ambientIntensity,
    shadowColor,
  };
}

/**
 * Computes Toronto's solar shadow projection vector (dxMetersPerHeightM, dyMetersPerHeightM)
 * in meters of ground shadow per meter of building height for August 15 EDT
 * at 43.6532° N, -79.3832° W.
 *
 * - Morning (8:30 AM EDT): sun in ESE -> long shadow cast WNW
 * - Midday (1:00 PM EDT): sun high in S -> compact shadow cast N
 * - Afternoon (4:30 PM EDT): sun in WSW -> long shadow cast ENE
 */
export function getTorontoShadowVector(sunHour: number): {
  eastMetersPerM: number;
  northMetersPerM: number;
  altitudeDeg: number;
} {
  const latRad = (43.6532 * Math.PI) / 180;
  // August 15 solar declination ≈ +14.0°
  const decRad = (14.0 * Math.PI) / 180;
  // Solar noon in Toronto EDT on Aug 15 ≈ 13.37h (1:22 PM EDT)
  const hourAngleRad = ((sunHour - 13.37) * 15 * Math.PI) / 180;

  const sinAlt =
    Math.sin(latRad) * Math.sin(decRad) +
    Math.cos(latRad) * Math.cos(decRad) * Math.cos(hourAngleRad);
  const altRad = Math.asin(Math.max(0.14, Math.min(1, sinAlt))); // clamp >= 8° so shadows stay grounded

  const cosAz =
    (Math.sin(decRad) - Math.sin(latRad) * Math.sin(altRad)) /
    (Math.cos(latRad) * Math.cos(altRad));
  let azRad = Math.acos(Math.max(-1, Math.min(1, cosAz)));
  if (hourAngleRad > 0) {
    azRad = 2 * Math.PI - azRad; // afternoon: sun in west (az > 180°)
  }

  // Shadow points opposite the sun azimuth, scaled by 1 / tan(altitude) (capped at 3.2x for visual clarity)
  const shadowLen = Math.min(3.2, 1 / Math.tan(altRad));
  const shadowAz = azRad + Math.PI;
  return {
    eastMetersPerM: Math.sin(shadowAz) * shadowLen,
    northMetersPerM: Math.cos(shadowAz) * shadowLen,
    altitudeDeg: (altRad * 180) / Math.PI,
  };
}

export interface ClayLightingController {
  effect: LightingEffect;
  update: (sunHour: number) => void;
}

/**
 * Creates a persistent gallery-grade LightingEffect with directional SunLight
 * and warm bounced skylight fill. Uses real directional solar angles across
 * all 459k buildings without a blocking 2048px full-city shadow map pass,
 * while Permitted Envelope cast shadows are projected analytically onto the plinth.
 */
export function createClayLightingController(
  initialSunHour: number
): ClayLightingController {
  const initial = computeClayLightingParams(initialSunHour);

  const ambientLight = new AmbientLight({
    color: initial.ambientColor,
    intensity: initial.ambientIntensity,
  });

  const sunLight = new SunLight({
    timestamp: initial.timestamp,
    color: initial.sunColor,
    intensity: initial.sunIntensity,
    _shadow: false,
  });

  const effect = new LightingEffect({
    ambientLight,
    sunLight,
  });

  return {
    effect,
    update(sunHour: number) {
      const params = computeClayLightingParams(sunHour);
      ambientLight.color = params.ambientColor;
      ambientLight.intensity = params.ambientIntensity;
      sunLight.color = params.sunColor;
      sunLight.intensity = params.sunIntensity;
      sunLight.timestamp = params.timestamp;
    },
  };
}

export function createClayLightingEffect(sunHour: number): LightingEffect {
  return createClayLightingController(sunHour).effect;
}
