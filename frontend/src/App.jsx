import { Suspense, lazy } from 'react';
import { Routes, Route, Link, Navigate, useLocation } from 'react-router-dom';
import { Phone, Mail, ShieldCheck } from 'lucide-react';
import Navbar from './components/Navbar';
import AIChatbot from './components/AIChatbot';
import { useAuth } from './context/AuthContext';
import { useLanguage } from './context/LanguageContext';

// Eagerly loaded landing & auth pages
import AuthLanding from './pages/AuthLanding';
import VerifyOTP from './pages/VerifyOTP';
import ForgotPassword from './pages/ForgotPassword';
import Home from './pages/Home';
import Login from './pages/Login';
import CustomerLogin from './pages/CustomerLogin';
import FarmerLogin from './pages/FarmerLogin';
import DeliveryLogin from './pages/DeliveryLogin';
import DeliveryRegister from './pages/DeliveryRegister';
import AdminLogin from './pages/AdminLogin';
import Register from './pages/Register';

// Lazy-loaded routes
const ProductBrowse = lazy(() => import('./pages/ProductBrowse'));
const ProductDetails = lazy(() => import('./pages/ProductDetails'));
const AdminDashboard = lazy(() => import('./pages/AdminDashboard'));
const FarmerDashboard = lazy(() => import('./pages/FarmerDashboard'));
const DeliveryDashboard = lazy(() => import('./pages/DeliveryDashboard'));
const Cart = lazy(() => import('./pages/Cart'));
const MarketIntelligence = lazy(() => import('./pages/MarketIntelligence'));
const Orders = lazy(() => import('./pages/Orders'));
const Profile = lazy(() => import('./pages/Profile'));
const Wishlist = lazy(() => import('./pages/Wishlist'));
const Notifications = lazy(() => import('./pages/Notifications'));
const Support = lazy(() => import('./pages/Support'));

const PageLoader = () => (
  <div className="min-h-[60vh] flex items-center justify-center">
    <div className="flex flex-col items-center gap-4">
      <div className="w-12 h-12 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin" />
      <p className="text-gray-400 text-sm font-medium">Loading FarmConnect...</p>
    </div>
  </div>
);

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { isAuthenticated, role, isVerified, userResult } = useAuth();

  if (!isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  if (!isVerified) {
    const email = userResult?.email || '';
    return <Navigate to={`/verify-otp?email=${encodeURIComponent(email)}`} replace />;
  }

  if (allowedRoles && allowedRoles.length > 0 && !allowedRoles.includes(role) && role !== 'admin') {
    if (role === 'farmer') return <Navigate to="/dashboard" replace />;
    if (role === 'delivery') return <Navigate to="/delivery" replace />;
    return <Navigate to="/products" replace />;
  }

  return children;
};

const RootRoute = () => {
  const { isAuthenticated, role, isVerified, userResult } = useAuth();

  if (!isAuthenticated) {
    return <AuthLanding />;
  }

  if (!isVerified) {
    const email = userResult?.email || '';
    return <Navigate to={`/verify-otp?email=${encodeURIComponent(email)}`} replace />;
  }

  if (role === 'farmer') return <Navigate to="/dashboard" replace />;
  if (role === 'delivery') return <Navigate to="/delivery" replace />;
  if (role === 'admin') return <Navigate to="/admin" replace />;
  return <Home />;
};

