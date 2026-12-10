import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Loader2,
  Plus,
  Sparkles,
  Store,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { FoodItem, OrderRecord, Restaurant, Review } from '../../types';
import { PartnerV2Tools } from './PartnerV2Tools';

interface RestaurantPortalProps {
  restaurants: Restaurant[];
  incomingOrderAlert: OrderRecord | null;
  onDismissAlert: () => void;
  onCatalogMutated: () => Promise<void>;
  isAuthenticated: boolean;
  onRequireAuth: () => Promise<boolean>;
}

interface PartnerDashboardData {
  restaurant: Restaurant;
  menu: FoodItem[];
  orders: OrderRecord[];
  staff: { id: number; name: string; email: string; staffRole: string; isActive: boolean }[];
  settlements: {
    id: number;
    periodLabel: string;
    grossSales: number;
    commissionAmount: number;
    netPayout: number;
    status: string;
  }[];
  reviews: Review[];
  metrics: {
    totalOrders: number;
    activeOrders: number;
    grossSales: number;
    commissionTotal: number;
    netRevenue: number;
    avgOrderValue: number;
  };
}

export const RestaurantPortal: React.FC<RestaurantPortalProps> = ({
  restaurants,
  incomingOrderAlert,
  onDismissAlert,
  onCatalogMutated,
  isAuthenticated,
  onRequireAuth,
}) => {
  const [selectedRestId, setSelectedRestId] = useState<number>(restaurants[0]?.id ?? 1);
  const [tab, setTab] = useState<'orders' | 'menu' | 'operations' | 'finance' | 'register'>('orders');
  const [data, setData] = useState<PartnerDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add Menu Item state
  const [itemName, setItemName] = useState('');
  const [itemSection, setItemSection] = useState('Signature');
  const [itemPrice, setItemPrice] = useState('320');
  const [itemDesc, setItemDesc] = useState('');
  const [itemVeg, setItemVeg] = useState(false);

  // Staff state
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffRole, setStaffRole] = useState<'manager' | 'chef' | 'cashier'>('chef');

  // Register restaurant state
  const [regName, setRegName] = useState('');
  const [regDesc, setRegDesc] = useState('');
  const [regArea, setRegArea] = useState('Gulshan & Banani');
  const [regAddress, setRegAddress] = useState('');
  const [regPhone, setRegPhone] = useState('+880 1711-000111');
  const [regCuisine, setRegCuisine] = useState('Bangladeshi');

  // Operations state
  const [openingHours, setOpeningHours] = useState('');
  const [discountLabel, setDiscountLabel] = useState('');
  const [prepMins, setPrepMins] = useState(20);

  // AI Insights state
  const [aiInsights, setAiInsights] = useState<{
    summary: string;
    demandForecast: string;
    menuRecommendations: string[];
    suggestedPromo: { title: string; code: string; rationale: string };
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const loadDashboard = useCallback(async (id: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<PartnerDashboardData>(`/api/restaurants/${id}/dashboard`);
      setData(res);
      setOpeningHours(res.restaurant.openingHours);
      setDiscountLabel(res.restaurant.discountLabel || '');
      setPrepMins(res.restaurant.avgPrepTimeMins);
    } catch (err: any) {
      setError(err?.message || 'Unable to load partner dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (restaurants.length > 0 && !restaurants.some((r) => r.id === selectedRestId)) {
      setSelectedRestId(restaurants[0].id);
    }
  }, [restaurants, selectedRestId]);

  useEffect(() => {
    if (selectedRestId) {
      loadDashboard(selectedRestId);
    }
  }, [selectedRestId, loadDashboard, incomingOrderAlert?.id]);

  const ensureAuth = async () => {
    if (isAuthenticated) return true;
    return await onRequireAuth();
  };

  const updateOrderStatus = async (orderId: number, status: string, note: string) => {
    if (!(await ensureAuth())) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, note, prepTimeMins: prepMins }),
      });
      setNotice(`Order updated to ${status.replace(/_/g, ' ')}.`);
      await loadDashboard(selectedRestId);
    } catch (err: any) {
      setError(err?.message || 'Failed to update order.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddMenuItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    setBusy(true);
    setError(null);
    try {
      await apiFetch(`/api/restaurants/${selectedRestId}/menu`, {
        method: 'POST',
        body: JSON.stringify({
          name: itemName.trim(),
          menuSection: itemSection.trim(),
          description: itemDesc.trim(),
          basePrice: Number(itemPrice),
          prepTimeMins: prepMins,
          isVeg: itemVeg,
        }),
      });
      setItemName('');
      setItemDesc('');
      setNotice('New dish added to live menu.');
      await loadDashboard(selectedRestId);
      await onCatalogMutated();
    } catch (err: any) {
      setError(err?.message || 'Could not add menu item.');
    } finally {
      setBusy(false);
    }
  };

  const toggleItemAvailability = async (item: FoodItem) => {
    if (!(await ensureAuth())) return;
    await apiFetch(`/api/menu-items/${item.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isAvailable: !item.isAvailable }),
    });
    await loadDashboard(selectedRestId);
    await onCatalogMutated();
  };

  const deleteItem = async (id: number) => {
    if (!(await ensureAuth())) return;
    await apiFetch(`/api/menu-items/${id}`, { method: 'DELETE' });
    await loadDashboard(selectedRestId);
    await onCatalogMutated();
  };

  const saveOperations = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    setBusy(true);
    try {
      await apiFetch(`/api/restaurants/${selectedRestId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          openingHours,
          avgPrepTimeMins: Number(prepMins),
          discountLabel: discountLabel.trim() || null,
        }),
      });
      setNotice('Kitchen hours & operations updated.');
      await loadDashboard(selectedRestId);
      await onCatalogMutated();
    } catch (err: any) {
      setError(err?.message || 'Failed to save operations.');
    } finally {
      setBusy(false);
    }
  };

  const toggleTempClosure = async () => {
    if (!data || !(await ensureAuth())) return;
    await apiFetch(`/api/restaurants/${selectedRestId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isTemporarilyClosed: !data.restaurant.isTemporarilyClosed }),
    });
    await loadDashboard(selectedRestId);
    await onCatalogMutated();
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    await apiFetch(`/api/restaurants/${selectedRestId}/staff`, {
      method: 'POST',
      body: JSON.stringify({ name: staffName.trim(), email: staffEmail.trim(), staffRole }),
    });
    setStaffName('');
    setStaffEmail('');
    setNotice('Staff member added.');
    await loadDashboard(selectedRestId);
  };

  const handleRegisterRestaurant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    setBusy(true);
    try {
      const created = await apiFetch<Restaurant>('/api/restaurants', {
        method: 'POST',
        body: JSON.stringify({
          name: regName.trim(),
          description: regDesc.trim(),
          area: regArea,
          address: regAddress.trim(),
          phone: regPhone.trim(),
          cuisineTypes: [regCuisine],
        }),
      });
      setRegName('');
      setRegDesc('');
      setRegAddress('');
      setNotice(`${created.name} registered and queued for admin verification.`);
      await onCatalogMutated();
      setSelectedRestId(created.id);
      setTab('orders');
    } catch (err: any) {
      setError(err?.message || 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const generateAIInsights = async () => {
    if (!(await ensureAuth())) return;
    setAiLoading(true);
    setError(null);
    try {
      const res = await apiFetch<any>('/api/ai/restaurant-insights', {
        method: 'POST',
        body: JSON.stringify({ restaurantId: selectedRestId }),
      });
      setAiInsights(res);
    } catch (err: any) {
      setError(err?.message || 'AI insights could not be generated.');
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-12 space-y-6">
      {/* Real-time Incoming Order Banner */}
      {incomingOrderAlert && (
        <div className="rounded-2xl bg-rose-600 text-white px-5 py-4 flex flex-wrap items-center justify-between gap-4 shadow-lg">
          <div className="flex items-center gap-3">
            <Bell className="w-5 h-5 shrink-0" />
            <div>
              <p className="text-sm font-bold">
                New Incoming Order {incomingOrderAlert.orderNumber} — {incomingOrderAlert.restaurantName}
              </p>
              <p className="text-xs text-rose-100">
                {incomingOrderAlert.customerName} · ৳{Math.round(incomingOrderAlert.totalAmount)} ·{' '}
                {incomingOrderAlert.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedRestId(incomingOrderAlert.restaurantId);
                setTab('orders');
                onDismissAlert();
              }}
              className="px-3.5 py-2 rounded-lg bg-white text-rose-700 text-xs font-bold hover:bg-rose-50"
            >
              Open Order
            </button>
            <button
              type="button"
              onClick={onDismissAlert}
              className="p-1.5 text-rose-100 hover:text-white"
              aria-label="Dismiss alert"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Header & Restaurant Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <p className="text-xs font-medium text-zinc-500">Restaurant Partner Portal</p>
          <h1 className="text-2xl font-extrabold text-zinc-900 tracking-tight mt-0.5">
            {data?.restaurant.name || 'Kitchen Operations'}
          </h1>
          {data && (
            <p className="text-xs text-zinc-500 mt-1">
              {data.restaurant.area} · {data.restaurant.isVerified ? 'Verified Partner' : 'Pending Verification'} ·{' '}
              Commission {Math.round(data.restaurant.commissionRate * 100)}%
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            value={selectedRestId}
            onChange={(e) => setSelectedRestId(Number(e.target.value))}
            aria-label="Select partner restaurant"
            className="h-10 px-3.5 rounded-xl bg-white border border-zinc-300 text-sm font-medium text-zinc-900"
          >
            {restaurants.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name} ({r.area})
              </option>
            ))}
          </select>

          {data && (
            <button
              type="button"
              onClick={toggleTempClosure}
              className={`h-10 px-4 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap ${
                data.restaurant.isTemporarilyClosed
                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              {data.restaurant.isTemporarilyClosed ? 'Kitchen Paused — Reopen' : 'Accepting Orders'}
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[
            { label: 'Active Orders', value: String(data.metrics.activeOrders) },
            { label: 'Total Orders', value: String(data.metrics.totalOrders) },
            { label: 'Gross Sales', value: `৳${data.metrics.grossSales.toLocaleString()}` },
            { label: 'Platform Commission', value: `৳${data.metrics.commissionTotal.toLocaleString()}` },
            { label: 'Net Kitchen Revenue', value: `৳${data.metrics.netRevenue.toLocaleString()}` },
          ].map((stat) => (
            <div key={stat.label} className="bg-white rounded-xl border border-zinc-200 p-4">
              <p className="text-xs text-zinc-500">{stat.label}</p>
              <p className="text-xl font-bold font-mono tabular-nums text-zinc-900 mt-1">
                {stat.value}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Sub-navigation Tabs */}
      <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-xl w-fit overflow-x-auto max-w-full">
        {(
          [
            { id: 'orders', label: 'Live Orders' },
            { id: 'menu', label: 'Menu & Pricing' },
            { id: 'operations', label: 'Hours & Staff' },
            { id: 'finance', label: 'Reports & AI Insights' },
            { id: 'register', label: 'Register Restaurant' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              tab === t.id ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="py-12 flex items-center justify-center text-zinc-500 text-sm gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading partner data...
        </div>
      ) : null}

      {/* TAB: LIVE ORDERS */}
      {tab === 'orders' && data && (
        <div className="space-y-4">
          {data.orders.length === 0 ? (
            <div className="bg-white rounded-2xl border border-zinc-200 p-10 text-center text-sm text-zinc-500">
              No orders yet for {data.restaurant.name}. Place one from the Customer Storefront to see real-time dispatch here.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {data.orders.map((ord) => (
                <div
                  key={ord.id}
                  className="bg-white rounded-2xl border border-zinc-200 p-5 space-y-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-mono text-zinc-500">
                        {ord.orderNumber} · {ord.paymentMethod.toUpperCase()} ({ord.paymentStatus})
                      </p>
                      <h3 className="text-base font-bold text-zinc-900 mt-0.5">
                        {ord.customerName}
                      </h3>
                      <p className="text-xs text-zinc-500">{ord.deliveryAddress}</p>
                    </div>
                    <div className="text-right">
                      <span className="text-xs font-semibold capitalize text-rose-700">
                        {ord.status.replace(/_/g, ' ')}
                      </span>
                      <p className="text-base font-bold font-mono tabular-nums text-zinc-900">
                        ৳{Math.round(ord.totalAmount)}
                      </p>
                    </div>
                  </div>

                  <div className="border-t border-zinc-100 pt-3 space-y-1 text-sm">
                    {ord.items.map((item) => (
                      <div key={item.id} className="flex justify-between text-xs text-zinc-700">
                        <span>
                          {item.quantity}× {item.itemName}
                          {item.variantName ? ` (${item.variantName})` : ''}
                        </span>
                        <span className="font-mono">৳{Math.round(item.totalPrice)}</span>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {ord.status === 'placed' && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateOrderStatus(ord.id, 'confirmed', 'Order accepted by kitchen')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Accept Order
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => updateOrderStatus(ord.id, 'cancelled', 'Rejected by kitchen')}
                          className="px-3.5 py-2 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 text-xs font-semibold"
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {ord.status === 'confirmed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateOrderStatus(ord.id, 'preparing', 'Kitchen started cooking')}
                        className="px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
                      >
                        Start Preparing
                      </button>
                    )}
                    {ord.status === 'preparing' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateOrderStatus(ord.id, 'ready', 'Packed and ready for rider pickup')}
                        className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                      >
                        Mark Ready for Pickup
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB: MENU MANAGEMENT */}
      {tab === 'menu' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleAddMenuItem}
            className="lg:col-span-4 bg-white rounded-2xl border border-zinc-200 p-5 space-y-3"
          >
            <h3 className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-rose-600" />
              Add New Dish
            </h3>
            <input
              type="text"
              required
              value={itemName}
              onChange={(e) => setItemName(e.target.value)}
              placeholder="Dish name"
              className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={itemSection}
                onChange={(e) => setItemSection(e.target.value)}
                placeholder="Category"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <input
                type="number"
                required
                min="20"
                value={itemPrice}
                onChange={(e) => setItemPrice(e.target.value)}
                placeholder="Price (BDT)"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
              />
            </div>
            <textarea
              rows={3}
              required
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              placeholder="Dish ingredients & description"
              className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
            />
            <label className="flex items-center gap-2 text-xs text-zinc-700">
              <input
                type="checkbox"
                checked={itemVeg}
                onChange={(e) => setItemVeg(e.target.checked)}
                className="accent-rose-600"
              />
              Vegetarian dish
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-10 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
            >
              Publish to Menu
            </button>
          </form>

          <div className="lg:col-span-8 bg-white rounded-2xl border border-zinc-200 overflow-hidden">
            <table className="w-full text-left text-sm">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-xs text-zinc-500">
                <tr>
                  <th className="py-3 px-4 font-semibold">Item</th>
                  <th className="py-3 px-4 font-semibold">Section</th>
                  <th className="py-3 px-4 font-semibold text-right">Price</th>
                  <th className="py-3 px-4 font-semibold text-right">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.menu.map((item) => (
                  <tr key={item.id} className="hover:bg-zinc-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-zinc-900">{item.name}</p>
                      <p className="text-xs text-zinc-500 line-clamp-1">{item.description}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-zinc-600">{item.menuSection}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                      ৳{item.basePrice}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => toggleItemAvailability(item)}
                        className={`text-xs font-semibold ${
                          item.isAvailable ? 'text-emerald-700' : 'text-red-600'
                        }`}
                      >
                        {item.isAvailable ? 'Available' : 'Sold Out'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => deleteItem(item.id)}
                        className="p-1.5 text-zinc-400 hover:text-red-600"
                        aria-label={`Delete ${item.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB: OPERATIONS & STAFF */}
      {tab === 'operations' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={saveOperations}
            className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4"
          >
            <h3 className="text-base font-bold text-zinc-900">Opening Hours & Campaigns</h3>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-600">Opening Hours</label>
              <input
                type="text"
                value={openingHours}
                onChange={(e) => setOpeningHours(e.target.value)}
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-600">
                Estimated Preparation Time (Minutes)
              </label>
              <input
                type="number"
                min={5}
                max={90}
                value={prepMins}
                onChange={(e) => setPrepMins(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-zinc-600">Promotional Offer Label</label>
              <input
                type="text"
                value={discountLabel}
                onChange={(e) => setDiscountLabel(e.target.value)}
                placeholder="e.g. 20% off orders over ৳500"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="px-5 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
            >
              Save Operations
            </button>
          </form>

          <div className="bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-zinc-900">Kitchen Staff Accounts</h3>
            <div className="divide-y divide-zinc-100">
              {data.staff.map((st) => (
                <div key={st.id} className="py-2.5 flex items-center justify-between text-sm">
                  <div>
                    <p className="font-semibold text-zinc-900">{st.name}</p>
                    <p className="text-xs text-zinc-500">{st.email}</p>
                  </div>
                  <span className="text-xs font-medium capitalize text-zinc-600">
                    {st.staffRole}
                  </span>
                </div>
              ))}
            </div>
            <form onSubmit={handleAddStaff} className="pt-3 border-t border-zinc-100 space-y-2.5">
              <p className="text-xs font-semibold text-zinc-700">Invite Staff Member</p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Full name"
                  className="h-9 px-3 rounded-lg border border-zinc-300 text-xs"
                />
                <input
                  type="email"
                  required
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="Email"
                  className="h-9 px-3 rounded-lg border border-zinc-300 text-xs"
                />
                <select
                  value={staffRole}
                  onChange={(e) => setStaffRole(e.target.value as any)}
                  className="h-9 px-3 rounded-lg border border-zinc-300 text-xs bg-white"
                >
                  <option value="manager">Manager</option>
                  <option value="chef">Chef</option>
                  <option value="cashier">Cashier</option>
                </select>
              </div>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-zinc-900 text-white text-xs font-semibold"
              >
                Add Staff
              </button>
            </form>
          </div>
        </div>
      )}

      {/* TAB: REPORTS & AI INSIGHTS */}
      {tab === 'finance' && data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
            <h3 className="text-base font-bold text-zinc-900">Settlement & Commission History</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 text-zinc-500">
                  <tr>
                    <th className="py-2.5 pr-4">Period</th>
                    <th className="py-2.5 px-3 text-right">Gross Sales</th>
                    <th className="py-2.5 px-3 text-right">Commission</th>
                    <th className="py-2.5 px-3 text-right">Net Payout</th>
                    <th className="py-2.5 pl-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {data.settlements.map((s) => (
                    <tr key={s.id}>
                      <td className="py-3 pr-4 font-medium text-zinc-900">{s.periodLabel}</td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        ৳{s.grossSales.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-zinc-600">
                        -৳{s.commissionAmount.toLocaleString()}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-zinc-900">
                        ৳{s.netPayout.toLocaleString()}
                      </td>
                      <td className="py-3 pl-3 text-right capitalize font-medium text-emerald-700">
                        {s.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="lg:col-span-5 bg-white rounded-2xl border border-zinc-200 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-zinc-900">AI Menu & Demand Optimizer</h3>
              <button
                type="button"
                disabled={aiLoading}
                onClick={generateAIInsights}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {aiLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                Analyze Menu
              </button>
            </div>
            {!aiInsights ? (
              <p className="text-sm text-zinc-500 leading-relaxed">
                Generate AI-powered pricing optimization, demand predictions, and promo campaign ideas based on {data.restaurant.name}&apos;s live PostgreSQL menu and sales data.
              </p>
            ) : (
              <div className="space-y-3 text-sm">
                <p className="text-zinc-800">{aiInsights.summary}</p>
                <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                  <p className="text-xs font-semibold text-zinc-500">Demand Forecast</p>
                  <p className="text-xs text-zinc-800 mt-1">{aiInsights.demandForecast}</p>
                </div>
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-zinc-500">Menu Actions</p>
                  <ul className="list-disc pl-4 space-y-1 text-xs text-zinc-700">
                    {aiInsights.menuRecommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                </div>
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                  <p className="text-xs font-bold text-rose-900">
                    Suggested Promo: {aiInsights.suggestedPromo.title} ({aiInsights.suggestedPromo.code})
                  </p>
                  <p className="text-xs text-rose-800 mt-0.5">{aiInsights.suggestedPromo.rationale}</p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB: REGISTER NEW RESTAURANT */}
      {tab === 'register' && (
        <form
          onSubmit={handleRegisterRestaurant}
          className="max-w-xl bg-white rounded-2xl border border-zinc-200 p-6 space-y-4"
        >
          <div className="flex items-center gap-2">
            <Store className="w-5 h-5 text-rose-600" />
            <h3 className="text-base font-bold text-zinc-900">Apply as a Restaurant Partner</h3>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
            <strong>Admin-Only Publishing:</strong> Applications submitted here are placed in{' '}
            <strong>Pending Review</strong> and will not appear on Food Express until verified and
            published by the Master Admin.
          </div>
          <input
            type="text"
            required
            value={regName}
            onChange={(e) => setRegName(e.target.value)}
            placeholder="Restaurant name"
            className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
          />
          <textarea
            rows={2}
            required
            value={regDesc}
            onChange={(e) => setRegDesc(e.target.value)}
            placeholder="Short description of your kitchen"
            className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
          />
          <div className="grid grid-cols-2 gap-3">
            <select
              value={regArea}
              onChange={(e) => setRegArea(e.target.value)}
              className="h-10 px-3 rounded-lg border border-zinc-300 text-sm bg-white"
            >
              <option>Gulshan & Banani</option>
              <option>Dhanmondi</option>
              <option>Uttara</option>
              <option>Bashundhara R/A</option>
              <option>Mirpur</option>
            </select>
            <select
              value={regCuisine}
              onChange={(e) => setRegCuisine(e.target.value)}
              className="h-10 px-3 rounded-lg border border-zinc-300 text-sm bg-white"
            >
              <option>Bangladeshi</option>
              <option>Burgers</option>
              <option>Pizza</option>
              <option>Thai</option>
              <option>Chinese</option>
              <option>Indian</option>
              <option>Bakery</option>
              <option>Healthy Food</option>
            </select>
          </div>
          <input
            type="text"
            required
            value={regAddress}
            onChange={(e) => setRegAddress(e.target.value)}
            placeholder="Full street address"
            className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
          />
          <input
            type="tel"
            required
            value={regPhone}
            onChange={(e) => setRegPhone(e.target.value)}
            placeholder="Kitchen hotline phone"
            className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold"
          >
            Submit Partner Application
          </button>
        </form>
      )}

      {/* V2 Smart Kitchen, Inventory, Dynamic Pricing, AI Analysts, Food Rescue & Events */}
      {data && tab !== 'register' && (
        <PartnerV2Tools
          restaurant={data.restaurant}
          menu={data.menu}
          orders={data.orders}
          isAuthenticated={isAuthenticated}
          onRequireAuth={onRequireAuth}
          onMutated={async () => {
            await loadDashboard(selectedRestId);
            await onCatalogMutated();
          }}
        />
      )}
    </div>
  );
};
