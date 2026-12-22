import { Fragment } from 'react';
import type { Citation, LookupResult } from '../types/civic';

interface ZoningPlacardProps {
  result: LookupResult | null;
  loading: boolean;
  error: string | null;
  showEnvelope: boolean;
  onToggleEnvelope: (next: boolean) => void;
  onClose: () => void;
}

function getEyebrow(result: LookupResult): string {
  switch (result.kind) {
    case 'parcel':
      return result.neighbourhood ? result.neighbourhood.name : 'Parcel';
    case 'neighbourhood':
      return 'Neighbourhood';
    case 'park':
      return 'Open Space';
    case 'water':
      return 'Waterbody';
    case 'outside_toronto':
      return 'Outside Toronto';
  }
}

function formatNumber(value: number, suffix = ''): string {
  const formatted = Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, '');
  return `${formatted}${suffix}`;
}

function formatFsi(
  total: number | null,
  commercial: number | null,
  residential: number | null,
): string | null {
  if (total === null && commercial === null && residential === null) return null;
  const parts: string[] = [];
  if (total !== null) parts.push(formatNumber(total));
  const split: string[] = [];
  if (commercial !== null) split.push(`c${formatNumber(commercial)}`);
  if (residential !== null) split.push(`r${formatNumber(residential)}`);
  if (split.length > 0) parts.push(`(${split.join('; ')})`);
  return parts.join(' ');
}

function renderPlacardProse(text: string, citations: Citation[]) {
  const citationById = new Map<number, Citation>();
  for (const c of citations) {
    citationById.set(c.id, c);
  }

  const parts = text.split(/(\[\d+\])/g);
  return parts.map((part, index) => {
    const match = /^\[(\d+)\]$/.exec(part);
    if (!match) {
      return <Fragment key={index}>{part}</Fragment>;
    }
    const id = Number(match[1]);
    const citation = citationById.get(id);
    if (!citation) {
      return (
        <sup key={index} className="footnote-link">
          [{id}]
        </sup>
      );
    }
    return (
      <a
        key={index}
        href={citation.url}
        target="_blank"
        rel="noopener noreferrer"
        className="footnote-link"
        title={`${citation.label} — ${citation.datasetName}`}
      >
        [{id}]
      </a>
    );
  });
}

