import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { KeyRound, Mail, Lock, ShieldCheck, ArrowRight, Loader2, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react';
import { forgotPassword, resetPassword, resendOTP } from '../api';

const ForgotPassword = () => {
  const navigate = useNavigate();
  const [step, setStep] = useState(1); // 1 = request OTP, 2 = enter OTP + new password
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleRequestCode = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    setSuccessMsg('');

    try {
      const { data } = await forgotPassword({ email: email.trim() });
      setSuccessMsg(data?.message || 'Verification code sent to your email.');
      setCooldown(60);
      setStep(2);
    } catch (err) {
      if (err.response?.status === 429 && err.response.data?.waitSeconds) {
        setCooldown(err.response.data.waitSeconds);
        setStep(2);
      }
      setError(err.response?.data?.message || 'Unable to send password reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || !email.trim()) return;
    setResending(true);
    setError('');
    setSuccessMsg('');
    try {
      const { data } = await resendOTP({ email: email.trim(), purpose: 'reset' });
      setSuccessMsg(data?.message || 'Fresh reset code sent to your email.');
      setCooldown(60);
    } catch (err) {
      if (err.response?.status === 429 && err.response.data?.waitSeconds) {
        setCooldown(err.response.data.waitSeconds);
      }
      setError(err.response?.data?.message || 'Failed to resend reset code.');
    } finally {
      setResending(false);
    }
  };

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');

    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const { data } = await resetPassword({
        email: email.trim(),
        otp: otp.trim(),
        newPassword,
        confirmPassword
      });
      setSuccessMsg(data?.message || 'Password reset successfully!');
      setTimeout(() => navigate('/login', { replace: true }), 1400);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[85vh] flex items-center justify-center px-4 py-14 bg-gray-50 dark:bg-slate-950 transition-colors">
      <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-gray-200 dark:border-white/10 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6">
        <div className="text-center space-y-2">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
            <KeyRound size={32} />
          </div>
          <h2 className="text-2xl font-black text-gray-900 dark:text-white">
            {step === 1 ? 'Forgot Password' : 'Reset Your Password'}
          </h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            {step === 1
              ? 'Enter your registered email address to receive a 6-digit OTP (expires in 5 minutes).'
              : `Enter the 6-digit OTP sent to ${email} and choose a new password.`}
          </p>
        </div>

        {error && (
          <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 p-3.5 rounded-xl text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
            <AlertCircle size={18} className="shrink-0 text-red-500" />
            <span className="font-medium">{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 p-3.5 rounded-xl text-emerald-700 dark:text-emerald-300 text-xs flex items-center gap-2">
            <CheckCircle2 size={18} className="shrink-0 text-emerald-500" />
            <span className="font-bold">{successMsg}</span>
          </div>
        )}

        {step === 1 ? (
          <form onSubmit={handleRequestCode} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                Registered Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-3 text-gray-400" size={17} />
                <input
                  type="email"
                  required
                  placeholder="yourname@gmail.com"
                  className="input-field pl-10"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full btn-primary py-3 rounded-xl text-sm flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="animate-spin" size={18} /> : <>Send Reset OTP <ArrowRight size={16} /></>}
            </button>
          </form>
        ) : (
          <form onSubmit={handleResetSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                6-Digit Verification OTP
              </label>
              <div className="relative">
                <ShieldCheck className="absolute left-3.5 top-3 text-gray-400" size={17} />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  placeholder="123456"
                  className="input-field pl-10 font-mono tracking-[6px] font-bold"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                New Password (min 6 chars)
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 text-gray-400" size={17} />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  className="input-field pl-10"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 dark:text-gray-300 mb-1">
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-3 text-gray-400" size={17} />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="••••••••"
                  className="input-field pl-10"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading || otp.length < 6}
              className="w-full btn-primary py-3 rounded-xl text-sm flex items-center justify-center gap-2"
            >
              {loading ? <Loader2 className="animate-spin" size={18} /> : <>Reset Password <ArrowRight size={16} /></>}
            </button>

            <div className="flex items-center justify-between text-xs pt-2 border-t border-gray-100 dark:border-gray-800">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="text-gray-500 hover:underline cursor-pointer"
              >
                Change Email
              </button>
              <button
                type="button"
                onClick={handleResend}
                disabled={cooldown > 0 || resending}
                className={`font-bold flex items-center gap-1 ${
                  cooldown > 0 ? 'text-gray-400 cursor-not-allowed' : 'text-primary dark:text-emerald-400 hover:underline cursor-pointer'
                }`}
              >
                <RefreshCw size={12} className={resending ? 'animate-spin' : ''} />
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend Code'}
              </button>
            </div>
          </form>
        )}

        <div className="text-center pt-2 border-t border-gray-100 dark:border-gray-800">
          <Link to="/login" className="text-xs text-gray-500 hover:text-primary dark:text-gray-400 font-bold">
            &larr; Return to Sign In
          </Link>
        </div>
      </div>
    </div>
  );
};

export default ForgotPassword;
