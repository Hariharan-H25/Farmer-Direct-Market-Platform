import { useEffect, useRef, useState, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Clock,
  ShieldCheck,
  Navigation,
  AlertCircle,
  WifiOff,
  LocateFixed,
  RefreshCw,
  MapPin,
  Store,
  Truck,
  Radio,
  Layers
} from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import { useLanguage } from '../context/LanguageContext';
import { loadGoogleMaps, fetchRoadRoute, applyLeafletBaseLayer } from '../utils/googleMaps';

const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const createSvgBadgeIcon = ({ bgColor, ringColor = '#ffffff', svgInner, label, pulse = false }) => {
  const pulseHtml = pulse
    ? `<span class="fc-gps-pulse" style="position:absolute;inset:-6px;border-radius:9999px;background:${bgColor};opacity:0.35;pointer-events:none;"></span>`
    : '';

  return L.divIcon({
    className: 'custom-leaflet-marker',
    html: `
      <div style="position:relative;display:flex;flex-direction:column;align-items:center;">
        <div style="position:relative;width:36px;height:36px;display:flex;align-items:center;justify-content:center;">
          ${pulseHtml}
          <div style="
            position:relative;
            background:${bgColor};
            width:36px;
            height:36px;
            border-radius:9999px;
            display:flex;
            align-items:center;
            justify-content:center;
            box-shadow:0 4px 12px rgba(15,23,42,0.38);
            border:2.5px solid ${ringColor};
            color:#ffffff;
          ">
            ${svgInner}
          </div>
        </div>
        <span style="
          margin-top:3px;
          padding:1px 6px;
          border-radius:9999px;
          background:rgba(15,23,42,0.88);
          color:#ffffff;
          font-size:10px;
          font-weight:700;
          letter-spacing:0.02em;
          white-space:nowrap;
          box-shadow:0 2px 6px rgba(0,0,0,0.3);
        ">${escapeHtml(label)}</span>
      </div>
    `,
    iconSize: [74, 54],
    iconAnchor: [37, 18],
    popupAnchor: [0, -20]
  });
};

const FARM_SVG =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>';
const DRIVER_SVG =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="1" y="3" width="15" height="13"/><polygon points="16 8 20 8 23 11 23 16 16 16 16 8"/><circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="18.5" r="2.5"/></svg>';
const HOME_SVG =
  '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>';

const formatAddressLine = (addr) => {
  if (!addr) return '';
  if (typeof addr === 'string') return addr;
  return [addr.houseFlat, addr.streetArea, addr.city, addr.district, addr.pincode]
    .filter(Boolean)
    .join(', ');
};

