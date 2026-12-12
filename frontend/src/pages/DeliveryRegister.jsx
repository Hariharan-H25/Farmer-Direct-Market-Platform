import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Truck,
  User,
  Mail,
  Phone,
  Lock,
  MapPin,
  Eye,
  EyeOff,
  ShieldCheck,
  Loader2,
  AlertCircle,
  ChevronRight
} from 'lucide-react';
import { deliverySignUp } from '../api';

const VEHICLE_TYPES = ['Two-Wheeler', 'Bicycle / EV', 'Auto / Tempo', 'Mini-Truck / Van'];

const DeliveryRegister = () => {
  const navigate = useNavigate();
  const [formData, setFormData] = useState({
    firstName: '',
    lastName: '',
    email: '',
    phone: '',
    address: '',
    district: '',
    state: 'Tamil Nadu',
    serviceZone: '',
    vehicleType: 'Two-Wheeler',
    vehicleNumber: '',
    password: '',
    confirmPassword: ''
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const fullName = `${formData.firstName.trim()} ${formData.lastName.trim()}`.trim();
    if (fullName.length < 2) {
      setError('Please enter your first and last name.');
      return;
    }

    const cleanPhone = formData.phone.replace(/\D/g, '');
    if (cleanPhone.length !== 10 || /^(\d)\1{9}$/.test(cleanPhone)) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }

    if (formData.address.trim().length < 5) {
      setError('Please provide your full residential street address.');
      return;
    }

    if (!formData.district.trim()) {
      setError('Please enter your primary city or district.');
      return;
    }

    if (formData.vehicleType !== 'Bicycle / EV' && formData.vehicleNumber.trim().length < 4) {
      setError('Please enter a valid vehicle registration number.');
      return;
    }

    if (formData.password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const payload = {
        firstName: formData.firstName.trim(),
        lastName: formData.lastName.trim(),
        email: formData.email.trim(),
        phone: cleanPhone,
        address: formData.address.trim(),
        district: formData.district.trim(),
        state: formData.state.trim() || 'Tamil Nadu',
        serviceZone: formData.serviceZone.trim() || formData.district.trim(),
        vehicleType: formData.vehicleType,
        vehicleNumber: formData.vehicleNumber.trim().toUpperCase(),
        password: formData.password,
        confirmPassword: formData.confirmPassword
      };

      await deliverySignUp(payload);

      navigate(`/verify-otp?email=${encodeURIComponent(payload.email)}&role=delivery`, {
        state: {
          email: payload.email,
          role: 'delivery'
        }
      });
    } catch (err) {
      if (err.code === 'ERR_NETWORK') {
        setError('Cannot reach backend server. Please verify your network connection.');
      } else {
        setError(err.response?.data?.message || 'Delivery partner signup failed. Please check your details.');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen py-10 px-4 flex items-center justify-center bg-gradient-to-b from-sky-950/15 via-gray-50 to-gray-50 dark:from-sky-950/40 dark:via-gray-950 dark:to-gray-950 transition-colors">
      <div className="max-w-4xl w-full bg-white dark:bg-gray-900 rounded-3xl border border-sky-200/80 dark:border-sky-900/60 p-6 sm:p-10 shadow-xl space-y-7">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-sky-100 dark:bg-sky-950 border border-sky-300 dark:border-sky-800 flex items-center justify-center mx-auto text-sky-700 dark:text-sky-300 shadow-inner">
            <Truck size={30} />
          </div>
          <span className="text-[11px] uppercase tracking-wider font-extrabold px-3 py-1 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-800 dark:text-sky-300 inline-block border border-sky-300 dark:border-sky-800">
            Delivery Fleet Onboarding
          </span>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white">
            Delivery Boy Registration
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 max-w-xl mx-auto">
            Apply with your personal email (Gmail accepted). After 6-digit email OTP verification, your profile enters Admin review before dashboard access is enabled.
          </p>
        </div>

        {/* Approval workflow notice */}
        <div className="p-3.5 rounded-2xl bg-sky-50/80 dark:bg-sky-950/30 border border-sky-200 dark:border-sky-900/50 flex items-start gap-2.5 text-xs text-sky-900 dark:text-sky-200">
          <ShieldCheck size={18} className="text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
          <p className="leading-relaxed">
            <strong>Role Protection &amp; Verification:</strong> All applications through this form are registered as <strong>Delivery Partner</strong> accounts with <strong>Pending Admin Approval</strong> status once email OTP is verified.
          </p>
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-300 p-4 rounded-2xl flex items-center gap-3 text-xs sm:text-sm border border-red-200 dark:border-red-900">
            <AlertCircle size={19} className="shrink-0" />
            <span className="font-bold">{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-7">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Personal & Contact Details */}
            <div className="space-y-4">
              <h2 className="font-black text-sm uppercase tracking-wider text-gray-800 dark:text-gray-200 flex items-center gap-2">
                <User size={16} className="text-sky-600 dark:text-sky-400" /> Personal &amp; Contact
              </h2>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  name="firstName"
                  placeholder="First Name"
                  autoComplete="given-name"
                  className="input-field"
                  required
                  value={formData.firstName}
                  onChange={(e) => setFormData({ ...formData, firstName: e.target.value })}
                />
                <input
                  type="text"
                  name="lastName"
                  placeholder="Last Name"
                  autoComplete="family-name"
                  className="input-field"
                  required
                  value={formData.lastName}
                  onChange={(e) => setFormData({ ...formData, lastName: e.target.value })}
                />
              </div>

              <div className="relative">
                <Mail className="absolute left-3.5 top-3 text-gray-400" size={17} />
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  placeholder="yourname@gmail.com"
                  className="input-field pl-10"
                  required
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>

              <div className="relative">
                <Phone className="absolute left-3.5 top-3 text-gray-400" size={17} />
                <input
                  type="tel"
                  name="phone"
                  maxLength={10}
                  autoComplete="tel"
                  placeholder="10-digit Mobile Number"
                  className="input-field pl-10"
                  required
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value.replace(/\D/g, '') })}
                />
              </div>

              <div className="relative">
                <MapPin className="absolute left-3.5 top-3 text-gray-400" size={17} />
                <textarea
                  name="address"
                  rows={2}
                  placeholder="Residential Street / House Address"
                  className="input-field pl-10 resize-none"
                  required
                  value={formData.address}
                  onChange={(e) => setFormData({ ...formData, address: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <input
                  type="text"
                  name="district"
                  placeholder="City / District (e.g. Erode)"
                  className="input-field"
                  required
                  value={formData.district}
                  onChange={(e) => setFormData({ ...formData, district: e.target.value })}
                />
                <input
                  type="text"
                  name="state"
                  placeholder="State"
                  className="input-field"
                  required
                  value={formData.state}
                  onChange={(e) => setFormData({ ...formData, state: e.target.value })}
                />
              </div>
            </div>

            {/* Vehicle & Security */}
            <div className="space-y-4">
              <h2 className="font-black text-sm uppercase tracking-wider text-gray-800 dark:text-gray-200 flex items-center gap-2">
                <Truck size={16} className="text-sky-600 dark:text-sky-400" /> Vehicle &amp; Security
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  name="vehicleType"
                  aria-label="Vehicle Type"
                  className="input-field"
                  value={formData.vehicleType}
                  onChange={(e) => setFormData({ ...formData, vehicleType: e.target.value })}
                >
                  {VEHICLE_TYPES.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  name="vehicleNumber"
                  placeholder={formData.vehicleType === 'Bicycle / EV' ? 'Vehicle ID (Optional)' : 'Vehicle No. (e.g. TN33AB1234)'}
                  className="input-field uppercase"
                  required={formData.vehicleType !== 'Bicycle / EV'}
                  value={formData.vehicleNumber}
                  onChange={(e) => setFormData({ ...formData, vehicleNumber: e.target.value })}
                />
              </div>

              <input
                type="text"
                name="serviceZone"
                placeholder="Preferred Delivery Zone / Town (Optional)"
                className="input-field"
                value={formData.serviceZone}
                onChange={(e) => setFormData({ ...formData, serviceZone: e.target.value })}
              />

              <div className="space-y-1">
                <label htmlFor="delivery-reg-password" className="block text-xs font-bold text-gray-600 dark:text-gray-400">
                  Account Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 text-gray-400" size={17} />
                  <input
                    id="delivery-reg-password"
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Password (min 6 characters)"
                    className="input-field pl-10 pr-10"
                    minLength={6}
                    required
                    value={formData.password}
                    onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="delivery-reg-confirm" className="block text-xs font-bold text-gray-600 dark:text-gray-400">
                  Confirm Password
                </label>
                <div className="relative">
                  <Lock className="absolute left-3.5 top-3 text-gray-400" size={17} />
                  <input
                    id="delivery-reg-confirm"
                    name="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="Confirm Password"
                    className="input-field pl-10 pr-10"
                    minLength={6}
                    required
                    value={formData.confirmPassword}
                    onChange={(e) => setFormData({ ...formData, confirmPassword: e.target.value })}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                    className="absolute right-3 top-2.5 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200 cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                </div>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-sky-600 hover:bg-sky-700 text-white font-black py-3.5 px-5 rounded-xl text-sm sm:text-base flex items-center justify-center gap-2 shadow-lg hover:shadow-sky-600/20 transition-all cursor-pointer disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="animate-spin" size={20} />
            ) : (
              <>
                Submit Application &amp; Send Email OTP <ChevronRight size={19} />
              </>
            )}
          </button>
        </form>

        <div className="pt-4 border-t border-gray-100 dark:border-gray-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
          <p>
            Already an approved delivery partner?{' '}
            <Link to="/delivery-login" className="text-sky-600 dark:text-sky-400 font-bold hover:underline">
              Delivery Partner Sign In
            </Link>
          </p>
          <p>
            Looking for Customer or Farmer signup?{' '}
            <Link to="/register" className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline">
              Marketplace Registration
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
};

export default DeliveryRegister;
