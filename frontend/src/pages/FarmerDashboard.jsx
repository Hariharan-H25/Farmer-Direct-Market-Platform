import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Sprout, Plus, Minus, Trash2, ShoppingBag, CheckCircle,
  Clock, User, Phone, MapPin, DollarSign, Package, PlusCircle,
  Loader2, Download, Camera, Upload, Edit3, Star, Truck, X, XCircle, BarChart3
} from 'lucide-react';
import {
  fetchProducts,
  fetchCategories,
  createProduct,
  updateProduct,
  deleteProduct,
  updateProductStock,
  fetchFarmerOrders,
  fetchFarmerStats,
  fetchFarmerReviews,
  fetchOrderTracking,
  downloadSalesReportCSV,
  updateOrderStatus,
  resolveMediaUrl
} from '../api';
import { useAuth } from '../context/AuthContext';
import CameraCapture from '../components/CameraCapture';
import DeliveryMap from '../components/DeliveryMap';
import socket from '../socket';

const FALLBACK_CATEGORIES = [
  'Vegetables', 'Fruits', 'Spices', 'Grains', 'Dairy',
  'Seeds', 'Fertilizers', 'Crop Protection', 'Irrigation', 'Tools', 'Farming Equip', 'Organic', 'Specialty'
];

const EMPTY_FORM = {
  name: '',
  category: 'Vegetables',
  price: '',
  originalPrice: '',
  unit: 'kg',
  quantity: '',
  brand: '',
  location: '',
  status: 'Available',
  description: '',
  imageUrl: ''
};

