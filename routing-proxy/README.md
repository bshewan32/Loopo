# iLoop routing proxy

This service keeps the GraphHopper API key server-side. The iOS app calls `/route`; it never receives or embeds the provider key.

## Local run

```bash
cd routing-proxy
export GRAPH_HOPPER_API_KEY="your-new-key"
npm start
```

Health check:

```bash
curl http://localhost:10000/health
```

Test route request:

```bash
curl -X POST http://localhost:10000/route \
  -H 'content-type: application/json' \
  -d '{"latitude":-37.8136,"longitude":144.9631,"targetDistanceKm":30,"seed":1234}'
```

## Render deployment

1. In the Render dashboard, create a **New Web Service** from `bshewan32/Loopo`.
2. Use the repository's `render.yaml`, or set:
   - Root Directory: `routing-proxy`
   - Build Command: `npm install`
   - Start Command: `npm start`
3. Add the secret environment variable:

   ```text
   GRAPH_HOPPER_API_KEY=<new GraphHopper key>
   ```

4. Deploy and verify:

   ```text
   https://<your-render-service>.onrender.com/health
   ```

5. Put that URL in `RouteGenerationService.swift` as `proxyBaseURL`.

## Security notes

- Do not commit `.env` files or GraphHopper keys.
- The old key was exposed in the iOS source and Git history. Revoke it in the GraphHopper dashboard immediately; removing it from source does not invalidate it.
- The proxy validates coordinates, distance (2–300 km), and seed values, and limits each client address to 30 requests per 10 minutes.
- Before returning a route, the proxy checks provider distance against the requested distance, detects repeated/backtracked corridors in the decoded geometry, and measures turn density. Clearly poor candidates return HTTP 422 so the iOS app can try its next seeded candidate. The original road geometry is never modified.
- For a larger public launch, replace the in-memory limiter with a shared store and add per-user authentication or signed request tokens.

## Route-quality thresholds

The first-pass filters intentionally reject only obvious distance-filling detours:

- GraphHopper receives 97% of the requested distance as a soft target, encouraging clean routes to round down rather than add a filler spur.
- The returned route must be between 75% and 110% of the user-requested distance.
- More than 15% of geometry points returning to an earlier corridor within roughly 35 m is rejected as backtracking.
- Routes of at least 10 km with more than 8 meaningful turns per kilometre are rejected.

The Render logs include the distance ratio, turn density, backtrack ratio, and rejection reasons. Tune these thresholds from real rides before making them stricter; urban cycling routes naturally contain more turns and occasional road crossings.