export function ZoningPlacard({
  result,
  loading,
  error,
  showEnvelope,
  onToggleEnvelope,
  onClose,
}: ZoningPlacardProps) {
  if (!result && !loading && !error) {
    return null;
  }

  const isBoundaryCase =
    result &&
    (result.kind === 'park' || result.kind === 'water' || result.kind === 'outside_toronto');

  const fsiDisplay = result?.inForce
    ? formatFsi(
        result.inForce.fsiTotal,
        result.inForce.fsiCommercial,
        result.inForce.fsiResidential,
      )
    : null;

  const envelopeCaption = (() => {
    if (!result?.envelope) return null;
    const inForce = formatNumber(result.envelope.inForceHeightM, ' m');
    const inForceSt =
      result.inForce?.maxStoreys ?? Math.max(1, Math.round(result.envelope.inForceHeightM / 3.3));
    const hasDraft =
      result.envelope.draftHeightM !== null &&
      result.envelope.draftHeightM > result.envelope.inForceHeightM;
    if (hasDraft && result.envelope.draftHeightM !== null) {
      const upperIsZba =
        Boolean(result.zbaAmendment?.heightM) &&
        (!result.draftMtsa?.inMtsa ||
          (result.zbaAmendment?.heightM ?? 0) > (result.draftMtsa?.draftMaxHeightM ?? 0));
      const draftSt =
        upperIsZba && result.zbaAmendment?.storeys
          ? result.zbaAmendment.storeys
          : result.draftMtsa?.draftMaxStoreys ??
            Math.max(1, Math.round((result.envelope.draftHeightM - 1.4) / 3.1));
      return (
        <>
          <span
            style={{
              display: 'inline-block',
              width: 7,
              height: 7,
              borderRadius: 2,
              background: 'rgba(200, 90, 50, 0.72)',
              marginRight: 4,
              verticalAlign: 'middle',
            }}
          />
          {`Base ${inForce} (${inForceSt} st)`}
          <span style={{ margin: '0 5px', opacity: 0.5 }}>·</span>
          <span
            style={{
              display: 'inline-block',
              width: 7,
              height: 7,
              borderRadius: 2,
              background: 'rgba(216, 124, 88, 0.45)',
              border: '1px solid rgba(158, 63, 29, 0.6)',
              marginRight: 4,
              verticalAlign: 'middle',
            }}
          />
          {`${upperIsZba ? 'Amendment' : 'Draft'} ${formatNumber(result.envelope.draftHeightM, ' m')} (${draftSt} st)`}
        </>
      );
    }
    return `In-force ${inForce} (${inForceSt} st)`;
  })();

  return (
    <aside className="placard" aria-label="Zoning placard">
      {loading && !result ? (
        <div className="placard-skeleton" aria-busy="true">
          <div className="skeleton-line skeleton-line--short" />
          <div className="skeleton-line skeleton-line--title" />
          <div className="skeleton-line skeleton-line--full" />
          <div className="skeleton-line skeleton-line--full" />
          <div className="skeleton-line skeleton-line--short" />
        </div>
      ) : error && !result ? (
        <>
          <header className="placard-header">
            <div className="placard-header-text">
              <div className="placard-eyebrow">Lookup unavailable</div>
              <h2 className="placard-title">Could not load zoning data</h2>
            </div>
            <button
              type="button"
              className="placard-close"
              onClick={onClose}
              aria-label="Close placard"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </header>
          <div className="placard-body">
            <section className="placard-section">
              <p className="placard-prose">{error}</p>
            </section>
          </div>
        </>
      ) : result ? (
        <>
          <header className="placard-header">
            <div className="placard-header-text">
              <div className="placard-eyebrow">{getEyebrow(result)}</div>
              <h2 className="placard-title">{result.title}</h2>
              {result.subtitle && (
                <p className="placard-subtitle">
                  {result.kind === 'parcel' &&
                  result.neighbourhood &&
                  result.subtitle.startsWith(`${result.neighbourhood.name} · `)
                    ? result.subtitle.slice(result.neighbourhood.name.length + 3)
                    : result.subtitle}
                </p>
              )}
            </div>
            <button
              type="button"
              className="placard-close"
              onClick={onClose}
              aria-label="Close placard"
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          </header>

          <div className="placard-body" style={{ opacity: loading ? 0.55 : 1 }}>
            {!isBoundaryCase && result.inForce && (
              <section className="placard-section">
                <h3 className="placard-section-title">In-Force (By-law 569-2013)</h3>
                <dl className="fact-list">
                  <div className="fact-row">
                    <dt className="fact-key">Zone</dt>
                    <dd className="fact-value tabular-nums">
                      {result.inForce.zoneCode ?? result.inForce.zoneLabel}
                    </dd>
                  </div>
                  {result.inForce.maxHeightM !== null && (
                    <div className="fact-row">
                      <dt className="fact-key">
                        {result.inForce.exceptionNumber ||
                        (typeof result.existingHeightM === 'number' &&
                          result.existingHeightM > result.inForce.maxHeightM + 1.5)
                          ? 'Base Overlay'
                          : 'Max Height'}
                      </dt>
                      <dd className="fact-value tabular-nums">
                        {formatNumber(result.inForce.maxHeightM, ' m')}
                        {result.inForce.maxStoreys !== null
                          ? ` (${formatNumber(result.inForce.maxStoreys)} st)`
                          : ''}
                      </dd>
                    </div>
                  )}
                  {typeof result.existingHeightM === 'number' &&
                    result.inForce.maxHeightM !== null &&
                    result.existingHeightM > result.inForce.maxHeightM + 1.5 && (
                      <div className="fact-row">
                        <dt className="fact-key">Existing Massing</dt>
                        <dd className="fact-value tabular-nums">
                          {formatNumber(result.existingHeightM, ' m')} (exceeds base overlay)
                        </dd>
                      </div>
                    )}
                  {typeof result.existingHeightM === 'number' && result.existingHeightM > 0 && (
                    <div className="fact-row">
                      <dt className="fact-key">Height Scale</dt>
                      <dd className="fact-value tabular-nums">
                        {(() => {
                          const steps: string[] = [`${formatNumber(result.existingHeightM, ' m')}`];
                          if (result.envelope?.inForceHeightM) {
                            steps.push(formatNumber(result.envelope.inForceHeightM, ' m'));
                          }
                          if (
                            result.envelope?.draftHeightM &&
                            result.envelope.draftHeightM > (result.envelope.inForceHeightM ?? 0)
                          ) {
                            steps.push(formatNumber(result.envelope.draftHeightM, ' m'));
                          }
                          return steps.join(' → ');
                        })()}
                      </dd>
                    </div>
                  )}
                  {typeof result.blockTallestHeightM === 'number' &&
                    result.blockTallestHeightM > 0 && (
                      <div className="fact-row">
                        <dt className="fact-key">Tallest Nearby</dt>
                        <dd className="fact-value tabular-nums">
                          {formatNumber(result.blockTallestHeightM, ' m')} (
                          {Math.max(1, Math.round(result.blockTallestHeightM / 3.3))} st)
                        </dd>
                      </div>
                    )}
                  {result.inForce.maxHeightM === null && result.inForce.maxStoreys !== null && (
                    <div className="fact-row">
                      <dt className="fact-key">Max Storeys</dt>
                      <dd className="fact-value tabular-nums">
                        {formatNumber(result.inForce.maxStoreys)}
                      </dd>
                    </div>
                  )}
                  {result.inForce.maxCoveragePct !== null && (
                    <div className="fact-row">
                      <dt className="fact-key">Lot Coverage</dt>
                      <dd className="fact-value tabular-nums">
                        {formatNumber(result.inForce.maxCoveragePct, '%')}
                      </dd>
                    </div>
                  )}
                  {fsiDisplay && (
                    <div className="fact-row">
                      <dt className="fact-key">FSI</dt>
                      <dd className="fact-value tabular-nums">{fsiDisplay}</dd>
                    </div>
                  )}
                  {result.inForce.exceptionNumber && (
                    <div className="fact-row">
                      <dt className="fact-key">Exception</dt>
                      <dd className="fact-value tabular-nums">
                        x{result.inForce.exceptionNumber}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
            )}

            {!isBoundaryCase && result.zbaAmendment && (
              <section className="placard-section">
                <h3 className="placard-section-title">
                  {result.zbaAmendment.statusGroup === 'approved'
                    ? 'Approved Zoning Amendment'
                    : result.zbaAmendment.statusGroup === 'closed'
                      ? 'Closed Zoning Amendment (OZ)'
                      : 'Active Zoning Amendment (OZ)'}
                </h3>
                <dl className="fact-list">
                  <div className="fact-row">
                    <dt className="fact-key">Address</dt>
                    <dd className="fact-value">{result.zbaAmendment.address}</dd>
                  </div>
                  {(result.zbaAmendment.storeys !== null ||
                    result.zbaAmendment.heightM !== null) && (
                    <div className="fact-row">
                      <dt className="fact-key">Height</dt>
                      <dd className="fact-value tabular-nums">
                        {[
                          result.zbaAmendment.storeys !== null
                            ? `${result.zbaAmendment.storeys} st`
                            : null,
                          result.zbaAmendment.heightM !== null
                            ? `${result.zbaAmendment.heightExplicit ? '' : '~'}${formatNumber(result.zbaAmendment.heightM, ' m')}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </dd>
                    </div>
                  )}
                  <div className="fact-row">
                    <dt className="fact-key">Status</dt>
                    <dd className="fact-value">{result.zbaAmendment.status}</dd>
                  </div>
                  <div className="fact-row">
                    <dt className="fact-key">File</dt>
                    <dd className="fact-value tabular-nums">
                      {result.zbaAmendment.url ? (
                        <a
                          href={result.zbaAmendment.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="footnote-link"
                          style={{ marginLeft: 0, fontSize: 'inherit', verticalAlign: 'baseline' }}
                        >
                          {result.zbaAmendment.applicationNumber}
                        </a>
                      ) : (
                        result.zbaAmendment.applicationNumber
                      )}
                    </dd>
                  </div>
                </dl>
              </section>
            )}

            {!isBoundaryCase && result.draftMtsa && (
              <section className="placard-section">
                <h3 className="placard-section-title">Draft Transit-Area Rules (Dec 2026)</h3>
                <dl className="fact-list">
                  {result.draftMtsa.inMtsa ? (
                    <>
                      {result.draftMtsa.stationName && (
                        <div className="fact-row">
                          <dt className="fact-key">Station Area</dt>
                          <dd className="fact-value">
                            {result.draftMtsa.stationName}
                            {(() => {
                              const raw = result.draftMtsa.mtsaType;
                              if (!raw) return '';
                              const short = /protected/i.test(raw)
                                ? 'PMTSA'
                                : /major transit station area/i.test(raw)
                                  ? 'MTSA'
                                  : raw;
                              return result.draftMtsa.stationName
                                .toLowerCase()
                                .includes(short.toLowerCase())
                                ? ''
                                : ` · ${short}`;
                            })()}
                          </dd>
                        </div>
                      )}
                      {result.draftMtsa.draftMaxHeightM !== null && (
                        <div className="fact-row">
                          <dt className="fact-key">Draft Height</dt>
                          <dd className="fact-value tabular-nums">
                            {formatNumber(result.draftMtsa.draftMaxHeightM, ' m')}
                            {result.draftMtsa.draftMaxStoreys !== null
                              ? ` (${formatNumber(result.draftMtsa.draftMaxStoreys)} st)`
                              : ''}
                          </dd>
                        </div>
                      )}
                      {result.draftMtsa.draftMinFsi !== null && (
                        <div className="fact-row">
                          <dt className="fact-key">Draft Min FSI</dt>
                          <dd className="fact-value tabular-nums">
                            {formatNumber(result.draftMtsa.draftMinFsi)}
                          </dd>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="fact-row">
                      <dt className="fact-key">Status</dt>
                      <dd className="fact-value fact-value--muted">Outside MTSA walkshed</dd>
                    </div>
                  )}
                </dl>
              </section>
            )}

            {!isBoundaryCase && result.envelope && (
              <div className="envelope-row">
                <div className="envelope-label-group">
                  <span className="envelope-label">Show Permitted Envelope</span>
                  {envelopeCaption && (
                    <span className="envelope-caption tabular-nums">{envelopeCaption}</span>
                  )}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={showEnvelope}
                  aria-label="Show Permitted Envelope"
                  className="switch-btn"
                  onClick={() => onToggleEnvelope(!showEnvelope)}
                >
                  <span className="switch-thumb" />
                </button>
              </div>
            )}

            <section className="placard-section">
              <p className="placard-prose">
                {renderPlacardProse(result.placardText, result.citations)}
              </p>

              {result.citations.length > 0 && (
                <div className="citation-list">
                  {result.citations.map((citation) => (
                    <a
                      key={citation.id}
                      href={citation.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="citation-item tabular-nums"
                    >
                      [{citation.id}] {citation.label}
                    </a>
                  ))}
                </div>
              )}
            </section>
          </div>

          <footer className="placard-footer tabular-nums">
            City of Toronto Open Data · {result.dataTimestamp}
          </footer>
        </>
      ) : null}
    </aside>
  );
}