const FarmerDashboard = () => {
  const { userResult } = useAuth();
  const farmerId = userResult?._id;

  const [products, setProducts] = useState([]);
  const [orders, setOrders] = useState([]);
  const [categories, setCategories] = useState(FALLBACK_CATEGORIES);
  const [farmerStats, setFarmerStats] = useState(null);
  const [reviews, setReviews] = useState([]);
  const [activeTab, setActiveTab] = useState('inventory'); // 'inventory' | 'add' | 'orders' | 'analytics' | 'reviews'
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  // Add / Edit Product Form
  const [editingProductId, setEditingProductId] = useState(null);
  const [productForm, setProductForm] = useState(EMPTY_FORM);
  const [selectedFiles, setSelectedFiles] = useState([]);
  const [previewUrls, setPreviewUrls] = useState([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const objectUrlsRef = useRef([]);

  // Delivery Tracking Modal for Farmer Orders
  const [trackingOrder, setTrackingOrder] = useState(null);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  const loadData = useCallback(async () => {
    if (!farmerId) return;
    try {
      setLoading(true);
      const [productsRes, ordersRes, catsRes, statsRes, reviewsRes] = await Promise.all([
        fetchProducts({ farmer: farmerId, includeUnapproved: true }).catch(() => ({ data: [] })),
        fetchFarmerOrders().catch(() => ({ data: [] })),
        fetchCategories().catch(() => ({ data: [] })),
        fetchFarmerStats().catch(() => ({ data: null })),
        fetchFarmerReviews().catch(() => ({ data: [] }))
      ]);

      const rawProds = productsRes.data;
      setProducts(Array.isArray(rawProds) ? rawProds : rawProds?.products || []);
      setOrders(Array.isArray(ordersRes.data) ? ordersRes.data : []);
      if (Array.isArray(catsRes.data) && catsRes.data.length > 0) {
        setCategories(Array.from(new Set([...catsRes.data.map((c) => c.name), ...FALLBACK_CATEGORIES])));
      }
      setFarmerStats(statsRes.data || null);
      setReviews(Array.isArray(reviewsRes.data) ? reviewsRes.data : []);
    } catch {
      setFeedback({ type: 'error', text: 'Failed to load farmer dashboard data.' });
    } finally {
      setLoading(false);
    }
  }, [farmerId]);

  const [realtimeToast, setRealtimeToast] = useState(null);

  useEffect(() => {
    if (!farmerId) return;
    const initTimer = setTimeout(loadData, 0);
    socket.emit('join_farmer_room', farmerId);

    const handleOrderPlaced = (newOrder) => {
      const isForThisFarmer = newOrder?.items?.some((item) => (item.farmer?._id || item.farmer) === farmerId);
      if (isForThisFarmer) {
        loadData();
        setRealtimeToast(`New order received! Total: ₹${newOrder.totalAmount}`);
        setTimeout(() => setRealtimeToast(null), 6000);
      }
    };

    const handleProductStock = (updatedProduct) => {
      if ((updatedProduct?.farmer?._id || updatedProduct?.farmer) === farmerId) {
        setProducts((prev) => prev.map((p) => (p._id === updatedProduct._id ? updatedProduct : p)));
      }
    };

    socket.on('order_placed', handleOrderPlaced);
    socket.on('product_stock_updated', handleProductStock);

    return () => {
      clearTimeout(initTimer);
      socket.off('order_placed', handleOrderPlaced);
      socket.off('product_stock_updated', handleProductStock);
    };
  }, [farmerId, loadData]);

  const resetFormState = () => {
    setEditingProductId(null);
    setProductForm({
      ...EMPTY_FORM,
      location: userResult?.location?.district
        ? `${userResult.location.district}, ${userResult.location.state || 'Tamil Nadu'}`
        : ''
    });
    setSelectedFiles([]);
    setPreviewUrls([]);
  };

  const startEditProduct = (prod) => {
    setEditingProductId(prod._id);
    setProductForm({
      name: prod.name || '',
      category: prod.category || 'Vegetables',
      price: prod.price ?? '',
      originalPrice: prod.originalPrice ?? '',
      unit: prod.unit || 'kg',
      quantity: prod.quantity ?? '',
      brand: prod.brand || '',
      location: prod.location || '',
      status: prod.status || 'Available',
      description: prod.description || '',
      imageUrl: prod.image || ''
    });
    setSelectedFiles([]);
    setPreviewUrls(
      Array.isArray(prod.images) && prod.images.length > 0
        ? prod.images.map((u) => resolveMediaUrl(u))
        : prod.image
        ? [resolveMediaUrl(prod.image)]
        : []
    );
    setActiveTab('add');
  };

  const handleFilesSelected = (e) => {
    const files = Array.from(e.target.files || []).slice(0, 5);
    if (files.length === 0) return;
    const valid = files.filter((f) => f.type.startsWith('image/') && f.size <= 5 * 1024 * 1024);
    if (valid.length !== files.length) {
      setFeedback({ type: 'error', text: 'Only JPG/PNG/WEBP images under 5MB are allowed.' });
    }
    const urls = valid.map((f) => {
      const u = URL.createObjectURL(f);
      objectUrlsRef.current.push(u);
      return u;
    });
    setSelectedFiles(valid);
    setPreviewUrls(urls);
    e.target.value = '';
  };

  const handleCameraCaptured = (file, url) => {
    objectUrlsRef.current.push(url);
    setSelectedFiles((prev) => [file, ...prev].slice(0, 5));
    setPreviewUrls((prev) => [url, ...prev].slice(0, 5));
  };

  const handleStockUpdate = async (id, currentQty, delta) => {
    const newQty = Math.max(0, currentQty + delta);
    try {
      const { data } = await updateProductStock(id, newQty);
      setProducts((prev) => prev.map((p) => (p._id === id ? data : p)));
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to update stock.' });
    }
  };

  const handleDelete = async (id) => {
    if (!window.confirm('Are you sure you want to delete this product listing?')) return;
    try {
      await deleteProduct(id);
      setProducts((prev) => prev.filter((p) => p._id !== id));
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to delete product.' });
    }
  };

  const handleSubmitProduct = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback({ type: '', text: '' });

    try {
      const fd = new FormData();
      fd.append('name', productForm.name.trim());
      fd.append('category', productForm.category);
      fd.append('price', String(productForm.price));
      if (productForm.originalPrice) fd.append('originalPrice', String(productForm.originalPrice));
      fd.append('unit', productForm.unit);
      fd.append('quantity', String(productForm.quantity));
      if (productForm.brand) fd.append('brand', productForm.brand.trim());
      if (productForm.location) fd.append('location', productForm.location.trim());
      fd.append('status', productForm.status);
      fd.append('description', productForm.description.trim());

      if (selectedFiles.length > 0) {
        selectedFiles.forEach((f) => fd.append('images', f));
      } else if (productForm.imageUrl.trim()) {
        fd.append('image', productForm.imageUrl.trim());
      }

      if (editingProductId) {
        await updateProduct(editingProductId, fd);
        setFeedback({ type: 'success', text: 'Product updated successfully!' });
      } else {
        await createProduct(fd);
        setFeedback({ type: 'success', text: 'New product listed to marketplace!' });
      }

      resetFormState();
      await loadData();
      setActiveTab('inventory');
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to save product.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleOrderStatusUpdate = async (orderId, deliveryStatus, withPromptReason = false) => {
    let reason = '';
    if (withPromptReason) {
      const input = window.prompt('Reason for rejecting/cancelling this order:', 'Produce out of stock');
      if (input === null) return;
      reason = input;
    }
    try {
      await updateOrderStatus(orderId, { deliveryStatus, reason });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Failed to update order status.' });
    }
  };

  const handleTrackOrder = async (orderId) => {
    try {
      const { data } = await fetchOrderTracking(orderId);
      setTrackingOrder(data);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'Unable to load tracking map.' });
    }
  };

  const handleDownloadCSV = async () => {
    try {
      const response = await downloadSalesReportCSV();
      const url = window.URL.createObjectURL(new Blob([response.data], { type: 'text/csv' }));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `Farmer_Sales_Report_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setFeedback({ type: 'error', text: err.response?.data?.message || 'CSV export failed.' });
    }
  };

  const totalEarnings = orders.reduce((sum, order) => {
    if (
      order.deliveryStatus === 'Cancelled' ||
      order.deliveryStatus === 'Returned' ||
      order.paymentStatus === 'Failed'
    ) {
      return sum;
    }
    const farmerItemsTotal = (order.items || [])
      .filter((item) => (item.farmer?._id || item.farmer) === farmerId)
      .reduce((s, item) => s + item.price * item.quantity, 0);
    return sum + farmerItemsTotal;
  }, 0);

  const activeOrdersCount = orders.filter((o) =>
    [
      'Pending',
      'Confirmed',
      'Farmer Preparing',
      'Processing',
      'Packed',
      'Pickup Pending',
      'Picked Up',
      'Shipped',
      'Out for Delivery'
    ].includes(o.deliveryStatus)
  ).length;

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-slate-950 p-4 md:p-10 space-y-8 transition-colors">
      {realtimeToast && (
        <div className="fixed top-20 right-6 z-50 bg-emerald-600 text-white px-5 py-3.5 rounded-2xl shadow-2xl flex items-center gap-3 font-bold text-sm">
          <CheckCircle size={20} />
          <span>{realtimeToast}</span>
        </div>
      )}

      <div className="max-w-7xl mx-auto space-y-8">
        {/* Hero Banner */}
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-emerald-800 to-green-700 p-6 md:p-10 text-white shadow-xl">
          <div className="relative z-10 space-y-5 max-w-4xl">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 bg-white/20 backdrop-blur-md border border-white/10 px-4 py-1.5 rounded-full text-xs font-bold uppercase tracking-wider">
                <Sprout size={14} className="text-emerald-300" />
                Farmer Producer Portal
              </div>
              <div className="flex items-center gap-2">
                <Link to="/profile" className="bg-white/15 hover:bg-white/25 text-white text-xs font-bold px-3.5 py-2 rounded-xl border border-white/15">
                  Edit Farm Profile &amp; Map
                </Link>
                <span className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black uppercase ${
                  userResult?.isVerified ? 'bg-emerald-500 text-white' : 'bg-amber-500 text-white'
                }`}>
                  {userResult?.isVerified ? <CheckCircle size={14} /> : <Clock size={14} />}
                  {userResult?.isVerified ? 'Verified Farm' : 'Pending Verification'}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl md:text-4xl font-black leading-tight text-white">
                "உழவன் சேற்றில் கால் வைத்தால் தான், நாம் சோற்றில் கை வைக்க முடியும்."
              </h1>
              <p className="text-sm md:text-lg font-medium text-emerald-100 italic">
                Manage harvest listings, capture real product photos via camera, process incoming orders, and track earnings.
              </p>
            </div>

            <div className="pt-3 border-t border-white/20 flex flex-wrap gap-6 items-center text-sm">
              <div>
                <span className="text-xs text-emerald-200 font-bold uppercase block">Farm Name</span>
                <span className="font-bold">{userResult?.farmName || 'Family Farm'}</span>
              </div>
              <div>
                <span className="text-xs text-emerald-200 font-bold uppercase block">Location</span>
                <span className="font-bold">{userResult?.location?.district || 'India'}, {userResult?.location?.state || 'Tamil Nadu'}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Real DB Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-6">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-gray-200 dark:border-white/10 shadow-sm flex items-center gap-4">
            <div className="bg-emerald-50 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400 p-3.5 rounded-2xl"><Sprout size={28} /></div>
            <div>
              <span className="text-xs font-bold text-gray-400 uppercase block">My Listings</span>
              <span className="text-2xl font-black text-gray-900 dark:text-white">{products.length}</span>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-gray-200 dark:border-white/10 shadow-sm flex items-center gap-4">
            <div className="bg-amber-50 dark:bg-amber-950 text-amber-600 dark:text-amber-400 p-3.5 rounded-2xl"><ShoppingBag size={28} /></div>
            <div>
              <span className="text-xs font-bold text-gray-400 uppercase block">Active Orders</span>
              <span className="text-2xl font-black text-gray-900 dark:text-white">{activeOrdersCount}</span>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-gray-200 dark:border-white/10 shadow-sm flex items-center gap-4">
            <div className="bg-blue-50 dark:bg-blue-950 text-blue-600 dark:text-blue-400 p-3.5 rounded-2xl"><DollarSign size={28} /></div>
            <div>
              <span className="text-xs font-bold text-gray-400 uppercase block">Net Earnings</span>
              <span className="text-2xl font-black text-gray-900 dark:text-white">₹{totalEarnings}</span>
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 border border-gray-200 dark:border-white/10 shadow-sm flex items-center gap-4">
            <div className="bg-purple-50 dark:bg-purple-950 text-purple-600 dark:text-purple-400 p-3.5 rounded-2xl"><Package size={28} /></div>
            <div>
              <span className="text-xs font-bold text-gray-400 uppercase block">Total Orders</span>
              <span className="text-2xl font-black text-gray-900 dark:text-white">{orders.length}</span>
            </div>
          </div>
        </div>

        {feedback.text && (
          <div className={`p-4 rounded-2xl text-sm font-semibold flex justify-between items-center ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
              : 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-800'
          }`}>
            <span>{feedback.text}</span>
            <button onClick={() => setFeedback({ type: '', text: '' })}><X size={16} /></button>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between border-b border-gray-200 dark:border-white/10 gap-4">
          <div className="flex flex-wrap gap-4 sm:gap-7">
            {[
              { id: 'inventory', label: `My Listings (${products.length})` },
              { id: 'add', label: editingProductId ? 'Edit Product' : 'Add Product' },
              { id: 'orders', label: `Orders (${orders.length})` },
              { id: 'analytics', label: 'Earnings & Reports' },
              { id: 'reviews', label: `Reviews (${reviews.length})` }
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => {
                  if (tab.id === 'add' && !editingProductId) resetFormState();
                  setActiveTab(tab.id);
                }}
                className={`pb-3.5 font-bold text-sm sm:text-base transition-colors relative cursor-pointer ${
                  activeTab === tab.id
                    ? 'text-primary dark:text-emerald-400'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-white'
                }`}
              >
                {tab.label}
                {activeTab === tab.id && <div className="absolute bottom-0 left-0 w-full h-1 bg-primary dark:bg-emerald-400 rounded-t-full" />}
              </button>
            ))}
          </div>

          <button
            onClick={handleDownloadCSV}
            className="flex items-center gap-2 px-4 py-2 bg-emerald-50 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-xl font-bold text-xs mb-2 cursor-pointer"
          >
            <Download size={15} /> Export Sales CSV
          </button>
        </div>

        {loading ? (
          <div className="py-20 flex items-center justify-center gap-2 text-gray-500">
            <Loader2 className="animate-spin text-primary" size={32} />
            <span className="font-bold">Loading Dashboard...</span>
          </div>
        ) : (
          <>
            {/* INVENTORY TAB */}
            {activeTab === 'inventory' && (
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-gray-200 dark:border-white/10 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-white/10 flex justify-between items-center flex-wrap gap-4">
                  <div>
                    <h2 className="text-xl font-black text-gray-900 dark:text-white">Active Farm Listings</h2>
                    <p className="text-gray-500 dark:text-gray-400 text-xs mt-0.5">Edit details, adjust stock, or upload new product photos.</p>
                  </div>
                  <button
                    onClick={() => { resetFormState(); setActiveTab('add'); }}
                    className="btn-primary text-xs py-2.5 px-4"
                  >
                    <PlusCircle size={16} /> Add Product
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-gray-50 dark:bg-slate-800 text-gray-500 dark:text-gray-400 text-xs font-black uppercase">
                      <tr>
                        <th className="px-6 py-4">Product</th>
                        <th className="px-6 py-4">Category</th>
                        <th className="px-6 py-4">Price</th>
                        <th className="px-6 py-4">Stock Level</th>
                        <th className="px-6 py-4">Approval</th>
                        <th className="px-6 py-4 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                      {products.map((p) => (
                        <tr key={p._id} className="hover:bg-gray-50/60 dark:hover:bg-slate-800/40">
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-3">
                              <img
                                src={resolveMediaUrl(p.image) || 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=200&fit=crop'}
                                alt={p.name}
                                className="w-14 h-14 rounded-xl object-cover bg-gray-100 shrink-0"
                              />
                              <div>
                                <span className="font-bold text-gray-900 dark:text-white block">{p.name}</span>
                                <span className="text-xs text-gray-400 block truncate max-w-xs">{p.description}</span>
                              </div>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 rounded-lg text-xs font-bold">
                              {p.category}
                            </span>
                          </td>
                          <td className="px-6 py-4 font-black text-gray-900 dark:text-white">
                            ₹{p.price} <span className="text-xs text-gray-400 font-normal">/ {p.unit}</span>
                          </td>
                          <td className="px-6 py-4">
                            <div className="flex items-center gap-2">
                              <button
                                onClick={() => handleStockUpdate(p._id, p.quantity, -5)}
                                disabled={p.quantity <= 0}
                                className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-700 dark:text-gray-200 disabled:opacity-40 cursor-pointer"
                              >
                                <Minus size={13} />
                              </button>
                              <span className={`w-14 text-center font-black ${p.quantity === 0 ? 'text-red-500' : 'text-gray-900 dark:text-white'}`}>
                                {p.quantity} {p.unit}
                              </span>
                              <button
                                onClick={() => handleStockUpdate(p._id, p.quantity, 5)}
                                className="w-7 h-7 rounded-lg bg-gray-100 dark:bg-slate-800 flex items-center justify-center text-gray-700 dark:text-gray-200 cursor-pointer"
                              >
                                <Plus size={13} />
                              </button>
                            </div>
                          </td>
                          <td className="px-6 py-4">
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                              p.approvalStatus === 'Rejected'
                                ? 'bg-red-100 text-red-700'
                                : p.approvalStatus === 'Pending'
                                ? 'bg-amber-100 text-amber-700'
                                : 'bg-emerald-100 text-emerald-700'
                            }`}>
                              {p.approvalStatus || 'Approved'}
                            </span>
                          </td>
                          <td className="px-6 py-4 text-right space-x-2">
                            <button
                              onClick={() => startEditProduct(p)}
                              className="p-2 text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-950 rounded-lg cursor-pointer"
                              title="Edit Product"
                            >
                              <Edit3 size={16} />
                            </button>
                            <button
                              onClick={() => handleDelete(p._id)}
                              className="p-2 text-red-500 hover:bg-red-50 dark:hover:bg-red-950 rounded-lg cursor-pointer"
                              title="Delete Product"
                            >
                              <Trash2 size={16} />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {products.length === 0 && (
                    <div className="py-16 text-center space-y-3">
                      <p className="text-gray-500 text-sm">You haven't listed any products yet.</p>
                      <button onClick={() => { resetFormState(); setActiveTab('add'); }} className="btn-primary text-xs">
                        Create Your First Listing
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* ADD / EDIT PRODUCT TAB */}
            {activeTab === 'add' && (
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-gray-200 dark:border-white/10 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-white/10 flex justify-between items-center">
                  <div>
                    <h2 className="text-xl font-black text-gray-900 dark:text-white">
                      {editingProductId ? 'Edit Product Listing' : 'Add New Farm Product'}
                    </h2>
                    <p className="text-gray-500 dark:text-gray-400 text-xs mt-0.5">
                      Upload photos from device or capture directly with live camera (max 5MB, JPG/PNG/WEBP).
                    </p>
                  </div>
                  {editingProductId && (
                    <button onClick={() => { resetFormState(); setActiveTab('inventory'); }} className="text-xs font-bold text-gray-500 underline cursor-pointer">
                      Cancel Edit
                    </button>
                  )}
                </div>

                <form onSubmit={handleSubmitProduct} className="p-6 md:p-8 space-y-6 max-w-5xl">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                    <div className="space-y-4">
                      <div>
                        <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">Product Name *</label>
                        <input
                          type="text"
                          required
                          value={productForm.name}
                          onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                          placeholder="e.g. Organic Red Tomatoes"
                          className="input-field"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">Category *</label>
                          <select
                            value={productForm.category}
                            onChange={(e) => setProductForm({ ...productForm, category: e.target.value })}
                            className="input-field"
                          >
                            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">Unit *</label>
                          <select
                            value={productForm.unit}
                            onChange={(e) => setProductForm({ ...productForm, unit: e.target.value })}
                            className="input-field"
                          >
                            {['kg', 'g', '500g', 'Liter', 'bundle', 'piece', 'box', 'pack', 'dozen', 'bottle'].map((u) => (
                              <option key={u} value={u}>{u}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">Price (₹) *</label>
                          <input
                            type="number"
                            required
                            min="1"
                            step="0.01"
                            value={productForm.price}
                            onChange={(e) => setProductForm({ ...productForm, price: e.target.value })}
                            className="input-field"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">MRP (₹)</label>
                          <input
                            type="number"
                            min="0"
                            step="0.01"
                            value={productForm.originalPrice}
                            onChange={(e) => setProductForm({ ...productForm, originalPrice: e.target.value })}
                            className="input-field"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">Stock Qty *</label>
                          <input
                            type="number"
                            required
                            min="0"
                            value={productForm.quantity}
                            onChange={(e) => setProductForm({ ...productForm, quantity: e.target.value })}
                            className="input-field"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">Origin Location</label>
                          <input
                            type="text"
                            value={productForm.location}
                            onChange={(e) => setProductForm({ ...productForm, location: e.target.value })}
                            placeholder="Erode, TN"
                            className="input-field"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">Availability</label>
                          <select
                            value={productForm.status}
                            onChange={(e) => setProductForm({ ...productForm, status: e.target.value })}
                            className="input-field"
                          >
                            <option value="Available">Available</option>
                            <option value="Seasonal">Seasonal</option>
                            <option value="Out of Stock">Out of Stock</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-gray-600 dark:text-gray-300 uppercase block mb-1">Description *</label>
                        <textarea
                          required
                          rows={3}
                          value={productForm.description}
                          onChange={(e) => setProductForm({ ...productForm, description: e.target.value })}
                          placeholder="Harvest date, organic farming method, freshness notes..."
                          className="input-field"
                        />
                      </div>
                    </div>

                    {/* Media Capture & Upload */}
                    <div className="space-y-4 bg-gray-50 dark:bg-slate-800/50 border border-gray-200 dark:border-white/10 p-5 rounded-3xl">
                      <h3 className="text-xs font-black uppercase tracking-wider text-gray-700 dark:text-gray-300">
                        Product Photos (Camera or File Upload)
                      </h3>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setCameraOpen(true)}
                          className="flex-1 bg-primary hover:bg-[#0c4a29] text-white py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Camera size={15} /> Capture with Camera
                        </button>
                        <label className="flex-1 bg-white dark:bg-slate-900 border border-gray-300 dark:border-slate-700 text-gray-800 dark:text-gray-200 py-2.5 px-4 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer">
                          <Upload size={15} /> Upload Image(s)
                          <input type="file" accept="image/*" multiple onChange={handleFilesSelected} className="hidden" />
                        </label>
                      </div>

                      {previewUrls.length > 0 && (
                        <div className="grid grid-cols-3 gap-2">
                          {previewUrls.map((url, idx) => (
                            <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-gray-200 dark:border-slate-700">
                              <img src={url} alt={`Preview ${idx + 1}`} className="w-full h-full object-cover" />
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="pt-2 border-t border-gray-200 dark:border-white/10">
                        <label className="text-xs font-bold text-gray-500 dark:text-gray-400 block mb-1">
                          Or External HTTPS Image URL (optional if uploading files)
                        </label>
                        <input
                          type="url"
                          value={productForm.imageUrl}
                          onChange={(e) => setProductForm({ ...productForm, imageUrl: e.target.value })}
                          placeholder="https://images.unsplash.com/..."
                          className="input-field text-xs"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-gray-100 dark:border-white/10 flex justify-end gap-3">
                    <button
                      type="button"
                      onClick={() => { resetFormState(); setActiveTab('inventory'); }}
                      className="btn-secondary"
                    >
                      Cancel
                    </button>
                    <button type="submit" disabled={submitting} className="btn-primary px-8">
                      {submitting ? <Loader2 className="animate-spin" size={18} /> : <PlusCircle size={18} />}
                      {editingProductId ? 'Save Changes' : 'Publish Product'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* ORDERS TAB */}
            {activeTab === 'orders' && (
              <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-sm border border-gray-200 dark:border-white/10 overflow-hidden">
                <div className="p-6 border-b border-gray-100 dark:border-white/10">
                  <h2 className="text-xl font-black text-gray-900 dark:text-white">Incoming &amp; Past Orders</h2>
                  <p className="text-gray-500 dark:text-gray-400 text-xs mt-0.5">Accept, prepare, dispatch for delivery pickup, or track assigned delivery drivers.</p>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-gray-50 dark:bg-slate-800 text-gray-500 uppercase font-black">
                      <tr>
                        <th className="px-5 py-4">Order</th>
                        <th className="px-5 py-4">Customer</th>
                        <th className="px-5 py-4">Items Ordered</th>
                        <th className="px-5 py-4">Subtotal</th>
                        <th className="px-5 py-4">Status &amp; Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100 dark:divide-white/10">
                      {orders.map((o) => {
                        const farmerItems = (o.items || []).filter((item) => (item.farmer?._id || item.farmer) === farmerId);
                        const farmerSubtotal = farmerItems.reduce((sum, item) => sum + item.price * item.quantity, 0);

                        return (
                          <tr key={o._id}>
                            <td className="px-5 py-4">
                              <span className="font-mono font-black text-gray-900 dark:text-white block">#{o._id.slice(-8).toUpperCase()}</span>
                              <span className="text-gray-400">{new Date(o.createdAt).toLocaleDateString()}</span>
                            </td>
                            <td className="px-5 py-4 space-y-0.5">
                              <span className="font-bold text-gray-800 dark:text-gray-200 flex items-center gap-1">
                                <User size={12} /> {o.customer?.name || o.shippingAddress?.recipientName}
                              </span>
                              <span className="text-gray-500 flex items-center gap-1"><Phone size={11} /> {o.shippingAddress?.mobileNumber || o.shippingAddress?.phone || o.customer?.phone || 'N/A'}</span>
                              <span className="text-gray-400 flex items-center gap-1"><MapPin size={11} /> {o.shippingAddress?.city}</span>
                            </td>
                            <td className="px-5 py-4 space-y-1">
                              {farmerItems.map((item, idx) => (
                                <div key={idx} className="font-semibold text-gray-800 dark:text-gray-200">
                                  {item.product?.name || 'Item'} × {item.quantity}
                                </div>
                              ))}
                            </td>
                            <td className="px-5 py-4">
                              <span className="font-black text-primary dark:text-emerald-400 text-base block">₹{farmerSubtotal}</span>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-gray-400">{o.paymentMethod}</span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                                    o.paymentStatus === 'Completed'
                                      ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                      : o.paymentStatus === 'Failed'
                                        ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300'
                                        : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  }`}
                                >
                                  {o.paymentStatus || 'Pending'}
                                </span>
                              </div>
                            </td>
                            <td className="px-5 py-4 space-y-2">
                              <span className="inline-block px-2.5 py-0.5 rounded-lg font-black uppercase bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300">
                                {o.deliveryStatus}
                              </span>
                              {o.deliveryPerson && (
                                <p className="text-[11px] text-gray-500">Driver: <strong>{o.deliveryPerson.name}</strong></p>
                              )}
                              <div className="flex flex-wrap gap-2">
                                {(o.deliveryStatus === 'Pending' || o.deliveryStatus === 'Confirmed') && (
                                  <>
                                    {o.paymentMethod === 'Online' && o.paymentStatus === 'Failed' ? (
                                      <span className="px-2.5 py-1 bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 border border-red-200 dark:border-red-800 rounded-lg font-bold">
                                        Payment Failed — Awaiting Retry
                                      </span>
                                    ) : (
                                      <button
                                        onClick={() => handleOrderStatusUpdate(o._id, 'Farmer Preparing')}
                                        className="px-3 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-bold cursor-pointer"
                                      >
                                        Accept &amp; Prepare
                                      </button>
                                    )}
                                    <button
                                      onClick={() => handleOrderStatusUpdate(o._id, 'Cancelled', true)}
                                      className="px-3 py-1 bg-red-100 text-red-700 hover:bg-red-200 rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                                    >
                                      <XCircle size={12} /> Reject
                                    </button>
                                  </>
                                )}
                                {['Farmer Preparing', 'Processing', 'Packed'].includes(o.deliveryStatus) && (
                                  <button
                                    onClick={() => handleOrderStatusUpdate(o._id, 'Pickup Pending')}
                                    className="px-3 py-1 bg-primary hover:bg-[#0c4a29] text-white rounded-lg font-bold cursor-pointer"
                                  >
                                    Mark Ready for Pickup
                                  </button>
                                )}
                                {['Pickup Pending', 'Picked Up', 'Out for Delivery', 'Delivered'].includes(o.deliveryStatus) && (
                                  <button
                                    onClick={() => handleTrackOrder(o._id)}
                                    className="px-3 py-1 bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded-lg font-bold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Truck size={12} /> Track Delivery
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  {orders.length === 0 && (
                    <div className="py-16 text-center text-gray-500 text-sm">No incoming orders yet.</div>
                  )}
                </div>
              </div>
            )}

            {/* EARNINGS & REPORTS TAB */}
            {activeTab === 'analytics' && (
              <div className="space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-200 dark:border-white/10">
                    <span className="text-xs font-bold text-gray-400 uppercase">Verified Revenue</span>
                    <p className="text-3xl font-black text-emerald-600 dark:text-emerald-400 mt-1">₹{farmerStats?.totalRevenue ?? totalEarnings}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-200 dark:border-white/10">
                    <span className="text-xs font-bold text-gray-400 uppercase">Low Stock Alerts (&lt;5)</span>
                    <p className="text-3xl font-black text-amber-600 dark:text-amber-400 mt-1">{farmerStats?.lowStockCount ?? products.filter((p) => p.quantity < 5).length}</p>
                  </div>
                  <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-200 dark:border-white/10">
                    <span className="text-xs font-bold text-gray-400 uppercase">Customer Reviews</span>
                    <p className="text-3xl font-black text-gray-900 dark:text-white mt-1">{farmerStats?.totalReviews ?? reviews.length}</p>
                  </div>
                </div>

                <div className="bg-white dark:bg-slate-900 p-6 rounded-3xl border border-gray-200 dark:border-white/10 space-y-4">
                  <h3 className="font-black text-base text-gray-900 dark:text-white flex items-center gap-2">
                    <BarChart3 size={18} className="text-primary dark:text-emerald-400" /> Product Sales Performance
                  </h3>
                  {farmerStats?.productPerformance?.length > 0 ? (
                    <div className="divide-y divide-gray-100 dark:divide-white/10 text-sm">
                      {farmerStats.productPerformance.map((item, idx) => (
                        <div key={idx} className="py-3 flex justify-between items-center">
                          <div>
                            <p className="font-bold text-gray-900 dark:text-white">{item.name}</p>
                            <p className="text-xs text-gray-400">{item.quantitySold} units sold</p>
                          </div>
                          <span className="font-black text-emerald-600 dark:text-emerald-400">₹{item.revenue}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-sm text-gray-500">No completed sales volume recorded yet.</p>
                  )}
                </div>
              </div>
            )}

            {/* REVIEWS TAB */}
            {activeTab === 'reviews' && (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-gray-200 dark:border-white/10 p-6 space-y-4">
                <h2 className="text-xl font-black text-gray-900 dark:text-white">Customer Ratings &amp; Reviews</h2>
                {reviews.length === 0 ? (
                  <p className="text-sm text-gray-500">No customer reviews submitted for your products yet.</p>
                ) : (
                  <div className="space-y-3">
                    {reviews.map((rev, idx) => (
                      <div key={rev._id || idx} className="p-4 rounded-2xl bg-gray-50 dark:bg-slate-800 border border-gray-100 dark:border-white/10">
                        <div className="flex justify-between items-center mb-1">
                          <div>
                            <span className="font-bold text-sm text-gray-900 dark:text-white">{rev.productName}</span>
                            <span className="text-xs text-gray-400 ml-2">by {rev.customer?.name || 'Customer'}</span>
                          </div>
                          <div className="flex items-center gap-1 text-amber-500 font-bold text-xs">
                            <Star size={14} fill="currentColor" /> {rev.rating}/5
                          </div>
                        </div>
                        <p className="text-xs text-gray-600 dark:text-gray-300">{rev.comment}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Live Camera Modal */}
      <CameraCapture
        isOpen={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={handleCameraCaptured}
        title="Capture Product Photo"
        subtitle="Take a clear picture of your farm produce or input"
        defaultFacingMode="environment"
      />

      {/* Delivery Tracking Modal */}
      {trackingOrder && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-xs z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl max-w-2xl w-full p-6 border border-gray-200 dark:border-white/10 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center border-b border-gray-100 dark:border-white/10 pb-3">
              <h3 className="font-black text-base text-gray-900 dark:text-white">
                Order #{trackingOrder.orderId?.slice(-8).toUpperCase()} — {trackingOrder.deliveryStatus}
              </h3>
              <button onClick={() => setTrackingOrder(null)}><X size={20} /></button>
            </div>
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
          </div>
        </div>
      )}
    </div>
  );
};

export default FarmerDashboard;
