// Google Maps JavaScript API loader + Places / Geocoding helpers with resilient OpenStreetMap fallback

let googleMapsPromise = null;
let googleAuthFailed = false;

export const hasGoogleMapsKey = () => {
  const key = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  return Boolean(key && typeof key === 'string' && key.trim() && !key.includes('your_google_maps'));
};

export const loadGoogleMaps = () => {
  if (typeof window === 'undefined') return Promise.resolve({ available: false, reason: 'no_window' });
  if (googleAuthFailed) return Promise.resolve({ available: false, reason: 'auth_failed' });
  if (window.google?.maps?.places) {
    return Promise.resolve({ available: true, google: window.google });
  }

  const apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;
  if (!hasGoogleMapsKey()) {
    return Promise.resolve({ available: false, reason: 'missing_key' });
  }

  if (googleMapsPromise) return googleMapsPromise;

  googleMapsPromise = new Promise((resolve) => {
    window.gm_authFailure = () => {
      googleAuthFailed = true;
      resolve({ available: false, reason: 'auth_failed' });
    };

    const existing = document.querySelector('script[data-fc-gmaps="true"]');
    if (existing) {
      existing.addEventListener('load', () => {
        if (!googleAuthFailed && window.google?.maps) {
          resolve({ available: true, google: window.google });
        } else {
          resolve({ available: false, reason: 'load_failed' });
        }
      });
      return;
    }

    const script = document.createElement('script');
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey.trim())}&libraries=places`;
    script.async = true;
    script.defer = true;
    script.dataset.fcGmaps = 'true';

    const timer = setTimeout(() => {
      resolve({ available: false, reason: 'timeout' });
    }, 6000);

    script.onload = () => {
      clearTimeout(timer);
      if (!googleAuthFailed && window.google?.maps) {
        resolve({ available: true, google: window.google });
      } else {
        resolve({ available: false, reason: 'auth_failed' });
      }
    };

    script.onerror = () => {
      clearTimeout(timer);
      resolve({ available: false, reason: 'script_error' });
    };

    document.head.appendChild(script);
  });

  return googleMapsPromise;
};

export const searchLocationSuggestions = async (query) => {
  const trimmed = (query || '').trim();
  if (trimmed.length < 3) return [];

  try {
    const url = `https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&countrycodes=in&q=${encodeURIComponent(trimmed)}`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data)) return [];
    return data.map((item) => {
      const addr = item.address || {};
      return {
        label: item.display_name,
        lat: parseFloat(item.lat),
        lng: parseFloat(item.lon),
        parsed: {
          streetArea: addr.suburb || addr.neighbourhood || addr.road || addr.village || '',
          city: addr.city || addr.town || addr.village || addr.county || '',
          district: addr.state_district || addr.county || '',
          state: addr.state || 'Tamil Nadu',
          pincode: addr.postcode ? addr.postcode.replace(/\D/g, '').slice(0, 6) : ''
        }
      };
    });
  } catch {
    return [];
  }
};

export const reverseGeocodeOsm = async (lat, lng) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=json&addressdetails=1&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lng)}`,
      { signal: controller.signal, headers: { Accept: 'application/json' } }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = await res.json();
    if (data && data.address) {
      const addr = data.address;
      return {
        displayName: data.display_name || '',
        streetArea: addr.suburb || addr.neighbourhood || addr.road || addr.village || '',
        city: addr.city || addr.town || addr.village || addr.county || '',
        district: addr.state_district || addr.county || '',
        state: addr.state || 'Tamil Nadu',
        pincode: addr.postcode ? addr.postcode.replace(/\D/g, '').slice(0, 6) : ''
      };
    }
  } catch {
    clearTimeout(timer);
    return null;
  }
  return null;
};

/**
 * Queries real road-network driving geometry, distance (km), and ETA (minutes) via OSRM.
 * Never fabricates straight-line distances or mock travel times.
 */
