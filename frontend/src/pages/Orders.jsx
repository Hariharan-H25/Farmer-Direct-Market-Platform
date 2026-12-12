import { useState, useEffect, useCallback, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Package, Clock, CheckCircle2, Truck, ShoppingBag, FileText, ArrowRight,
  X, Phone, XCircle, RotateCcw, Star, Camera, Loader2, CreditCard, Printer
} from 'lucide-react';
import {
  fetchBuyerOrders,
  fetchOrderInvoice,
  fetchOrderTracking,
  createRazorpayOrder,
  cancelOrder,
  requestReturn,
  resolveMediaUrl
} from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import DeliveryMap from '../components/DeliveryMap';
import PaymentGatewayModal from '../components/PaymentGatewayModal';
import socket from '../socket';

const CANCELLABLE_STATUSES = ['Pending', 'Confirmed', 'Farmer Preparing', 'Pickup Pending'];

const Orders = () => {
  const { t } = useLanguage();
  const { userResult, isAuthenticated } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const autoTrackId = searchParams.get('track');
  const autoOpenedTrackRef = useRef(null);

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [trackingOrder, setTrackingOrder] = useState(null);
  const [loadingTracking, setLoadingTracking] = useState(false);

  // Action modal state (cancel / return / retry payment / tab)
  const [activeView, setActiveView] = useState('orders'); // 'orders' | 'payments'
  const [actionBusyId, setActionBusyId] = useState(null);
  const [returnModalOrder, setReturnModalOrder] = useState(null);
  const [returnReason, setReturnReason] = useState('');
  const [retryingOrder, setRetryingOrder] = useState(null);
  const [retryGatewaySession, setRetryGatewaySession] = useState(null);

  const userId = userResult?._id || userResult?.id;

  const loadOrders = useCallback(async () => {
    try {
      setLoading(true);
      setFetchError('');
      const { data } = await fetchBuyerOrders();
      setOrders(Array.isArray(data) ? data : []);
    } catch (err) {
      setFetchError(err.response?.data?.message || 'Unable to load orders at this time.');
      setOrders([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }

    const initTimer = setTimeout(loadOrders, 0);

    if (userId) {
      socket.emit('join_user_room', userId);
    }

    const handleLocationUpdate = (payload) => {
      setTrackingOrder((prev) => {
        if (prev && prev.orderId === payload.orderId) {
          return {
            ...prev,
            liveLocation: payload.liveLocation,
            estimatedArrivalMinutes: payload.estimatedArrivalMinutes,
            deliveryStatus: payload.deliveryStatus || prev.deliveryStatus
          };
        }
        return prev;
      });
    };

    const handleStatusUpdate = (updatedOrder) => {
      setOrders((prev) => prev.map((o) => (o._id === updatedOrder._id ? updatedOrder : o)));
      setTrackingOrder((prev) => {
        if (prev && prev.orderId === updatedOrder._id) {
          return {
            ...prev,
            deliveryStatus: updatedOrder.deliveryStatus,
            deliveryProof: updatedOrder.deliveryProof || prev.deliveryProof,
            statusHistory: updatedOrder.statusHistory
          };
        }
        return prev;
      });
    };

    socket.on('delivery_location_update', handleLocationUpdate);
    socket.on('order_status_updated', handleStatusUpdate);

    return () => {
      clearTimeout(initTimer);
      socket.off('delivery_location_update', handleLocationUpdate);
      socket.off('order_status_updated', handleStatusUpdate);
    };
  }, [userId, isAuthenticated, navigate, loadOrders]);

  // Live polling while tracking modal is open for active deliveries
  useEffect(() => {
    if (!trackingOrder?.orderId) return;
    if (['Delivered', 'Cancelled', 'Returned'].includes(trackingOrder.deliveryStatus)) return;

    const interval = setInterval(async () => {
      try {
        const { data } = await fetchOrderTracking(trackingOrder.orderId);
        if (data) {
          setTrackingOrder((prev) => (prev ? { ...prev, ...data } : data));
        }
      } catch {
        // ignore transient poll failures
      }
    }, 5000);

    return () => clearInterval(interval);
  }, [trackingOrder?.orderId, trackingOrder?.deliveryStatus]);

  const handleTrackOrder = useCallback(async (orderId) => {
    setLoadingTracking(true);
    try {
      const { data } = await fetchOrderTracking(orderId);
      setTrackingOrder(data);
    } catch {
      const ord = orders.find((o) => (o._id || o.id) === orderId);
      if (ord) {
        setTrackingOrder({
          orderId: ord._id || ord.id,
          deliveryStatus: ord.deliveryStatus || 'Pending',
          totalAmount: ord.totalAmount,
          shippingAddress: ord.shippingAddress,
          pickupLocation: ord.pickupLocation,
          liveLocation: ord.liveLocation,
          estimatedArrivalMinutes: ord.estimatedArrivalMinutes,
          deliveryPerson: ord.deliveryPerson,
          deliveryProof: ord.deliveryProof,
          statusHistory: ord.statusHistory || []
        });
      }
    } finally {
      setLoadingTracking(false);
    }
  }, [orders]);

  useEffect(() => {
    if (!autoTrackId || !isAuthenticated || autoOpenedTrackRef.current === autoTrackId) return;
    autoOpenedTrackRef.current = autoTrackId;
    const t = setTimeout(() => {
      handleTrackOrder(autoTrackId);
    }, 0);
    return () => clearTimeout(t);
  }, [autoTrackId, isAuthenticated, handleTrackOrder]);

  const handleViewInvoice = async (orderId) => {
    try {
      const { data } = await fetchOrderInvoice(orderId);
      setSelectedInvoice(data);
    } catch {
      const ord = orders.find((o) => (o._id || o.id) === orderId);
      if (ord) {
        setSelectedInvoice({
          invoiceNumber: `INV-${(ord._id || ord.id).slice(-8).toUpperCase()}`,
          invoiceDate: ord.createdAt || new Date(),
          platform: {
            name: 'FarmConnect Direct Market',
            address: 'Tamil Nadu, India',
            gstin: 'Direct Farmer Sale'
          },
          customer: {
            name: userResult?.name || ord.shippingAddress?.recipientName || 'Customer',
            phone: ord.shippingAddress?.phone || ord.shippingAddress?.mobileNumber || 'N/A',
            shippingAddress: ord.shippingAddress
          },
          items: ord.items || [],
          summary: {
            subtotal: ord.totalAmount,
            deliveryFee: 0,
            totalAmount: ord.totalAmount,
            paymentMethod: ord.paymentMethod || 'COD',
            paymentStatus: ord.paymentStatus || 'Pending'
          }
        });
      }
    }
  };

  const handleCancelOrder = async (orderId) => {
    const reason = window.prompt('Optional reason for cancelling this order:', 'Changed my mind');
    if (reason === null) return;
    setActionBusyId(orderId);
    try {
      const { data } = await cancelOrder(orderId, reason);
      setOrders((prev) => prev.map((o) => (o._id === orderId ? data : o)));
    } catch (err) {
      setFetchError(err.response?.data?.message || 'Unable to cancel order.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRequestReturnSubmit = async (e) => {
    e.preventDefault();
    if (!returnModalOrder?._id) return;
    setActionBusyId(returnModalOrder._id);
    try {
      const { data } = await requestReturn(returnModalOrder._id, {
        returnReason: returnReason.trim() || 'Return requested by buyer'
      });
      setOrders((prev) => prev.map((o) => (o._id === returnModalOrder._id ? data : o)));
      setReturnModalOrder(null);
      setReturnReason('');
    } catch (err) {
      setFetchError(err.response?.data?.message || 'Unable to submit return request.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRetryPayment = async (order) => {
    setActionBusyId(order._id);
    setFetchError('');
    try {
      const { data: rzOrder } = await createRazorpayOrder({
        amount: order.totalAmount,
        order_id: order._id
      });
      setRetryingOrder(order);
      setRetryGatewaySession(rzOrder);
    } catch (err) {
      setFetchError(err.response?.data?.message || 'Unable to initiate online payment retry.');
    } finally {
      setActionBusyId(null);
    }
  };

  const getStatusBadge = (status) => {
    const s = (status || 'Pending').toLowerCase();
    if (s === 'delivered') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300">
          <CheckCircle2 size={12} /> Delivered
        </span>
      );
    }
    if (s === 'cancelled' || s === 'returned') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300">
          <XCircle size={12} /> {status}
        </span>
      );
    }
    if (['out for delivery', 'picked up', 'shipped', 'pickup pending'].includes(s)) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300">
          <Truck size={12} /> {status}
        </span>
      );
    }
    if (['confirmed', 'farmer preparing', 'processing'].includes(s)) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300">
          <Clock size={12} /> {status}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-gray-100 text-gray-800 dark:bg-gray-800 dark:text-gray-300">
        <Clock size={12} /> {status || 'Pending'}
      </span>
    );
  };

  const getStepperPercent = (status) => {
    switch (status) {
      case 'Delivered': return '100%';
      case 'Out for Delivery': return '82%';
      case 'Picked Up':
      case 'Shipped': return '65%';
      case 'Pickup Pending': return '48%';
      case 'Farmer Preparing':
      case 'Confirmed': return '30%';
      default: return '15%';
    }
  };

  if (!isAuthenticated) return null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white tracking-tight flex items-center gap-2">
            <Package className="text-primary dark:text-emerald-400" /> {t('myOrders')}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            Track live delivery GPS, view invoices, manage returns, and inspect your payment history.
          </p>
        </div>
        <Link
          to="/products"
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-primary dark:text-emerald-400 hover:underline"
        >
          Continue Shopping <ArrowRight size={15} />
        </Link>
      </div>

      {/* View Tabs: Orders vs Payment History */}
      <div className="flex items-center gap-2 mb-6 border-b border-gray-200 dark:border-gray-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveView('orders')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeView === 'orders'
              ? 'bg-primary text-white shadow-sm'
              : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700'
          }`}
        >
          <Package size={14} /> Orders ({orders.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveView('payments')}
          className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeView === 'payments'
              ? 'bg-primary text-white shadow-sm'
              : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700'
          }`}
        >
          <CreditCard size={14} /> Payment History ({orders.length})
        </button>
      </div>

      {fetchError && (
        <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-600 dark:text-red-400 p-4 rounded-2xl mb-6 text-sm flex items-center justify-between">
          <span>{fetchError}</span>
          <button onClick={loadOrders} className="text-xs font-bold underline cursor-pointer">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="bg-white dark:bg-gray-800 rounded-2xl p-6 border border-gray-100 dark:border-gray-700 animate-pulse h-32" />
          ))}
        </div>
      ) : activeView === 'payments' ? (
        orders.length === 0 ? (
          <div className="bg-white dark:bg-gray-800 rounded-3xl p-12 text-center border border-gray-200 dark:border-gray-700 max-w-md mx-auto space-y-4">
            <CreditCard size={36} className="text-gray-400 mx-auto" />
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">No Payment Records Yet</h2>
            <p className="text-xs text-gray-500">Completed and pending payment transactions will appear here.</p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-200 dark:border-gray-700">
                <span className="text-[11px] font-bold uppercase text-gray-400 block">Total Paid</span>
                <span className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                  ₹{orders.filter((o) => o.paymentStatus === 'Completed' && !['Cancelled', 'Returned'].includes(o.deliveryStatus)).reduce((s, o) => s + (o.totalAmount || 0), 0)}
                </span>
              </div>
              <div className="bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-200 dark:border-gray-700">
                <span className="text-[11px] font-bold uppercase text-gray-400 block">Pending / Failed</span>
                <span className="text-2xl font-black text-amber-600 dark:text-amber-400">
                  ₹{orders.filter((o) => ['Pending', 'Failed'].includes(o.paymentStatus || 'Pending') && !['Cancelled', 'Returned'].includes(o.deliveryStatus)).reduce((s, o) => s + (o.totalAmount || 0), 0)}
                </span>
              </div>
              <div className="bg-white dark:bg-gray-800 p-4 rounded-2xl border border-gray-200 dark:border-gray-700">
                <span className="text-[11px] font-bold uppercase text-gray-400 block">Transactions</span>
                <span className="text-2xl font-black text-gray-900 dark:text-white">{orders.length}</span>
              </div>
            </div>

            <div className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-gray-50 dark:bg-gray-900 text-gray-400 font-bold uppercase">
                  <tr>
                    <th className="p-3.5">Order</th>
                    <th className="p-3.5">Date</th>
                    <th className="p-3.5">Method</th>
                    <th className="p-3.5">Transaction Ref</th>
                    <th className="p-3.5">Status</th>
                    <th className="p-3.5 text-right">Amount</th>
                    <th className="p-3.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {orders.map((ord) => {
                    const canRetry =
                      ord.paymentMethod === 'Online' &&
                      ['Pending', 'Failed'].includes(ord.paymentStatus || 'Pending') &&
                      !['Cancelled', 'Returned'].includes(ord.deliveryStatus);
                    return (
                      <tr key={ord._id}>
                        <td className="p-3.5 font-mono font-bold">#{ord._id.slice(-8).toUpperCase()}</td>
                        <td className="p-3.5 text-gray-500">{ord.createdAt ? new Date(ord.createdAt).toLocaleDateString('en-IN') : '-'}</td>
                        <td className="p-3.5 font-semibold">{ord.paymentMethod || 'COD'}</td>
                        <td className="p-3.5 font-mono text-[11px] text-gray-500">
                          {ord.refundDetails?.refundId || ord.razorpayPaymentId || ord.razorpayOrderId || '—'}
                        </td>
                        <td className="p-3.5">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            ord.paymentStatus === 'Completed'
                              ? 'bg-green-100 text-green-800 dark:bg-green-950 dark:text-green-300'
                              : ord.paymentStatus === 'Refunded'
                                ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                                : ord.paymentStatus === 'Failed'
                                  ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                          }`}>
                            {ord.paymentStatus || 'Pending'}
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-black text-gray-900 dark:text-white">₹{ord.totalAmount}</td>
                        <td className="p-3.5 text-right space-x-2">
                          {canRetry && (
                            <button
                              type="button"
                              onClick={() => handleRetryPayment(ord)}
                              disabled={actionBusyId === ord._id}
                              className="px-2.5 py-1 bg-emerald-600 text-white rounded-lg font-bold cursor-pointer disabled:opacity-50"
                            >
                              Pay Now
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleViewInvoice(ord._id)}
                            className="text-primary dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                          >
                            Invoice
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : orders.length > 0 ? (
        <div className="space-y-4">
          {orders.map((order) => {
            const orderId = order._id || order.id;
            const status = order.deliveryStatus || 'Pending';
            const canCancel = CANCELLABLE_STATUSES.includes(status);
            const canReturn = status === 'Delivered';
            const dateStr = order.createdAt
              ? new Date(order.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })
              : 'Recent';

            return (
              <div
                key={orderId}
                className="bg-white dark:bg-gray-800 rounded-2xl border border-gray-200 dark:border-gray-700/80 shadow-sm overflow-hidden"
              >
                <div className="px-5 py-3.5 bg-gray-50 dark:bg-gray-900/50 border-b border-gray-100 dark:border-gray-700/60 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-bold text-gray-800 dark:text-gray-200">
                      #{orderId.slice(-8).toUpperCase()}
                    </span>
                    <span className="text-gray-400">•</span>
                    <span className="text-gray-500 dark:text-gray-400">{dateStr}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {getStatusBadge(status)}
                    <button
                      onClick={() => handleTrackOrder(orderId)}
                      disabled={loadingTracking}
                      className="inline-flex items-center gap-1 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1 rounded-lg font-bold hover:bg-emerald-100 transition-colors cursor-pointer"
                    >
                      {loadingTracking ? <Loader2 size={12} className="animate-spin" /> : <Truck size={13} />}
                      Live Tracking &amp; ETA
                    </button>
                    <button
                      onClick={() => handleViewInvoice(orderId)}
                      className="inline-flex items-center gap-1 text-primary dark:text-emerald-400 font-bold hover:underline px-2 py-1 cursor-pointer"
                    >
                      <FileText size={13} /> Invoice
                    </button>
                    {canCancel && (
                      <button
                        onClick={() => handleCancelOrder(orderId)}
                        disabled={actionBusyId === orderId}
                        className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-bold hover:underline px-2 py-1 cursor-pointer disabled:opacity-50"
                      >
                        <XCircle size={13} /> Cancel Order
                      </button>
                    )}
                    {canReturn && (
                      <button
                        onClick={() => setReturnModalOrder(order)}
                        className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold hover:underline px-2 py-1 cursor-pointer"
                      >
                        <RotateCcw size={13} /> Request Return
                      </button>
                    )}
                  </div>
                </div>

                <div className="p-5 space-y-3">
                  {order.items?.map((item, idx) => {
                    const productId = item.product?._id || item.product;
                    return (
                      <div key={idx} className="flex items-center justify-between gap-3 text-sm">
                        <div className="flex items-center gap-3 min-w-0">
                          <img
                            src={resolveMediaUrl(item.product?.image) || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=100&fit=crop'}
                            alt={item.product?.name || 'Produce'}
                            className="w-10 h-10 rounded-lg object-cover bg-emerald-50 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-gray-800 dark:text-gray-200 truncate">
                              {item.product?.name || item.name || 'Organic Farm Produce'}
                            </p>
                            <p className="text-xs text-gray-400">
                              Qty: {item.quantity} · ₹{item.price} each
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          {status === 'Delivered' && productId && (
                            <Link
                              to={`/product/${productId}`}
                              className="inline-flex items-center gap-1 text-xs font-bold text-amber-600 dark:text-amber-400 hover:underline"
                            >
                              <Star size={12} /> Review
                            </Link>
                          )}
                          <span className="font-bold text-gray-900 dark:text-white">
                            ₹{(item.price * item.quantity).toFixed(0)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {order.deliveryProof?.image && (
                  <div className="px-5 py-2.5 bg-emerald-50/50 dark:bg-emerald-950/20 border-t border-emerald-100 dark:border-emerald-900/40 flex items-center justify-between text-xs">
                    <span className="text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1.5">
                      <Camera size={14} /> Delivery Proof Recorded
                      {order.deliveryProof.capturedAt && (
                        <span className="font-normal text-gray-500 dark:text-gray-400">
                          ({new Date(order.deliveryProof.capturedAt).toLocaleString('en-IN')})
                        </span>
                      )}
                    </span>
                    <button
                      onClick={() => handleTrackOrder(orderId)}
                      className="text-primary dark:text-emerald-400 font-bold underline cursor-pointer"
                    >
                      View Proof
                    </button>
                  </div>
                )}

                <div className="px-5 py-3 bg-gray-50/50 dark:bg-gray-900/30 border-t border-gray-100 dark:border-gray-700/40 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-gray-500 dark:text-gray-400">
                      Payment: <strong className="text-gray-700 dark:text-gray-300">{order.paymentMethod || 'COD'} ({order.paymentStatus || 'Pending'})</strong>
                    </span>
                    {order.razorpayPaymentId && (
                      <span className="font-mono text-[11px] text-gray-400">Ref: {order.razorpayPaymentId}</span>
                    )}
                    {order.refundDetails?.refundId && (
                      <span className="font-mono text-[11px] text-sky-600 dark:text-sky-400">
                        Refund Ref: {order.refundDetails.refundId}
                      </span>
                    )}
                    {order.paymentMethod === 'Online' &&
                      ['Pending', 'Failed'].includes(order.paymentStatus || 'Pending') &&
                      !['Cancelled', 'Returned'].includes(status) && (
                      <button
                        type="button"
                        onClick={() => handleRetryPayment(order)}
                        disabled={actionBusyId === orderId}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        Pay Now / Retry
                      </button>
                    )}
                  </div>
                  <div className="text-sm">
                    <span className="text-gray-500 dark:text-gray-400 mr-2">Total Amount:</span>
                    <strong className="text-base text-gray-900 dark:text-white font-black">₹{order.totalAmount}</strong>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="bg-white dark:bg-gray-800 rounded-3xl p-12 text-center border border-gray-200 dark:border-gray-700 max-w-md mx-auto space-y-4">
          <div className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-primary dark:text-emerald-400 flex items-center justify-center mx-auto">
            <ShoppingBag size={28} />
          </div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">No Orders Placed Yet</h2>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">
            Browse our marketplace and buy directly from verified farmers.
          </p>
          <Link to="/products" className="btn-primary inline-flex px-6 py-2.5 text-xs sm:text-sm">
            Explore Fresh Produce
          </Link>
        </div>
      )}

      {/* Return Modal */}
      {returnModalOrder && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <form onSubmit={handleRequestReturnSubmit} className="bg-white dark:bg-gray-900 rounded-3xl max-w-md w-full p-6 shadow-2xl border border-gray-200 dark:border-gray-700 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-black text-lg text-gray-900 dark:text-white">Request Order Return</h3>
              <button type="button" onClick={() => setReturnModalOrder(null)} className="text-gray-400 hover:text-gray-600"><X size={20} /></button>
            </div>
            <p className="text-xs text-gray-500">Order #{returnModalOrder._id.slice(-8).toUpperCase()}</p>
            <textarea
              required
              rows={3}
              value={returnReason}
              onChange={(e) => setReturnReason(e.target.value)}
              placeholder="Describe the issue (e.g. damaged items, quality concern)..."
              className="w-full rounded-xl border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 p-3 text-sm outline-none"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReturnModalOrder(null)} className="px-4 py-2 rounded-xl border text-xs font-bold">Cancel</button>
              <button type="submit" disabled={actionBusyId === returnModalOrder._id} className="btn-primary px-5 py-2 text-xs">Submit Return</button>
            </div>
          </form>
        </div>
      )}

      {/* Invoice Modal */}
      {selectedInvoice && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-gray-900 rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-200 dark:border-gray-700 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
              <div>
                <h3 className="font-black text-lg text-primary dark:text-emerald-400">FarmConnect Tax Invoice</h3>
                <p className="text-xs text-gray-400">{selectedInvoice.invoiceNumber}</p>
              </div>
              <button onClick={() => setSelectedInvoice(null)} className="p-1 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white">
                <X size={20} />
              </button>
            </div>
            <div className="text-xs text-gray-600 dark:text-gray-300 space-y-1">
              <p><strong>Platform:</strong> {selectedInvoice.platform?.name}</p>
              <p><strong>Customer:</strong> {selectedInvoice.customer?.name} ({selectedInvoice.customer?.phone})</p>
              {selectedInvoice.customer?.shippingAddress?.city && (
                <p>
                  <strong>Address:</strong> {selectedInvoice.customer.shippingAddress.houseFlat} {selectedInvoice.customer.shippingAddress.streetArea}, {selectedInvoice.customer.shippingAddress.city} - {selectedInvoice.customer.shippingAddress.pincode}
                </p>
              )}
              <p><strong>Payment:</strong> {selectedInvoice.summary?.paymentMethod} ({selectedInvoice.summary?.paymentStatus})</p>
              {selectedInvoice.summary?.paymentId && selectedInvoice.summary.paymentId !== 'N/A' && (
                <p><strong>Transaction ID:</strong> <span className="font-mono">{selectedInvoice.summary.paymentId}</span></p>
              )}
            </div>
            <div className="border border-gray-100 dark:border-gray-800 rounded-xl overflow-hidden text-xs">
              <table className="w-full">
                <thead className="bg-gray-50 dark:bg-gray-800 font-bold text-gray-700 dark:text-gray-300">
                  <tr>
                    <th className="p-2 text-left">Item</th>
                    <th className="p-2 text-center">Qty</th>
                    <th className="p-2 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                  {selectedInvoice.items?.map((it, idx) => (
                    <tr key={idx}>
                      <td className="p-2">{it.product?.name || it.name || 'Produce Item'}</td>
                      <td className="p-2 text-center">{it.quantity}</td>
                      <td className="p-2 text-right font-bold">₹{it.price * it.quantity}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-1 text-xs pt-2 border-t border-gray-100 dark:border-gray-800">
              <div className="flex justify-between text-gray-500">
                <span>Subtotal</span>
                <span>₹{selectedInvoice.summary?.subtotal ?? selectedInvoice.summary?.totalAmount}</span>
              </div>
              <div className="flex justify-between text-gray-500">
                <span>Delivery Fee</span>
                <span>{selectedInvoice.summary?.deliveryFee ? `₹${selectedInvoice.summary.deliveryFee}` : 'FREE'}</span>
              </div>
              <div className="flex justify-between items-center text-sm font-black text-gray-900 dark:text-white pt-1 border-t border-gray-100 dark:border-gray-800">
                <span>Grand Total</span>
                <span className="text-primary dark:text-emerald-400 text-lg">₹{selectedInvoice.summary?.totalAmount}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button onClick={() => window.print()} className="btn-primary flex-1 py-2.5 text-xs"><Printer size={14} /> Print Invoice</button>
              <button onClick={() => setSelectedInvoice(null)} className="px-5 bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-200 py-2.5 rounded-xl font-bold text-xs">
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live Map & Tracking Modal */}
      {trackingOrder && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white dark:bg-gray-900 rounded-3xl max-w-2xl w-full p-5 sm:p-6 shadow-2xl border border-gray-200 dark:border-gray-800 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
              <div className="flex items-center gap-2">
                <span className="p-2 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 rounded-xl">
                  <Truck size={20} />
                </span>
                <div>
                  <h3 className="font-black text-base text-gray-900 dark:text-white">Live Delivery Tracking</h3>
                  <p className="text-xs text-gray-500 font-mono">Order #{trackingOrder.orderId?.slice(-8).toUpperCase()}</p>
                </div>
              </div>
              <button onClick={() => setTrackingOrder(null)} className="p-1.5 rounded-lg text-gray-400 hover:text-gray-700 dark:hover:text-white">
                <X size={20} />
              </button>
            </div>

            {['Cancelled', 'Returned'].includes(trackingOrder.deliveryStatus) ? (
              <div className="p-3 bg-red-50 dark:bg-red-950/40 rounded-xl text-xs font-bold text-red-700 dark:text-red-300">
                Status: {trackingOrder.deliveryStatus}
              </div>
            ) : (
              <div className="bg-gray-50 dark:bg-gray-800/50 p-3 rounded-2xl border border-gray-100 dark:border-gray-800">
                <div className="flex items-center justify-between text-[11px] font-bold text-gray-500 dark:text-gray-400 mb-1">
                  <span>Placed</span>
                  <span>Harvesting</span>
                  <span>Picked Up</span>
                  <span className={trackingOrder.deliveryStatus === 'Delivered' ? 'text-green-600' : ''}>Delivered</span>
                </div>
                <div className="w-full bg-gray-200 dark:bg-gray-700 h-2 rounded-full overflow-hidden">
                  <div className="bg-primary h-full transition-all duration-500" style={{ width: getStepperPercent(trackingOrder.deliveryStatus) }} />
                </div>
              </div>
            )}

            <DeliveryMap
              pickupLocation={trackingOrder.pickupLocation}
              deliveryLocation={trackingOrder.shippingAddress?.location}
              deliveryAddress={trackingOrder.shippingAddress}
              liveLocation={trackingOrder.liveLocation}
              deliveryPerson={trackingOrder.deliveryPerson}
              deliveryStatus={trackingOrder.deliveryStatus}
              estimatedArrivalMinutes={trackingOrder.estimatedArrivalMinutes}
              onRefresh={() => handleTrackOrder(trackingOrder.orderId)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 bg-gray-50 dark:bg-gray-800/40 rounded-xl border border-gray-100 dark:border-gray-800">
                <span className="text-[10px] uppercase font-bold text-gray-400 block mb-1">Assigned Delivery Partner</span>
                {trackingOrder.deliveryPerson ? (
                  <div className="space-y-0.5">
                    <p className="font-bold text-gray-900 dark:text-white">{trackingOrder.deliveryPerson.name}</p>
                    <p className="text-gray-500 flex items-center gap-1">
                      <Phone size={11} /> {trackingOrder.deliveryPerson.phone || 'Protected Contact'}
                    </p>
                  </div>
                ) : (
                  <p className="text-gray-400 italic">Awaiting delivery partner assignment...</p>
                )}
              </div>

              <div className="p-3 bg-gray-50 dark:bg-gray-800/40 rounded-xl border border-gray-100 dark:border-gray-800">
                <span className="text-[10px] uppercase font-bold text-gray-400 block mb-1">Dropoff Address</span>
                <p className="font-bold text-gray-900 dark:text-white truncate">
                  {trackingOrder.shippingAddress?.recipientName} ({trackingOrder.shippingAddress?.mobileNumber})
                </p>
                <p className="text-gray-500 truncate text-[11px]">
                  {trackingOrder.shippingAddress?.houseFlat} {trackingOrder.shippingAddress?.streetArea}, {trackingOrder.shippingAddress?.city}
                </p>
              </div>
            </div>

            {trackingOrder.deliveryProof?.image && (
              <div className="p-4 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl border border-emerald-200 dark:border-emerald-900 space-y-2">
                <div className="flex items-center justify-between text-xs font-bold text-emerald-800 dark:text-emerald-300">
                  <span className="flex items-center gap-1.5"><Camera size={14} /> Proof of Delivery Photo</span>
                  {trackingOrder.deliveryProof.capturedAt && (
                    <span>{new Date(trackingOrder.deliveryProof.capturedAt).toLocaleString('en-IN')}</span>
                  )}
                </div>
                <img
                  src={resolveMediaUrl(trackingOrder.deliveryProof.image)}
                  alt="Proof of delivery"
                  className="max-h-56 w-full object-contain rounded-xl bg-black/10"
                />
                {trackingOrder.deliveryProof.note && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-300">{trackingOrder.deliveryProof.note}</p>
                )}
              </div>
            )}

            <button
              onClick={() => setTrackingOrder(null)}
              className="w-full bg-primary hover:bg-[#0c4a29] text-white py-2.5 rounded-xl font-bold text-xs transition-colors cursor-pointer"
            >
              Close Live Map
            </button>
          </div>
        </div>
      )}
      {retryingOrder && retryGatewaySession && (
        <PaymentGatewayModal
          order={retryingOrder}
          gatewaySession={retryGatewaySession}
          customerInfo={userResult}
          onSuccess={() => {
            setRetryingOrder(null);
            setRetryGatewaySession(null);
            loadOrders();
          }}
          onFailure={(reason) => {
            setFetchError(reason || 'Payment failed. You can retry again.');
            setRetryingOrder(null);
            setRetryGatewaySession(null);
            loadOrders();
          }}
          onClose={() => {
            setRetryingOrder(null);
            setRetryGatewaySession(null);
          }}
        />
      )}
    </div>
  );
};

export default Orders;
