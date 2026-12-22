#!/usr/bin/env npx tsx
/**
 * Verify server/data-lookup.ts across 5 diverse Toronto neighbourhoods
 * plus edge cases (High Park / ravine, Lake Ontario, outside Toronto),
 * measuring lookup latency and verifying neighbourhood & search APIs.
 */
import { lookupPoint, getNeighbourhoods, searchPlaces, getMetadata } from '../server/data-lookup.js';

const testCases: Array<{ name: string; lat: number; lng: number; expectKind: string }> = [
  { name: 'Danforth / Pape (MTSA)', lat: 43.6798, lng: -79.3448, expectKind: 'parcel' },
  { name: 'Trinity-Bellwoods (Queen St W)', lat: 43.6458, lng: -79.4192, expectKind: 'parcel' },
  { name: 'Yonge-Eglinton (Growth Centre PMTSA)', lat: 43.7068, lng: -79.3983, expectKind: 'parcel' },
  { name: 'Scarborough City Centre (MTSA)', lat: 43.7755, lng: -79.2578, expectKind: 'parcel' },
  { name: 'Mimico (Royal York / Mimico GO)', lat: 43.6152, lng: -79.4955, expectKind: 'parcel' },
  { name: 'High Park (Park / Ravine)', lat: 43.6465, lng: -79.4637, expectKind: 'park' },
  { name: 'Don Valley Ravine', lat: 43.6885, lng: -79.3652, expectKind: 'park' },
  { name: 'Lake Ontario (Open Water)', lat: 43.6150, lng: -79.3600, expectKind: 'water' },
  { name: 'Mississauga (Outside Toronto)', lat: 43.5890, lng: -79.6441, expectKind: 'outside_toronto' },
];

async function main() {
  const nbs = getNeighbourhoods();
  console.log(`Neighbourhoods loaded: ${nbs.length} (with MTSA: ${nbs.filter((n) => n.hasMtsa).length})`);
  const meta = getMetadata();
  console.log(`Metadata datasets: ${Object.keys(meta.datasets).join(', ')}\n`);

  let failures = 0;
  for (const tc of testCases) {
    const t0 = performance.now();
    const res = lookupPoint(tc.lat, tc.lng);
    const ms = (performance.now() - t0).toFixed(2);
    const ok = res.kind === tc.expectKind;
    if (!ok) failures++;
    console.log(
      `${ok ? 'PASS' : 'FAIL'} [${ms}ms] ${tc.name} -> kind=${res.kind} (expected ${tc.expectKind}) | title="${res.title}" | nb="${res.neighbourhood?.name ?? 'none'}" | zone="${res.inForce?.zoneCode ?? 'none'}" | maxH=${res.inForce?.maxHeightM ?? 'n/a'}m | mtsa=${res.draftMtsa?.inMtsa ? res.draftMtsa.stationName : 'no'} | env=${res.envelope ? `${res.envelope.inForceHeightM}m/${res.envelope.draftHeightM ?? '-'}m` : 'none'}`
    );
  }

  console.log('\nSearch tests:');
  for (const q of ['Danforth', 'Pape', 'Trinity', 'Eglinton', 'Mimico']) {
    const t0 = performance.now();
    const hits = await searchPlaces(q);
    const ms = (performance.now() - t0).toFixed(1);
    console.log(`  "${q}" [${ms}ms] -> ${hits.length} results: ${hits.slice(0, 3).map((h) => `${h.label} (${h.kind})`).join(', ')}`);
  }

  if (failures > 0) {
    console.error(`\n${failures} test case(s) had unexpected kind.`);
    process.exit(1);
  }
  console.log('\nAll lookup verification checks PASSED!');
}

main();