export const fetchRoadRoute = async ({ startLat, startLng, endLat, endLng, signal } = {}) => {
  const nums = [startLat, startLng, endLat, endLng];
  if (nums.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
    return { ok: false, reason: 'Missing coordinates' };
  }

  const servers = [
    `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=full&geometries=geojson&steps=false`,
    `https://routing.openstreetmap.de/routed-car/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=full&geometries=geojson&steps=false`
  ];

  for (const url of servers) {
    if (signal?.aborted) return { ok: false, reason: 'Aborted' };
    const localController = new AbortController();
    const timer = setTimeout(() => localController.abort(), 6000);
    const onExternalAbort = () => localController.abort();
    if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

    try {
      const res = await fetch(url, { signal: localController.signal });
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
      if (!res.ok) continue;

      const data = await res.json();
      const route = data?.routes?.[0];
      const rawCoords = route?.geometry?.coordinates;
      if (data?.code === 'Ok' && Array.isArray(rawCoords) && rawCoords.length >= 2) {
        return {
          ok: true,
          coordinates: rawCoords.map((c) => [c[1], c[0]]),
          distanceKm: Math.round((route.distance / 1000) * 10) / 10,
          durationMins: Math.max(1, Math.round(route.duration / 60)),
          provider: 'OSRM Road Network'
        };
      }
    } catch {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onExternalAbort);
    }
  }

  return { ok: false, reason: 'Road route temporarily unavailable' };
};

export const LEAFLET_TILE_LAYERS = {
  street: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxZoom: 19,
    maxNativeZoom: 19,
    providerName: 'OpenStreetMap',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
  },
  satellite: {
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maxZoom: 19,
    maxNativeZoom: 18,
    providerName: 'Esri World Imagery',
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, Maxar, Earthstar Geographics'
  }
};

export const applyLeafletBaseLayer = (L, map, tileLayerRef, style = 'street', options = {}) => {
  if (!L || !map) return;
  const { onTileState } = options;
  const cfg = LEAFLET_TILE_LAYERS[style] || LEAFLET_TILE_LAYERS.street;

  if (tileLayerRef.current) {
    try {
      tileLayerRef.current.off?.();
      map.removeLayer(tileLayerRef.current);
    } catch {
      // ignore stale layer reference
    }
    tileLayerRef.current = null;
  }

  let loadedCount = 0;
  let errorCount = 0;
  const layer = L.tileLayer(cfg.url, {
    maxZoom: cfg.maxZoom,
    maxNativeZoom: cfg.maxNativeZoom,
    attribution: cfg.attribution
  });

  if (typeof onTileState === 'function') {
    onTileState({ status: 'loading', error: '', provider: cfg.providerName });
    layer.on('loading', () => {
      loadedCount = 0;
      errorCount = 0;
      onTileState({ status: 'loading', error: '', provider: cfg.providerName });
    });
    layer.on('tileload', () => {
      loadedCount += 1;
      onTileState({ status: 'loading', error: '', provider: cfg.providerName });
    });
    layer.on('tileerror', () => {
      errorCount += 1;
      if (loadedCount === 0 && errorCount >= 3) {
        onTileState({
          status: 'error',
          error: `${cfg.providerName} imagery is currently unavailable. Please retry or switch map view.`,
          provider: cfg.providerName
        });
      }
    });
    layer.on('load', () => {
      if (loadedCount === 0 && errorCount > 0) {
        onTileState({
          status: 'error',
          error: `${cfg.providerName} imagery is currently unavailable. Please retry or switch map view.`,
          provider: cfg.providerName
        });
      } else {
        onTileState({ status: 'ready', error: '', provider: cfg.providerName });
      }
    });
  }

  layer.addTo(map);
  layer.bringToBack?.();
  tileLayerRef.current = layer;
};

export const parseGoogleAddressComponents = (components = []) => {
  const get = (types) => {
    const comp = components.find((c) => types.some((t) => c.types.includes(t)));
    return comp ? comp.long_name : '';
  };

  return {
    streetArea: get(['sublocality_level_1', 'sublocality', 'route', 'neighborhood']),
    city: get(['locality', 'administrative_area_level_3']),
    district: get(['administrative_area_level_2']),
    state: get(['administrative_area_level_1']) || 'Tamil Nadu',
    pincode: get(['postal_code']).replace(/\D/g, '').slice(0, 6)
  };
};
