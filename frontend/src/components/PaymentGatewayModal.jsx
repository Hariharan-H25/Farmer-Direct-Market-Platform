import { useState, useEffect, useCallback } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { CreditCard, Loader2, ShieldCheck, AlertCircle, QrCode, XCircle } from 'lucide-react';
import { verifyRazorpayPayment, markOrderPaymentFailed } from '../api';

const loadRazorpayScript = () => {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (window.Razorpay) return Promise.resolve(true);

  return new Promise((resolve) => {
    const existing = document.querySelector('script[data-fc-razorpay="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(Boolean(window.Razorpay)));
      existing.addEventListener('error', () => resolve(false));
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.async = true;
    script.dataset.fcRazorpay = 'true';
    script.onload = () => resolve(Boolean(window.Razorpay));
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

const PaymentGatewayModal = ({
  order,
  gatewaySession,
  customerInfo,
  onSuccess,
  onFailure,
  onClose
}) => {
  const [busy, setBusy] = useState(false);
  const [localError, setLocalError] = useState('');
  const [checkoutLaunched, setCheckoutLaunched] = useState(false);

  const orderId = order?._id;
  const isLiveGateway = gatewaySession?.mode === 'razorpay_test' || gatewaySession?.mode === 'live';

  const handlePaymentFailure = useCallback(
    async (reasonText) => {
      if (!orderId) {
        if (onFailure) onFailure(reasonText);
        return;
      }
      try {
        await markOrderPaymentFailed(orderId, { reason: reasonText });
      } catch {
        // ignore secondary failure when recording status
      }
      if (onFailure) onFailure(reasonText);
    },
    [orderId, onFailure]
  );

  const launchRazorpayCheckout = useCallback(async () => {
    if (!order || !gatewaySession) return;
    setBusy(true);
    setLocalError('');

    const loaded = await loadRazorpayScript();
    if (!loaded || !window.Razorpay) {
      setBusy(false);
      setLocalError('Unable to load Razorpay Checkout SDK. Please check your network or disable ad-blockers.');
      return;
    }

    setCheckoutLaunched(true);
    const options = {
      key: gatewaySession.key,
      amount: gatewaySession.amount,
      currency: gatewaySession.currency || 'INR',
      name: 'FarmConnect Direct Market',
      description: `Order #${order._id.slice(-8).toUpperCase()}`,
      order_id: gatewaySession.id,
      prefill: {
        name: customerInfo?.name || order.shippingAddress?.recipientName || '',
        email: customerInfo?.email || '',
        contact: customerInfo?.phone || order.shippingAddress?.mobileNumber || ''
      },
      theme: { color: '#0F5A32' },
      handler: async (response) => {
        try {
          setBusy(true);
          const { data } = await verifyRazorpayPayment({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
            order_id: order._id
          });
          if (onSuccess) onSuccess(data);
        } catch (err) {
          const msg = err.response?.data?.message || 'Payment signature verification failed.';
          setLocalError(msg);
          await handlePaymentFailure(msg);
        } finally {
          setBusy(false);
        }
      },
      modal: {
        ondismiss: async () => {
          setBusy(false);
          setCheckoutLaunched(false);
          await handlePaymentFailure('Payment popup closed before completion.');
        }
      }
    };

    try {
      const rzp = new window.Razorpay(options);
      rzp.on('payment.failed', async (resp) => {
        setBusy(false);
        setCheckoutLaunched(false);
        const msg = resp?.error?.description || 'Razorpay payment failed.';
        setLocalError(msg);
        await handlePaymentFailure(msg);
      });
      rzp.open();
    } catch {
      setBusy(false);
      setCheckoutLaunched(false);
      setLocalError('Could not initialize Razorpay checkout dialog.');
    }
  }, [order, gatewaySession, customerInfo, onSuccess, handlePaymentFailure]);

  useEffect(() => {
    if (isLiveGateway && !checkoutLaunched) {
      const t = setTimeout(() => {
        launchRazorpayCheckout();
      }, 0);
      return () => clearTimeout(t);
    }
  }, [isLiveGateway, checkoutLaunched, launchRazorpayCheckout]);

  const handleConfirmSandboxPayment = async () => {
    if (!order || !gatewaySession) return;
    setBusy(true);
    setLocalError('');
    try {
      const { data } = await verifyRazorpayPayment({
        razorpay_order_id: gatewaySession.id,
        razorpay_payment_id: gatewaySession.sandboxPaymentId,
        razorpay_signature: gatewaySession.sandboxSignature,
        order_id: order._id
      });
      if (onSuccess) onSuccess(data);
    } catch (err) {
      const msg = err.response?.data?.message || 'Payment verification failed.';
      setLocalError(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCancelOrFail = async (reason) => {
    setBusy(true);
    await handlePaymentFailure(reason);
    setBusy(false);
    if (onClose) onClose();
  };

  if (!order || !gatewaySession) return null;

  const qrValue =
    gatewaySession.upiUri ||
    `upi://pay?pa=farmconnect@testupi&pn=FarmConnect&am=${Number(order.totalAmount || 0).toFixed(2)}&cu=INR&tr=${gatewaySession.id}`;

  return (
    <div className="fixed inset-0 bg-black/75 backdrop-blur-xs z-50 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-gray-900 rounded-3xl max-w-md w-full p-6 border border-gray-200 dark:border-gray-800 shadow-2xl space-y-5 max-h-[92vh] overflow-y-auto">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 rounded-2xl">
            <CreditCard size={24} />
          </div>
          <div>
            <h3 className="font-black text-lg text-gray-900 dark:text-white">Complete Online Payment</h3>
            <p className="text-xs text-gray-500">
              Mode:{' '}
              {gatewaySession.mode === 'live'
                ? 'Live Razorpay'
                : gatewaySession.mode === 'razorpay_test'
                  ? 'Razorpay Test Mode'
                  : 'Test Sandbox & UPI QR'}
            </p>
          </div>
        </div>

        {localError && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            <span>{localError}</span>
          </div>
        )}

        <div className="bg-gray-50 dark:bg-gray-800 rounded-2xl p-4 space-y-2 text-xs">
          <div className="flex justify-between">
            <span className="text-gray-500">Order Reference:</span>
            <span className="font-mono font-bold text-gray-900 dark:text-white">
              #{order._id.slice(-8).toUpperCase()}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-gray-500">Gateway Order ID:</span>
            <span className="font-mono text-gray-700 dark:text-gray-300 truncate max-w-[190px]">
              {gatewaySession.id}
            </span>
          </div>
          <div className="flex justify-between border-t border-gray-200 dark:border-gray-700 pt-2 text-sm font-black">
            <span>Payable Amount</span>
            <span className="text-primary dark:text-emerald-400">₹{order.totalAmount}</span>
          </div>
        </div>

        {!isLiveGateway && (
          <div className="bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 rounded-2xl p-4 flex flex-col items-center text-center space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-black text-emerald-800 dark:text-emerald-300">
              <QrCode size={15} /> Scan UPI QR (Test Mode)
            </div>
            <div className="p-3 bg-white rounded-2xl shadow-sm border border-emerald-100">
              <QRCodeSVG value={qrValue} size={152} level="M" includeMargin={false} />
            </div>
            <p className="text-[11px] text-gray-500 dark:text-gray-400">
              Amount locked to <strong>₹{order.totalAmount}</strong>. Sandbox payments verify via server-signed HMAC SHA-256.
            </p>
          </div>
        )}

        <div className="flex flex-col gap-2.5">
          {isLiveGateway ? (
            <button
              type="button"
              onClick={launchRazorpayCheckout}
              disabled={busy}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3 rounded-xl text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="animate-spin" size={18} /> : 'Open Razorpay Payment Window'}
            </button>
          ) : (
            <button
              type="button"
              onClick={handleConfirmSandboxPayment}
              disabled={busy}
              className="w-full bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3 rounded-xl text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {busy ? <Loader2 className="animate-spin" size={18} /> : (
                <>
                  <ShieldCheck size={17} /> Authorize &amp; Verify Test Payment
                </>
              )}
            </button>
          )}

          <div className="grid grid-cols-2 gap-2">
            {!isLiveGateway && (
              <button
                type="button"
                onClick={() => handleCancelOrFail('Simulated payment failure in test sandbox')}
                disabled={busy}
                className="py-2.5 rounded-xl border border-red-200 dark:border-red-900/60 text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center gap-1 cursor-pointer"
              >
                <XCircle size={13} /> Simulate Failure
              </button>
            )}
            <button
              type="button"
              onClick={() => handleCancelOrFail('Payment cancelled by user before completion')}
              disabled={busy}
              className={`${isLiveGateway ? 'col-span-2' : ''} py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 text-xs font-bold text-gray-600 dark:text-gray-300 cursor-pointer`}
            >
              Cancel Payment
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default PaymentGatewayModal;
