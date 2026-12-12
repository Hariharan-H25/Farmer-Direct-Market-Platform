import { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MapPin, Navigation, CheckCircle2, AlertCircle, Loader2, Search, LocateFixed, Layers } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import {
  loadGoogleMaps,
  searchLocationSuggestions,
  reverseGeocodeOsm,
  parseGoogleAddressComponents,
  applyLeafletBaseLayer
} from '../utils/googleMaps';

const createCustomerPinIcon = () => {
  return L.divIcon({
    className: 'custom-dropoff-pin',
    html: `
      <div style="
        background: #0F5A32;
        width: 40px;
        height: 40px;
        border-radius: 50% 50% 50% 0;
        transform: rotate(-45deg);
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 6px 16px rgba(0,0,0,0.4);
        border: 2px solid #ffffff;
      ">
        <span style="transform: rotate(45deg); font-size: 18px;">📍</span>
      </div>
    `,
    iconSize: [40, 40],
    iconAnchor: [20, 40],
    popupAnchor: [0, -40]
  });
};

const DEFAULT_LAT = 11.6643;
const DEFAULT_LNG = 78.146;

const AddressMapPicker = ({
  initialLocation,
  onLocationConfirmed,
  readOnly = false,
  savedAddressLabel = '',
  title = 'Pinpoint Delivery Destination on Map'
}) => {
  const { theme } = useTheme();
  const { t } = useLanguage();
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markerRef = useRef(null);
  const tileLayerRef = useRef(null);
  const googleMapRef = useRef(null);
  const googleMarkerRef = useRef(null);
  const searchInputRef = useRef(null);
  const onConfirmRef = useRef(onLocationConfirmed);
  useEffect(() => {
    onConfirmRef.current = onLocationConfirmed;
  }, [onLocationConfirmed]);

  const [mapEngine, setMapEngine] = useState('loading'); // 'google' | 'osm' | 'loading'
  const [mapStyle, setMapStyle] = useState('street'); // 'street' | 'satellite'
  const [tileState, setTileState] = useState({ status: 'idle', error: '', provider: 'OpenStreetMap' });
  const mapStyleRef = useRef('street');
  const appliedMapStyleRef = useRef(null);
  useEffect(() => {
    mapStyleRef.current = mapStyle;
  }, [mapStyle]);
  const [coordsOverride, setCoordsOverride] = useState(null);
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState('');
  const [confirmedState, setConfirmedState] = useState(null);
  const [reverseGeocoding, setReverseGeocoding] = useState(false);
  const [detectedAddress, setDetectedAddress] = useState(null);

  // Location Search / Autocomplete state (for OSM fallback & unified UX)
  const [searchQuery, setSearchQuery] = useState('');
  const [suggestions, setSuggestions] = useState([]);
  const [searching, setSearching] = useState(false);

  const hasInitial = Boolean(
    initialLocation && typeof initialLocation.lat === 'number' && typeof initialLocation.lng === 'number'
  );
  const currentCoords = coordsOverride || {
    lat: hasInitial ? Number(initialLocation.lat) : DEFAULT_LAT,
    lng: hasInitial ? Number(initialLocation.lng) : DEFAULT_LNG
  };
  const confirmed = confirmedState !== null ? confirmedState : hasInitial;

  const initConfigRef = useRef({
    lat: currentCoords.lat,
    lng: currentCoords.lng,
    hasInitial,
    savedAddressLabel,
    theme
  });

  const performReverseGeocode = useCallback(async (lat, lng, gmaps) => {
    setReverseGeocoding(true);
    try {
      if (gmaps?.maps?.Geocoder) {
        const geocoder = new gmaps.maps.Geocoder();
        const result = await new Promise((resolve) => {
          geocoder.geocode({ location: { lat, lng } }, (results, status) => {
            if (status === 'OK' && results?.[0]) {
              resolve(parseGoogleAddressComponents(results[0].address_components));
            } else {
              resolve(null);
            }
          });
        });
        if (result) {
          setDetectedAddress(result);
          return result;
        }
      }
      const osmParsed = await reverseGeocodeOsm(lat, lng);
      if (osmParsed) {
        setDetectedAddress(osmParsed);
        return osmParsed;
      }
    } catch {
      // ignore transient geocoding failure
    } finally {
      setReverseGeocoding(false);
    }
    return null;
  }, []);

  const updateMapPosition = useCallback((lat, lng, zoom = 15) => {
    if (googleMapRef.current && googleMarkerRef.current) {
      const pos = { lat, lng };
      googleMapRef.current.setCenter(pos);
      googleMapRef.current.setZoom(zoom);
      googleMarkerRef.current.setPosition(pos);
    }
    if (mapInstanceRef.current) {
      mapInstanceRef.current.setView([lat, lng], zoom);
      if (markerRef.current) {
        markerRef.current.setLatLng([lat, lng]);
      }
    }
  }, []);

  // Initialize Google Maps OR Leaflet/OSM
  useEffect(() => {
    let cancelled = false;
    const containerEl = mapContainerRef.current;
    if (!containerEl) return;

    const initMap = async () => {
      const initCfg = initConfigRef.current;
      const gmapsResult = await loadGoogleMaps();
      if (cancelled || !containerEl) return;

      if (gmapsResult.available && gmapsResult.google?.maps) {
        const google = gmapsResult.google;
        setMapEngine('google');

        const map = new google.maps.Map(containerEl, {
          center: { lat: initCfg.lat, lng: initCfg.lng },
          zoom: initCfg.hasInitial ? 15 : 11,
          mapTypeControl: false,
          streetViewControl: false,
          fullscreenControl: true
        });

        const marker = new google.maps.Marker({
          position: { lat: initCfg.lat, lng: initCfg.lng },
          map,
          draggable: !readOnly,
          title: initCfg.savedAddressLabel || 'Selected Location'
        });

        if (!readOnly) {
          marker.addListener('dragend', async () => {
            const pos = marker.getPosition();
            const lat = pos.lat();
            const lng = pos.lng();
            setCoordsOverride({ lat, lng });
            setConfirmedState(false);
            const addrData = await performReverseGeocode(lat, lng, google);
            if (onConfirmRef.current) onConfirmRef.current({ lat, lng }, addrData, false);
          });

          map.addListener('click', async (e) => {
            const lat = e.latLng.lat();
            const lng = e.latLng.lng();
            marker.setPosition({ lat, lng });
            setCoordsOverride({ lat, lng });
            setConfirmedState(false);
            const addrData = await performReverseGeocode(lat, lng, google);
            if (onConfirmRef.current) onConfirmRef.current({ lat, lng }, addrData, false);
          });

          if (searchInputRef.current && google.maps.places?.Autocomplete) {
            const autocomplete = new google.maps.places.Autocomplete(searchInputRef.current, {
              componentRestrictions: { country: 'in' },
              fields: ['geometry', 'address_components', 'formatted_address']
            });
            autocomplete.addListener('place_changed', () => {
              const place = autocomplete.getPlace();
              if (!place.geometry?.location) return;
              const lat = place.geometry.location.lat();
              const lng = place.geometry.location.lng();
              const parsed = parseGoogleAddressComponents(place.address_components || []);
              setCoordsOverride({ lat, lng });
              setDetectedAddress(parsed);
              setConfirmedState(true);
              setSearchQuery(place.formatted_address || '');
              updateMapPosition(lat, lng, 16);
              if (onConfirmRef.current) onConfirmRef.current({ lat, lng }, parsed, true);
            });
          }
        }

        googleMapRef.current = map;
        googleMarkerRef.current = marker;
        return;
      }

      // Fallback: OpenStreetMap + Leaflet
      setMapEngine('osm');
      if (containerEl._leaflet_id) {
        delete containerEl._leaflet_id;
      }

      const map = L.map(containerEl, {
        center: [initCfg.lat, initCfg.lng],
        zoom: initCfg.hasInitial ? 14 : 11,
        zoomControl: true,
        scrollWheelZoom: false,
        attributionControl: true
      });

      applyLeafletBaseLayer(L, map, tileLayerRef, mapStyleRef.current, { onTileState: setTileState });
      appliedMapStyleRef.current = mapStyleRef.current;
      L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

      const marker = L.marker([initCfg.lat, initCfg.lng], {
        icon: createCustomerPinIcon(),
        draggable: !readOnly
      }).addTo(map);

      if (!readOnly) {
        marker.on('dragend', async () => {
          const pos = marker.getLatLng();
          setCoordsOverride({ lat: pos.lat, lng: pos.lng });
          setConfirmedState(false);
          const addrData = await performReverseGeocode(pos.lat, pos.lng, null);
          if (onConfirmRef.current) onConfirmRef.current({ lat: pos.lat, lng: pos.lng }, addrData, false);
        });

        map.on('click', async (e) => {
          marker.setLatLng(e.latlng);
          setCoordsOverride({ lat: e.latlng.lat, lng: e.latlng.lng });
          setConfirmedState(false);
          const addrData = await performReverseGeocode(e.latlng.lat, e.latlng.lng, null);
          if (onConfirmRef.current) {
            onConfirmRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }, addrData, false);
          }
        });
      }

      markerRef.current = marker;
      mapInstanceRef.current = map;

      setTimeout(() => {
        if (mapInstanceRef.current) mapInstanceRef.current.invalidateSize();
      }, 200);
    };

    initMap();

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        tileLayerRef.current = null;
        appliedMapStyleRef.current = null;
      }
      if (containerEl._leaflet_id) {
        delete containerEl._leaflet_id;
      }
      googleMapRef.current = null;
      googleMarkerRef.current = null;
    };
  }, [readOnly, performReverseGeocode, updateMapPosition]);

  // Sync map view if initialLocation prop changes externally
  useEffect(() => {
    if (initialLocation && typeof initialLocation.lat === 'number' && typeof initialLocation.lng === 'number') {
      updateMapPosition(Number(initialLocation.lat), Number(initialLocation.lng), 14);
    }
  }, [initialLocation, updateMapPosition]);

  // Switch Leaflet Street/Satellite layer or Google Maps Type cleanly without tearing down on theme change
  useEffect(() => {
    if (mapEngine === 'google' && googleMapRef.current) {
      googleMapRef.current.setMapTypeId(mapStyle === 'satellite' ? 'hybrid' : 'roadmap');
      return;
    }
    if (mapEngine !== 'osm' || !mapInstanceRef.current) return;
    if (appliedMapStyleRef.current !== mapStyle) {
      applyLeafletBaseLayer(L, mapInstanceRef.current, tileLayerRef, mapStyle, { onTileState: setTileState });
      appliedMapStyleRef.current = mapStyle;
    }
  }, [mapEngine, mapStyle]);

  // Recalculate dimensions after theme transitions without reloading or removing existing tiles
  useEffect(() => {
    if (mapEngine !== 'osm' || !mapInstanceRef.current) return;
    const id = requestAnimationFrame(() => {
      mapInstanceRef.current?.invalidateSize({ animate: false });
    });
    return () => cancelAnimationFrame(id);
  }, [theme, mapEngine]);

  // Debounced OSM location autocomplete when not using Google Places Autocomplete
  useEffect(() => {
    if (readOnly || mapEngine === 'google') return;
    const trimmed = searchQuery.trim();
    if (trimmed.length < 3) {
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      const results = await searchLocationSuggestions(trimmed);
      setSuggestions(results);
      setSearching(false);
    }, 350);

    return () => clearTimeout(timer);
  }, [searchQuery, readOnly, mapEngine]);

  const handleSelectSuggestion = (item) => {
    setSuggestions([]);
    setSearchQuery(item.label);
    const coords = { lat: item.lat, lng: item.lng };
    setCoordsOverride(coords);
    setDetectedAddress(item.parsed);
    setConfirmedState(true);
    updateMapPosition(item.lat, item.lng, 15);
    if (onConfirmRef.current) {
      onConfirmRef.current(coords, item.parsed, true);
    }
  };

  const handleRequestGps = () => {
    setGpsError('');
    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported by your current browser.');
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setLocating(false);
        const { latitude, longitude } = pos.coords;
        const newCoords = { lat: latitude, lng: longitude };
        setCoordsOverride(newCoords);
        updateMapPosition(latitude, longitude, 15);

        const addrData = await performReverseGeocode(
          latitude,
          longitude,
          mapEngine === 'google' ? window.google : null
        );
        setConfirmedState(true);
        if (onConfirmRef.current) {
          onConfirmRef.current(newCoords, addrData, true);
        }
      },
      (err) => {
        setLocating(false);
        if (err.code === 1) {
          setGpsError('Location permission denied. Search for an address or drag/click the map marker manually.');
        } else if (err.code === 2) {
          setGpsError('GPS position unavailable. Please search or click on the map to select your location.');
        } else {
          setGpsError('GPS request timed out. Please search or click on the map.');
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  };

  const handleConfirmPin = async () => {
    let addr = detectedAddress;
    if (!addr) {
      addr = await performReverseGeocode(
        currentCoords.lat,
        currentCoords.lng,
        mapEngine === 'google' ? window.google : null
      );
    }
    setConfirmedState(true);
    if (onConfirmRef.current) {
      onConfirmRef.current(currentCoords, addr, true);
    }
  };

  return (
    <div className="space-y-3 bg-gray-50 dark:bg-gray-900/60 p-3.5 sm:p-4 rounded-2xl border border-gray-200 dark:border-gray-800">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div>
          <div className="flex items-center gap-1.5 text-xs font-black text-gray-900 dark:text-white">
            <MapPin size={16} className="text-primary dark:text-emerald-400" />
            <span>{title}</span>
          </div>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">
            {readOnly
              ? `Location confirmed at ${savedAddressLabel || 'saved destination'}`
              : 'Search address, use GPS, drag marker, or click on the map'}
          </p>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={handleRequestGps}
            disabled={locating}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer disabled:opacity-50 shrink-0"
          >
            {locating ? <Loader2 size={13} className="animate-spin" /> : <Navigation size={13} />}
            <span>{locating ? 'Locating...' : 'Use My Current Location'}</span>
          </button>
        )}
      </div>

      {/* Location Search & Autocomplete */}
      {!readOnly && (
        <div className="relative">
          <Search className="absolute left-3 top-2.5 text-gray-400" size={15} />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (e.target.value.trim().length < 3) setSuggestions([]);
            }}
            placeholder="Search street, area, town, or PIN code (e.g. Perundurai Road, Erode)..."
            className="w-full pl-9 pr-8 py-2 rounded-xl text-xs bg-white dark:bg-gray-950 border border-gray-200 dark:border-gray-700 text-gray-900 dark:text-white outline-none focus:border-primary"
          />
          {searching && <Loader2 size={14} className="animate-spin absolute right-3 top-2.5 text-primary" />}

          {suggestions.length > 0 && mapEngine !== 'google' && (
            <ul className="absolute left-0 right-0 top-full mt-1 z-30 bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl max-h-48 overflow-y-auto divide-y divide-gray-100 dark:divide-gray-800">
              {suggestions.map((item, idx) => (
                <li key={idx}>
                  <button
                    type="button"
                    onClick={() => handleSelectSuggestion(item)}
                    className="w-full text-left px-3 py-2 text-xs text-gray-700 dark:text-gray-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 flex items-start gap-2 cursor-pointer"
                  >
                    <MapPin size={13} className="text-primary shrink-0 mt-0.5" />
                    <span className="line-clamp-2">{item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {gpsError && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 p-2.5 rounded-xl text-xs flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0 text-amber-600" />
          <span>{gpsError}</span>
        </div>
      )}

      <div className={`relative rounded-xl overflow-hidden border border-gray-200 dark:border-gray-700 shadow-inner ${theme === 'dark' ? 'fc-map-dark' : ''} ${mapStyle === 'satellite' ? 'fc-map-satellite' : ''}`}>
        {/* Keep React className on Leaflet target static so React never wipes Leaflet runtime classes */}
        <div ref={mapContainerRef} className="h-56 sm:h-64 w-full z-10" />
        {mapEngine === 'osm' && tileState.status === 'loading' && (
          <div className="pointer-events-none absolute bottom-8 left-2.5 z-20 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-700 text-[10px] font-bold text-gray-700 dark:text-gray-200 shadow-sm">
            <Loader2 size={10} className="animate-spin text-primary dark:text-emerald-400" />
            <span>{t('mapTilesLoading') || 'Loading map tiles...'}</span>
          </div>
        )}
        {mapEngine === 'osm' && tileState.status === 'error' && (
          <div
            role="alert"
            className="absolute bottom-8 left-2.5 right-2.5 sm:right-auto sm:max-w-xs z-20 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-red-50/95 dark:bg-red-950/95 border border-red-200 dark:border-red-800 text-[10px] font-bold text-red-700 dark:text-red-300 shadow-md"
          >
            <span>{tileState.error || t('mapTilesError')}</span>
            <button
              type="button"
              onClick={() => {
                if (mapInstanceRef.current) {
                  applyLeafletBaseLayer(L, mapInstanceRef.current, tileLayerRef, mapStyle, { onTileState: setTileState });
                }
              }}
              className="px-2 py-0.5 rounded bg-red-600 text-white hover:bg-red-700 cursor-pointer shrink-0"
            >
              {t('retryMapTiles') || 'Retry'}
            </button>
          </div>
        )}
        <div className="absolute top-2.5 right-2.5 left-12 z-20 flex flex-wrap items-center justify-end gap-1.5 pointer-events-none">
          <div className="pointer-events-auto inline-flex items-center p-0.5 rounded-lg bg-white/95 dark:bg-gray-900/95 border border-gray-200 dark:border-gray-700 text-[10px] font-bold shadow-sm">
            <button
              type="button"
              onClick={() => setMapStyle('street')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                mapStyle === 'street' ? 'bg-primary text-white' : 'text-gray-600 dark:text-gray-300'
              }`}
            >
              <Layers size={11} />
              <span>{t('mapStreetView') || 'Street'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('satellite')}
              className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                mapStyle === 'satellite' ? 'bg-primary text-white' : 'text-gray-600 dark:text-gray-300'
              }`}
            >
              {t('mapSatelliteView') || 'Satellite'}
            </button>
          </div>
          <button
            type="button"
            onClick={() => updateMapPosition(currentCoords.lat, currentCoords.lng, 15)}
            title="Recenter Pin"
            className="pointer-events-auto inline-flex items-center gap-1 bg-white/95 dark:bg-gray-900/95 hover:bg-white dark:hover:bg-gray-800 backdrop-blur px-2.5 py-1 rounded-lg border border-gray-200 dark:border-gray-700 text-[10px] font-bold text-gray-700 dark:text-gray-200 shadow-sm cursor-pointer"
          >
            <LocateFixed size={12} className="text-primary dark:text-emerald-400" />
            <span>Recenter</span>
          </button>
        </div>
        <div className="hidden sm:block absolute bottom-6 right-2.5 z-20 bg-white/90 dark:bg-gray-900/90 backdrop-blur px-2 py-0.5 rounded-md border border-gray-200 dark:border-gray-700 text-[10px] font-bold text-gray-600 dark:text-gray-300 pointer-events-none">
          {mapEngine === 'google' ? 'Google Maps Interactive' : 'OpenStreetMap • Esri Imagery'}
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 text-xs">
        <div className="text-[11px] text-gray-500 dark:text-gray-400 font-mono">
          Lat: <strong>{currentCoords.lat.toFixed(5)}</strong>, Lng: <strong>{currentCoords.lng.toFixed(5)}</strong>
          {reverseGeocoding && <span className="ml-2 text-emerald-600 dark:text-emerald-400 animate-pulse">Resolving address...</span>}
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={handleConfirmPin}
            className={`inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              confirmed
                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                : 'bg-primary hover:bg-emerald-700 text-white shadow-md'
            }`}
          >
            <CheckCircle2 size={14} className={confirmed ? 'text-emerald-600 dark:text-emerald-400' : ''} />
            <span>{confirmed ? 'Location Pin Confirmed' : 'Confirm Pin Location'}</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default AddressMapPicker;
