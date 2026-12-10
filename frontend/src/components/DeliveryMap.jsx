import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Clock, ShieldCheck, Navigation, AlertCircle, WifiOff } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { loadGoogleMaps } from '../utils/googleMaps';

const calculateDirectDistanceKm = (lat1, lon1, lat2, lon2) => {
  if (typeof lat1 !== 'number' || typeof lon1 !== 'number' || typeof lat2 !== 'number' || typeof lon2 !== 'number') {
    return null;
  }
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
};

const createCustomIcon = (bgColor, emoji) => {
  return L.divIcon({
    className: 'custom-leaflet-marker',
    html: `
      <div style="
        background: ${bgColor};
        width: 36px;
        height: 36px;
        border-radius: 50%;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 4px 12px rgba(0,0,0,0.35);
        border: 2px solid #ffffff;
        font-size: 16px;
        user-select: none;
      ">
        ${emoji}
      </div>
    `,
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    popupAnchor: [0, -20]
  });
};

const farmIcon = createCustomIcon('#0F5A32', '🌾');
const driverIcon = createCustomIcon('#0284c7', '🛵');
const homeIcon = createCustomIcon('#ea580c', '📍');

const DeliveryMap = ({
  pickupLocation,
  deliveryLocation,
  liveLocation,
  deliveryStatus,
  estimatedArrivalMinutes
}) => {
  const { theme } = useTheme();
  const { t } = useLanguage();
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const markersRef = useRef({});
  const polylineRef = useRef(null);
  const googleMapRef = useRef(null);
  const googleDirectionsRef = useRef(null);
  const googleMarkersRef = useRef({});
  const lastOsrmRouteRef = useRef('');

  const [mapEngine, setMapEngine] = useState('osm');
  const [routeInfo, setRouteInfo] = useState({ distanceKm: null, durationMins: null });
  const [nowTs, setNowTs] = useState(() => Date.now());

  const pickupLat = typeof pickupLocation?.lat === 'number' && !isNaN(pickupLocation.lat) ? pickupLocation.lat : null;
  const pickupLng = typeof pickupLocation?.lng === 'number' && !isNaN(pickupLocation.lng) ? pickupLocation.lng : null;
  const pickupFarmName = pickupLocation?.farmName || '';
  const pickupAddress = pickupLocation?.address || '';
  const deliveryLat =
    typeof deliveryLocation?.lat === 'number' && !isNaN(deliveryLocation.lat) ? deliveryLocation.lat : null;
  const deliveryLng =
    typeof deliveryLocation?.lng === 'number' && !isNaN(deliveryLocation.lng) ? deliveryLocation.lng : null;
  const liveLat = typeof liveLocation?.lat === 'number' && !isNaN(liveLocation.lat) ? liveLocation.lat : null;
  const liveLng = typeof liveLocation?.lng === 'number' && !isNaN(liveLocation.lng) ? liveLocation.lng : null;
  const liveSpeed = liveLocation?.speed || 0;

  const hasPickup = pickupLat !== null && pickupLng !== null;
  const hasDelivery = deliveryLat !== null && deliveryLng !== null;
  const hasLive = liveLat !== null && liveLng !== null;
  const hasAnyCoords = hasPickup || hasDelivery || hasLive;

  useEffect(() => {
    const interval = setInterval(() => setNowTs(Date.now()), 30000);
    return () => clearInterval(interval);
  }, []);

  const updatedAtMs = liveLocation?.updatedAt ? new Date(liveLocation.updatedAt).getTime() : null;
  const isLocationStale = Boolean(hasLive && updatedAtMs && nowTs - updatedAtMs > 120000);
  const minutesSinceUpdate =
    hasLive && updatedAtMs ? Math.max(1, Math.round((nowTs - updatedAtMs) / 60000)) : null;

  useEffect(() => {
    let cancelled = false;
    const containerEl = mapContainerRef.current;
    if (!containerEl) return;

    const applyFallbackPolyline = (map, bounds, pLoc, dLoc, lLoc) => {
      const origin = lLoc || pLoc;
      if (origin && dLoc) {
        const directKm = calculateDirectDistanceKm(origin.lat, origin.lng, dLoc.lat, dLoc.lng);
        if (directKm !== null) {
          const roadDistance = Math.round(directKm * 1.25 * 10) / 10;
          const duration = Math.max(1, Math.round((roadDistance / 30) * 60));
          setRouteInfo({ distanceKm: roadDistance, durationMins: duration });
        }
      }
      if (bounds.length >= 2) {
        if (polylineRef.current) {
          polylineRef.current.setLatLngs(bounds);
        } else {
          polylineRef.current = L.polyline(bounds, {
            color: '#10b981',
            weight: 4,
            opacity: 0.8,
            dashArray: '8, 8'
          }).addTo(map);
        }
        try {
          map.fitBounds(L.latLngBounds(bounds), { padding: [40, 40] });
        } catch {
          // ignore bounds error on initial render
        }
      }
    };

    const renderMap = async () => {
      const gmaps = await loadGoogleMaps();
      if (cancelled || !containerEl) return;

      const centerLat = liveLat || pickupLat || deliveryLat || 11.1271;
      const centerLng = liveLng || pickupLng || deliveryLng || 78.6569;

      if (gmaps.available && gmaps.google?.maps) {
        const google = gmaps.google;
        setMapEngine('google');

        if (!googleMapRef.current) {
          googleMapRef.current = new google.maps.Map(containerEl, {
            center: { lat: centerLat, lng: centerLng },
            zoom: hasAnyCoords ? 12 : 7,
            mapTypeControl: false,
            streetViewControl: false
          });
          googleDirectionsRef.current = new google.maps.DirectionsRenderer({
            map: googleMapRef.current,
            suppressMarkers: true,
            polylineOptions: { strokeColor: '#0F5A32', strokeWeight: 5 }
          });
        }

        const gMap = googleMapRef.current;

        if (hasPickup) {
          const pos = { lat: pickupLat, lng: pickupLng };
          if (googleMarkersRef.current.farm) googleMarkersRef.current.farm.setPosition(pos);
          else {
            googleMarkersRef.current.farm = new google.maps.Marker({
              position: pos,
              map: gMap,
              label: '🌾',
              title: pickupFarmName || 'Farm Pickup'
            });
          }
        }

        if (hasDelivery) {
          const pos = { lat: deliveryLat, lng: deliveryLng };
          if (googleMarkersRef.current.customer) googleMarkersRef.current.customer.setPosition(pos);
          else {
            googleMarkersRef.current.customer = new google.maps.Marker({
              position: pos,
              map: gMap,
              label: '📍',
              title: 'Customer Delivery Location'
            });
          }
        }

        if (hasLive) {
          const pos = { lat: liveLat, lng: liveLng };
          if (googleMarkersRef.current.driver) googleMarkersRef.current.driver.setPosition(pos);
          else {
            googleMarkersRef.current.driver = new google.maps.Marker({
              position: pos,
              map: gMap,
              label: '🛵',
              title: 'Delivery Partner'
            });
          }
        } else if (googleMarkersRef.current.driver) {
          googleMarkersRef.current.driver.setMap(null);
          delete googleMarkersRef.current.driver;
        }

        const gBounds = new google.maps.LatLngBounds();
        if (hasPickup) gBounds.extend({ lat: pickupLat, lng: pickupLng });
        if (hasDelivery) gBounds.extend({ lat: deliveryLat, lng: deliveryLng });
        if (hasLive) gBounds.extend({ lat: liveLat, lng: liveLng });
        if (hasAnyCoords) gMap.fitBounds(gBounds);

        if (hasPickup && hasDelivery && google.maps.DirectionsService) {
          const directionsService = new google.maps.DirectionsService();
          const origin = hasLive
            ? { lat: liveLat, lng: liveLng }
            : { lat: pickupLat, lng: pickupLng };
          const destination = { lat: deliveryLat, lng: deliveryLng };

          directionsService.route(
            {
              origin,
              destination,
              travelMode: google.maps.TravelMode.DRIVING
            },
            (res, status) => {
              if (status === 'OK' && res?.routes?.[0]?.legs?.[0]) {
                googleDirectionsRef.current?.setDirections(res);
                const leg = res.routes[0].legs[0];
                setRouteInfo({
                  distanceKm: Math.round((leg.distance.value / 1000) * 10) / 10,
                  durationMins: Math.max(1, Math.round(leg.duration.value / 60))
                });
              }
            }
          );
        }
        return;
      }

      // OpenStreetMap + OSRM Route Mode
      setMapEngine('osm');
      if (containerEl._leaflet_id && !mapInstanceRef.current) {
        delete containerEl._leaflet_id;
      }

      if (!mapInstanceRef.current) {
        mapInstanceRef.current = L.map(containerEl, {
          center: [centerLat, centerLng],
          zoom: hasAnyCoords ? 12 : 7,
          zoomControl: true,
          scrollWheelZoom: false,
          attributionControl: false
        });
      }

      const map = mapInstanceRef.current;

      if (!tileLayerRef.current) {
        tileLayerRef.current = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          subdomains: 'abc'
        }).addTo(map);
      }

      const activeBounds = [];

      if (hasPickup) {
        const pos = [pickupLat, pickupLng];
        activeBounds.push(pos);
        const farmPopup = `<b>🌾 ${pickupFarmName || 'Farm Location'}</b><br/><small>${pickupAddress || 'Pickup Point'}</small>`;
        if (markersRef.current.farm) {
          markersRef.current.farm.setLatLng(pos).setPopupContent(farmPopup);
        } else {
          markersRef.current.farm = L.marker(pos, { icon: farmIcon })
            .addTo(map)
            .bindPopup(farmPopup);
        }
      } else if (markersRef.current.farm) {
        map.removeLayer(markersRef.current.farm);
        delete markersRef.current.farm;
      }

      if (hasDelivery) {
        const pos = [deliveryLat, deliveryLng];
        activeBounds.push(pos);
        if (markersRef.current.customer) {
          markersRef.current.customer.setLatLng(pos);
        } else {
          markersRef.current.customer = L.marker(pos, { icon: homeIcon })
            .addTo(map)
            .bindPopup(`<b>📍 ${dropoffLabel}</b><br/><small>Customer Destination</small>`);
        }
      } else if (markersRef.current.customer) {
        map.removeLayer(markersRef.current.customer);
        delete markersRef.current.customer;
      }

      if (hasLive) {
        const overlapsFarm =
          hasPickup &&
          Math.abs(liveLat - pickupLat) < 0.00025 &&
          Math.abs(liveLng - pickupLng) < 0.00025;
        const pos = overlapsFarm ? [liveLat + 0.00028, liveLng + 0.00028] : [liveLat, liveLng];
        activeBounds.push([liveLat, liveLng]);
        const staleNotice = isLocationStale
          ? `<br/><span style="color:#ea580c;font-weight:bold;">⚠️ Signal paused (${minutesSinceUpdate}m ago)</span>`
          : '';
        const content = `<b>🛵 ${partnerLabel}</b><br/>Speed: ${liveSpeed} km/h<br/>Status: ${deliveryStatus || 'Active'}${staleNotice}`;
        if (markersRef.current.driver) {
          markersRef.current.driver.setLatLng(pos).setPopupContent(content);
        } else {
          markersRef.current.driver = L.marker(pos, { icon: driverIcon, zIndexOffset: 500 })
            .addTo(map)
            .bindPopup(content);
        }
      } else if (markersRef.current.driver) {
        map.removeLayer(markersRef.current.driver);
        delete markersRef.current.driver;
      }

      const pickupPoint = hasPickup ? { lat: pickupLat, lng: pickupLng } : null;
      const deliveryPoint = hasDelivery ? { lat: deliveryLat, lng: deliveryLng } : null;
      const livePoint = hasLive ? { lat: liveLat, lng: liveLng } : null;

      if (hasPickup && hasDelivery) {
        const startLng = hasLive ? liveLng : pickupLng;
        const startLat = hasLive ? liveLat : pickupLat;
        const routeKey = `${startLat.toFixed(5)},${startLng.toFixed(5)}->${deliveryLat.toFixed(5)},${deliveryLng.toFixed(5)}`;

        if (lastOsrmRouteRef.current !== routeKey || !polylineRef.current) {
          lastOsrmRouteRef.current = routeKey;
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 3500);
          const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${deliveryLng},${deliveryLat}?overview=full&geometries=geojson`;

          fetch(osrmUrl, { signal: controller.signal })
            .then((res) => res.json())
            .then((data) => {
              clearTimeout(timeoutId);
              if (cancelled || !mapInstanceRef.current) return;
              if (data?.routes?.length > 0) {
                const route = data.routes[0];
                const distanceKm = Math.round((route.distance / 1000) * 10) / 10;
                const durationMins = Math.max(1, Math.round(route.duration / 60));
                setRouteInfo({ distanceKm, durationMins });

                const lineCoords = route.geometry.coordinates.map((coord) => [coord[1], coord[0]]);
                if (polylineRef.current) {
                  polylineRef.current.setLatLngs(lineCoords);
                } else {
                  polylineRef.current = L.polyline(lineCoords, {
                    color: '#10b981',
                    weight: 5,
                    opacity: 0.9
                  }).addTo(map);
                }

                try {
                  map.fitBounds(L.latLngBounds(lineCoords), { padding: [40, 40] });
                } catch {
                  // ignore
                }
              } else {
                applyFallbackPolyline(map, activeBounds, pickupPoint, deliveryPoint, livePoint);
              }
            })
            .catch(() => {
              clearTimeout(timeoutId);
              if (!cancelled && mapInstanceRef.current) {
                applyFallbackPolyline(map, activeBounds, pickupPoint, deliveryPoint, livePoint);
              }
            });
        }
      } else {
        lastOsrmRouteRef.current = '';
        if (polylineRef.current) {
          map.removeLayer(polylineRef.current);
          polylineRef.current = null;
        }
        setRouteInfo({ distanceKm: null, durationMins: null });
        if (activeBounds.length > 0) {
          try {
            if (activeBounds.length === 1) {
              map.setView(activeBounds[0], 14);
            } else {
              map.fitBounds(L.latLngBounds(activeBounds), { padding: [40, 40] });
            }
          } catch {
            // ignore
          }
        }
      }

      setTimeout(() => {
        if (mapInstanceRef.current) mapInstanceRef.current.invalidateSize();
      }, 150);
    };

    const dropoffLabel = t('dropoffAddress');
    const partnerLabel = t('assignedPartner');
    renderMap();

    return () => {
      cancelled = true;
    };
  }, [
    pickupLat,
    pickupLng,
    pickupFarmName,
    pickupAddress,
    deliveryLat,
    deliveryLng,
    liveLat,
    liveLng,
    liveSpeed,
    hasPickup,
    hasDelivery,
    hasLive,
    hasAnyCoords,
    deliveryStatus,
    t,
    isLocationStale,
    minutesSinceUpdate
  ]);

  useEffect(() => {
    const containerEl = mapContainerRef.current;
    let observer = null;
    if (containerEl && typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => {
        if (mapInstanceRef.current) {
          mapInstanceRef.current.invalidateSize();
        }
      });
      observer.observe(containerEl);
    }
    const t1 = setTimeout(() => {
      if (mapInstanceRef.current) mapInstanceRef.current.invalidateSize();
    }, 300);
    return () => {
      clearTimeout(t1);
      if (observer) observer.disconnect();
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        tileLayerRef.current = null;
        markersRef.current = {};
        polylineRef.current = null;
      }
      if (containerEl && containerEl._leaflet_id) {
        delete containerEl._leaflet_id;
      }
      lastOsrmRouteRef.current = '';
      googleMapRef.current = null;
      googleDirectionsRef.current = null;
      googleMarkersRef.current = {};
    };
  }, []);

  const displayEta = estimatedArrivalMinutes || routeInfo.durationMins;

  return (
    <div className="w-full rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-900 shadow-md">
      <div className="bg-slate-900 text-white p-3.5 px-4 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2">
          <span className={`w-2.5 h-2.5 rounded-full ${isLocationStale ? 'bg-amber-400' : 'bg-emerald-400'} animate-pulse`} />
          <span className="font-bold">
            {t('orderStatus')}: <span className="text-emerald-400">{t(deliveryStatus) || deliveryStatus || 'Active'}</span>
          </span>
        </div>

        {displayEta ? (
          <div className="flex items-center gap-1.5 font-bold bg-emerald-950 text-emerald-300 px-3 py-1 rounded-lg border border-emerald-800">
            <Clock size={14} />
            <span>
              {t('estimatedArrival')}: <strong className="text-white text-sm">{displayEta} mins</strong>
            </span>
          </div>
        ) : (
          <div className="text-gray-400 font-medium">{t('coordinatesNotice')}</div>
        )}

        {routeInfo.distanceKm && (
          <div className="flex items-center gap-1 text-emerald-300 bg-slate-800 px-2.5 py-1 rounded-lg">
            <Navigation size={13} />
            <span>{routeInfo.distanceKm} km route</span>
          </div>
        )}

        <div className="hidden sm:flex items-center gap-1 text-gray-400">
          <ShieldCheck size={14} className="text-emerald-400" />
          <span>{mapEngine === 'google' ? 'Google Maps Routing' : 'OpenStreetMap Logistics'}</span>
        </div>
      </div>

      {isLocationStale && (
        <div className="p-2.5 px-4 bg-amber-500/15 border-b border-amber-500/30 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300 font-medium">
          <WifiOff size={14} className="shrink-0 text-amber-500" />
          <span>
            Driver signal paused: Last location update was {minutesSinceUpdate} minutes ago. Showing last known coordinates.
          </span>
        </div>
      )}

      {!hasAnyCoords && (
        <div className="p-4 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/50 flex items-center gap-2.5 text-xs text-amber-800 dark:text-amber-300">
          <AlertCircle size={16} className="shrink-0 text-amber-600 dark:text-amber-400" />
          <span>
            GPS Coordinates Pending: Map routes and live driver tracking activate once pickup begins and location signal is broadcasted.
          </span>
        </div>
      )}

      <div
        ref={mapContainerRef}
        className={`w-full h-[320px] sm:h-[400px] relative z-10 ${theme === 'dark' ? 'fc-map-dark' : ''}`}
      />

      <div className="bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 p-2.5 px-4 flex flex-wrap items-center justify-around gap-4 text-[11px] font-bold text-gray-700 dark:text-gray-300">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-[#0F5A32] inline-block" /> 🌾 {t('pickupFarm')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-[#0284c7] inline-block" /> 🛵 {t('assignedPartner')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-[#ea580c] inline-block" /> 📍 {t('dropoffAddress')}
        </span>
      </div>
    </div>
  );
};

export default DeliveryMap;