function App() {
  const { isAuthenticated } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  const isAuthLanding = location.pathname === '/' && !isAuthenticated;

  return (
    <div className="min-h-screen flex flex-col font-poppins bg-gray-50 dark:bg-gray-950 text-gray-900 dark:text-gray-100 selection:bg-primary/30 transition-colors duration-150">
      {!isAuthLanding && <Navbar />}

      <main className="flex-grow">
        <Suspense fallback={<PageLoader />}>
          <Routes>
            <Route path="/" element={<RootRoute />} />

            {/* Auth Routes */}
            <Route path="/login" element={<Login />} />
            <Route path="/user-login" element={<CustomerLogin />} />
            <Route path="/farmer-login" element={<FarmerLogin />} />
            <Route path="/delivery-login" element={<DeliveryLogin />} />
            <Route path="/delivery-register" element={<DeliveryRegister />} />
            <Route path="/admin-login" element={<AdminLogin />} />
            <Route path="/login/customer" element={<CustomerLogin />} />
            <Route path="/login/farmer" element={<FarmerLogin />} />
            <Route path="/login/delivery" element={<DeliveryLogin />} />
            <Route path="/login/admin" element={<AdminLogin />} />
            <Route path="/register" element={<Register />} />
            <Route path="/verify-otp" element={<VerifyOTP />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />

            {/* Shared Authenticated User Routes */}
            <Route path="/profile" element={<ProtectedRoute><Profile /></ProtectedRoute>} />
            <Route path="/notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
            <Route path="/support" element={<ProtectedRoute><Support /></ProtectedRoute>} />
            <Route path="/contact" element={<Support />} />
            <Route path="/about" element={<Support initialSection="about" />} />
            <Route path="/faq" element={<Support initialSection="faq" />} />
            <Route path="/terms" element={<Support />} />
            <Route path="/privacy" element={<Support />} />

            {/* Customer & Marketplace Protected Routes */}
            <Route path="/products" element={<ProtectedRoute><ProductBrowse /></ProtectedRoute>} />
            <Route path="/product/:id" element={<ProtectedRoute><ProductDetails /></ProtectedRoute>} />
            <Route path="/cart" element={<ProtectedRoute allowedRoles={['buyer', 'customer', 'admin']}><Cart /></ProtectedRoute>} />
            <Route path="/orders" element={<ProtectedRoute allowedRoles={['buyer', 'customer', 'admin']}><Orders /></ProtectedRoute>} />
            <Route path="/wishlist" element={<ProtectedRoute allowedRoles={['buyer', 'customer', 'admin']}><Wishlist /></ProtectedRoute>} />
            <Route path="/market" element={<ProtectedRoute><MarketIntelligence /></ProtectedRoute>} />

            {/* Farmer Dashboard */}
            <Route path="/dashboard" element={<ProtectedRoute allowedRoles={['farmer', 'admin']}><FarmerDashboard /></ProtectedRoute>} />

            {/* Delivery Logistics Hub */}
            <Route path="/delivery" element={<ProtectedRoute allowedRoles={['delivery', 'admin']}><DeliveryDashboard /></ProtectedRoute>} />

            {/* Admin Dashboard */}
            <Route path="/admin" element={<ProtectedRoute allowedRoles={['admin']}><AdminDashboard /></ProtectedRoute>} />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>

        {isAuthenticated && !isAuthLanding && <AIChatbot />}
      </main>

      {!isAuthLanding && (
        <footer className="bg-[#121c15] text-[#e3e7e5] pt-16 pb-8 border-t border-emerald-950">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="grid grid-cols-1 md:grid-cols-4 gap-12 pb-12 border-b border-emerald-900/60">
              <div className="space-y-4">
                <div className="text-2xl font-black tracking-tight text-white">
                  Farm<span className="text-primary">Connect</span>
                </div>
                <p className="text-sm text-gray-400 leading-relaxed">{t('heroSubtitle')}</p>
                <div className="space-y-2.5 pt-2 text-sm text-gray-400">
                  <div className="flex items-center gap-2">
                    <Phone size={16} className="text-primary" />
                    <span>1800-3000-2434 (Toll Free)</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Mail size={16} className="text-primary" />
                    <span>support@farmconnect.com</span>
                  </div>
                </div>
              </div>

              <div>
                <h4 className="text-white font-bold text-base mb-5 uppercase tracking-wider text-primary">
                  {t('products')}
                </h4>
                <ul className="space-y-3 text-sm text-gray-400">
                  <li><Link to="/products?category=Vegetables" className="hover:text-primary transition-colors">{t('Vegetables')}</Link></li>
                  <li><Link to="/products?category=Fruits" className="hover:text-primary transition-colors">{t('Fruits')}</Link></li>
                  <li><Link to="/products?category=Seeds" className="hover:text-primary transition-colors">{t('Seeds')}</Link></li>
                  <li><Link to="/products?category=Fertilizers" className="hover:text-primary transition-colors">{t('Fertilizers')}</Link></li>
                </ul>
              </div>

              <div>
                <h4 className="text-white font-bold text-base mb-5 uppercase tracking-wider text-primary">
                  {t('portalsAndHubs')}
                </h4>
                <ul className="space-y-3 text-sm text-gray-400">
                  <li><Link to="/login/customer" className="hover:text-primary transition-colors">{t('customerPortal')}</Link></li>
                  <li><Link to="/dashboard" className="hover:text-primary transition-colors">{t('farmerDashboard')}</Link></li>
                  <li><Link to="/delivery" className="hover:text-primary transition-colors">{t('deliveryPortal')}</Link></li>
                  <li><Link to="/support" className="hover:text-primary transition-colors">{t('customerSupport')}</Link></li>
                </ul>
              </div>

              <div className="bg-[#18271e] p-6 rounded-2xl border border-emerald-900/50 space-y-4">
                <h4 className="text-white font-black text-sm uppercase tracking-widest flex items-center gap-2">
                  <ShieldCheck size={16} className="text-primary" /> {t('freshProduceGuaranteed')}
                </h4>
                <p className="text-xs text-gray-400 leading-relaxed">
                  {t('footerGuaranteeDesc')}
                </p>
                <Link
                  to="/products"
                  className="inline-flex items-center gap-2 text-xs font-black bg-primary text-white hover:bg-[#0c4a29] transition-colors px-4 py-2.5 rounded-xl shadow-lg shadow-primary/10 w-full justify-center"
                >
                  {t('allProducts')}
                </Link>
              </div>
            </div>

            <div className="pt-8 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-gray-500 font-medium">
              <div>© 2026 FarmConnect. All rights reserved. | Production Ready v5.3.0</div>
              <div className="flex gap-6">
                <Link to="/privacy" className="hover:underline">Privacy Policy</Link>
                <Link to="/terms" className="hover:underline">Terms &amp; Conditions</Link>
                <Link to="/support" className="hover:underline">Support</Link>
              </div>
            </div>
          </div>
        </footer>
      )}
    </div>
  );
}

export default App;
