interface ScaleBarProps {
  zoom: number;
  hidden?: boolean;
}

const TORONTO_LAT_RAD = (43.6532 * Math.PI) / 180;
const NICE_METERS = [25, 50, 100, 200, 250, 500];

/**
 * Whisper-thin architectural drafting scale bar rendered bottom-left only at
 * neighbourhood/street zoom (`z14+`), staying completely absent at city overview.
 */
export function ScaleBar({ zoom, hidden = false }: ScaleBarProps) {
  if (hidden || zoom < 14) {
    return null;
  }

  // Web Mercator meters per CSS pixel at Toronto latitude
  const metersPerPx = (156543.03392 * Math.cos(TORONTO_LAT_RAD)) / Math.pow(2, zoom);
  const targetPx = 88;
  const rawMeters = metersPerPx * targetPx;

  let chosenMeters = NICE_METERS[NICE_METERS.length - 1];
  for (const m of NICE_METERS) {
    if (m >= rawMeters * 0.7) {
      chosenMeters = m;
      break;
    }
  }
  const barWidthPx = Math.max(44, Math.min(130, Math.round(chosenMeters / metersPerPx)));
  const opacity = Math.min(1, Math.max(0, (zoom - 14) / 0.6));

  return (
    <div
      className="scale-bar"
      style={{ opacity }}
      aria-label={`Scale bar: ${chosenMeters} meters`}
    >
      <div className="scale-bar-label tabular-nums">{chosenMeters} m</div>
      <div className="scale-bar-rule" style={{ width: `${barWidthPx}px` }} />
    </div>
  );
}
