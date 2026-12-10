import { useState, useEffect, useCallback } from 'react';
import { useCart } from '../context/CartContext';
import {
  Minus, Plus, Trash2, ArrowRight, ShoppingBag, CheckCircle,
  Loader2, Printer, X, FileText, ShieldCheck, MapPin,
  Home, Briefcase, PlusCircle, AlertCircle, Edit3
} from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import {
  placeOrder,
  createRazorpayOrder,
  fetchOrderInvoice,
  fetchSavedAddresses,
  addSavedAddress,
  updateSavedAddress,
  deleteSavedAddress,
  resolveMediaUrl
} from '../api';

import { useAuth } from '../context/AuthContext';
import AddressMapPicker from '../components/AddressMapPicker';
import PaymentGatewayModal from '../components/PaymentGatewayModal';

const EMPTY_ADDRESS = {
  recipientName: '',
  mobileNumber: '',
  houseFlat: '',
  streetArea: '',
  city: '',
  district: '',
  state: 'Tamil Nadu',
  pincode: '',
  landmark: '',
  deliveryInstructions: '',
  addressType: 'Home',
  saveForFuture: true,
  location: null
};

const makeIdempotencyKey = () => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `ord_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
};

const Cart = () => {
  const { cart, updateCartQuantity, removeFromCart, clearCart, totalItems } = useCart();
  const { userResult, isAuthenticated } = useAuth();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [placedOrder, setPlacedOrder] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);

  // Invoice Modal
  const [showInvoiceModal, setShowInvoiceModal] = useState(false);
  const [invoiceData, setInvoiceData] = useState(null);
  const [loadingInvoice, setLoadingInvoice] = useState(false);

  // Online Payment Modal
  const [pendingPaymentOrder, setPendingPaymentOrder] = useState(null);
  const [gatewaySession, setGatewaySession] = useState(null);

  // Delivery Addresses
  const [savedAddresses, setSavedAddresses] = useState([]);
  const [selectedAddressId, setSelectedAddressId] = useState(null);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState(null);
  const [addressError, setAddressError] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('COD');
  const [addressForm, setAddressForm] = useState(EMPTY_ADDRESS);

  const loadAddresses = useCallback(async () => {
    try {
      const { data } = await fetchSavedAddresses();
      const userAddrs = Array.isArray(data) ? data : [];
      setSavedAddresses(userAddrs);
      if (userAddrs.length > 0) {
        const defaultAddr = userAddrs.find((a) => a.isDefault) || userAddrs[0];
        setSelectedAddressId(defaultAddr._id);
        setShowAddressForm(false);
      } else {
        setShowAddressForm(true);
      }
    } catch {
      setSavedAddresses([]);
      setShowAddressForm(true);
    }
  }, []);

  useEffect(() => {
    if (!isAuthenticated || !userResult) return;

    const timer = setTimeout(() => {
      setAddressForm((prev) => ({
        ...prev,
        recipientName: prev.recipientName || userResult?.name || '',
        mobileNumber: prev.mobileNumber || userResult?.phone || ''
      }));
      loadAddresses();
    }, 0);

    const handleAccountLogout = () => {
      setSavedAddresses([]);
      setSelectedAddressId(null);
      setShowAddressForm(true);
      setEditingAddressId(null);
      setAddressForm(EMPTY_ADDRESS);
    };

    window.addEventListener('fc:logout', handleAccountLogout);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('fc:logout', handleAccountLogout);
    };
  }, [userResult?._id, isAuthenticated, userResult, loadAddresses]);

  // Reset idempotency key when cart items change
  useEffect(() => {
    const t = setTimeout(() => setIdempotencyKey(makeIdempotencyKey()), 0);
    return () => clearTimeout(t);
  }, [cart.length]);

  const subtotal = cart.reduce((acc, item) => acc + item.price * item.quantity, 0);
  const deliveryFee = subtotal >= 500 ? 0 : 50;
  const total = subtotal + deliveryFee;

  const handleMapLocationConfirmed = useCallback((coords, addrData) => {
    setAddressForm((prev) => ({
      ...prev,
      location: coords,
      streetArea: addrData?.streetArea || prev.streetArea,
      city: addrData?.city || prev.city,
      district: addrData?.district || prev.district,
      state: addrData?.state || prev.state,
      pincode: addrData?.pincode || prev.pincode
    }));
  }, []);

  const handleEditAddressClick = (addr, e) => {
    e.stopPropagation();
    setEditingAddressId(addr._id);
    setAddressForm({
      ...EMPTY_ADDRESS,
      ...addr,
      saveForFuture: true
    });
    setShowAddressForm(true);
    setAddressError('');
  };

  const handleDeleteAddressClick = async (addrId, e) => {
    e.stopPropagation();
    if (!window.confirm('Delete this saved address?')) return;
    try {
      const { data } = await deleteSavedAddress(addrId);
      const updated = Array.isArray(data) ? data : savedAddresses.filter((a) => a._id !== addrId);
      setSavedAddresses(updated);
      if (selectedAddressId === addrId) {
        setSelectedAddressId(updated[0]?._id || null);
        if (updated.length === 0) setShowAddressForm(true);
      }
    } catch (err) {
      setAddressError(err.response?.data?.message || 'Failed to delete saved address.');
    }
  };

  const getSelectedAddressObject = () => {
    if (!showAddressForm && selectedAddressId) {
      return savedAddresses.find((a) => a._id === selectedAddressId) || addressForm;
    }
    return addressForm;
  };

  const handleCheckout = async () => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }

    setAddressError('');
    const targetAddress = getSelectedAddressObject();

    if (
      !targetAddress.recipientName ||
      !targetAddress.mobileNumber ||
      !targetAddress.houseFlat ||
      !targetAddress.streetArea ||
      !targetAddress.city ||
      !targetAddress.pincode
    ) {
      setAddressError('Please provide all required delivery address fields (Name, Mobile, House/Flat, Street/Area, City, PIN code).');
      setShowAddressForm(true);
      return;
    }

    if (!/^[1-9][0-9]{5}$/.test(String(targetAddress.pincode).trim())) {
      setAddressError('Please enter a valid 6-digit Indian PIN code.');
      return;
    }

    setLoading(true);
    try {
      let chosenAddrId = !showAddressForm ? selectedAddressId : null;

      if (showAddressForm && editingAddressId) {
        try {
          const { data: updatedAddrs } = await updateSavedAddress(editingAddressId, addressForm);
          if (Array.isArray(updatedAddrs)) setSavedAddresses(updatedAddrs);
          chosenAddrId = editingAddressId;
        } catch {
          // continue checkout
        }
      } else if (showAddressForm && addressForm.saveForFuture) {
        try {
          const { data: updatedAddrs } = await addSavedAddress(addressForm);
          if (Array.isArray(updatedAddrs)) {
            setSavedAddresses(updatedAddrs);
            chosenAddrId = updatedAddrs[updatedAddrs.length - 1]?._id || null;
          }
        } catch {
          // continue checkout
        }
      }

      const orderPayload = {
        idempotencyKey,
        items: cart.map((item) => ({
          product: item._id || item.id,
          quantity: item.quantity
        })),
        addressId: chosenAddrId || undefined,
        shippingAddress: {
          addressId: chosenAddrId || undefined,
          recipientName: targetAddress.recipientName.trim(),
          mobileNumber: targetAddress.mobileNumber.trim(),
          houseFlat: targetAddress.houseFlat.trim(),
          streetArea: targetAddress.streetArea.trim(),
          city: targetAddress.city.trim(),
          district: targetAddress.district?.trim() || 'Tamil Nadu',
          state: targetAddress.state?.trim() || 'Tamil Nadu',
          pincode: String(targetAddress.pincode).trim(),
          landmark: targetAddress.landmark?.trim() || '',
          deliveryInstructions: targetAddress.deliveryInstructions?.trim() || '',
          location: targetAddress.location || undefined,
          address: `${targetAddress.houseFlat}, ${targetAddress.streetArea}, ${targetAddress.city} - ${targetAddress.pincode}`,
          phone: targetAddress.mobileNumber.trim()
        },
        paymentMethod
      };

      const { data: createdOrder } = await placeOrder(orderPayload);

      if (paymentMethod === 'Online') {
        const { data: rzOrder } = await createRazorpayOrder({
          amount: createdOrder.totalAmount,
          order_id: createdOrder._id
        });
        setPendingPaymentOrder(createdOrder);
        setGatewaySession(rzOrder);
        clearCart();
        setIdempotencyKey(makeIdempotencyKey());
      } else {
        setPlacedOrder(createdOrder);
        setSuccess(true);
        clearCart();
        setIdempotencyKey(makeIdempotencyKey());
      }
    } catch (error) {
      setAddressError(error?.response?.data?.message || 'Failed to place order.');
    } finally {
      setLoading(false);
    }
  };

  const handlePaymentSuccess = (paymentResult) => {
    setPlacedOrder({
      ...pendingPaymentOrder,
      paymentStatus: 'Completed',
      razorpayPaymentId: paymentResult?.paymentId || '',
      razorpayOrderId: paymentResult?.orderId || ''
    });
    setPendingPaymentOrder(null);
    setGatewaySession(null);
    setSuccess(true);
    clearCart();
    setIdempotencyKey(makeIdempotencyKey());
  };

  const handlePaymentFailure = (reason) => {
    setAddressError(
      `${reason || 'Online payment was not completed.'} Your order was saved with Failed/Pending payment status; you can retry payment or cancel it in My Orders.`
    );
    setPendingPaymentOrder(null);
    setGatewaySession(null);
  };

  const handleOpenInvoice = async () => {
    if (!placedOrder?._id) return;
    setLoadingInvoice(true);
    setShowInvoiceModal(true);
    try {
      const { data } = await fetchOrderInvoice(placedOrder._id);
      setInvoiceData(data);
    } catch {
      setInvoiceData(null);
    } finally {
      setLoadingInvoice(false);
    }
  };

  if (success) {
    return (
      <div className="min-h-[75vh] flex flex-col items-center justify-center space-y-6 px-4 py-12">
        <div className="bg-emerald-100 dark:bg-emerald-950 p-6 rounded-full text-emerald-600 dark:text-emerald-400">
          <CheckCircle size={64} />
        </div>
        <h2 className="text-3xl sm:text-4xl font-black text-gray-900 dark:text-white text-center">
          Order Placed Successfully!
        </h2>
        <p className="text-gray-500 dark:text-gray-400 max-w-md text-center text-sm sm:text-base">
          Order <span className="font-bold text-gray-900 dark:text-white">#{placedOrder?._id?.slice(-8).toUpperCase()}</span> has been saved in MongoDB.
        </p>

        <div className="bg-white dark:bg-gray-800 border border-gray-100 dark:border-gray-700 p-6 rounded-2xl shadow-sm w-full max-w-md space-y-3 text-sm">
          <div className="flex justify-between text-gray-500 dark:text-gray-400">
            <span>Delivery Destination:</span>
            <span className="font-bold text-gray-800 dark:text-gray-200 text-right truncate max-w-[210px]">
              {placedOrder?.shippingAddress?.houseFlat} {placedOrder?.shippingAddress?.streetArea}, {placedOrder?.shippingAddress?.city}
            </span>
          </div>
          <div className="flex justify-between text-gray-500 dark:text-gray-400">
            <span>Payment Method / Status:</span>
            <span className="font-bold text-gray-900 dark:text-white">
              {placedOrder?.paymentMethod} ({placedOrder?.paymentStatus})
            </span>
          </div>
          <div className="flex justify-between border-t border-gray-100 dark:border-gray-700 pt-3 text-base">
            <span className="font-bold text-gray-900 dark:text-white">Total Amount:</span>
            <span className="font-black text-primary dark:text-emerald-400 text-xl">₹{placedOrder?.totalAmount}</span>
          </div>
        </div>

        <div className="flex flex-wrap gap-4 justify-center items-center pt-2">
          <Link to="/orders" className="btn-primary px-6 py-3.5 rounded-xl">
            Track Delivery Live &rarr;
          </Link>
          <button
            onClick={handleOpenInvoice}
            className="flex items-center gap-2 bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-6 py-3.5 rounded-xl font-bold cursor-pointer"
          >
            <FileText size={18} /> View Tax Invoice
          </button>
        </div>

        {showInvoiceModal && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-gray-900 rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-gray-200 dark:border-gray-800 space-y-4 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between border-b border-gray-100 dark:border-gray-800 pb-3">
                <div>
                  <h3 className="font-black text-lg text-primary dark:text-emerald-400">FarmConnect Tax Invoice</h3>
                  <p className="text-xs text-gray-400">{invoiceData?.invoiceNumber}</p>
                </div>
                <button onClick={() => setShowInvoiceModal(false)} className="p-1 text-gray-400 hover:text-gray-700">
                  <X size={20} />
                </button>
              </div>
              {loadingInvoice ? (
                <div className="py-10 text-center text-sm text-gray-400">Loading invoice...</div>
              ) : invoiceData ? (
                <div className="space-y-4 text-xs">
                  <div className="p-3 bg-gray-50 dark:bg-gray-800 rounded-xl space-y-1">
                    <p><strong>Deliver To:</strong> {invoiceData.customer?.name} ({invoiceData.customer?.phone})</p>
                    <p className="text-gray-500">
                      {invoiceData.customer?.shippingAddress?.houseFlat} {invoiceData.customer?.shippingAddress?.streetArea}, {invoiceData.customer?.shippingAddress?.city} - {invoiceData.customer?.shippingAddress?.pincode}
                    </p>
                  </div>
                  <table className="w-full text-xs">
                    <thead className="bg-gray-50 dark:bg-gray-800">
                      <tr>
                        <th className="p-2 text-left">Item</th>
                        <th className="p-2 text-center">Qty</th>
                        <th className="p-2 text-right">Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
                      {invoiceData.items?.map((it, i) => (
                        <tr key={i}>
                          <td className="p-2">{it.name || it.product?.name}</td>
                          <td className="p-2 text-center">{it.quantity}</td>
                          <td className="p-2 text-right font-bold">₹{it.price * it.quantity}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="pt-2 border-t border-gray-100 dark:border-gray-800 space-y-1">
                    <div className="flex justify-between text-gray-500">
                      <span>Subtotal</span>
                      <span>₹{invoiceData.summary?.subtotal ?? invoiceData.summary?.totalAmount}</span>
                    </div>
                    <div className="flex justify-between text-gray-500">
                      <span>Delivery Fee</span>
                      <span>{invoiceData.summary?.deliveryFee ? `₹${invoiceData.summary.deliveryFee}` : 'FREE'}</span>
                    </div>
                    {invoiceData.summary?.paymentId && invoiceData.summary.paymentId !== 'N/A' && (
                      <div className="flex justify-between text-gray-500">
                        <span>Payment ID</span>
                        <span className="font-mono">{invoiceData.summary.paymentId}</span>
                      </div>
                    )}
                    <div className="flex justify-between font-black text-sm pt-1 border-t border-gray-100 dark:border-gray-800">
                      <span>Total</span>
                      <span className="text-primary dark:text-emerald-400">₹{invoiceData.summary?.totalAmount}</span>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2 pt-2">
                    <button onClick={() => window.print()} className="btn-primary py-2 px-4 text-xs"><Printer size={14} /> Print</button>
                    <button onClick={() => setShowInvoiceModal(false)} className="px-4 py-2 border rounded-lg text-xs">Close</button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-red-500">Could not load invoice details.</p>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (pendingPaymentOrder && gatewaySession) {
    return (
      <div className="min-h-[75vh] flex flex-col items-center justify-center px-4 py-12">
        <PaymentGatewayModal
          order={pendingPaymentOrder}
          gatewaySession={gatewaySession}
          customerInfo={userResult}
          onSuccess={handlePaymentSuccess}
          onFailure={handlePaymentFailure}
          onClose={() => {
            setPendingPaymentOrder(null);
            setGatewaySession(null);
          }}
        />
      </div>
    );
  }

  if (cart.length === 0) {
    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center space-y-6 px-4">
        {addressError && (
          <div className="max-w-lg w-full p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 text-xs sm:text-sm flex items-center gap-2">
            <AlertCircle size={18} className="shrink-0" />
            <span className="font-semibold">{addressError}</span>
          </div>
        )}
        <div className="bg-primary/10 p-6 rounded-full text-primary dark:text-emerald-400">
          <ShoppingBag size={64} />
        </div>
        <h2 className="text-3xl font-black text-gray-900 dark:text-white">Your Cart is Empty</h2>
        <p className="text-gray-500 max-w-md text-center">Looks like you haven't added any fresh farm produce to your cart yet.</p>
        <div className="flex flex-wrap gap-3 justify-center">
          <Link to="/products" className="btn-primary mt-2">Browse Marketplace</Link>
          {addressError && (
            <Link to="/orders" className="px-5 py-2.5 rounded-xl border border-primary text-primary font-bold text-sm mt-2">
              View My Orders &amp; Retry Payment
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
      <h1 className="text-3xl sm:text-4xl font-black text-gray-900 dark:text-white mb-8 tracking-tight">
        Checkout &amp; Delivery
      </h1>

      {addressError && (
        <div className="mb-6 p-4 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs sm:text-sm flex items-center gap-2">
          <AlertCircle size={18} className="shrink-0" />
          <span className="font-semibold">{addressError}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">

          {/* Address Card */}
          <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-700/80 space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100 dark:border-gray-700">
              <div className="flex items-center gap-2.5">
                <span className="p-2 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 rounded-xl">
                  <MapPin size={20} />
                </span>
                <div>
                  <h2 className="text-base sm:text-lg font-black text-gray-900 dark:text-white">Delivery Address</h2>
                  <p className="text-xs text-gray-400">Pin exact GPS delivery destination or pick a saved address</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (showAddressForm) {
                    setShowAddressForm(false);
                    setEditingAddressId(null);
                  } else {
                    setEditingAddressId(null);
                    setAddressForm({
                      ...EMPTY_ADDRESS,
                      recipientName: userResult?.name || '',
                      mobileNumber: userResult?.phone || ''
                    });
                    setShowAddressForm(true);
                  }
                }}
                className="text-xs font-bold text-primary dark:text-emerald-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <PlusCircle size={14} /> {showAddressForm ? 'Choose Saved' : 'Add New'}
              </button>
            </div>

            {!showAddressForm && savedAddresses.length > 0 && (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {savedAddresses.map((addr) => (
                    <div
                      key={addr._id}
                      onClick={() => setSelectedAddressId(addr._id)}
                      className={`p-4 rounded-2xl border transition-all cursor-pointer relative ${
                        selectedAddressId === addr._id
                          ? 'border-primary ring-2 ring-primary/20 bg-emerald-50/20 dark:border-emerald-500 dark:bg-emerald-950/20'
                          : 'border-gray-200 dark:border-gray-700 hover:border-gray-300'
                      }`}
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-wider text-primary dark:text-emerald-400 bg-emerald-100/60 dark:bg-emerald-950 px-2 py-0.5 rounded-full">
                          {addr.addressType === 'Work' ? <Briefcase size={10} /> : <Home size={10} />}
                          {addr.addressType || 'Home'}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => handleEditAddressClick(addr, e)}
                            title="Edit address"
                            className="p-1 text-gray-400 hover:text-primary cursor-pointer"
                          >
                            <Edit3 size={13} />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => handleDeleteAddressClick(addr._id, e)}
                            title="Delete address"
                            className="p-1 text-gray-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                          {selectedAddressId === addr._id && (
                            <CheckCircle size={16} className="text-primary dark:text-emerald-400" />
                          )}
                        </div>
                      </div>

                      <h4 className="font-bold text-xs text-gray-900 dark:text-white truncate">
                        {addr.recipientName} ({addr.mobileNumber})
                      </h4>
                      <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 line-clamp-2">
                        {addr.houseFlat}, {addr.streetArea}, {addr.city} - {addr.pincode}
                      </p>
                    </div>
                  ))}
                </div>

                {selectedAddressId && (() => {
                  const currentAddr = savedAddresses.find((a) => a._id === selectedAddressId);
                  if (currentAddr?.location?.lat && currentAddr?.location?.lng) {
                    return (
                      <div className="pt-2">
                        <AddressMapPicker
                          key={selectedAddressId}
                          initialLocation={currentAddr.location}
                          readOnly={true}
                          savedAddressLabel={`${currentAddr.houseFlat}, ${currentAddr.city}`}
                        />
                      </div>
                    );
                  }
                  return null;
                })()}
              </>
            )}

            {showAddressForm && (
              <div className="space-y-4 pt-1">
                <AddressMapPicker
                  key={editingAddressId || 'new-cart-address'}
                  initialLocation={addressForm.location}
                  onLocationConfirmed={handleMapLocationConfirmed}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">Recipient Name *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Ramesh Kumar"
                      className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none focus:border-primary"
                      value={addressForm.recipientName}
                      onChange={(e) => setAddressForm({ ...addressForm, recipientName: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">10-Digit Mobile Number *</label>
                    <input
                      type="tel"
                      required
                      maxLength={10}
                      placeholder="9876543210"
                      className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none focus:border-primary"
                      value={addressForm.mobileNumber}
                      onChange={(e) => setAddressForm({ ...addressForm, mobileNumber: e.target.value.replace(/\D/g, '') })}
                    />
                  </div>
                  <div>
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">House / Flat No. *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Flat 402, Green Meadows"
                      className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none focus:border-primary"
                      value={addressForm.houseFlat}
                      onChange={(e) => setAddressForm({ ...addressForm, houseFlat: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">Street / Area *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Perundurai Road"
                      className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none focus:border-primary"
                      value={addressForm.streetArea}
                      onChange={(e) => setAddressForm({ ...addressForm, streetArea: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">Town / City *</label>
                    <input
                      type="text"
                      required
                      placeholder="e.g. Erode"
                      className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none focus:border-primary"
                      value={addressForm.city}
                      onChange={(e) => setAddressForm({ ...addressForm, city: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">6-Digit PIN Code *</label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      placeholder="638001"
                      className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none focus:border-primary"
                      value={addressForm.pincode}
                      onChange={(e) => setAddressForm({ ...addressForm, pincode: e.target.value.replace(/\D/g, '') })}
                    />
                  </div>
                  <div>
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">District &amp; State</label>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="District"
                        className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none"
                        value={addressForm.district}
                        onChange={(e) => setAddressForm({ ...addressForm, district: e.target.value })}
                      />
                      <input
                        type="text"
                        placeholder="State"
                        className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none"
                        value={addressForm.state}
                        onChange={(e) => setAddressForm({ ...addressForm, state: e.target.value })}
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">Address Type</label>
                    <select
                      className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none"
                      value={addressForm.addressType}
                      onChange={(e) => setAddressForm({ ...addressForm, addressType: e.target.value })}
                    >
                      <option value="Home">Home</option>
                      <option value="Work">Work</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-gray-500 dark:text-gray-400 font-bold mb-1">Delivery Instructions (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. Call when arriving at gate"
                      className="w-full p-2.5 rounded-xl border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-900 text-gray-900 dark:text-white outline-none"
                      value={addressForm.deliveryInstructions}
                      onChange={(e) => setAddressForm({ ...addressForm, deliveryInstructions: e.target.value })}
                    />
                  </div>
                </div>

                {!editingAddressId && (
                  <div className="flex items-center gap-2 pt-1 text-xs">
                    <input
                      type="checkbox"
                      id="saveForFuture"
                      checked={addressForm.saveForFuture}
                      onChange={(e) => setAddressForm({ ...addressForm, saveForFuture: e.target.checked })}
                      className="rounded text-primary focus:ring-primary"
                    />
                    <label htmlFor="saveForFuture" className="text-gray-600 dark:text-gray-400 font-medium">
                      Save this address to my profile for future orders
                    </label>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Cart Items */}
          <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-700/80 space-y-4">
            <h3 className="font-bold text-base text-gray-900 dark:text-white">
              Selected Items ({totalItems})
            </h3>

            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {cart.map((item) => {
                const pid = item._id || item.id;
                const stockMax = typeof item.availableStock === 'number' ? item.availableStock : undefined;
                return (
                  <div key={pid} className="py-3.5 flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={resolveMediaUrl(item.image) || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=200&fit=crop'}
                        alt={item.name}
                        className="w-12 h-12 rounded-xl object-cover bg-gray-50 shrink-0"
                      />
                      <div className="min-w-0">
                        <h4 className="font-bold text-xs sm:text-sm text-gray-900 dark:text-white truncate">{item.name}</h4>
                        <p className="text-[11px] text-gray-400">₹{item.price} / {item.unit}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <div className="flex items-center bg-gray-50 dark:bg-gray-900 rounded-lg border border-gray-200 dark:border-gray-700 text-xs">
                        <button
                          type="button"
                          onClick={() => item.quantity > 1 ? updateCartQuantity(pid, item.quantity - 1) : removeFromCart(pid)}
                          className="px-2 py-1.5 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-800 cursor-pointer"
                          aria-label="Decrease quantity"
                        >
                          <Minus size={12} />
                        </button>
                        <span className="px-2.5 font-bold">{item.quantity}</span>
                        <button
                          type="button"
                          disabled={stockMax !== undefined && item.quantity >= stockMax}
                          onClick={() => updateCartQuantity(pid, item.quantity + 1)}
                          className="px-2 py-1.5 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-800 disabled:opacity-30 cursor-pointer"
                          aria-label="Increase quantity"
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                      <span className="font-black text-sm text-gray-900 dark:text-white w-16 text-right">
                        ₹{item.price * item.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeFromCart(pid)}
                        className="p-1.5 text-gray-400 hover:text-red-500 cursor-pointer"
                        aria-label="Remove item"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Summary & Payment */}
        <div className="lg:col-span-5 sticky top-24 space-y-4">
          <div className="bg-white dark:bg-gray-800 rounded-3xl p-6 shadow-sm border border-gray-100 dark:border-gray-700/80 space-y-5">
            <h2 className="text-lg font-black text-gray-900 dark:text-white">Order Summary</h2>

            <div className="space-y-3 text-xs sm:text-sm font-medium text-gray-500 dark:text-gray-400">
              <div className="flex justify-between">
                <span>Item Subtotal</span>
                <span className="text-gray-900 dark:text-white font-bold">₹{subtotal}</span>
              </div>
              <div className="flex justify-between">
                <span>Delivery Charge</span>
                <span className="font-bold text-gray-900 dark:text-white">
                  {deliveryFee === 0 ? <span className="text-emerald-600 dark:text-emerald-400">FREE</span> : `₹${deliveryFee}`}
                </span>
              </div>
              {deliveryFee > 0 && (
                <div className="text-[11px] text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 p-2.5 rounded-xl border border-emerald-100 dark:border-emerald-900">
                  Add ₹{500 - subtotal} more to qualify for <strong>FREE delivery</strong>!
                </div>
              )}
            </div>

            <div className="pt-3 border-t border-gray-100 dark:border-gray-700 flex justify-between items-center">
              <span className="font-bold text-gray-900 dark:text-white text-base">To Pay</span>
              <span className="text-2xl font-black text-primary dark:text-emerald-400">₹{total}</span>
            </div>

            <div className="space-y-2 pt-2 border-t border-gray-100 dark:border-gray-700">
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300">Payment Option</label>

              <div
                onClick={() => setPaymentMethod('COD')}
                className={`p-3.5 rounded-2xl border cursor-pointer flex items-center justify-between text-xs transition-all ${
                  paymentMethod === 'COD'
                    ? 'border-primary bg-emerald-50/30 ring-1 ring-primary/20 dark:border-emerald-500'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-4 h-4 rounded-full border flex items-center justify-center">
                    {paymentMethod === 'COD' && <span className="w-2 h-2 rounded-full bg-primary" />}
                  </span>
                  <div>
                    <span className="font-bold text-gray-900 dark:text-white block">Cash on Delivery (COD)</span>
                    <span className="text-gray-400 text-[11px]">Pay upon receiving fresh produce</span>
                  </div>
                </div>
                <span className="font-black text-emerald-600 text-xs">Standard</span>
              </div>

              <div
                onClick={() => setPaymentMethod('Online')}
                className={`p-3.5 rounded-2xl border cursor-pointer flex items-center justify-between text-xs transition-all ${
                  paymentMethod === 'Online'
                    ? 'border-primary bg-emerald-50/30 ring-1 ring-primary/20 dark:border-emerald-500'
                    : 'border-gray-200 dark:border-gray-700'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span className="w-4 h-4 rounded-full border flex items-center justify-center">
                    {paymentMethod === 'Online' && <span className="w-2 h-2 rounded-full bg-primary" />}
                  </span>
                  <div>
                    <span className="font-bold text-gray-900 dark:text-white block">Online (Razorpay / UPI QR)</span>
                    <span className="text-gray-400 text-[11px]">UPI QR, Cards &amp; Razorpay Test/Live Gateway</span>
                  </div>
                </div>
                <span className="font-black text-primary text-xs">Verified</span>
              </div>
            </div>

            <button
              onClick={handleCheckout}
              disabled={loading}
              className="w-full bg-primary hover:bg-[#0c4a29] text-white font-black py-4 rounded-2xl text-base shadow-xl transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {loading ? (
                <Loader2 className="animate-spin" size={22} />
              ) : (
                <>
                  Place Order &bull; ₹{total} <ArrowRight size={18} />
                </>
              )}
            </button>

            <div className="text-center text-[11px] text-gray-400 flex items-center justify-center gap-1">
              <ShieldCheck size={14} className="text-primary dark:text-emerald-400" />
              Server-Verified Pricing &amp; Direct Farmer Fulfillment
            </div>
          </div>
        </div>
      </div>

    </div>
  );
};

export default Cart;
