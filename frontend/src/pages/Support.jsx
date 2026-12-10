import { useState, useEffect, useCallback } from 'react';
import { LifeBuoy, Send, Loader2, CheckCircle2, AlertCircle, MessageSquare, Phone, Mail } from 'lucide-react';
import { createSupportTicket, fetchMyTickets, fetchOrders } from '../api';
import { useAuth } from '../context/AuthContext';

const Support = ({ initialSection = 'support' }) => {
  const { isAuthenticated, role } = useAuth();
  const [tickets, setTickets] = useState([]);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [form, setForm] = useState({
    subject: '',
    category: 'Order Issue',
    orderId: '',
    message: ''
  });

  const loadData = useCallback(async () => {
    if (!isAuthenticated) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [ticketRes, orderRes] = await Promise.all([
        fetchMyTickets().catch(() => ({ data: [] })),
        role !== 'delivery' && role !== 'admin'
          ? fetchOrders().catch(() => ({ data: [] }))
          : Promise.resolve({ data: [] })
      ]);
      setTickets(Array.isArray(ticketRes.data) ? ticketRes.data : []);
      setOrders(Array.isArray(orderRes.data) ? orderRes.data : []);
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, role]);

  useEffect(() => {
    const t = setTimeout(loadData, 0);
    return () => clearTimeout(t);
  }, [loadData]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setSuccess('');

    try {
      await createSupportTicket({
        subject: form.subject,
        category: form.category,
        orderId: form.orderId || undefined,
        message: form.message
      });
      setForm({ subject: '', category: 'Order Issue', orderId: '', message: '' });
      setSuccess('Support ticket submitted! Our team will respond shortly.');
      await loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
      <div className="bg-white dark:bg-gray-900 rounded-3xl p-6 sm:p-8 border border-gray-200 dark:border-gray-800 shadow-sm space-y-3">
        <div className="flex items-center gap-2.5">
          <span className="p-2.5 rounded-xl bg-emerald-100 dark:bg-emerald-950 text-primary dark:text-emerald-400">
            <LifeBuoy size={24} />
          </span>
          <div>
            <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white">
              {initialSection === 'about'
                ? 'About FarmConnect'
                : initialSection === 'faq'
                  ? 'Frequently Asked Questions'
                  : 'Customer Support & Complaints'}
            </h1>
            <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400">
              Direct farmer-to-consumer marketplace assistance, order resolution, and toll-free help desk.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 text-xs">
          <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-gray-800 flex items-center gap-3">
            <Phone size={18} className="text-primary dark:text-emerald-400" />
            <div>
              <span className="font-bold text-gray-900 dark:text-white block">24x7 Toll-Free Help Desk</span>
              <span className="text-gray-500 dark:text-gray-400">1800-3000-2434</span>
            </div>
          </div>
          <div className="p-3.5 rounded-2xl bg-gray-50 dark:bg-gray-800 flex items-center gap-3">
            <Mail size={18} className="text-primary dark:text-emerald-400" />
            <div>
              <span className="font-bold text-gray-900 dark:text-white block">Support Email</span>
              <span className="text-gray-500 dark:text-gray-400">support@farmconnect.com</span>
            </div>
          </div>
        </div>
      </div>

      {isAuthenticated && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Submit Complaint / Ticket */}
          <form
            onSubmit={handleSubmit}
            className="lg:col-span-5 bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200 dark:border-gray-800 space-y-4 shadow-sm"
          >
            <h2 className="text-lg font-black text-gray-900 dark:text-white flex items-center gap-2">
              <MessageSquare size={18} className="text-primary dark:text-emerald-400" /> Submit Complaint or Query
            </h2>

            {error && (
              <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 p-3 rounded-xl text-xs flex items-center gap-2">
                <AlertCircle size={15} /> {error}
              </div>
            )}
            {success && (
              <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300 p-3 rounded-xl text-xs flex items-center gap-2">
                <CheckCircle2 size={15} /> {success}
              </div>
            )}

            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">Issue Category</label>
                <select
                  className="input-field"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                >
                  <option value="Order Issue">Order Issue</option>
                  <option value="Delivery Delay">Delivery Delay</option>
                  <option value="Product Quality">Product Quality</option>
                  <option value="Payment">Payment</option>
                  <option value="Account">Account</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              {orders.length > 0 && (
                <div>
                  <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">Related Order (Optional)</label>
                  <select
                    className="input-field"
                    value={form.orderId}
                    onChange={(e) => setForm({ ...form, orderId: e.target.value })}
                  >
                    <option value="">-- Select an order --</option>
                    {orders.map((ord) => (
                      <option key={ord._id} value={ord._id}>
                        #{ord._id.slice(-6).toUpperCase()} - ₹{ord.totalAmount} ({ord.deliveryStatus})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">Subject *</label>
                <input
                  type="text"
                  required
                  placeholder="Brief summary of the issue"
                  className="input-field"
                  value={form.subject}
                  onChange={(e) => setForm({ ...form, subject: e.target.value })}
                />
              </div>

              <div>
                <label className="block font-bold text-gray-600 dark:text-gray-300 mb-1">Description *</label>
                <textarea
                  rows={4}
                  required
                  placeholder="Describe your concern in detail..."
                  className="input-field"
                  value={form.message}
                  onChange={(e) => setForm({ ...form, message: e.target.value })}
                />
              </div>
            </div>

            <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5 text-xs">
              {submitting ? <Loader2 size={15} className="animate-spin" /> : <Send size={15} />}
              <span>{submitting ? 'Submitting...' : 'Submit Ticket'}</span>
            </button>
          </form>

          {/* Ticket History */}
          <div className="lg:col-span-7 bg-white dark:bg-gray-900 rounded-3xl p-6 border border-gray-200 dark:border-gray-800 space-y-4 shadow-sm">
            <h2 className="text-lg font-black text-gray-900 dark:text-white">My Support Tickets ({tickets.length})</h2>
            {loading ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="animate-spin text-primary" size={28} />
              </div>
            ) : tickets.length === 0 ? (
              <p className="text-xs text-gray-400 text-center py-10">No support tickets submitted yet.</p>
            ) : (
              <div className="space-y-3">
                {tickets.map((t) => (
                  <div key={t._id} className="p-4 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-sm text-gray-900 dark:text-white">{t.subject}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          t.status === 'Resolved' || t.status === 'Closed'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {t.status}
                      </span>
                    </div>
                    <p className="text-gray-600 dark:text-gray-300">{t.message}</p>
                    {t.adminReply && (
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                        <span className="text-[10px] font-black uppercase text-emerald-700 dark:text-emerald-400 block mb-0.5">
                          Admin Response
                        </span>
                        <p className="text-gray-800 dark:text-gray-200">{t.adminReply}</p>
                      </div>
                    )}
                    <span className="text-[11px] text-gray-400 block">
                      {t.category} &bull; {new Date(t.createdAt).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default Support;
