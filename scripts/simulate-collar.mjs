#!/usr/bin/env node
/**
 * Pretends to be a tracking collar: walks an animal around and posts GPS fixes to the app,
 * so the map, fences and alerts can be tested before the hardware exists.
 *
 *   node scripts/simulate-collar.mjs --id FC-7K2M9Q --key <secretKey> --lat -15.4100 --lng 28.2800
 *
 * Options:
 *   --url       app address (default http://localhost:3000)
 *   --id        collar ID (from provision-collar.mjs)
 *   --key       the collar's secret key
 *   --lat/--lng starting point (put it inside one of your fields)
 *   --steps     how many fixes to send (default 20)
 *   --interval  seconds between fixes (default 5)
 *   --step      metres walked per fix (default 25)
 *   --heading   direction in degrees, 0 = north, 90 = east (default random). A fixed heading
 *               walks the animal in a straight line, which is the quickest way out of a field.
 *   --battery   starting battery % (default 90); it drops 1% per fix
 */

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, arg, i, all) => {
    if (arg.startsWith('--')) acc.push([arg.slice(2), all[i + 1]?.startsWith('--') ? 'true' : all[i + 1]]);
    return acc;
  }, [])
);

const url = (args.url ?? 'http://localhost:3000').replace(/\/$/, '') + '/api/collars/ping';
const { id, key } = args;
let lat = Number(args.lat);
let lng = Number(args.lng);
const steps = Number(args.steps ?? 20);
const interval = Number(args.interval ?? 5) * 1000;
const stepMeters = Number(args.step ?? 25);
let battery = Number(args.battery ?? 90);
const fixedHeading = args.heading !== undefined ? Number(args.heading) : null;

if (!id || !key || !Number.isFinite(lat) || !Number.isFinite(lng)) {
  console.error('Usage: node scripts/simulate-collar.mjs --id <collarId> --key <secretKey> --lat <lat> --lng <lng> [--url ...]');
  process.exit(1);
}

let heading = fixedHeading ?? Math.random() * 360;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

for (let i = 1; i <= steps; i++) {
  if (fixedHeading === null) heading += (Math.random() - 0.5) * 70; // grazing wanders
  const rad = (heading * Math.PI) / 180;
  lat += (stepMeters * Math.cos(rad)) / 111_320;
  lng += (stepMeters * Math.sin(rad)) / (111_320 * Math.cos((lat * Math.PI) / 180));
  battery = Math.max(0, battery - 1);

  const body = { collarId: id, lat: +lat.toFixed(7), lng: +lng.toFixed(7), battery, at: Math.floor(Date.now() / 1000) };
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
    });
    const reply = await res.json().catch(() => ({}));
    console.log(`#${i} ${body.lat}, ${body.lng}  battery ${battery}%  -> ${res.status} ${JSON.stringify(reply)}`);
    if (res.status === 401) process.exit(1);
  } catch (error) {
    console.error(`#${i} could not reach ${url}: ${error.message}`);
  }
  if (i < steps) await sleep(interval);
}
