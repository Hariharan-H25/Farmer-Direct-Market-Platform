import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { 
  Sprout, ShieldCheck, Truck, ArrowRight, Lock, 
  Mail, User, Loader2, AlertCircle,
  Sparkles, Award, MapPin, ShoppingBag
} from 'lucide-react';
import { signIn, signUp } from '../api';
import { useLanguage } from '../context/LanguageContext';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';

const AuthLanding = () => {
  const { lang, switchLanguage, t } = useLanguage();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const [authMode, setAuthMode] = useState('login'); // 'login' or 'register'
  const [role, setRole] = useState('customer'); // 'customer' or 'farmer'

  // Login Form State
  const [loginForm, setLoginForm] = useState({ email: '', password: '' });
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  // Register Form State
  const [registerForm, setRegisterForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
    farmName: '',
    district: '',
    state: 'Tamil Nadu'
  });
  const [registerLoading, setRegisterLoading] = useState(false);
  const [registerError, setRegisterError] = useState('');

  const { login } = useAuth();

  const handleRoleRedirect = (userRole) => {
    switch (userRole) {
      case 'farmer':
        navigate('/dashboard');
        break;
      case 'delivery':
        navigate('/delivery');
        break;
      case 'admin':
        navigate('/admin');
        break;
      case 'buyer':
      case 'customer':
      default:
        navigate('/products');
        break;
    }
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setLoginLoading(true);
    setLoginError('');

    try {
      const { data } = await signIn(loginForm);
      login(data);
      const userRole = data?.result?.role || 'customer';
      handleRoleRedirect(userRole);
    } catch (err) {
      if (err.response?.data?.unverified) {
        navigate(`/verify-otp?email=${encodeURIComponent(loginForm.email.trim())}`, {
          state: { fromLogin: true, email: loginForm.email.trim() }
        });
      } else if (err.code === 'ERR_NETWORK') {
        setLoginError('Cannot reach backend server. Please check your network connection.');
      } else {
        setLoginError(err.response?.data?.message || 'Invalid email or password.');
      }
    } finally {
      setLoginLoading(false);
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setRegisterLoading(true);
    setRegisterError('');

    if (registerForm.password.length < 6) {
      setRegisterError('Password must be at least 6 characters long.');
      setRegisterLoading(false);
      return;
    }
    if (registerForm.password !== registerForm.confirmPassword) {
      setRegisterError("Passwords do not match.");
      setRegisterLoading(false);
      return;
    }
    const cleanPhone = registerForm.phone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      setRegisterError('Please enter a valid 10-digit mobile number.');
      setRegisterLoading(false);
      return;
    }

    try {
      const payload = {
        ...registerForm,
        role: role === 'farmer' ? 'farmer' : 'buyer'
      };

      const { data } = await signUp(payload);

      // If in automated test mode and returns token directly
      if (data?.token && data?.result) {
        login(data);
        handleRoleRedirect(data.result.role);
        return;
      }

      // Navigate to OTP verification page without exposing OTP
      navigate(`/verify-otp?email=${encodeURIComponent(registerForm.email.trim())}`, {
        state: {
          email: registerForm.email.trim(),
          role: data?.role || role
        }
      });
    } catch (err) {
      setRegisterError(err.response?.data?.message || 'Registration failed. Please check your details.');
    } finally {
      setRegisterLoading(false);
    }
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-gradient-to-b from-emerald-50 via-white to-gray-50 dark:from-emerald-950 dark:via-slate-900 dark:to-slate-950 text-gray-900 dark:text-white selection:bg-emerald-500/30 selection:text-emerald-700 dark:selection:text-emerald-300 transition-colors">
      
      {/* 1. Header Bar with Logo, Language & Theme */}
      <header className="border-b border-gray-200 dark:border-white/10 bg-white/80 dark:bg-black/30 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-emerald-600 to-green-400 flex items-center justify-center shadow-lg shadow-emerald-600/30">
              <Sprout className="text-white" size={22} />
            </div>
            <span className="text-xl sm:text-2xl font-black tracking-tight text-gray-900 dark:text-white">
              Farm<span className="text-emerald-600 dark:text-emerald-400">Connect</span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            {/* Language Switch */}
            <button
              type="button"
              onClick={() => switchLanguage(lang === 'en' ? 'ta' : 'en')}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-white/10 dark:hover:bg-white/15 text-xs font-bold text-gray-800 dark:text-white transition-colors border border-gray-200 dark:border-white/10"
              title="Toggle Language"
            >
              <span>{lang === 'en' ? 'தமிழ்' : 'English'}</span>
            </button>

            {/* Theme Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-lg bg-gray-100 hover:bg-gray-200 dark:bg-white/10 dark:hover:bg-white/15 text-xs transition-colors border border-gray-200 dark:border-white/10"
              title="Toggle Theme"
            >
              {theme === 'dark' ? '☀️' : '🌙'}
            </button>
          </div>
        </div>
      </header>

      {/* 2. Main Hero & Auth Container */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-8 items-center">
          
          {/* Left Column: Brand Hero & Value Propositions */}
          <div className="lg:col-span-7 space-y-8 text-center lg:text-left">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-400 text-xs font-black uppercase tracking-wider">
              <Sparkles size={14} /> {t('landingBadge')}
            </div>

            <h1 className="text-[28px] sm:text-5xl lg:text-6xl font-black text-gray-900 dark:text-white tracking-tight leading-[1.2] sm:leading-[1.15] break-words">
              {t('landingTitleLine1')} <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-700 via-green-600 to-teal-700 dark:from-emerald-400 dark:via-green-300 dark:to-teal-300">
                {t('landingTitleLine2')}
              </span>
            </h1>

            <p className="text-base sm:text-lg text-gray-600 dark:text-gray-300 max-w-2xl font-medium leading-relaxed">
              {t('landingDesc')}
            </p>

            {/* Feature Badges */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 text-left">
              <div className="p-4 rounded-2xl bg-white/90 dark:bg-white/5 border border-emerald-100 dark:border-white/10 shadow-sm dark:shadow-none backdrop-blur-sm">
                <ShieldCheck className="text-emerald-600 dark:text-emerald-400 mb-2" size={24} />
                <h2 className="font-bold text-sm text-gray-900 dark:text-white">{t('verifiedGrowers')}</h2>
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">{t('verifiedGrowersDesc')}</p>
              </div>

              <div className="p-4 rounded-2xl bg-white/90 dark:bg-white/5 border border-emerald-100 dark:border-white/10 shadow-sm dark:shadow-none backdrop-blur-sm">
                <Truck className="text-emerald-600 dark:text-emerald-400 mb-2" size={24} />
                <h2 className="font-bold text-sm text-gray-900 dark:text-white">{t('liveGpsTracking')}</h2>
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">{t('liveGpsTrackingDesc')}</p>
              </div>

              <div className="p-4 rounded-2xl bg-white/90 dark:bg-white/5 border border-emerald-100 dark:border-white/10 shadow-sm dark:shadow-none backdrop-blur-sm">
                <Award className="text-emerald-600 dark:text-emerald-400 mb-2" size={24} />
                <h2 className="font-bold text-sm text-gray-900 dark:text-white">{t('fairFarmPricing')}</h2>
                <p className="text-xs text-gray-600 dark:text-gray-400 mt-1">{t('fairFarmPricingDesc')}</p>
              </div>
            </div>

            {/* Security Notice */}
            <div className="flex items-center justify-center lg:justify-start gap-4 text-xs text-gray-600 dark:text-gray-400 pt-2">
              <span className="flex items-center gap-1"><Lock size={14} className="text-emerald-600 dark:text-emerald-400" /> {t('secureOtpNotice')}</span>
              <span>&bull;</span>
              <span className="flex items-center gap-1"><MapPin size={14} className="text-emerald-600 dark:text-emerald-400" /> {t('panIndiaDelivery')}</span>
            </div>
          </div>

          {/* Right Column: Clean Login & Register Card */}
          <div className="lg:col-span-5 w-full max-w-md mx-auto">
            <div className="bg-white dark:bg-slate-900/90 border border-gray-200 dark:border-white/15 rounded-3xl p-6 sm:p-8 shadow-xl dark:shadow-2xl backdrop-blur-xl relative">
              
              {/* 4 Separate Login Portals Selector Cards */}
              <div className="mb-5 space-y-2 text-left">
                <span className="text-[10px] uppercase font-black tracking-wider text-emerald-700 dark:text-emerald-400 block">
                  {t('chooseLoginPortal')}
                </span>
                <div className="grid grid-cols-4 gap-2 p-1.5 bg-gray-50 dark:bg-slate-950/70 rounded-2xl border border-gray-200 dark:border-white/10">
                  <Link
                    to="/user-login"
                    className="p-2 rounded-xl text-center transition-all bg-emerald-50 dark:bg-emerald-600/25 border border-emerald-300 dark:border-emerald-500/40 hover:bg-emerald-100 dark:hover:bg-emerald-600/35 text-emerald-900 dark:text-white flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <ShoppingBag size={17} className="text-emerald-600 dark:text-emerald-400" />
                    <span className="text-[10px] font-bold">{t('portalUserShort')}</span>
                  </Link>

                  <Link
                    to="/farmer-login"
                    className="p-2 rounded-xl text-center transition-all bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 hover:border-green-500/40 hover:bg-green-50 dark:hover:bg-green-950/40 text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <Sprout size={17} className="text-green-600 dark:text-green-400" />
                    <span className="text-[10px] font-bold">{t('portalFarmerShort')}</span>
                  </Link>

                  <Link
                    to="/delivery-login"
                    className="p-2 rounded-xl text-center transition-all bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 hover:border-sky-500/40 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <Truck size={17} className="text-sky-600 dark:text-sky-400" />
                    <span className="text-[10px] font-bold">{t('portalDeliveryShort')}</span>
                  </Link>

                  <Link
                    to="/admin-login"
                    className="p-2 rounded-xl text-center transition-all bg-white dark:bg-white/5 border border-gray-200 dark:border-white/10 hover:border-red-500/40 hover:bg-red-50 dark:hover:bg-red-950/40 text-gray-700 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <ShieldCheck size={17} className="text-red-600 dark:text-red-400" />
                    <span className="text-[10px] font-bold">{t('portalAdminShort')}</span>
                  </Link>
                </div>
              </div>

              {/* Tabs: Sign In vs Register */}
              <div className="flex p-1 bg-gray-100 dark:bg-white/10 rounded-2xl mb-5">
                <button
                  type="button"
                  onClick={() => { setAuthMode('login'); setLoginError(''); setRegisterError(''); }}
                  className={`flex-1 py-2.5 rounded-xl font-bold text-sm transition-all ${
                    authMode === 'login'
                      ? 'bg-emerald-700 text-white shadow-lg'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
                  }`}
                >
                  {t('signInTab')}
                </button>
                <button
                  type="button"
                  onClick={() => { setAuthMode('register'); setLoginError(''); setRegisterError(''); }}
                  className={`flex-1 py-2.5 rounded-xl font-bold text-sm transition-all ${
                    authMode === 'register'
                      ? 'bg-emerald-700 text-white shadow-lg'
                      : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'
                  }`}
                >
                  {t('registerTab')}
                </button>
              </div>

              {/* ─── TAB 1: LOGIN FORM ───────────────────────────── */}
              {authMode === 'login' && (
                <form onSubmit={handleLoginSubmit} className="space-y-4 animate-in fade-in duration-300">
                  <div className="text-left mb-3">
                    <h2 className="text-xl font-black text-gray-900 dark:text-white">{t('signInTitle')}</h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t('signInSubtitle')}</p>
                  </div>

                  {loginError && (
                    <div className="bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 p-3.5 rounded-xl text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                      <AlertCircle size={16} className="shrink-0 text-red-500 dark:text-red-400" />
                      <span className="font-semibold">{loginError}</span>
                    </div>
                  )}

                  <div className="space-y-3">
                    <div>
                      <label htmlFor="landing-login-email" className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">{t('emailAddress')}</label>
                      <div className="relative">
                        <Mail className="absolute left-3.5 top-3 text-gray-400" size={17} />
                        <input
                          id="landing-login-email"
                          name="email"
                          type="email"
                          autoComplete="email"
                          placeholder="you@farmconnect.com"
                          className="w-full bg-gray-50 dark:bg-slate-950/70 border border-gray-300 dark:border-white/15 focus:border-emerald-500 rounded-xl pl-10 pr-4 py-2.5 text-sm text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none transition-colors"
                          required
                          value={loginForm.email}
                          onChange={(e) => setLoginForm({ ...loginForm, email: e.target.value })}
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="landing-login-password" className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">{t('password')}</label>
                      <div className="relative">
                        <Lock className="absolute left-3.5 top-3 text-gray-400" size={17} />
                        <input
                          id="landing-login-password"
                          name="password"
                          type="password"
                          autoComplete="current-password"
                          placeholder="••••••••"
                          className="w-full bg-gray-50 dark:bg-slate-950/70 border border-gray-300 dark:border-white/15 focus:border-emerald-500 rounded-xl pl-10 pr-4 py-2.5 text-sm text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none transition-colors"
                          required
                          value={loginForm.password}
                          onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loginLoading}
                    className="w-full bg-emerald-700 hover:bg-emerald-600 text-white font-black py-3 px-4 rounded-xl shadow-lg shadow-emerald-600/30 transition-all flex items-center justify-center gap-2 text-sm mt-4 cursor-pointer disabled:opacity-50"
                  >
                    {loginLoading ? <Loader2 className="animate-spin" size={18} /> : (
                      <>
                        {t('signInButton')} <ArrowRight size={16} />
                      </>
                    )}
                  </button>

                  <div className="text-right">
                    <Link to="/forgot-password" className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-semibold">
                      {t('forgotPassword')}
                    </Link>
                  </div>

                  <div className="pt-3 border-t border-gray-200 dark:border-white/10 text-center">
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      {t('needAccount')}{' '}
                      <button
                        type="button"
                        onClick={() => setAuthMode('register')}
                        className="text-emerald-700 dark:text-emerald-400 font-bold hover:underline"
                      >
                        {t('registerFree')}
                      </button>
                    </p>
                  </div>
                </form>
              )}

              {/* ─── TAB 2: REGISTER FORM ────────────────────────── */}
              {authMode === 'register' && (
                <form onSubmit={handleRegisterSubmit} className="space-y-4 animate-in fade-in duration-300 text-left">
                  <div>
                    <h2 className="text-xl font-black text-gray-900 dark:text-white">{t('createAccountTitle')}</h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{t('createAccountSubtitle')}</p>
                  </div>

                  {/* Role Selector */}
                  <div>
                    <span className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1.5">{t('registeringAs')}</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setRole('customer')}
                        className={`p-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                          role === 'customer'
                            ? 'bg-emerald-50 dark:bg-emerald-600/20 border-emerald-500 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500'
                            : 'bg-gray-50 dark:bg-slate-950/50 border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        <User size={14} /> {t('customerBuyer')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setRole('farmer')}
                        className={`p-2.5 rounded-xl border text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                          role === 'farmer'
                            ? 'bg-emerald-50 dark:bg-emerald-600/20 border-emerald-500 text-emerald-700 dark:text-emerald-300 ring-1 ring-emerald-500'
                            : 'bg-gray-50 dark:bg-slate-950/50 border-gray-200 dark:border-white/10 text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                        }`}
                      >
                        <Sprout size={14} /> {t('farmerSeller')}
                      </button>
                    </div>
                  </div>

                  {registerError && (
                    <div className="bg-red-50 dark:bg-red-500/15 border border-red-200 dark:border-red-500/30 p-3 rounded-xl text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
                      <AlertCircle size={16} className="shrink-0 text-red-500 dark:text-red-400" />
                      <span className="font-semibold leading-relaxed">{registerError}</span>
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="landing-reg-firstname" className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">{t('firstName')}</label>
                        <input
                          id="landing-reg-firstname"
                          name="firstName"
                          type="text"
                          autoComplete="given-name"
                          placeholder="Ravi"
                          className="w-full bg-gray-50 dark:bg-slate-950/70 border border-gray-300 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                          required
                          value={registerForm.firstName}
                          onChange={(e) => setRegisterForm({ ...registerForm, firstName: e.target.value })}
                        />
                      </div>
                      <div>
                        <label htmlFor="landing-reg-lastname" className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">{t('lastName')}</label>
                        <input
                          id="landing-reg-lastname"
                          name="lastName"
                          type="text"
                          autoComplete="family-name"
                          placeholder="Kumar"
                          className="w-full bg-gray-50 dark:bg-slate-950/70 border border-gray-300 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                          required
                          value={registerForm.lastName}
                          onChange={(e) => setRegisterForm({ ...registerForm, lastName: e.target.value })}
                        />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="landing-reg-email" className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">{t('emailAddress')}</label>
                      <input
                        id="landing-reg-email"
                        name="email"
                        type="email"
                        autoComplete="email"
                        placeholder="yourname@gmail.com"
                        className="w-full bg-gray-50 dark:bg-slate-950/70 border border-gray-300 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                        required
                        value={registerForm.email}
                        onChange={(e) => setRegisterForm({ ...registerForm, email: e.target.value })}
                      />
                    </div>

                    <div>
                      <label htmlFor="landing-reg-phone" className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">{t('phoneNumber')}</label>
                      <input
                        id="landing-reg-phone"
                        name="phone"
                        type="tel"
                        autoComplete="tel"
                        placeholder="9876543210"
                        className="w-full bg-gray-50 dark:bg-slate-950/70 border border-gray-300 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                        required
                        value={registerForm.phone}
                        onChange={(e) => setRegisterForm({ ...registerForm, phone: e.target.value })}
                      />
                    </div>

                    {role === 'farmer' && (
                      <div className="space-y-2 bg-emerald-50 dark:bg-emerald-950/30 p-3 rounded-xl border border-emerald-200 dark:border-emerald-900/50">
                        <div>
                          <label htmlFor="landing-reg-farmname" className="block text-[11px] font-bold text-emerald-700 dark:text-emerald-300 mb-1">{t('farmName')}</label>
                          <input
                            id="landing-reg-farmname"
                            name="farmName"
                            type="text"
                            autoComplete="organization"
                            placeholder="Green Valley Farms"
                            className="w-full bg-white dark:bg-slate-950/70 border border-emerald-200 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                            required
                            value={registerForm.farmName}
                            onChange={(e) => setRegisterForm({ ...registerForm, farmName: e.target.value })}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label htmlFor="landing-reg-district" className="block text-[11px] font-bold text-emerald-700 dark:text-emerald-300 mb-1">{t('district')}</label>
                            <input
                              id="landing-reg-district"
                              name="district"
                              type="text"
                              autoComplete="address-level2"
                              placeholder="Erode"
                              className="w-full bg-white dark:bg-slate-950/70 border border-emerald-200 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                              required
                              value={registerForm.district}
                              onChange={(e) => setRegisterForm({ ...registerForm, district: e.target.value })}
                            />
                          </div>
                          <div>
                            <label htmlFor="landing-reg-state" className="block text-[11px] font-bold text-emerald-700 dark:text-emerald-300 mb-1">{t('state')}</label>
                            <input
                              id="landing-reg-state"
                              name="state"
                              type="text"
                              autoComplete="address-level1"
                              placeholder="Tamil Nadu"
                              className="w-full bg-white dark:bg-slate-950/70 border border-emerald-200 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                              required
                              value={registerForm.state}
                              onChange={(e) => setRegisterForm({ ...registerForm, state: e.target.value })}
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label htmlFor="landing-reg-password" className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">{t('password')}</label>
                        <input
                          id="landing-reg-password"
                          name="password"
                          type="password"
                          autoComplete="new-password"
                          placeholder="Min 6 chars"
                          className="w-full bg-gray-50 dark:bg-slate-950/70 border border-gray-300 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                          required
                          value={registerForm.password}
                          onChange={(e) => setRegisterForm({ ...registerForm, password: e.target.value })}
                        />
                      </div>
                      <div>
                        <label htmlFor="landing-reg-confirm" className="block text-[11px] font-bold text-gray-700 dark:text-gray-300 mb-1">{t('passwordConfirmShort')}</label>
                        <input
                          id="landing-reg-confirm"
                          name="confirmPassword"
                          type="password"
                          autoComplete="new-password"
                          placeholder="Re-type password"
                          className="w-full bg-gray-50 dark:bg-slate-950/70 border border-gray-300 dark:border-white/15 focus:border-emerald-500 rounded-xl px-3 py-2 text-xs text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 outline-none"
                          required
                          value={registerForm.confirmPassword}
                          onChange={(e) => setRegisterForm({ ...registerForm, confirmPassword: e.target.value })}
                        />
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={registerLoading}
                    className="w-full bg-emerald-700 hover:bg-emerald-600 text-white font-black py-3 px-4 rounded-xl shadow-lg shadow-emerald-600/30 transition-all flex items-center justify-center gap-2 text-sm mt-3 cursor-pointer disabled:opacity-50"
                  >
                    {registerLoading ? <Loader2 className="animate-spin" size={18} /> : (
                      <>
                        {t('verifyEmailOtpBtn')} <ArrowRight size={16} />
                      </>
                    )}
                  </button>
                </form>
              )}

            </div>
          </div>

        </div>
      </main>

    </div>
  );
};

export default AuthLanding;