const DeliveryMap = ({
  pickupLocation,
  deliveryLocation,
  deliveryAddress,
  liveLocation,
  deliveryPerson,
  deliveryStatus,
  estimatedArrivalMinutes,
  onRefresh
}) => {
  const { theme } = useTheme();
  const { t } = useLanguage();
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const tileLayerRef = useRef(null);
  const markersRef = useRef({});
  const plannedPolylineRef = useRef(null);
  const activeHaloPolylineRef = useRef(null);
  const activePolylineRef = useRef(null);
  const googleMapRef = useRef(null);
  const googleDirectionsRef = useRef(null);
  const googleMarkersRef = useRef({});
  const lastOsrmRouteRef = useRef('');
  const latestPointsRef = useRef([]);

  const [mapEngine, setMapEngine] = useState('osm');
  const [mapStyle, setMapStyle] = useState('street'); // 'street' | 'satellite'
  const [tileState, setTileState] = useState({ status: 'idle', error: '', provider: 'OpenStreetMap' });
  const mapStyleRef = useRef('street');
  const appliedMapStyleRef = useRef(null);
  useEffect(() => {
    mapStyleRef.current = mapStyle;
  }, [mapStyle]);
  const [routeState, setRouteState] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'unavailable'
  const [routeInfo, setRouteInfo] = useState({ distanceKm: null, durationMins: null, legLabel: '' });
  const [nowTs, setNowTs] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);

  const pickupLat = typeof pickupLocation?.lat === 'number' && Number.isFinite(pickupLocation.lat) ? pickupLocation.lat : null;
  const pickupLng = typeof pickupLocation?.lng === 'number' && Number.isFinite(pickupLocation.lng) ? pickupLocation.lng : null;
  const pickupFarmName = pickupLocation?.farmName || '';
  const pickupAddressText =
    pickupLocation?.address || [pickupLocation?.district, pickupLocation?.state].filter(Boolean).join(', ');

  const deliveryLat =
    typeof deliveryLocation?.lat === 'number' && Number.isFinite(deliveryLocation.lat) ? deliveryLocation.lat : null;
  const deliveryLng =
    typeof deliveryLocation?.lng === 'number' && Number.isFinite(deliveryLocation.lng) ? deliveryLocation.lng : null;
  const deliveryAddressText = formatAddressLine(deliveryAddress);

  const liveLat = typeof liveLocation?.lat === 'number' && Number.isFinite(liveLocation.lat) ? liveLocation.lat : null;
  const liveLng = typeof liveLocation?.lng === 'number' && Number.isFinite(liveLocation.lng) ? liveLocation.lng : null;
  const liveSpeed = typeof liveLocation?.speed === 'number' && Number.isFinite(liveLocation.speed) ? liveLocation.speed : 0;

  const hasPickup = pickupLat !== null && pickupLng !== null;
  const hasDelivery = deliveryLat !== null && deliveryLng !== null;
  const hasLive = liveLat !== null && liveLng !== null;
  const hasAnyCoords = hasPickup || hasDelivery || hasLive;

  useEffect(() => {
    const interval = setInterval(() => setNowTs(Date.now()), 15000);
    return () => clearInterval(interval);
  }, []);

  const updatedAtMs = liveLocation?.updatedAt ? new Date(liveLocation.updatedAt).getTime() : null;
  const isLocationStale = Boolean(hasLive && updatedAtMs && nowTs - updatedAtMs > 120000);
  const secondsSinceUpdate =
    hasLive && updatedAtMs ? Math.max(0, Math.round((nowTs - updatedAtMs) / 1000)) : null;
  const minutesSinceUpdate = secondsSinceUpdate !== null ? Math.max(1, Math.round(secondsSinceUpdate / 60)) : null;
  const lastUpdatedTimeText =
    hasLive && updatedAtMs
      ? new Date(updatedAtMs).toLocaleTimeString('en-IN', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit'
        })
      : null;

  const fitMapToRelevantFeatures = useCallback((map, extraCoords = []) => {
    if (!map) return;
    const pts = [...latestPointsRef.current, ...extraCoords].filter(
      (pt) => Array.isArray(pt) && typeof pt[0] === 'number' && typeof pt[1] === 'number'
    );
    if (pts.length === 0) return;
    try {
      if (pts.length === 1) {
        map.setView(pts[0], 15, { animate: true });
      } else {
        map.fitBounds(L.latLngBounds(pts), { padding: [46, 46], maxZoom: 16 });
      }
    } catch {
      // ignore transient bounds fit error on hidden container
    }
  }, []);

  const handleRecenter = () => {
    if (mapEngine === 'google' && googleMapRef.current && window.google?.maps) {
      const gBounds = new window.google.maps.LatLngBounds();
      if (hasPickup) gBounds.extend({ lat: pickupLat, lng: pickupLng });
      if (hasDelivery) gBounds.extend({ lat: deliveryLat, lng: deliveryLng });
      if (hasLive) gBounds.extend({ lat: liveLat, lng: liveLng });
      if (hasAnyCoords) googleMapRef.current.fitBounds(gBounds);
      return;
    }

    if (mapInstanceRef.current) {
      const activeCoords = activePolylineRef.current ? activePolylineRef.current.getLatLngs().map((ll) => [ll.lat, ll.lng]) : [];
      const plannedCoords = plannedPolylineRef.current ? plannedPolylineRef.current.getLatLngs().map((ll) => [ll.lat, ll.lng]) : [];
      fitMapToRelevantFeatures(mapInstanceRef.current, [...activeCoords, ...plannedCoords]);
    }
  };

  const handleManualRefresh = async () => {
    if (!onRefresh || refreshing) return;
    setRefreshing(true);
    lastOsrmRouteRef.current = '';
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const containerEl = mapContainerRef.current;
    if (!containerEl) return;

    const dropoffLabel = t('dropoffAddress');
    const partnerLabel = deliveryPerson?.name || t('assignedPartner');
    const pickupLabel = pickupFarmName || t('pickupFarm');

    const renderMap = async () => {
      const gmaps = await loadGoogleMaps();
      if (cancelled || !containerEl) return;

      const centerLat = liveLat ?? pickupLat ?? deliveryLat ?? 11.341;
      const centerLng = liveLng ?? pickupLng ?? deliveryLng ?? 77.7172;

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
              label: 'P',
              title: pickupLabel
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
              label: 'D',
              title: deliveryAddressText || dropoffLabel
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
              label: 'G',
              title: partnerLabel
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

        const targetStop =
          deliveryStatus === 'Pickup Pending' && hasPickup
            ? { lat: pickupLat, lng: pickupLng }
            : hasDelivery
              ? { lat: deliveryLat, lng: deliveryLng }
              : null;
        const originStop = hasLive
          ? { lat: liveLat, lng: liveLng }
          : hasPickup
            ? { lat: pickupLat, lng: pickupLng }
            : null;

        if (originStop && targetStop && google.maps.DirectionsService) {
          setRouteState('loading');
          const directionsService = new google.maps.DirectionsService();
          directionsService.route(
            { origin: originStop, destination: targetStop, travelMode: google.maps.TravelMode.DRIVING },
            (res, status) => {
              if (cancelled) return;
              if (status === 'OK' && res?.routes?.[0]?.legs?.[0]) {
                googleDirectionsRef.current?.setDirections(res);
                const leg = res.routes[0].legs[0];
                setRouteInfo({
                  distanceKm: Math.round((leg.distance.value / 1000) * 10) / 10,
                  durationMins: Math.max(1, Math.round(leg.duration.value / 60)),
                  legLabel: hasLive && deliveryStatus === 'Pickup Pending' ? 'Driver → Pickup' : 'Road Route'
                });
                setRouteState('ready');
              } else {
                setRouteInfo({ distanceKm: null, durationMins: null, legLabel: '' });
                setRouteState('unavailable');
              }
            }
          );
        }
        return;
      }

      // OpenStreetMap + OSRM Road Routing Mode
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
          attributionControl: true
        });
        L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(mapInstanceRef.current);
      }

      const map = mapInstanceRef.current;

      if (!tileLayerRef.current) {
        applyLeafletBaseLayer(L, map, tileLayerRef, mapStyleRef.current, { onTileState: setTileState });
        appliedMapStyleRef.current = mapStyleRef.current;
      }

      const activeBounds = [];

      if (hasPickup) {
        const pos = [pickupLat, pickupLng];
        activeBounds.push(pos);
        const farmIcon = createSvgBadgeIcon({
          bgColor: '#0F5A32',
          svgInner: FARM_SVG,
          label: 'Pickup'
        });
        const farmPopup = `
          <div style="min-width:160px;font-family:system-ui,sans-serif;">
            <strong style="color:#0F5A32;">${escapeHtml(pickupLabel)}</strong><br/>
            <span style="font-size:11px;color:#475569;">${escapeHtml(pickupAddressText || 'Farm Pickup Point')}</span><br/>
            <span style="font-size:10px;color:#64748b;font-family:monospace;">${pickupLat.toFixed(5)}, ${pickupLng.toFixed(5)}</span>
          </div>
        `;
        if (markersRef.current.farm) {
          markersRef.current.farm.setLatLng(pos).setIcon(farmIcon).setPopupContent(farmPopup);
        } else {
          markersRef.current.farm = L.marker(pos, { icon: farmIcon, zIndexOffset: 200 })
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
        const homeIcon = createSvgBadgeIcon({
          bgColor: '#ea580c',
          svgInner: HOME_SVG,
          label: 'Dropoff'
        });
        const customerPopup = `
          <div style="min-width:170px;font-family:system-ui,sans-serif;">
            <strong style="color:#ea580c;">${escapeHtml(dropoffLabel)}</strong><br/>
            <span style="font-size:11px;color:#475569;">${escapeHtml(deliveryAddressText || 'Customer Destination')}</span><br/>
            <span style="font-size:10px;color:#64748b;font-family:monospace;">${deliveryLat.toFixed(5)}, ${deliveryLng.toFixed(5)}</span>
          </div>
        `;
        if (markersRef.current.customer) {
          markersRef.current.customer.setLatLng(pos).setIcon(homeIcon).setPopupContent(customerPopup);
        } else {
          markersRef.current.customer = L.marker(pos, { icon: homeIcon, zIndexOffset: 250 })
            .addTo(map)
            .bindPopup(customerPopup);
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

        const driverIcon = createSvgBadgeIcon({
          bgColor: isLocationStale ? '#d97706' : '#0284c7',
          ringColor: isLocationStale ? '#fef3c7' : '#ffffff',
          svgInner: DRIVER_SVG,
          label: isLocationStale ? 'GPS Paused' : 'Live GPS',
          pulse: !isLocationStale
        });

        const updatedLine = lastUpdatedTimeText ? `<br/><span>Updated: ${escapeHtml(lastUpdatedTimeText)}</span>` : '';
        const driverPopup = `
          <div style="min-width:170px;font-family:system-ui,sans-serif;">
            <strong style="color:#0284c7;">${escapeHtml(partnerLabel)}</strong><br/>
            <span style="font-size:11px;color:#475569;">Status: ${escapeHtml(deliveryStatus || 'Active')} • ${liveSpeed} km/h${updatedLine}</span><br/>
            <span style="font-size:10px;color:#64748b;font-family:monospace;">${liveLat.toFixed(5)}, ${liveLng.toFixed(5)}</span>
          </div>
        `;
        if (markersRef.current.driver) {
          markersRef.current.driver.setLatLng(pos).setIcon(driverIcon).setPopupContent(driverPopup);
        } else {
          markersRef.current.driver = L.marker(pos, { icon: driverIcon, zIndexOffset: 600 })
            .addTo(map)
            .bindPopup(driverPopup);
        }
      } else if (markersRef.current.driver) {
        map.removeLayer(markersRef.current.driver);
        delete markersRef.current.driver;
      }

      latestPointsRef.current = activeBounds;

      const isPickupLeg = Boolean(hasLive && deliveryStatus === 'Pickup Pending' && hasPickup);
      const activeOrigin = hasLive ? { lat: liveLat, lng: liveLng } : hasPickup ? { lat: pickupLat, lng: pickupLng } : null;
      const activeDest = isPickupLeg
        ? { lat: pickupLat, lng: pickupLng }
        : hasDelivery
          ? { lat: deliveryLat, lng: deliveryLng }
          : null;

      const routeKey = [
        hasPickup ? `${pickupLat.toFixed(5)},${pickupLng.toFixed(5)}` : 'none',
        hasDelivery ? `${deliveryLat.toFixed(5)},${deliveryLng.toFixed(5)}` : 'none',
        hasLive ? `${liveLat.toFixed(5)},${liveLng.toFixed(5)}` : 'none',
        deliveryStatus || ''
      ].join('|');

      if (activeOrigin && activeDest) {
        if (lastOsrmRouteRef.current !== routeKey) {
          lastOsrmRouteRef.current = routeKey;
          setRouteState('loading');

          const activePromise = fetchRoadRoute({
            startLat: activeOrigin.lat,
            startLng: activeOrigin.lng,
            endLat: activeDest.lat,
            endLng: activeDest.lng,
            signal: controller.signal
          });

          const needSeparatePlannedLeg = Boolean(hasLive && hasPickup && hasDelivery);
          const plannedPromise = needSeparatePlannedLeg
            ? fetchRoadRoute({
                startLat: pickupLat,
                startLng: pickupLng,
                endLat: deliveryLat,
                endLng: deliveryLng,
                signal: controller.signal
              })
            : Promise.resolve(null);

          const [activeRes, plannedRes] = await Promise.all([activePromise, plannedPromise]);
          if (cancelled || !mapInstanceRef.current) return;

          if (plannedRes?.ok) {
            if (plannedPolylineRef.current) {
              plannedPolylineRef.current.setLatLngs(plannedRes.coordinates);
            } else {
              plannedPolylineRef.current = L.polyline(plannedRes.coordinates, {
                color: '#64748b',
                weight: 4,
                opacity: 0.55,
                dashArray: '6, 8'
              }).addTo(map);
            }
          } else if (plannedPolylineRef.current) {
            map.removeLayer(plannedPolylineRef.current);
            plannedPolylineRef.current = null;
          }

          if (activeRes.ok) {
            const legColor = hasLive ? '#0284c7' : '#0F5A32';
            if (activeHaloPolylineRef.current) {
              activeHaloPolylineRef.current.setLatLngs(activeRes.coordinates);
            } else {
              activeHaloPolylineRef.current = L.polyline(activeRes.coordinates, {
                color: '#ffffff',
                weight: 8,
                opacity: 0.78,
                lineCap: 'round',
                lineJoin: 'round'
              }).addTo(map);
            }
            if (activePolylineRef.current) {
              activePolylineRef.current.setLatLngs(activeRes.coordinates);
              activePolylineRef.current.setStyle({ color: legColor });
              activePolylineRef.current.bringToFront?.();
            } else {
              activePolylineRef.current = L.polyline(activeRes.coordinates, {
                color: legColor,
                weight: 4.5,
                opacity: 0.96,
                lineCap: 'round',
                lineJoin: 'round'
              }).addTo(map);
            }

            setRouteInfo({
              distanceKm: activeRes.distanceKm,
              durationMins: activeRes.durationMins,
              legLabel: isPickupLeg ? 'Driver → Pickup Farm' : hasLive ? 'Driver → Customer' : 'Pickup → Customer'
            });
            setRouteState('ready');

            fitMapToRelevantFeatures(map, [
              ...activeRes.coordinates,
              ...(plannedRes?.ok ? plannedRes.coordinates : [])
            ]);
          } else {
            if (activeHaloPolylineRef.current) {
              map.removeLayer(activeHaloPolylineRef.current);
              activeHaloPolylineRef.current = null;
            }
            if (activePolylineRef.current) {
              map.removeLayer(activePolylineRef.current);
              activePolylineRef.current = null;
            }
            setRouteInfo({ distanceKm: null, durationMins: null, legLabel: '' });
            setRouteState('unavailable');
            fitMapToRelevantFeatures(map);
          }
        }
      } else {
        lastOsrmRouteRef.current = '';
        if (activeHaloPolylineRef.current) {
          map.removeLayer(activeHaloPolylineRef.current);
          activeHaloPolylineRef.current = null;
        }
        if (activePolylineRef.current) {
          map.removeLayer(activePolylineRef.current);
          activePolylineRef.current = null;
        }
        if (plannedPolylineRef.current) {
          map.removeLayer(plannedPolylineRef.current);
          plannedPolylineRef.current = null;
        }
        setRouteInfo({ distanceKm: null, durationMins: null, legLabel: '' });
        setRouteState('idle');
        fitMapToRelevantFeatures(map);
      }

      setTimeout(() => {
        if (mapInstanceRef.current) mapInstanceRef.current.invalidateSize();
      }, 150);
    };

    renderMap();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [
    pickupLat,
    pickupLng,
    pickupFarmName,
    pickupAddressText,
    deliveryLat,
    deliveryLng,
    deliveryAddressText,
    liveLat,
    liveLng,
    liveSpeed,
    deliveryPerson?.name,
    hasPickup,
    hasDelivery,
    hasLive,
    hasAnyCoords,
    deliveryStatus,
    t,
    isLocationStale,
    lastUpdatedTimeText,
    fitMapToRelevantFeatures
  ]);

  useEffect(() => {
    if (mapEngine === 'google' && googleMapRef.current) {
      googleMapRef.current.setMapTypeId(mapStyle === 'satellite' ? 'hybrid' : 'roadmap');
      return;
    }
    if (mapEngine === 'osm' && mapInstanceRef.current && appliedMapStyleRef.current !== mapStyle) {
      applyLeafletBaseLayer(L, mapInstanceRef.current, tileLayerRef, mapStyle, { onTileState: setTileState });
      appliedMapStyleRef.current = mapStyle;
    }
  }, [mapStyle, mapEngine]);

  // Recalculate dimensions cleanly after theme transitions without touching tile layers or markers
  useEffect(() => {
    if (mapEngine !== 'osm' || !mapInstanceRef.current) return;
    const id = requestAnimationFrame(() => {
      mapInstanceRef.current?.invalidateSize({ animate: false });
    });
    return () => cancelAnimationFrame(id);
  }, [theme, mapEngine]);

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
        appliedMapStyleRef.current = null;
        markersRef.current = {};
        plannedPolylineRef.current = null;
        activeHaloPolylineRef.current = null;
        activePolylineRef.current = null;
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

  const displayEta = routeState === 'ready' ? routeInfo.durationMins : estimatedArrivalMinutes;

  return (
    <div className="w-full rounded-2xl overflow-hidden border border-gray-200 dark:border-gray-800 bg-gray-100 dark:bg-gray-900 shadow-md">
      {/* Top Status & ETA Bar */}
      <div className="bg-slate-900 text-white p-3.5 px-4 flex flex-wrap items-center justify-between gap-2.5 text-xs">
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              !hasLive ? 'bg-slate-400' : isLocationStale ? 'bg-amber-400' : 'bg-emerald-400 animate-pulse'
            }`}
          />
          <span className="font-bold">
            {t('orderStatus')}: <span className="text-emerald-400">{t(deliveryStatus) || deliveryStatus || 'Active'}</span>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {routeState === 'loading' ? (
            <div className="flex items-center gap-1.5 font-semibold bg-slate-800 text-slate-200 px-3 py-1 rounded-lg">
              <Clock size={13} className="animate-spin" />
              <span>{t('routeCalculating')}</span>
            </div>
          ) : displayEta ? (
            <div className="flex items-center gap-1.5 font-bold bg-emerald-950 text-emerald-300 px-3 py-1 rounded-lg border border-emerald-800">
              <Clock size={14} />
              <span>
                {t('estimatedArrival')}: <strong className="text-white text-sm">{displayEta} mins</strong>
              </span>
            </div>
          ) : routeState === 'unavailable' ? (
            <div className="flex items-center gap-1.5 font-semibold bg-amber-950/70 text-amber-300 px-3 py-1 rounded-lg border border-amber-800">
              <AlertCircle size={13} />
              <span>{t('routeUnavailable')}</span>
            </div>
          ) : (
            <div className="text-gray-400 font-medium">{t('coordinatesNotice')}</div>
          )}

          {routeInfo.distanceKm !== null && (
            <div className="flex items-center gap-1.5 text-sky-300 bg-slate-800 px-2.5 py-1 rounded-lg font-semibold">
              <Navigation size={13} />
              <span>
                {routeInfo.distanceKm} km {routeInfo.legLabel ? `(${routeInfo.legLabel})` : t('roadRoute')}
              </span>
            </div>
          )}

          <div className="hidden md:flex items-center gap-1 text-gray-400 pl-1">
            <ShieldCheck size={14} className="text-emerald-400" />
            <span>{mapEngine === 'google' ? 'Google Maps Routing' : 'OpenStreetMap • OSRM'}</span>
          </div>
        </div>
      </div>

      {/* Location Summary Cards */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-gray-100 dark:divide-gray-800 text-xs">
        <div className="p-2.5 px-3.5 flex items-start gap-2">
          <Store size={15} className="text-[#0F5A32] dark:text-emerald-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="text-[10px] uppercase font-bold text-gray-400 block">{t('pickupFarm')}</span>
            <p className="font-bold text-gray-900 dark:text-white truncate">
              {pickupFarmName || 'Verified Farm Hub'}
            </p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
              {pickupAddressText || (hasPickup ? `${pickupLat.toFixed(4)}, ${pickupLng.toFixed(4)}` : 'Location pending')}
            </p>
          </div>
        </div>

        <div className="p-2.5 px-3.5 flex items-start gap-2">
          <Truck size={15} className={`shrink-0 mt-0.5 ${hasLive && !isLocationStale ? 'text-sky-600 dark:text-sky-400' : 'text-gray-400'}`} />
          <div className="min-w-0">
            <span className="text-[10px] uppercase font-bold text-gray-400 block">{t('assignedPartner')}</span>
            <p className="font-bold text-gray-900 dark:text-white truncate flex items-center gap-1.5">
              <span>{deliveryPerson?.name || (hasLive ? 'Active Delivery Rider' : 'Pending Live GPS')}</span>
              {hasLive && (
                <span className={`inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full font-bold ${
                  isLocationStale
                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    : 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                }`}>
                  <Radio size={10} /> {isLocationStale ? t('gpsSignalPaused') : t('gpsSignalLive')}
                </span>
              )}
            </p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
              {hasLive
                ? `${t('liveSpeedLabel')}: ${liveSpeed} km/h • ${t('lastUpdated')}: ${lastUpdatedTimeText} (${
                    secondsSinceUpdate !== null && secondsSinceUpdate < 60
                      ? t('justNow')
                      : `${minutesSinceUpdate}m ago`
                  })`
                : t('gpsSignalPending')}
            </p>
          </div>
        </div>

        <div className="p-2.5 px-3.5 flex items-start gap-2">
          <MapPin size={15} className="text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" />
          <div className="min-w-0">
            <span className="text-[10px] uppercase font-bold text-gray-400 block">{t('dropoffAddress')}</span>
            <p className="font-bold text-gray-900 dark:text-white truncate">
              {deliveryAddress?.recipientName || (hasDelivery ? 'Confirmed Destination' : 'Destination Pending')}
            </p>
            <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
              {deliveryAddressText || (hasDelivery ? `${deliveryLat.toFixed(4)}, ${deliveryLng.toFixed(4)}` : 'Coordinates unavailable')}
            </p>
          </div>
        </div>
      </div>

      {isLocationStale && (
        <div className="p-2.5 px-4 bg-amber-500/15 border-b border-amber-500/30 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300 font-medium">
          <WifiOff size={14} className="shrink-0 text-amber-500" />
          <span>
            Driver signal paused: Last location update was {minutesSinceUpdate} minutes ago ({lastUpdatedTimeText}). Showing last known GPS coordinates.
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

      {/* Map Viewport + Floating Layer / Recenter / Refresh Controls */}
      <div className={`relative ${theme === 'dark' ? 'fc-map-dark' : ''} ${mapStyle === 'satellite' ? 'fc-map-satellite' : ''}`}>
        {/* Keep React className on Leaflet target static so React never wipes Leaflet runtime classes */}
        <div
          ref={mapContainerRef}
          className="w-full h-[320px] sm:h-[400px] relative z-10"
        />

        {mapEngine === 'osm' && tileState.status === 'loading' && (
          <div className="pointer-events-none absolute bottom-10 left-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-gray-200 dark:border-gray-700 text-[11px] font-bold text-gray-700 dark:text-gray-200 shadow-sm">
            <RefreshCw size={11} className="animate-spin text-primary dark:text-emerald-400" />
            <span>{t('mapTilesLoading') || 'Loading map tiles...'}</span>
          </div>
        )}

        {mapEngine === 'osm' && tileState.status === 'error' && (
          <div
            role="alert"
            className="absolute bottom-10 left-3 right-3 sm:right-auto sm:max-w-sm z-20 flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-red-50/95 dark:bg-red-950/95 border border-red-200 dark:border-red-800 text-[11px] font-bold text-red-700 dark:text-red-300 shadow-md"
          >
            <span className="flex items-center gap-1.5">
              <AlertCircle size={14} className="shrink-0" />
              <span>{tileState.error || t('mapTilesError')}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                if (mapInstanceRef.current) {
                  applyLeafletBaseLayer(L, mapInstanceRef.current, tileLayerRef, mapStyle, { onTileState: setTileState });
                }
              }}
              className="px-2 py-1 rounded-lg bg-red-600 text-white hover:bg-red-700 cursor-pointer shrink-0"
            >
              {t('retryMapTiles') || 'Retry'}
            </button>
          </div>
        )}

        <div className="absolute top-3 right-3 left-14 z-20 flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 pointer-events-none">
          <div
            role="group"
            aria-label="Map layer switch"
            className="pointer-events-auto inline-flex items-center p-0.5 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-gray-200 dark:border-gray-700 shadow-md text-[11px] font-bold"
          >
            <button
              type="button"
              onClick={() => setMapStyle('street')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                mapStyle === 'street'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800'
              }`}
            >
              <Layers size={12} />
              <span>{t('mapStreetView') || 'Street'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMapStyle('satellite')}
              className={`px-2.5 py-1 rounded-lg cursor-pointer transition-colors ${
                mapStyle === 'satellite'
                  ? 'bg-primary text-white shadow-xs'
                  : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-slate-800'
              }`}
            >
              {t('mapSatelliteView') || 'Satellite'}
            </button>
          </div>

          {hasAnyCoords && (
            <button
              type="button"
              onClick={handleRecenter}
              title={t('recenterMap')}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 hover:bg-white dark:hover:bg-slate-800 text-gray-800 dark:text-gray-100 border border-gray-200 dark:border-gray-700 shadow-md text-[11px] font-bold cursor-pointer transition-colors"
            >
              <LocateFixed size={13} className="text-primary dark:text-emerald-400" />
              <span>{t('recenterMap')}</span>
            </button>
          )}

          {onRefresh && (
            <button
              type="button"
              onClick={handleManualRefresh}
              disabled={refreshing}
              title={t('refreshLocation')}
              className="pointer-events-auto inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-white/95 dark:bg-slate-900/95 hover:bg-white dark:hover:bg-slate-800 text-gray-800 dark:text-gray-100 border border-gray-200 dark:border-gray-700 shadow-md text-[11px] font-bold cursor-pointer transition-colors disabled:opacity-60"
            >
              <RefreshCw size={13} className={`text-sky-600 dark:text-sky-400 ${refreshing ? 'animate-spin' : ''}`} />
              <span>{t('refreshLocation')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Legend Footer */}
      <div className="bg-white dark:bg-gray-900 border-t border-gray-200 dark:border-gray-800 p-2.5 px-4 flex flex-wrap items-center justify-around gap-3 sm:gap-4 text-[11px] font-bold text-gray-700 dark:text-gray-300">
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-[#0F5A32] border border-white shadow-xs inline-block" /> {t('pickupFarm')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-[#0284c7] border border-white shadow-xs inline-block" /> {t('assignedPartner')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-3 h-3 rounded-full bg-[#ea580c] border border-white shadow-xs inline-block" /> {t('dropoffAddress')}
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-4 h-1 rounded-full bg-[#0F5A32] inline-block" /> {t('roadRoute')}
        </span>
      </div>
    </div>
  );
};

export default DeliveryMap;
