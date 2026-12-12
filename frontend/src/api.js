import axios from 'axios';

const CLOUD_BACKEND_URL = 'https://farmer-direct-market-platform-nfkk.vercel.app';

export const resolveBackendOrigin = () => {
  const envUrl = import.meta.env.VITE_API_BASE_URL || import.meta.env.VITE_API_URL;
  const isLocalHostBrowser =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

  // Keep local builds/previews isolated to same-origin /api unless a local override or force flag is set
  if (isLocalHostBrowser && import.meta.env.VITE_FORCE_CLOUD_API !== 'true') {
    if (envUrl && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(envUrl.trim())) {
      const trimmed = envUrl.trim().replace(/\/$/, '');
      return trimmed.endsWith('/api') ? trimmed.slice(0, -4) : trimmed;
    }
    return '';
  }

  if (envUrl && typeof envUrl === 'string' && envUrl.trim()) {
    const trimmed = envUrl.trim().replace(/\/$/, '');
    if (trimmed === '/api') return '';
    return trimmed.endsWith('/api') ? trimmed.slice(0, -4) : trimmed;
  }
  return isLocalHostBrowser ? '' : CLOUD_BACKEND_URL;
};

export const BACKEND_ORIGIN = resolveBackendOrigin();
const BASE_URL = `${BACKEND_ORIGIN}/api`;

const DEAD_EXTERNAL_IMAGE_MAP = {
  'photo-1593113543329-a1fc10bba131': '/images/farmer_harvesting.png',
  'photo-1559196307-e81880e6fc85': '/images/farmer_harvesting.png',
  'photo-1416879598555-220b8b2e35a1': '/images/spices.png',
  'photo-1564858066579-2479e0008068': '/images/grains.png',
  'photo-1586771107445-d3ca888129ce': '/images/vegetables.png',
  'photo-1542838132-92c53300491e': '/images/vegetables.png'
};

export const resolveMediaUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (trimmed.includes('images.unsplash.com/')) {
    for (const [id, localAsset] of Object.entries(DEAD_EXTERNAL_IMAGE_MAP)) {
      if (trimmed.includes(id)) return localAsset;
    }
  }
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return trimmed;
  }
  if (trimmed.startsWith('/api/media/') || trimmed.startsWith('/uploads/')) {
    return `${BACKEND_ORIGIN}${trimmed}`;
  }
  if (trimmed.startsWith('uploads/')) {
    return `${BACKEND_ORIGIN}/${trimmed}`;
  }
  return trimmed;
};

const API = axios.create({
  baseURL: BASE_URL,
  withCredentials: false
});

export { API };

API.interceptors.request.use((req) => {
  try {
    const raw = localStorage.getItem('profile');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.token) {
        req.headers.Authorization = `Bearer ${parsed.token}`;
      }
    }
  } catch {
    localStorage.removeItem('profile');
  }
  return req;
});

API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      const hasProfile = Boolean(localStorage.getItem('profile'));
      localStorage.removeItem('profile');
      if (hasProfile && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('fc:unauthorized'));
        const publicPaths = ['/', '/login', '/user-login', '/farmer-login', '/delivery-login', '/delivery-register', '/admin-login', '/register', '/verify-otp', '/forgot-password'];
        if (!publicPaths.some((p) => window.location.pathname === p || window.location.pathname.startsWith('/login/'))) {
          window.location.href = '/';
        }
      }
    }
    return Promise.reject(error);
  }
);

