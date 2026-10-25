import test from "node:test";
import assert from "node:assert/strict";
import { analyzeRouteQuality } from "./route-quality.js";

function encodeValue(value) {
  const shifted = value < 0 ? ~(value << 1) : value << 1;
  let output = "";
  let remaining = shifted;
  while (remaining >= 0x20) {
    output += String.fromCharCode((0x20 | (remaining & 0x1f)) + 63);
    remaining >>= 5;
  }
  output += String.fromCharCode(remaining + 63);
  return output;
}

function encodePolyline(points) {
  let lastLat = 0;
  let lastLon = 0;
  return points.map(([lat, lon]) => {
    const encoded = encodeValue(Math.round(lat * 1e5) - lastLat) + encodeValue(Math.round(lon * 1e5) - lastLon) + encodeValue(0);
    lastLat = Math.round(lat * 1e5);
    lastLon = Math.round(lon * 1e5);
    return encoded;
  }).join("");
}

function path(points, distance, instructions = []) {
  return { points: encodePolyline(points), distance, instructions };
}

test("accepts a clean loop close to the requested distance", () => {
  const clean = path([
    [-37.80, 144.95], [-37.80, 145.00], [-37.85, 145.00], [-37.85, 144.95], [-37.80, 144.95],
  ], 20000, [{ sign: -2 }, { sign: 2 }, { sign: -2 }, { sign: 2 }]);
  const quality = analyzeRouteQuality(clean, 20);
  assert.equal(quality.accepted, true);
  assert.equal(quality.reasons.length, 0);
});

test("rejects a route that overshoots to fill distance", () => {
  const route = path([
    [-37.80, 144.95], [-37.80, 145.00], [-37.85, 145.00], [-37.85, 144.95], [-37.80, 144.95],
  ], 30000, []);
  const quality = analyzeRouteQuality(route, 20);
  assert.equal(quality.accepted, false);
  assert.match(quality.reasons.join(" "), /overshoots/);
});

test("rejects a modest overshoot above the soft distance target", () => {
  const route = path([
    [-37.80, 144.95], [-37.80, 145.00], [-37.85, 145.00], [-37.85, 144.95], [-37.80, 144.95],
  ], 22500, []);
  const quality = analyzeRouteQuality(route, 20);
  assert.equal(quality.accepted, false);
  assert.match(quality.reasons.join(" "), /overshoots/);
});

test("rejects repeated corridor backtracking", () => {
  const route = path([
    [-37.80, 144.95], [-37.80, 144.97], [-37.80, 144.99], [-37.80, 145.01],
    [-37.81, 145.01], [-37.80, 145.01], [-37.80, 144.99], [-37.80, 144.97], [-37.80, 144.95],
  ], 20000, []);
  const quality = analyzeRouteQuality(route, 20);
  assert.equal(quality.accepted, false);
  assert.ok(quality.backtrackRatio > 0.15);
});

test("rejects excessive turn density on longer routes", () => {
  const points = [];
  for (let i = 0; i < 30; i += 1) points.push([-37.80 + i * 0.001, 144.95 + (i % 2) * 0.001]);
  const instructions = Array.from({ length: 180 }, (_, index) => ({ sign: index % 2 ? 2 : -2 }));
  const quality = analyzeRouteQuality(path(points, 20000, instructions), 20);
  assert.equal(quality.accepted, false);
  assert.match(quality.reasons.join(" "), /turn density/);
});
