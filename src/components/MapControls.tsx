import { useEffect, useRef, useState } from 'react';

interface MapControlsProps {
  sunHour: number;
  onSunHourChange: (hour: number) => void;
  is3D: boolean;
  onToggle3D: () => void;
  bearing: number;
  onResetNorth: () => void;
}

const SUN_PRESETS = [
  { label: 'Morning', hour: 8.5 },
  { label: 'Midday', hour: 13.0 },
  { label: 'Afternoon', hour: 16.5 },
] as const;

export function formatSunHour(hour: number): string {
  const wholeHours = Math.floor(hour);
  const minutes = Math.round((hour - wholeHours) * 60);
  const adjustedHours = minutes === 60 ? wholeHours + 1 : wholeHours;
  const adjustedMinutes = minutes === 60 ? 0 : minutes;
  const period = adjustedHours >= 12 ? 'PM' : 'AM';
  const displayHour = adjustedHours % 12 === 0 ? 12 : adjustedHours % 12;
  const paddedMin = String(adjustedMinutes).padStart(2, '0');
  return `${displayHour}:${paddedMin} ${period}`;
}

export function MapControls({
  sunHour,
  onSunHourChange,
  is3D,
  onToggle3D,
  bearing,
  onResetNorth,
}: MapControlsProps) {
  const [sunOpen, setSunOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sunOpen) return;

    function handlePointerDown(e: PointerEvent) {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        setSunOpen(false);
      }
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setSunOpen(false);
      }
    }

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [sunOpen]);

  const formattedTime = formatSunHour(sunHour);
  const isRotated = Math.abs(bearing % 360) > 1;

  return (
    <div ref={anchorRef} className="controls-anchor">
      {sunOpen && (
        <div className="sun-popover" role="dialog" aria-label="Sun angle control">
          <div className="sun-popover-header">
            <span className="sun-popover-title">Sun</span>
            <span className="sun-popover-time tabular-nums">{formattedTime}</span>
          </div>

          <input
            type="range"
            className="sun-slider"
            min={7}
            max={19.5}
            step={0.25}
            value={sunHour}
            onChange={(e) => onSunHourChange(parseFloat(e.target.value))}
            aria-label="Time of day"
          />

          <div className="sun-ticks">
            {SUN_PRESETS.map((preset) => {
              const active = Math.abs(sunHour - preset.hour) < 0.2;
              return (
                <button
                  key={preset.label}
                  type="button"
                  className="sun-tick-btn"
                  data-active={active ? 'true' : undefined}
                  onClick={() => onSunHourChange(preset.hour)}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="control-pill" role="toolbar" aria-label="Map controls">
        <button
          type="button"
          className="control-pill-btn tabular-nums"
          aria-expanded={sunOpen}
          aria-label={`Sun angle (${formattedTime})`}
          onClick={() => setSunOpen((prev) => !prev)}
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.35" />
            <path
              d="M8 1.75V3.1M8 12.9V14.25M1.75 8H3.1M12.9 8H14.25M3.58 3.58L4.53 4.53M11.47 11.47L12.42 12.42M12.42 3.58L11.47 4.53M4.53 11.47L3.58 12.42"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
          <span>{formattedTime}</span>
        </button>

        <span className="control-pill-divider" aria-hidden="true" />

        <button
          type="button"
          className="control-pill-btn tabular-nums"
          onClick={onToggle3D}
          aria-label={is3D ? 'Switch to 2D view' : 'Switch to 3D view'}
          title={is3D ? 'Switch to 2D' : 'Switch to 3D'}
        >
          {is3D ? '3D' : '2D'}
        </button>

        <span className="control-pill-divider" aria-hidden="true" />

        <button
          type="button"
          className="control-pill-btn control-pill-btn--icon"
          onClick={onResetNorth}
          aria-label="Reset bearing to North"
          title="Reset North"
        >
          <svg
            className="compass-svg"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            style={{ transform: `rotate(${-bearing}deg)` }}
            aria-hidden="true"
          >
            <path
              d="M8 2.2L10.2 8H5.8L8 2.2Z"
              fill={isRotated ? '#C85A32' : '#181715'}
            />
            <path d="M8 13.8L5.8 8H10.2L8 13.8Z" fill="#C7C1B7" />
          </svg>
        </button>
      </div>
    </div>
  );
}
