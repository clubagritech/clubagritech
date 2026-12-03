
const MODIS_COLLECTION = "MODIS/061/MOD13Q1";

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

export async function getVegetation({ lat, lon, env }) {
  if (
    !Number.isFinite(lat) ||
    !Number.isFinite(lon) ||
    lat < -90 ||
    lat > 90 ||
    lon < -180 ||
    lon > 180
  ) {
    throw new Error("Invalid latitude or longitude");
  }

  // Earth Engine is not configured yet.
  if (!env?.EE_PROJECT_ID || !env?.EE_SERVICE_ACCOUNT_JSON) {
    throw new Error(
      "Earth Engine is not configured. Add EE_PROJECT_ID and EE_SERVICE_ACCOUNT_JSON as Cloudflare secrets."
    );
  }

  // Authentication and the Earth Engine data query
  // must be implemented before returning real MODIS values.
  throw new Error(
    `MODIS provider is not connected yet: ${MODIS_COLLECTION}`
  );
}

export { MODIS_COLLECTION };
