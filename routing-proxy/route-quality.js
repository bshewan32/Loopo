const EARTH_RADIUS_M = 6371000;
const BACKTRACK_RADIUS_M = 35;
const GRID_SIZE_DEGREES = 0.00035; // roughly 35–40 m depending on latitude

function distanceMeters(a, b) {
  const lat1 = a.lat * Math.PI / 180;
  const lat2 = b.lat * Math.PI / 180;
  const dLat = (b.lat - a.lat) * Math.PI / 180;
  const dLon = (b.lon - a.lon) * Math.PI / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

function decodePolyline(encoded, is3D = true) {
  const points = [];
  let index = 0;
  let lat = 0;
  let lon = 0;
  const chars = encoded || "";

  const readValue = () => {
    let result = 0;
    let shift = 0;
    let byte;
    do {
      if (index >= chars.length) throw new Error("Malformed encoded polyline");
      byte = chars.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return (result & 1) ? ~(result >> 1) : result >> 1;
  };

  while (index < chars.length) {
    lat += readValue();
    lon += readValue();
    if (is3D) readValue();
    points.push({ lat: lat / 1e5, lon: lon / 1e5 });
  }
  return points;
}

function gridKey(point) {
  return `${Math.floor(point.lat / GRID_SIZE_DEGREES)}:${Math.floor(point.lon / GRID_SIZE_DEGREES)}`;
}

function countBacktrackedPoints(points, cumulativeMeters) {
  if (points.length < 4) return 0;
  const buckets = new Map();
  let count = 0;
  const total = cumulativeMeters[cumulativeMeters.length - 1];
  const minimumSeparation = Math.max(500, total * 0.03);
  const maximumSeparation = total * 0.97;

  for (let i = 0; i < points.length; i += 1) {
    const point = points[i];
    const latCell = Math.floor(point.lat / GRID_SIZE_DEGREES);
    const lonCell = Math.floor(point.lon / GRID_SIZE_DEGREES);
    let found = false;

    for (let dLat = -1; dLat <= 1 && !found; dLat += 1) {
      for (let dLon = -1; dLon <= 1 && !found; dLon += 1) {
        const bucket = buckets.get(`${latCell + dLat}:${lonCell + dLon}`) || [];
        for (const previousIndex of bucket) {
          const separation = cumulativeMeters[i] - cumulativeMeters[previousIndex];
          if (separation < minimumSeparation || separation > maximumSeparation) continue;
          if (distanceMeters(point, points[previousIndex]) <= BACKTRACK_RADIUS_M) {
            found = true;
            count += 1;
            break;
          }
        }
      }
    }

    const key = gridKey(point);
    const bucket = buckets.get(key) || [];
    bucket.push(i);
    buckets.set(key, bucket);
  }
  return count;
}

function meaningfulTurnCount(instructions = []) {
  return instructions.filter((instruction) => {
    const sign = Number(instruction.sign);
    return Number.isFinite(sign) && ![0, 4, 5].includes(sign);
  }).length;
}

function analyzeRouteQuality(path, targetDistanceKm) {
  const distanceKm = Number(path?.distance || 0) / 1000;
  const targetKm = Number(targetDistanceKm);
  const points = decodePolyline(path?.points, true);
  const cumulativeMeters = [0];

  for (let i = 1; i < points.length; i += 1) {
    cumulativeMeters.push(cumulativeMeters[i - 1] + distanceMeters(points[i - 1], points[i]));
  }

  const geometryDistanceKm = (cumulativeMeters[cumulativeMeters.length - 1] || 0) / 1000;
  const turnCount = meaningfulTurnCount(path?.instructions);
  const turnsPerKm = turnCount / Math.max(distanceKm, 1);
  const backtrackedPoints = countBacktrackedPoints(points, cumulativeMeters);
  const backtrackRatio = backtrackedPoints / Math.max(points.length, 1);
  const distanceRatio = distanceKm / Math.max(targetKm, 0.1);
  const reasons = [];

  if (distanceRatio < 0.75) reasons.push("route is substantially shorter than requested");
  if (distanceRatio > 1.25) reasons.push("route substantially overshoots requested distance");
  if (backtrackRatio > 0.15) reasons.push("route repeatedly returns along the same corridor");
  if (distanceKm >= 10 && turnsPerKm > 8) reasons.push("route has excessive turn density");
  if (geometryDistanceKm > 0 && Math.abs(geometryDistanceKm - distanceKm) / distanceKm > 0.08) {
    reasons.push("route geometry is inconsistent with provider distance");
  }

  return {
    accepted: reasons.length === 0,
    reasons,
    distanceKm,
    distanceRatio,
    turnCount,
    turnsPerKm,
    backtrackedPoints,
    backtrackRatio,
    pointCount: points.length,
    geometryDistanceKm,
  };
}

export { analyzeRouteQuality, decodePolyline, distanceMeters };
