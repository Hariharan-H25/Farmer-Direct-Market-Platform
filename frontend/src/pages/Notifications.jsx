import { useState, useEffect, useCallback } from 'react';
import { Bell, CheckCheck, Check, Loader2 } from 'lucide-react';
import { fetchNotifications, markNotificationRead, markAllNotificationsRead } from '../api';

const Notifications = () => {
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    try {
      setLoading(true);
      const { data } = await fetchNotifications();
      setNotifications(data?.notifications || []);
      setUnreadCount(data?.unreadCount || 0);
    } catch {
      setNotifications([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(loadNotifications, 0);
    return () => clearTimeout(t);
  }, [loadNotifications]);

  const handleMarkRead = async (id) => {
    try {
      await markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n._id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
      window.dispatchEvent(new CustomEvent('fc:notifications-updated'));
    } catch {
      // ignore
    }
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
      window.dispatchEvent(new CustomEvent('fc:notifications-updated'));
    } catch {
      // ignore
    }
  };

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <Loader2 className="animate-spin text-primary" size={36} />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl sm:text-3xl font-black text-gray-900 dark:text-white flex items-center gap-2">
            <Bell className="text-primary dark:text-emerald-400" /> Notifications
          </h1>
          <p className="text-xs sm:text-sm text-gray-500 dark:text-gray-400 mt-1">
            Order updates, delivery alerts, stock notices, and support replies ({unreadCount} unread).
          </p>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAll}
            className="px-4 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCheck size={15} /> Mark All Read
          </button>
        )}
      </div>

      <div className="space-y-3">
        {notifications.map((n) => (
          <div
            key={n._id}
            className={`p-4 rounded-2xl border transition-all flex items-start justify-between gap-4 ${
              n.isRead
                ? 'bg-white dark:bg-gray-900 border-gray-200 dark:border-gray-800'
                : 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
            }`}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300">
                  {n.type}
                </span>
                <h3 className="font-bold text-sm text-gray-900 dark:text-white">{n.title}</h3>
              </div>
              <p className="text-xs text-gray-600 dark:text-gray-300">{n.message}</p>
              <span className="text-[11px] text-gray-400 block">{new Date(n.createdAt).toLocaleString()}</span>
            </div>

            {!n.isRead && (
              <button
                type="button"
                onClick={() => handleMarkRead(n._id)}
                className="px-3 py-1.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 text-xs font-bold text-primary dark:text-emerald-400 flex items-center gap-1 shrink-0 cursor-pointer"
              >
                <Check size={13} /> Read
              </button>
            )}
          </div>
        ))}

        {notifications.length === 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-3xl p-12 text-center border border-gray-200 dark:border-gray-800 text-gray-400 text-sm">
            You have no notifications yet.
          </div>
        )}
      </div>
    </div>
  );
};

export default Notifications;
