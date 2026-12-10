import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, ShieldCheck, Loader2, AlertCircle, ArrowRight } from 'lucide-react';
import { signIn } from '../api';
import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const AdminLogin = () => {
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { login } = useAuth();
  const { t } = useLanguage();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const { data } = await signIn({ ...formData, portal: 'admin' });
      const serverRole = data?.result?.role;

      if (serverRole !== 'admin') {
        setError(`Access denied. This account has role "${serverRole || 'unknown'}". Administrator credentials are required.`);
        return;
      }

      login(data);
      navigate('/admin', { replace: true });
    } catch (err) {
      if (err.response?.data?.unverified) {
        navigate(`/verify-otp?email=${encodeURIComponent(formData.email.trim())}`, {
          state: { fromLogin: true, email: formData.email.trim() }
        });
      } else if (err.code === 'ERR_NETWORK') {
        setError('Cannot reach server. Please check your network connection.');
      } else {
        setError(err.response?.data?.message || 'Invalid administrator credentials.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[88vh] flex items-center justify-center px-4 py-12 bg-gradient-to-b from-red-950/15 via-gray-50 to-gray-50 dark:from-red-950/30 dark:via-gray-950 dark:to-gray-950 transition-colors">
      <div className="max-w-md w-full bg-white dark:bg-gray-900 border border-red-200 dark:border-red-900/50 rounded-3xl p-6 sm:p-10 shadow-xl space-y-7">
        <div className="text-center space-y-2">
          <div className="w-16 h-16 rounded-2xl bg-red-100 dark:bg-red-950 border border-red-300 dark:border-red-800 flex items-center justify-center mx-auto text-red-700 dark:text-red-300 mb-2">
            <ShieldCheck size={34} />
          </div>
          <span className="text-[11px] uppercase tracking-wider font-extrabold px-3 py-1 rounded-full bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-300 inline-block border border-red-300 dark:border-red-800">
            {t('adminPortal')}
          </span>
          <h2 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white">
            {t('adminLogin')}
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {t('adminDesc')}
          </p>
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 p-3.5 rounded-xl flex items-center gap-2.5 text-xs border border-red-200 dark:border-red-500/30">
            <AlertCircle size={18} className="shrink-0" />
            <span className="font-semibold leading-relaxed">{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1">
            <label htmlFor="admin-login-email" className="block text-xs font-bold text-gray-700 dark:text-gray-300">
              {t('emailAddress')}
            </label>
            <div className="relative">
              <Mail className="absolute left-3.5 top-3 text-gray-400" size={18} />
              <input
                id="admin-login-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="admin@farmconnect.com"
                className="w-full bg-gray-50 dark:bg-gray-800/60 border border-gray-300 dark:border-gray-700 rounded-xl pl-10 pr-4 py-2.5 text-sm text-gray-900 dark:text-white outline-none focus:border-red-600 focus:ring-1 focus:ring-red-600 transition-colors"
                required
                value={formData.email}
                onChange={(e) => setFormData({ ...formData, email: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="admin-login-password" className="block text-xs font-bold text-gray-700 dark:text-gray-300">
              {t('password')}
            </label>
            <div className="relative">
              <Lock className="absolute left-3.5 top-3 text-gray-400" size={18} />
              <input
                id="admin-login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                placeholder="••••••••"
                className="w-full bg-gray-50 dark:bg-gray-800/60 border border-gray-300 dark:border-gray-700 rounded-xl pl-10 pr-4 py-2.5 text-sm text-gray-900 dark:text-white outline-none focus:border-red-600 focus:ring-1 focus:ring-red-600 transition-colors"
                required
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-3 px-4 rounded-xl text-sm flex justify-center items-center gap-2 shadow-md transition-all cursor-pointer disabled:opacity-50 mt-2"
          >
            {loading ? <Loader2 className="animate-spin" size={18} /> : (
              <>
                {t('adminLogin')} <ArrowRight size={16} />
              </>
            )}
          </button>
        </form>

        <div className="text-center">
          <Link to="/forgot-password" className="text-xs font-bold text-red-600 dark:text-red-400 hover:underline">
            {t('forgotPassword')}
          </Link>
        </div>

        <div className="pt-3 border-t border-gray-100 dark:border-gray-800 flex items-center justify-center gap-4 text-[11px] text-gray-500 dark:text-gray-400">
          <Link to="/user-login" className="hover:text-primary font-medium">{t('customerLogin')}</Link>
          <span>&bull;</span>
          <Link to="/farmer-login" className="hover:text-primary font-medium">{t('farmerLogin')}</Link>
          <span>&bull;</span>
          <Link to="/delivery-login" className="hover:text-primary font-medium">{t('deliveryLogin')}</Link>
        </div>
      </div>
    </div>
  );
};

export default AdminLogin;
