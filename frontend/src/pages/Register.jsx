import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { signUp } from '../api';
import { User, Mail, Phone, Lock, Home, Loader2, AlertCircle, ChevronRight } from 'lucide-react';

import { useAuth } from '../context/AuthContext';
import { useLanguage } from '../context/LanguageContext';

const Register = () => {
  const [searchParams] = useSearchParams();
  const initialRole = searchParams.get('role') === 'farmer' ? 'farmer' : 'customer';
  const { login } = useAuth();
  const { t } = useLanguage();

  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
    role: initialRole,
    farmName: '',
    district: '',
    state: 'Tamil Nadu'
  });
  const [produceImage, setProduceImage] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (formData.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    const cleanPhone = formData.phone.replace(/\D/g, '');
    if (cleanPhone.length < 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    setLoading(true);
    const data = new FormData();
    Object.keys(formData).forEach((key) => {
      if (key === 'role') {
        data.append('role', formData.role === 'farmer' ? 'farmer' : 'buyer');
      } else {
        data.append(key, formData[key]);
      }
    });
    if (produceImage) data.append('produceImage', produceImage);

    try {
      const { data: responseData } = await signUp(data);

      if (responseData?.token && responseData?.result) {
        login(responseData);
        const userRole = responseData.result.role;
        if (userRole === 'farmer') navigate('/dashboard');
        else navigate('/products');
        return;
      }

      navigate(`/verify-otp?email=${encodeURIComponent(formData.email.trim())}`, {
        state: {
          email: formData.email.trim(),
          role: formData.role
        }
      });
    } catch (err) {
      if (err.code === 'ERR_NETWORK') {
        setError('Cannot reach backend server. Please verify network connection.');
      } else {
        setError(err.response?.data?.message || 'Registration failed. Please check your details.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen py-12 px-4 flex items-center justify-center bg-gray-50 dark:bg-gray-950 transition-colors">
      <div className="max-w-4xl w-full bg-white dark:bg-gray-900 rounded-3xl border border-gray-200 dark:border-gray-800 p-6 sm:p-10 shadow-xl space-y-8">
        <div className="text-center space-y-2">
          <h2 className="text-3xl sm:text-4xl font-black text-gray-900 dark:text-white">Join the Community</h2>
          <p className="text-gray-500 dark:text-gray-400 font-medium text-sm sm:text-base">
            Create an account using your personal Gmail or email — verified by 6-digit OTP
          </p>
        </div>

        <div className="flex p-1.5 bg-gray-100 dark:bg-gray-800 rounded-2xl max-w-sm mx-auto">
          <button
            type="button"
            onClick={() => setFormData({ ...formData, role: 'customer' })}
            className={`flex-1 py-2.5 rounded-xl font-bold transition-all text-sm cursor-pointer ${
              formData.role === 'customer'
                ? 'bg-white dark:bg-gray-900 shadow-sm text-primary dark:text-emerald-400'
                : 'text-gray-500 dark:text-gray-400'
            }`}
          >
            Customer
          </button>
          <button
            type="button"
            onClick={() => setFormData({ ...formData, role: 'farmer' })}
            className={`flex-1 py-2.5 rounded-xl font-bold transition-all text-sm cursor-pointer ${
              formData.role === 'farmer'
                ? 'bg-white dark:bg-gray-900 shadow-sm text-primary dark:text-emerald-400'
                : 'text-gray-500 dark:text-gray-400'
            }`}
          >
            Farmer
          </button>
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 p-4 rounded-2xl flex items-center space-x-3 text-sm border border-red-200 dark:border-red-900">
            <AlertCircle size={20} className="shrink-0" />
            <span className="font-bold">{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h3 className="font-black text-base text-gray-900 dark:text-white flex items-center gap-2">
                <User size={18} className="text-primary dark:text-emerald-400" /> Basic Information
              </h3>
              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  placeholder="First Name"
                  className="input-field"
                  required
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                />
                <input
                  type="text"
                  placeholder="Last Name"
                  className="input-field"
                  required
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                />
              </div>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 text-gray-400" size={18} />
                <input
                  type="email"
                  placeholder="yourname@gmail.com"
                  className="input-field pl-10"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>
              <div className="relative">
                <Phone className="absolute left-3.5 top-3 text-gray-400" size={18} />
                <input
                  type="tel"
                  maxLength={10}
                  placeholder="10-digit Mobile Number"
                  className="input-field pl-10"
                  required
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value.replace(/\D/g, '') })}
                />
              </div>
            </div>

            <div className="space-y-4">
              <h3 className="font-black text-base text-gray-900 dark:text-white flex items-center gap-2">
                <Lock size={18} className="text-primary dark:text-emerald-400" /> Security
              </h3>
              <input
                type="password"
                placeholder="Password (min 6 characters)"
                className="input-field"
                minLength={6}
                required
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
              />
              <input
                type="password"
                placeholder="Confirm Password"
                className="input-field"
                minLength={6}
                required
                value={formData.confirmPassword}
                onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
              />

              {formData.role === 'farmer' && (
                <div className="pt-2 space-y-3">
                  <h3 className="font-black text-base text-gray-900 dark:text-white flex items-center gap-2">
                    <Home size={18} className="text-primary dark:text-emerald-400" /> Farm Details
                  </h3>
                  <input
                    type="text"
                    placeholder="Farm Name"
                    className="input-field"
                    required
                    value={formData.farmName}
                    onChange={(e) => setFormData({ ...formData, farmName: e.target.value })}
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      placeholder="District"
                      className="input-field"
                      required
                      value={formData.district}
                      onChange={(e) => setFormData({ ...formData, district: e.target.value })}
                    />
                    <input
                      type="text"
                      placeholder="State"
                      className="input-field"
                      required
                      value={formData.state}
                      onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-gray-500 dark:text-gray-400">
                      Produce / Farm Sample Photo (Optional, JPG/PNG/WEBP max 5MB)
                    </label>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="w-full text-xs text-gray-500 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-bold file:bg-primary/10 file:text-primary border border-gray-200 dark:border-gray-700 p-2 rounded-xl"
                      onChange={(e) => setProduceImage(e.target.files?.[0] || null)}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          <button type="submit" disabled={loading} className="w-full btn-primary py-3.5 text-base shadow-lg">
            {loading ? (
              <Loader2 className="animate-spin" size={22} />
            ) : (
              <>
                {t('createAccount') || 'Create My Account'} <ChevronRight size={20} />
              </>
            )}
          </button>
        </form>

        <p className="text-center text-gray-500 dark:text-gray-400 font-medium text-sm">
          {t('alreadyHaveAccount') || 'Already a member?'}{' '}
          <Link to="/login" className="text-primary dark:text-emerald-400 font-black hover:underline">
            {t('signInHere') || 'Log in here'}
          </Link>
        </p>
      </div>
    </div>
  );
};

export default Register;
