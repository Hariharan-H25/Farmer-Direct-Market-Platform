import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Truck, MapPin, CheckCircle, Navigation, AlertCircle, Loader2,
  Radio, MapPinOff, RefreshCw, Camera, XCircle, X, History, Upload
} from 'lucide-react';
import {
  fetchDeliveryOrders,
  acceptDeliveryOrder,
  rejectDeliveryOrder,
  updateDeliveryStatus,
  uploadDeliveryProof,
  updateDeliveryLiveLocation,
  resolveMediaUrl
} from '../api';
import { useAuth } from '../context/AuthContext';
import DeliveryMap from '../components/DeliveryMap';
import CameraCapture from '../components/CameraCapture';

const DeliveryDashboard = () => {
  const navigate = useNavigate();
  const { userResult, isAuthenticated } = useAuth();
  const userId = userResult?._id;
  const userRole = userResult?.role;

  const [assignedOrders, setAssignedOrders] = useState([]);
  const [availableOrders, setAvailableOrders] = useState([]);
  const [activeTab, setActiveTab] = useState('active'); // 'active' | 'available' | 'history'
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState('');
  const [gpsError, setGpsError] = useState('');
  const [selectedOrderForMap, setSelectedOrderForMap] = useState(null);

  // Delivery Proof Modal + Camera
  const [proofModalOrder, setProofModalOrder] = useState(null);
  const [proofFile, setProofFile] = useState(null);
  const [proofPreview, setProofPreview] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [proofCameraOpen, setProofCameraOpen] = useState(false);
  const [uploadingProof, setUploadingProof] = useState(false);

  // Live GPS Tracking
  const [broadcastingOrderId, setBroadcastingOrderId] = useState(null);
  const [broadcastCoords, setBroadcastCoords] = useState(null);
  const watchIdRef = useRef(null);
  const gpsHeartbeatRef = useRef(null);
  const hasReceivedFixRef = useRef(false);
  const lastLocationPostRef = useRef(0);
  const proofUrlRef = useRef(null);

  const loadOrders = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setLoading(true);
      const { data } = await fetchDeliveryOrders();
      const assigned = Array.isArray(data?.assigned) ? data.assigned : [];
      const available = Array.isArray(data?.available) ? data.available : [];
      setAssignedOrders(assigned);
      setAvailableOrders(available);
      setSelectedOrderForMap((prev) => {
        if (prev) {
          const fresh = assigned.find((o) => o._id === prev._id);
          if (fresh) return fresh;
        }
        return assigned.find((o) => !['Delivered', 'Cancelled'].includes(o.deliveryStatus)) || assigned[0] || null;
      });
    } catch (err) {
      if (showSpinner) {
        setError(err.response?.data?.message || 'Failed to load delivery assignments.');
      }
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !userId) {
      navigate('/delivery-login', { replace: true });
      return;
    }
    if (userRole !== 'delivery' && userRole !== 'admin') {
      navigate('/login', { replace: true });
      return;
    }

    const initTimer = setTimeout(() => loadOrders(true), 0);
    const refreshInterval = setInterval(() => loadOrders(false), 12000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(refreshInterval);
    };
  }, [userId, userRole, isAuthenticated, navigate, loadOrders]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (gpsHeartbeatRef.current) {
        clearInterval(gpsHeartbeatRef.current);
      }
      if (proofUrlRef.current) {
        URL.revokeObjectURL(proofUrlRef.current);
      }
    };
  }, []);

  const stopBroadcast = () => {
    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (gpsHeartbeatRef.current) {
      clearInterval(gpsHeartbeatRef.current);
      gpsHeartbeatRef.current = null;
    }
    hasReceivedFixRef.current = false;
    setBroadcastingOrderId(null);
    setBroadcastCoords(null);
  };

  const publishGpsPosition = async (orderId, position) => {
    const { latitude, longitude, speed, heading } = position.coords;
    const speedKmh = typeof speed === 'number' && Number.isFinite(speed) && speed >= 0 ? Math.round(speed * 3.6) : 0;
    const safeHeading = typeof heading === 'number' && Number.isFinite(heading) && heading >= 0 ? Math.round(heading) : 0;
    const updatedAt = new Date().toISOString();

    hasReceivedFixRef.current = true;
    setBroadcastCoords({
      lat: latitude,
      lng: longitude,
      speed: speedKmh,
      heading: safeHeading,
      updatedAt
    });
    setGpsError('');

    const now = Date.now();
    if (now - lastLocationPostRef.current < 4000) return;
    lastLocationPostRef.current = now;

    try {
      const { data } = await updateDeliveryLiveLocation(orderId, {
        lat: latitude,
        lng: longitude,
        speed: speedKmh,
        heading: safeHeading
      });
      if (data) {
        setSelectedOrderForMap((prev) =>
          prev && prev._id === orderId
            ? {
                ...prev,
                liveLocation: data.liveLocation || prev.liveLocation,
                estimatedArrivalMinutes: data.estimatedArrivalMinutes ?? prev.estimatedArrivalMinutes
              }
            : prev
        );
      }
    } catch (locErr) {
      if (locErr.response?.status === 400 || locErr.response?.status === 403) {
        setGpsError(locErr.response?.data?.message || 'GPS tracking stopped for this order.');
        stopBroadcast();
      }
    }
  };

  const toggleGpsBroadcast = (order) => {
    const orderId = order._id;
    setGpsError('');

    if (broadcastingOrderId === orderId) {
      stopBroadcast();
      return;
    }

    const activeStatuses = ['Pickup Pending', 'Picked Up', 'Out for Delivery'];
    if (!activeStatuses.includes(order.deliveryStatus)) {
      setGpsError(`GPS broadcast requires active delivery status (currently "${order.deliveryStatus}").`);
      return;
    }

    if (!navigator.geolocation) {
      setGpsError('Geolocation is not supported by your browser.');
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    if (gpsHeartbeatRef.current) {
      clearInterval(gpsHeartbeatRef.current);
    }

    lastLocationPostRef.current = 0;
    hasReceivedFixRef.current = false;
    setBroadcastingOrderId(orderId);
    const geoOptions = { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 };
    const handleGeoErr = (err) => {
      if (err.code === 1) {
        setGpsError('Location permission denied. Allow location access in browser settings to stream live GPS.');
        stopBroadcast();
        return;
      }
      if (hasReceivedFixRef.current) {
        setGpsError('GPS signal temporarily weak — keeping last fix and retrying automatically...');
        return;
      }
      setGpsError('GPS position currently unavailable. Check device location services.');
      stopBroadcast();
    };

    watchIdRef.current = navigator.geolocation.watchPosition(
      (position) => publishGpsPosition(orderId, position),
      handleGeoErr,
      geoOptions
    );
    // Heartbeat polls real device GPS if watchPosition stays idle on stationary/emulated devices
    gpsHeartbeatRef.current = setInterval(() => {
      navigator.geolocation.getCurrentPosition(
        (position) => publishGpsPosition(orderId, position),
        () => {},
        geoOptions
      );
    }, 6000);
  };

  const handleAccept = async (orderId) => {
    try {
      setActionLoading(true);
      await acceptDeliveryOrder(orderId);
      await loadOrders(false);
      setActiveTab('active');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to accept pickup.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleReject = async (orderId) => {
    const reason = window.prompt('Enter reason for declining this delivery assignment:', 'Too far / unavailable');
    if (reason === null) return;
    try {
      setActionLoading(true);
      await rejectDeliveryOrder(orderId, reason);
      await loadOrders(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to reject assignment.');
    } finally {
      setActionLoading(false);
    }
  };

  const handleStatusTransition = async (orderId, newStatus) => {
    try {
      setActionLoading(true);
      await updateDeliveryStatus(orderId, { status: newStatus });
      await loadOrders(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to update delivery status.');
    } finally {
      setActionLoading(false);
    }
  };

  const openProofModal = (order) => {
    setProofModalOrder(order);
    setProofFile(null);
    setProofPreview('');
    setProofNote('Handed over in good condition');
  };

  const handleProofFileSelect = (file, url) => {
    if (!file) return;
    if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) {
      setError('Delivery proof must be a JPG, PNG, or WEBP image under 5MB.');
      return;
    }
    const nextUrl = url || URL.createObjectURL(file);
    if (proofUrlRef.current && proofUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(proofUrlRef.current);
    }
    proofUrlRef.current = nextUrl;
    setProofFile(file);
    setProofPreview(nextUrl);
  };

  const handleUploadDeliveryProof = async (e) => {
    e.preventDefault();
    if (!proofModalOrder || !proofFile) {
      setError('Please capture or upload a delivery proof photo.');
      return;
    }

    setUploadingProof(true);
    try {
      const fd = new FormData();
      fd.append('proofImage', proofFile);
      if (proofNote.trim()) fd.append('note', proofNote.trim());
      if (broadcastCoords?.lat && broadcastCoords?.lng) {
        fd.append('lat', String(broadcastCoords.lat));
        fd.append('lng', String(broadcastCoords.lng));
      }

      await uploadDeliveryProof(proofModalOrder._id, fd);
      if (broadcastingOrderId === proofModalOrder._id) stopBroadcast();
      setProofModalOrder(null);
      setProofFile(null);
      setProofPreview('');
      await loadOrders(false);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to upload delivery proof.');
    } finally {
      setUploadingProof(false);
    }
  };

  const openNavigation = (lat, lng, address) => {
    if (typeof lat === 'number' && typeof lng === 'number' && !isNaN(lat) && !isNaN(lng)) {
      window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`, '_blank');
    } else {
      window.open(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address || 'Tamil Nadu')}`, '_blank');
    }
  };

  const activeDeliveries = assignedOrders.filter((o) => !['Delivered', 'Cancelled', 'Returned'].includes(o.deliveryStatus));
  const deliveryHistory = assignedOrders.filter((o) => ['Delivered', 'Cancelled', 'Returned'].includes(o.deliveryStatus));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 rounded-xl">
              <Truck size={24} />
            </span>
            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight">
              Delivery Logistics Hub
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
            Claim pickups, navigate routes, stream live GPS location, and capture camera proof upon delivery.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {broadcastingOrderId && (
            <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 px-3 py-1.5 rounded-full text-xs font-bold">
              <Radio size={14} className="animate-pulse text-emerald-500" />
              <span>Live GPS #{broadcastingOrderId.slice(-8).toUpperCase()}</span>
            </div>
          )}
          <Link to="/profile" className="px-3 py-2 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-700 dark:text-gray-200">
            My Vehicle Profile
          </Link>
          <button
            type="button"
            onClick={() => loadOrders(false)}
            className="p-2 rounded-xl border border-gray-200 dark:border-gray-800 hover:bg-gray-100 dark:hover:bg-gray-800 text-gray-600 dark:text-gray-300 cursor-pointer"
            title="Refresh orders"
          >
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {error && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 p-4 rounded-2xl text-red-700 dark:text-red-300 text-sm mb-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><AlertCircle size={18} /><span>{error}</span></div>
          <button onClick={() => setError('')} className="text-xs underline font-bold cursor-pointer">Dismiss</button>
        </div>
      )}

      {gpsError && (
        <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 p-4 rounded-2xl text-amber-800 dark:text-amber-300 text-xs mb-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><MapPinOff size={18} /><span>{gpsError}</span></div>
          <button onClick={() => setGpsError('')} className="text-xs underline font-bold cursor-pointer">Dismiss</button>
        </div>
      )}

      {/* Tabs */}
      <div className="flex border-b border-gray-200 dark:border-gray-800 mb-6 overflow-x-auto">
        <button
          onClick={() => setActiveTab('active')}
          className={`py-3 px-5 font-bold text-sm border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'active'
              ? 'border-primary text-primary dark:text-emerald-400 dark:border-emerald-400'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          Active Deliveries ({activeDeliveries.length})
        </button>
        <button
          onClick={() => setActiveTab('available')}
          className={`py-3 px-5 font-bold text-sm border-b-2 transition-colors whitespace-nowrap cursor-pointer ${
            activeTab === 'available'
              ? 'border-primary text-primary dark:text-emerald-400 dark:border-emerald-400'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          Available Pickups ({availableOrders.length})
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`py-3 px-5 font-bold text-sm border-b-2 transition-colors whitespace-nowrap flex items-center gap-1.5 cursor-pointer ${
            activeTab === 'history'
              ? 'border-primary text-primary dark:text-emerald-400 dark:border-emerald-400'
              : 'border-transparent text-gray-500 hover:text-gray-700'
          }`}
        >
          <History size={15} /> Delivery History ({deliveryHistory.length})
        </button>
      </div>

      {loading ? (
        <div className="py-20 flex flex-col items-center justify-center gap-3">
          <Loader2 className="animate-spin text-primary" size={36} />
          <p className="text-sm text-gray-500 font-medium">Loading delivery orders...</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-6 space-y-4">
            {activeTab === 'active' && activeDeliveries.length === 0 && (
              <div className="bg-white dark:bg-gray-900 p-8 rounded-2xl border border-gray-200 dark:border-gray-800 text-center space-y-3">
                <Truck size={36} className="text-gray-400 mx-auto" />
                <h3 className="font-bold text-base text-gray-800 dark:text-gray-200">No Active Assigned Deliveries</h3>
                <p className="text-xs text-gray-500">Check Available Pickups to claim ready farm orders.</p>
              </div>
            )}

            {activeTab === 'active' && activeDeliveries.map((order) => {
              const isOrderBroadcasting = broadcastingOrderId === order._id;
              return (
                <div
                  key={order._id}
                  onClick={() => setSelectedOrderForMap(order)}
                  className={`p-5 rounded-2xl border transition-all cursor-pointer bg-white dark:bg-gray-900 ${
                    selectedOrderForMap?._id === order._id
                      ? 'border-primary ring-2 ring-primary/20 dark:border-emerald-500'
                      : 'border-gray-200 dark:border-gray-800 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-800">
                    <div>
                      <span className="text-xs font-mono font-bold text-gray-400">Order #{order._id.slice(-8).toUpperCase()}</span>
                      <h4 className="font-black text-sm text-gray-900 dark:text-white mt-0.5">
                        ₹{order.totalAmount} &bull; {order.paymentMethod}
                      </h4>
                    </div>
                    <span className="px-2.5 py-1 rounded-full text-xs font-black uppercase bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                      {order.deliveryStatus}
                    </span>
                  </div>

                  <div className="py-3 space-y-3 text-xs">
                    <div className="flex items-start gap-2.5">
                      <MapPin size={16} className="text-[#0F5A32] shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-gray-700 dark:text-gray-300 block">
                          Pickup: {order.pickupLocation?.farmName || order.items?.[0]?.farmer?.farmName || 'Farm'}
                        </span>
                        <p className="text-gray-500 text-[11px]">
                          {order.pickupLocation?.address || `${order.pickupLocation?.district || ''}, ${order.pickupLocation?.state || ''}`}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openNavigation(order.pickupLocation?.lat, order.pickupLocation?.lng, order.pickupLocation?.address);
                          }}
                          className="text-[11px] font-bold text-primary dark:text-emerald-400 hover:underline inline-flex items-center gap-1 mt-1 cursor-pointer"
                        >
                          <Navigation size={11} /> Navigate to Farm
                        </button>
                      </div>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <MapPin size={16} className="text-[#ea580c] shrink-0 mt-0.5" />
                      <div>
                        <span className="font-bold text-gray-700 dark:text-gray-300 block">
                          Dropoff: {order.shippingAddress?.recipientName || order.customer?.name} ({order.shippingAddress?.mobileNumber || order.customer?.phone})
                        </span>
                        <p className="text-gray-500 text-[11px]">
                          {order.shippingAddress?.houseFlat} {order.shippingAddress?.streetArea}, {order.shippingAddress?.city} - {order.shippingAddress?.pincode}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openNavigation(order.shippingAddress?.location?.lat, order.shippingAddress?.location?.lng, order.shippingAddress?.address);
                          }}
                          className="text-[11px] font-bold text-amber-600 dark:text-amber-400 hover:underline inline-flex items-center gap-1 mt-1 cursor-pointer"
                        >
                          <Navigation size={11} /> Navigate to Customer
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleGpsBroadcast(order);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer ${
                        isOrderBroadcasting
                          ? 'bg-red-600 hover:bg-red-700 text-white'
                          : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200'
                      }`}
                    >
                      <Radio size={13} />
                      {isOrderBroadcasting ? 'Stop GPS' : 'Live GPS'}
                    </button>

                    <div className="flex flex-wrap gap-2">
                      {order.deliveryStatus === 'Pickup Pending' && (
                        <>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={(e) => { e.stopPropagation(); handleReject(order._id); }}
                            className="bg-red-50 text-red-700 hover:bg-red-100 px-3 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle size={13} /> Decline
                          </button>
                          <button
                            type="button"
                            disabled={actionLoading}
                            onClick={(e) => { e.stopPropagation(); handleStatusTransition(order._id, 'Picked Up'); }}
                            className="bg-primary hover:bg-[#0c4a29] text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                          >
                            Confirm Pickup &rarr;
                          </button>
                        </>
                      )}

                      {order.deliveryStatus === 'Picked Up' && (
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={(e) => { e.stopPropagation(); handleStatusTransition(order._id, 'Out for Delivery'); }}
                          className="bg-blue-600 hover:bg-blue-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold cursor-pointer"
                        >
                          Start Out for Delivery &rarr;
                        </button>
                      )}

                      {order.deliveryStatus === 'Out for Delivery' && (
                        <button
                          type="button"
                          disabled={actionLoading}
                          onClick={(e) => { e.stopPropagation(); openProofModal(order); }}
                          className="bg-green-600 hover:bg-green-700 text-white px-3.5 py-1.5 rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Camera size={14} /> Capture Proof &amp; Complete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {activeTab === 'available' && (
              availableOrders.length === 0 ? (
                <div className="bg-white dark:bg-gray-900 p-8 rounded-2xl border border-gray-200 dark:border-gray-800 text-center space-y-2">
                  <CheckCircle size={36} className="text-emerald-500 mx-auto" />
                  <h3 className="font-bold text-base text-gray-800 dark:text-gray-200">No Unassigned Pickups</h3>
                  <p className="text-xs text-gray-500">New ready pickups from farmers will appear here automatically.</p>
                </div>
              ) : (
                availableOrders.map((order) => (
                  <div key={order._id} className="p-5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-gray-400">
                        Pickup #{order._id.slice(-8).toUpperCase()} ({order.itemCount || 1} items)
                      </span>
                      <span className="font-black text-sm text-primary dark:text-emerald-400">₹{order.totalAmount}</span>
                    </div>
                    <div className="text-xs space-y-1">
                      <p className="font-bold text-gray-800 dark:text-gray-200">
                        Pickup Farm: {order.pickupSummary?.farmName || 'Local Farm'} ({order.pickupSummary?.district || 'Tamil Nadu'})
                      </p>
                      <p className="text-gray-500">
                        Dropoff Area: {order.dropoffSummary?.city || 'City'} {order.dropoffSummary?.pincode ? `- ${order.dropoffSummary.pincode}` : ''}
                      </p>
                      <p className="text-[11px] text-gray-400 italic">Exact customer contact is unlocked after you accept this pickup.</p>
                    </div>
                    <button
                      type="button"
                      disabled={actionLoading}
                      onClick={() => handleAccept(order._id)}
                      className="w-full bg-primary hover:bg-[#0c4a29] text-white py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle size={14} /> Accept &amp; Claim Pickup
                    </button>
                  </div>
                ))
              )
            )}

            {activeTab === 'history' && (
              deliveryHistory.length === 0 ? (
                <div className="bg-white dark:bg-gray-900 p-8 rounded-2xl border border-gray-200 dark:border-gray-800 text-center text-xs text-gray-500">
                  No completed or cancelled deliveries yet.
                </div>
              ) : (
                deliveryHistory.map((order) => (
                  <div
                    key={order._id}
                    onClick={() => setSelectedOrderForMap(order)}
                    className="p-5 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 space-y-3 cursor-pointer"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs font-bold text-gray-500">#{order._id.slice(-8).toUpperCase()}</span>
                      <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                        order.deliveryStatus === 'Delivered' ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-700'
                      }`}>
                        {order.deliveryStatus}
                      </span>
                    </div>
                    <p className="text-xs text-gray-600 dark:text-gray-300 font-bold">
                      {order.shippingAddress?.recipientName} • {order.shippingAddress?.city} • ₹{order.totalAmount}
                    </p>
                    {order.deliveryProof?.image && (
                      <div className="flex items-center gap-3 pt-2 border-t border-gray-100 dark:border-gray-800">
                        <img
                          src={resolveMediaUrl(order.deliveryProof.image)}
                          alt="Proof"
                          className="w-16 h-16 rounded-xl object-cover border border-gray-200 dark:border-gray-700"
                        />
                        <div className="text-xs">
                          <span className="font-bold text-emerald-600 dark:text-emerald-400 block">Proof Uploaded</span>
                          {order.deliveryProof.capturedAt && (
                            <span className="text-gray-400 block">{new Date(order.deliveryProof.capturedAt).toLocaleString('en-IN')}</span>
                          )}
                          {order.deliveryProof.note && <span className="text-gray-500">{order.deliveryProof.note}</span>}
                        </div>
                      </div>
                    )}
                  </div>
                ))
              )
            )}
          </div>

          <div className="lg:col-span-6 sticky top-20">
            {selectedOrderForMap ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-black text-sm text-gray-800 dark:text-gray-200">
                    Route Map: #{selectedOrderForMap._id.slice(-8).toUpperCase()}
                  </h3>
                  <span className="text-xs text-gray-400">Live Logistics Route &amp; ETA</span>
                </div>
                <DeliveryMap
                  pickupLocation={selectedOrderForMap.pickupLocation}
                  deliveryLocation={selectedOrderForMap.shippingAddress?.location}
                  deliveryAddress={selectedOrderForMap.shippingAddress}
                  liveLocation={
                    broadcastingOrderId === selectedOrderForMap._id && broadcastCoords
                      ? broadcastCoords
                      : selectedOrderForMap.liveLocation
                  }
                  deliveryPerson={userResult}
                  deliveryStatus={selectedOrderForMap.deliveryStatus}
                  estimatedArrivalMinutes={selectedOrderForMap.estimatedArrivalMinutes}
                  onRefresh={() => loadOrders(false)}
                />
              </div>
            ) : (
              <div className="h-64 rounded-2xl border border-dashed border-gray-300 dark:border-gray-800 flex items-center justify-center text-gray-400 text-xs">
                Select an assigned delivery order to view interactive map &amp; route
              </div>
            )}
          </div>
        </div>
      )}

      {/* Delivery Proof Upload Modal */}
      {proofModalOrder && (
        <div className="fixed inset-0 bg-black/75 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleUploadDeliveryProof}
            className="bg-white dark:bg-gray-900 rounded-3xl max-w-md w-full p-6 border border-gray-200 dark:border-gray-800 shadow-2xl space-y-4"
          >
            <div className="flex justify-between items-center border-b border-gray-100 dark:border-gray-800 pb-3">
              <div>
                <h3 className="font-black text-base text-gray-900 dark:text-white">Delivery Proof Photo</h3>
                <p className="text-xs text-gray-400">Order #{proofModalOrder._id.slice(-8).toUpperCase()}</p>
              </div>
              <button type="button" onClick={() => setProofModalOrder(null)} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
            </div>

            {proofPreview ? (
              <div className="rounded-2xl overflow-hidden bg-black aspect-video flex items-center justify-center">
                <img src={proofPreview} alt="Delivery proof preview" className="w-full h-full object-contain" />
              </div>
            ) : (
              <div className="p-6 border-2 border-dashed border-gray-300 dark:border-gray-700 rounded-2xl text-center text-xs text-gray-500">
                Capture or select a proof photo to confirm handover to {proofModalOrder.shippingAddress?.recipientName}.
              </div>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setProofCameraOpen(true)}
                className="flex-1 bg-primary hover:bg-[#0c4a29] text-white py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Camera size={15} /> {proofPreview ? 'Retake Camera Photo' : 'Capture Camera Photo'}
              </button>
              <label className="flex-1 border border-gray-300 dark:border-gray-700 text-gray-700 dark:text-gray-200 py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                <Upload size={15} /> Upload Photo
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleProofFileSelect(f);
                    e.target.value = '';
                  }}
                />
              </label>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-600 dark:text-gray-300 block mb-1">Delivery Note</label>
              <input
                type="text"
                value={proofNote}
                onChange={(e) => setProofNote(e.target.value)}
                placeholder="Handed to recipient at gate"
                className="input-field text-xs"
              />
            </div>

            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => setProofModalOrder(null)}
                className="px-4 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!proofFile || uploadingProof}
                className="flex-1 bg-green-600 hover:bg-green-700 disabled:opacity-40 text-white py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {uploadingProof ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle size={15} />}
                Upload Proof &amp; Mark Delivered
              </button>
            </div>
          </form>
        </div>
      )}

      <CameraCapture
        isOpen={proofCameraOpen}
        onClose={() => setProofCameraOpen(false)}
        onCapture={(file, url) => handleProofFileSelect(file, url)}
        title="Capture Delivery Proof"
        subtitle="Frame the delivered package cleanly"
        defaultFacingMode="environment"
      />
    </div>
  );
};

export default DeliveryDashboard;