// Auth & Account
export const signIn = (formData) => API.post('/auth/login', formData);
export const signUp = (formData) => API.post('/auth/register', formData);
export const deliverySignUp = (formData) => API.post('/auth/delivery-register', formData);
export const verifyOTP = (otpData) => API.post('/auth/verify-otp', otpData);
export const resendOTP = (emailData) => API.post('/auth/resend-otp', emailData);
export const forgotPassword = (data) => API.post('/auth/forgot-password', data);
export const resetPassword = (data) => API.post('/auth/reset-password', data);
export const signOut = () => API.post('/auth/logout');
export const fetchProfile = () => API.get('/auth/profile');
export const updateProfile = (updatedData) => {
  if (updatedData instanceof FormData) {
    return API.put('/auth/profile', updatedData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
  }
  return API.put('/auth/profile', updatedData);
};

// Saved Addresses
export const fetchSavedAddresses = () => API.get('/auth/addresses');
export const addSavedAddress = (addressData) => API.post('/auth/addresses', addressData);
export const updateSavedAddress = (addressId, addressData) => API.put(`/auth/addresses/${addressId}`, addressData);
export const deleteSavedAddress = (addressId) => API.delete(`/auth/addresses/${addressId}`);

// Wishlist
export const fetchWishlist = () => API.get('/auth/wishlist');
export const addToWishlist = (productId) => API.post(`/auth/wishlist/${productId}`);
export const removeFromWishlist = (productId) => API.delete(`/auth/wishlist/${productId}`);

// Categories
export const fetchCategories = (params) => API.get('/categories', { params });
export const createCategory = (data) => API.post('/admin/categories', data);
export const updateCategory = (id, data) => API.put(`/admin/categories/${id}`, data);
export const deleteCategory = (id) => API.delete(`/admin/categories/${id}`);

// Products & Reviews
export const fetchProducts = (params) => API.get('/products', { params });
export const fetchProductById = (id) => API.get(`/products/${id}`);
export const createProduct = (newProduct) =>
  newProduct instanceof FormData
    ? API.post('/products', newProduct, { headers: { 'Content-Type': 'multipart/form-data' } })
    : API.post('/products', newProduct);
export const updateProduct = (id, updatedProduct) =>
  updatedProduct instanceof FormData
    ? API.put(`/products/${id}`, updatedProduct, { headers: { 'Content-Type': 'multipart/form-data' } })
    : API.put(`/products/${id}`, updatedProduct);
export const deleteProduct = (id) => API.delete(`/products/${id}`);
export const updateProductStock = (id, quantity) => API.patch(`/products/${id}/stock`, { quantity });
export const addReview = (id, reviewData) => API.post(`/products/${id}/review`, reviewData);
export const fetchFarmerReviews = () => API.get('/products/farmer/reviews');

// Orders & Payments
export const placeOrder = (orderData) => API.post('/orders', orderData);
export const fetchOrders = () => API.get('/orders');
export const fetchBuyerOrders = () => API.get('/orders/my-orders');
export const fetchFarmerOrders = () => API.get('/orders/farmer-orders');
export const fetchOrderById = (id) => API.get(`/orders/${id}`);
export const updateOrderStatus = (id, statusData) => API.patch(`/orders/${id}/status`, statusData);
export const cancelOrder = (id, reason) => API.patch(`/orders/${id}/cancel`, { reason });
export const requestReturn = (id, reasonData) => API.patch(`/orders/${id}/return`, reasonData);
export const createRazorpayOrder = (orderData) => API.post('/orders/razorpay-order', orderData);
export const verifyRazorpayPayment = (paymentData) => API.post('/orders/verify-payment', paymentData);
export const markOrderPaymentFailed = (id, data) => API.post(`/orders/${id}/payment-failed`, data);
export const processOrderRefund = (id, data) => API.post(`/orders/${id}/refund`, data);
export const fetchOrderInvoice = (id) => API.get(`/orders/${id}/invoice`);
export const downloadSalesReportCSV = () => API.get('/orders/export/csv', { responseType: 'blob' });

// Delivery & Live Tracking
export const fetchDeliveryOrders = () => API.get('/delivery/orders');
export const acceptDeliveryOrder = (id) => API.patch(`/delivery/orders/${id}/accept`);
export const rejectDeliveryOrder = (id, reason) => API.patch(`/delivery/orders/${id}/reject`, { reason });
export const updateDeliveryStatus = (id, statusData) =>
  statusData instanceof FormData
    ? API.patch(`/delivery/orders/${id}/status`, statusData, { headers: { 'Content-Type': 'multipart/form-data' } })
    : API.patch(`/delivery/orders/${id}/status`, statusData);
export const uploadDeliveryProof = (id, formData) =>
  API.post(`/delivery/orders/${id}/proof`, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
export const updateDeliveryLiveLocation = (id, locationData) => API.post(`/delivery/orders/${id}/location`, locationData);
export const fetchOrderTracking = (id) => API.get(`/delivery/track/${id}`);

// Admin Governance
export const fetchAllUsers = (params) => API.get('/admin/users', { params });
export const updateUserByAdmin = (id, data) => API.put(`/admin/users/${id}`, data);
export const toggleUserStatus = (id, status) => API.patch(`/admin/users/${id}/status`, { status });
export const verifyFarmer = (id) => API.patch(`/admin/verify/${id}`);
export const deleteUser = (id) => API.delete(`/admin/users/${id}`);
export const fetchAdminStats = () => API.get('/admin/stats');
export const fetchFarmerStats = () => API.get('/admin/farmer-stats');
export const fetchDeliveryPersonnel = () => API.get('/admin/delivery-personnel');
export const createDeliveryPersonnel = (data) => API.post('/admin/delivery-personnel', data);
export const reviewDeliveryApplication = (id, data) => API.patch(`/admin/delivery-personnel/${id}/review`, data);
export const assignDeliveryToOrder = (data) => API.post('/admin/assign-delivery', data);
export const updateOrderStatusByAdmin = (id, data) => API.patch(`/admin/orders/${id}/status`, data);
export const updateProductApproval = (id, data) => API.patch(`/admin/products/${id}/approval`, data);
export const fetchAdminReviews = () => API.get('/admin/reviews');
export const deleteReviewByAdmin = (productId, reviewId) => API.delete(`/admin/reviews/${productId}/${reviewId}`);
export const fetchAuditLogs = () => API.get('/admin/audit-logs');

// Notifications & Support
export const fetchNotifications = () => API.get('/notifications');
export const markNotificationRead = (id) => API.patch(`/notifications/${id}/read`);
export const markAllNotificationsRead = () => API.patch('/notifications/read-all');

export const createSupportTicket = (data) => API.post('/support', data);
export const fetchMyTickets = () => API.get('/support/my-tickets');
export const fetchAllTickets = (params) => API.get('/admin/tickets', { params });
export const replyToTicket = (id, data) => API.patch(`/admin/tickets/${id}`, data);

// AI, Weather, Market & Nearby Farmers
export const chatWithBot = (message, language) => API.post('/ai/chat', { message, language });
export const diagnoseCropDisease = (formData) =>
  API.post('/ai/diagnose-crop', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
export const getCropRecommendation = (data) => API.post('/ai/crop-recommendation', data);
export const getPriceRecommendation = (data) => API.post('/ai/price-recommendation', data);
export const getSmartRecommendations = () => API.get('/ai/recommendations');
export const fetchWeather = (city) => API.get('/weather', { params: { city } });
export const fetchMarketTrends = () => API.get('/market/trends');
export const fetchNearbyFarmers = (params) => API.get('/farmers/nearby', { params });
export const uploadMediaFile = (formData) =>
  API.post('/media/upload', formData, { headers: { 'Content-Type': 'multipart/form-data' } });
