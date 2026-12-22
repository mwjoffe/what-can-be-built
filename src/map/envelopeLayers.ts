import type { Layer } from '@deck.gl/core';
import { PolygonLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import type { LookupResult } from '../types/civic';
import { CLAY_PALETTE, ENVELOPE_MATERIAL } from './palette';
import { getTorontoShadowVector } from './sunLight';

type Ring3D = [number, number, number][];
type PolygonWithHoles3D = Ring3D[];

interface EnvelopePolygonDatum {
  polygon: PolygonWithHoles3D;
  height: number;
}

/**
 * Extracts all exterior + hole rings from a GeoJSON Polygon or MultiPolygon
 * and lifts every vertex to `baseZ` meters so stacked volumes (e.g. draft MTSA
 * bonus height above the in-force envelope) never z-fight.
 */
function extractPolygonsAtElevation(
  footprint: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  baseZ: number
): PolygonWithHoles3D[] {
  const liftRing = (ring: GeoJSON.Position[]): Ring3D =>
    ring.map((coord) => [coord[0], coord[1], baseZ]);

  if (footprint.type === 'Polygon') {
    return [footprint.coordinates.map(liftRing)];
  }
  return footprint.coordinates.map((poly) => poly.map(liftRing));
}

/**
 * Projects the solar ground shadow of a vertical extruded envelope onto the
 * travertine plinth (`z = 0.08m`) by sweeping each exterior edge along the
 * Toronto solar shadow vector plus capping with the shifted roof footprint.
 */
function projectEnvelopeShadowPolygons(
  footprint: GeoJSON.Polygon | GeoJSON.MultiPolygon,
  heightM: number,
  sunHour: number
): Ring3D[] {
  const { eastMetersPerM, northMetersPerM } = getTorontoShadowVector(sunHour);
  const dLng = (eastMetersPerM * heightM) / (111320 * Math.cos((43.6532 * Math.PI) / 180));
  const dLat = (northMetersPerM * heightM) / 110540;
  const z = 0.08;

  const exteriorRings: GeoJSON.Position[][] =
    footprint.type === 'Polygon'
      ? [footprint.coordinates[0]]
      : footprint.coordinates.map((p) => p[0]);

  const quads: Ring3D[] = [];
  for (const ring of exteriorRings) {
    if (!ring || ring.length < 3) continue;
    // Shifted roof shadow cap
    quads.push(ring.map((pt) => [pt[0] + dLng, pt[1] + dLat, z]));
    // Swept wall shadow quads connecting base edge to shifted roof edge
    for (let i = 0; i < ring.length - 1; i++) {
      const a = ring[i];
      const b = ring[i + 1];
      quads.push([
        [a[0], a[1], z],
        [b[0], b[1], z],
        [b[0] + dLng, b[1] + dLat, z],
        [a[0] + dLng, a[1] + dLat, z],
        [a[0], a[1], z],
      ]);
    }
  }
  return quads;
}

/**
 * Builds the single terracotta chromatic accent on the clay model:
 * 1. Selected parcel footprint highlight (always shown on parcel selection)
 * 2. Analytical solar cast shadow falling across adjacent blocks for sunHour
 * 3. In-force 3D Permitted Envelope (`inForceHeightM`) in translucent warm
 *    terracotta (#C85A32, alpha ~0.56) with crisp wireframe edges (#9E3F1D)
 * 4. Optional stacked Draft MTSA volume (`inForceHeightM` -> `draftHeightM`) in
 *    lighter translucent terracotta + wireframe when draft height exceeds in-force
 * 5. Subtle terracotta ring marker when a non-parcel location (park/water/etc.) is clicked
 */
export function createEnvelopeLayers(options: {
  selectedResult: LookupResult | null;
  showEnvelope: boolean;
  is3D: boolean;
  sunHour: number;
}): Layer[] {
  const { selectedResult, showEnvelope, is3D, sunHour } = options;
  if (!selectedResult) {
    return [];
  }

  const layers: Layer[] = [];
  const envelope = selectedResult.envelope;

  if (!envelope) {
    // Subtle terracotta location ring for park / water / neighbourhood selection
    layers.push(
      new ScatterplotLayer({
        id: 'selected-point-ring',
        data: [{ position: selectedResult.coordinates }],
        pickable: false,
        stroked: true,
        filled: true,
        radiusUnits: 'pixels',
        radiusMinPixels: 6,
        radiusMaxPixels: 9,
        lineWidthUnits: 'pixels',
        lineWidthMinPixels: 2,
        getPosition: (d: { position: [number, number] }) => d.position,
        getRadius: 7,
        getFillColor: CLAY_PALETTE.pointMarkerFill,
        getLineColor: CLAY_PALETTE.pointMarkerRing,
      })
    );
    return layers;
  }

  const baseZ = Math.max(0.15, envelope.baseElevationM || 0.15);
  const footprintPolys = extractPolygonsAtElevation(envelope.footprint, baseZ);

  // 1. Parcel footprint highlight on the plinth (visible in both 2D & 3D, even if envelope hidden)
  layers.push(
    new PolygonLayer<PolygonWithHoles3D>({
      id: 'selected-parcel-footprint',
      data: footprintPolys,
      pickable: false,
      extruded: false,
      filled: true,
      stroked: true,
      lineWidthUnits: 'pixels',
      lineWidthMinPixels: 2,
      material: false,
      getPolygon: (d) => d,
      getFillColor: CLAY_PALETTE.parcelFootprintFill,
      getLineColor: CLAY_PALETTE.parcelFootprintStroke,
    })
  );

  if (!showEnvelope || !is3D) {
    return layers;
  }

  const inForceHeight = Math.max(0, envelope.inForceHeightM || 0);
  const draftHeight =
    typeof envelope.draftHeightM === 'number' && Number.isFinite(envelope.draftHeightM)
      ? envelope.draftHeightM
      : null;

  const totalShadowHeight = Math.max(inForceHeight, draftHeight ?? 0);

  // 2. Solar cast shadow projected onto the plinth across adjacent blocks
  if (totalShadowHeight > 1) {
    const shadowQuads = projectEnvelopeShadowPolygons(
      envelope.footprint,
      totalShadowHeight,
      sunHour
    );
    layers.push(
      new PolygonLayer<Ring3D>({
        id: 'permitted-envelope-cast-shadow',
        data: shadowQuads,
        pickable: false,
        extruded: false,
        filled: true,
        stroked: false,
        material: false,
        getPolygon: (d) => d,
        getFillColor: [44, 38, 33, 44],
      })
    );
  }

  // 3. In-Force Permitted 3D Envelope (solid translucent terracotta + crisp wireframe)
  if (inForceHeight > 0.25) {
    const inForceData: EnvelopePolygonDatum[] = footprintPolys.map((polygon) => ({
      polygon,
      height: inForceHeight,
    }));

    layers.push(
      new PolygonLayer<EnvelopePolygonDatum>({
        id: 'permitted-envelope-inforce',
        data: inForceData,
        pickable: false,
        extruded: true,
        wireframe: true,
        filled: true,
        stroked: true,
        lineWidthMinPixels: 1.5,
        material: ENVELOPE_MATERIAL,
        getPolygon: (d) => d.polygon,
        getElevation: (d) => d.height,
        getFillColor: CLAY_PALETTE.inForceFill,
        getLineColor: CLAY_PALETTE.inForceWireframe,
      })
    );
  }

  // 4. Draft Transit-Area (MTSA) Additional Volume stacked cleanly above inForceHeightM
  if (draftHeight !== null && draftHeight > inForceHeight + 0.5) {
    const draftBaseZ = baseZ + inForceHeight;
    const draftDeltaHeight = draftHeight - inForceHeight;
    const draftPolys = extractPolygonsAtElevation(envelope.footprint, draftBaseZ);
    const draftData: EnvelopePolygonDatum[] = draftPolys.map((polygon) => ({
      polygon,
      height: draftDeltaHeight,
    }));

    layers.push(
      new PolygonLayer<EnvelopePolygonDatum>({
        id: 'permitted-envelope-draft',
        data: draftData,
        pickable: false,
        extruded: true,
        wireframe: true,
        filled: true,
        stroked: true,
        lineWidthMinPixels: 1.25,
        material: ENVELOPE_MATERIAL,
        getPolygon: (d) => d.polygon,
        getElevation: (d) => d.height,
        getFillColor: CLAY_PALETTE.draftFill,
        getLineColor: CLAY_PALETTE.draftWireframe,
      })
    );
  }

  // 5. Quiet architectural dimension callouts on the 3D volume (no boxes/cards)
  const callouts: Array<{
    position: [number, number, number];
    text: string;
    isDraft: boolean;
  }> = [];

  // Offset slightly east of the envelope center so the leader clears the wireframe
  const labelLng = envelope.center[0] + 0.00022;
  const labelLat = envelope.center[1];

  const existingH =
    typeof selectedResult.existingHeightM === 'number' && selectedResult.existingHeightM > 0
      ? Math.round(selectedResult.existingHeightM)
      : null;

  const upperIsZba =
    Boolean(selectedResult.zbaAmendment?.heightM) &&
    (!selectedResult.draftMtsa?.inMtsa ||
      (selectedResult.zbaAmendment?.heightM ?? 0) >
        (selectedResult.draftMtsa?.draftMaxHeightM ?? 0));

  const inForceSt = Math.max(1, Math.round(inForceHeight / 3.3));
  if (inForceHeight > 0.5) {
    const labelText =
      existingH !== null && existingH > inForceHeight + 2
        ? `${Math.round(inForceHeight)} m (${inForceSt} st) base · built ${existingH} m`
        : `${Math.round(inForceHeight)} m (${inForceSt} st) ${upperIsZba ? 'base' : 'in-force'}`;
    callouts.push({
      position: [labelLng, labelLat, baseZ + inForceHeight],
      text: labelText,
      isDraft: false,
    });
  }
  if (draftHeight !== null && draftHeight > inForceHeight + 1.5) {
    const draftSt =
      upperIsZba && selectedResult.zbaAmendment?.storeys
        ? selectedResult.zbaAmendment.storeys
        : selectedResult.draftMtsa?.draftMaxStoreys &&
            Math.abs((selectedResult.draftMtsa.draftMaxHeightM ?? 0) - draftHeight) < 3
          ? selectedResult.draftMtsa.draftMaxStoreys
          : Math.max(1, Math.round((draftHeight - 1.4) / 3.1));
    callouts.push({
      position: [labelLng, labelLat, baseZ + draftHeight],
      text: `${Math.round(draftHeight)} m (${draftSt} st) ${upperIsZba ? 'amendment' : 'draft'}`,
      isDraft: true,
    });
  }

  if (callouts.length > 0) {
    layers.push(
      new TextLayer<{
        position: [number, number, number];
        text: string;
        isDraft: boolean;
      }>({
        id: 'permitted-envelope-callouts',
        data: callouts,
        pickable: false,
        getPosition: (d) => d.position,
        getText: (d) => d.text,
        getSize: 10.5,
        getColor: (d) =>
          d.isDraft ? [158, 63, 29, 240] : [82, 68, 56, 245],
        getTextAnchor: 'start',
        getAlignmentBaseline: 'center',
        getPixelOffset: [10, 0],
        fontFamily: 'Inter, "IBM Plex Sans", -apple-system, sans-serif',
        fontWeight: 600,
        fontSettings: { sdf: true },
        outlineWidth: 3,
        outlineColor: [250, 249, 247, 245],
        characterSet: 'auto',
        parameters: { depthCompare: 'always' },
      })
    );
  }

  return layers;
}
