import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  CheckCheck,
  ExternalLink,
  RefreshCw,
  Send,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { adminApiFetch } from '../../lib/api';
import { AdminNotification } from '../../types';

interface AdminNotificationsModuleProps {
  soundEnabled: boolean;
  onToggleSound: () => void;
  onViewOrder: (orderId: number) => void;
  onViewPartnerApplications: () => void;
  onUnreadCountChange: (count: number) => void;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminNotificationsModule: React.FC<AdminNotificationsModuleProps> = ({
  soundEnabled,
  onToggleSound,
  onViewOrder,
  onViewPartnerApplications,
  onUnreadCountChange,
  onNotice,
  onError,
}) => {
  const [items, setItems] = useState<AdminNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [category, setCategory] = useState('all');
  const [loading, setLoading] = useState(true);

  // Customer Broadcast Form
  const [bTitle, setBTitle] = useState('');
  const [bBody, setBBody] = useState('');
  const [bBusy, setBBusy] = useState(false);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApiFetch<{ notifications: AdminNotification[]; unreadCount: number }>(
        `/api/admin/notifications?category=${encodeURIComponent(category)}`
      );
      setItems(res.notifications || []);
      setUnreadCount(res.unreadCount || 0);
      onUnreadCountChange(res.unreadCount || 0);
    } catch (err: any) {
      onError(err?.message || 'Unable to load Admin notifications.');
    } finally {
      setLoading(false);
    }
  }, [category, onUnreadCountChange, onError]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  const handleMarkRead = async (id: number) => {
    try {
      await adminApiFetch(`/api/admin/notifications/${id}/read`, { method: 'PATCH' });
      await loadNotifications();
    } catch (err: any) {
      onError(err?.message || 'Unable to mark notification as read.');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await adminApiFetch('/api/admin/notifications/read-all', { method: 'POST' });
      onNotice('All Admin notifications marked as read.');
      await loadNotifications();
    } catch (err: any) {
      onError(err?.message || 'Unable to clear unread notifications.');
    }
  };

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bTitle.trim() || !bBody.trim()) return;
    setBBusy(true);
    try {
      await adminApiFetch('/api/admin/notifications/broadcast', {
        method: 'POST',
        body: JSON.stringify({ title: bTitle.trim(), body: bBody.trim() }),
      });
      setBTitle('');
      setBBody('');
      onNotice('Platform announcement broadcasted to active customer accounts.');
    } catch (err: any) {
      onError(err?.message || 'Broadcast failed.');
    } finally {
      setBBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
      {/* Persistent Notification Feed */}
      <div className="xl:col-span-8 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 border border-zinc-200 dark:border-zinc-800 rounded-xl p-1 bg-white dark:bg-zinc-950">
            {[
              { key: 'all', label: 'All Alerts' },
              { key: 'new_order', label: 'New Orders' },
              { key: 'rider_alert', label: 'Rider Alerts' },
              { key: 'partner_application', label: 'Partner Applications' },
            ].map((c) => (
              <button
                key={c.key}
                type="button"
                onClick={() => setCategory(c.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  category === c.key
                    ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                    : 'text-zinc-600 dark:text-zinc-400'
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleSound}
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-600" /> : <VolumeX className="w-3.5 h-3.5 text-zinc-400" />}
              Chime {soundEnabled ? 'On' : 'Off'}
            </button>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="h-9 px-3 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <CheckCheck className="w-3.5 h-3.5" /> Mark All Read ({unreadCount})
              </button>
            )}
            <button
              type="button"
              onClick={loadNotifications}
              className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 divide-y divide-zinc-200 dark:divide-zinc-800">
          {loading ? (
            <div className="p-10 text-center text-xs text-zinc-500">Loading real-time notification center...</div>
          ) : items.length === 0 ? (
            <div className="p-12 text-center text-xs text-zinc-500">
              <Bell className="w-7 h-7 text-zinc-400 mx-auto mb-2" />
              No notifications yet. Instant alerts appear here automatically whenever a customer places an order, a rider rejects a delivery, or a partner submits an application.
            </div>
          ) : (
            items.map((n) => (
              <div
                key={n.id}
                className={`p-4 flex flex-wrap items-start justify-between gap-3 text-xs ${
                  !n.isRead ? 'bg-rose-50/40 dark:bg-rose-950/15' : ''
                }`}
              >
                <div className="space-y-1 flex-1 min-w-[240px]">
                  <div className="flex items-center gap-2">
                    <span className="uppercase font-bold text-[10px] tracking-wider text-rose-600 dark:text-rose-400">
                      {n.category.replace(/_/g, ' ')}
                    </span>
                    <span className="text-zinc-400">·</span>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                    {!n.isRead && <span className="text-[10px] font-bold uppercase text-emerald-600">UNREAD</span>}
                  </div>
                  <p className="text-sm font-bold text-zinc-900 dark:text-white">{n.title}</p>
                  <p className="text-zinc-600 dark:text-zinc-400">{n.body}</p>
                  {n.payloadJson?.itemsSummary && (
                    <p className="text-[11px] text-zinc-500 font-mono">
                      Items: {n.payloadJson.itemsSummary} · Payment: {String(n.payloadJson.paymentMethod || '').toUpperCase()} ({n.payloadJson.paymentStatus})
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {n.orderId && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.isRead) handleMarkRead(n.id);
                        onViewOrder(n.orderId!);
                      }}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold inline-flex items-center gap-1 hover:bg-rose-700"
                    >
                      View Order <ExternalLink className="w-3 h-3" />
                    </button>
                  )}
                  {n.category === 'partner_application' && (
                    <button
                      type="button"
                      onClick={() => {
                        if (!n.isRead) handleMarkRead(n.id);
                        onViewPartnerApplications();
                      }}
                      className="px-3 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                    >
                      Review Application
                    </button>
                  )}
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={() => handleMarkRead(n.id)}
                      className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold"
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Platform Broadcast Form */}
      <form
        onSubmit={handleBroadcast}
        className="xl:col-span-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-3.5 text-xs h-fit"
      >
        <h3 className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
          <Send className="w-4 h-4 text-rose-600" /> Broadcast Customer Announcement
        </h3>
        <p className="text-zinc-500">
          Send real-time platform announcements to registered customer accounts.
        </p>
        <input
          required
          value={bTitle}
          onChange={(e) => setBTitle(e.target.value)}
          placeholder="Announcement headline"
          className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
        />
        <textarea
          required
          rows={4}
          value={bBody}
          onChange={(e) => setBBody(e.target.value)}
          placeholder="Write your announcement message..."
          className="w-full p-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
        />
        <button
          type="submit"
          disabled={bBusy}
          className="w-full h-10 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold disabled:opacity-50"
        >
          {bBusy ? 'Sending...' : 'Send Broadcast Notification'}
        </button>
      </form>
    </div>
  );
};
