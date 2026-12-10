import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Package, Plus, ShoppingBasket, Truck } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { MartOrder, MartProduct } from '../../types';
import { FoodImage } from '../shared/FoodImage';

interface MartVendorPortalProps {
  isAuthenticated: boolean;
  onRequireAuth: () => Promise<boolean>;
}

const MART_CATS = [
  'Fresh vegetables',
  'Fruits',
  'Meat',
  'Fish',
  'Dairy',
  'Snacks',
  'Beverages',
  'Bakery',
  'Household essentials',
  'Daily groceries',
];

export const MartVendorPortal: React.FC<MartVendorPortalProps> = ({
  isAuthenticated,
  onRequireAuth,
}) => {
  const [tab, setTab] = useState<'orders' | 'catalog'>('orders');
  const [products, setProducts] = useState<MartProduct[]>([]);
  const [orders, setOrders] = useState<MartOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  // Add product form
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Fresh vegetables');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState(220);
  const [discountPercent, setDiscountPercent] = useState(0);
  const [unit, setUnit] = useState('1 kg');
  const [stockQuantity, setStockQuantity] = useState(35);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prods, ords] = await Promise.all([
        apiFetch<MartProduct[]>('/api/v2/mart/products'),
        apiFetch<MartOrder[]>('/api/v2/mart/orders'),
      ]);
      setProducts(prods);
      setOrders(ords);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAddProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/v2/mart/products', {
        method: 'POST',
        body: JSON.stringify({
          name,
          category,
          description,
          price,
          discountPercent,
          unit,
          stockQuantity,
        }),
      });
      setName('');
      setDescription('');
      setMsg('New grocery product published to Food Express Mart.');
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const updateOrderStatus = async (orderId: number, status: string) => {
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    try {
      await apiFetch(`/api/v2/mart/orders/${orderId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setMsg(`Mart order updated to ${status.replace(/_/g, ' ')}.`);
      await loadData();
    } finally {
      setBusy(false);
    }
  };

  const adjustStock = async (p: MartProduct, delta: number) => {
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    const nextStock = Math.max(0, p.stockQuantity + delta);
    await apiFetch(`/api/v2/mart/products/${p.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ stockQuantity: nextStock, isAvailable: nextStock > 0 }),
    });
    await loadData();
  };

  const totalGmv = orders.filter((o) => o.status !== 'cancelled').reduce((s, o) => s + o.totalAmount, 0);
  const lowStockCount = products.filter((p) => p.stockQuantity <= 10).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-900">Food Shop / Mart Vendor Dashboard</h1>
          <p className="text-sm text-zinc-500">
            Manage grocery SKUs, live inventory levels, discounts, and separate scheduled Mart deliveries.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('orders')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
              tab === 'orders'
                ? 'bg-[#E21B70] text-white'
                : 'bg-white border border-zinc-200 text-zinc-700'
            }`}
          >
            <Truck className="w-4 h-4" />
            Mart Fulfillment ({orders.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('catalog')}
            className={`px-4 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 ${
              tab === 'catalog'
                ? 'bg-[#E21B70] text-white'
                : 'bg-white border border-zinc-200 text-zinc-700'
            }`}
          >
            <ShoppingBasket className="w-4 h-4" />
            Grocery Inventory ({products.length})
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Mart GMV</p>
          <p className="text-xl font-mono font-bold text-zinc-900 mt-1">৳{Math.round(totalGmv).toLocaleString()}</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Active Mart Orders</p>
          <p className="text-xl font-mono font-bold text-zinc-900 mt-1">
            {orders.filter((o) => !['delivered', 'cancelled'].includes(o.status)).length}
          </p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Catalog Products</p>
          <p className="text-xl font-mono font-bold text-zinc-900 mt-1">{products.length}</p>
        </div>
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <p className="text-xs text-zinc-500">Low Stock SKUs (≤10)</p>
          <p className="text-xl font-mono font-bold text-amber-600 mt-1">{lowStockCount}</p>
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {msg}
        </div>
      )}

      {loading ? (
        <div className="py-12 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#E21B70]" />
        </div>
      ) : tab === 'orders' ? (
        <div className="space-y-3">
          {orders.length === 0 ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-sm text-zinc-500">
              No Mart grocery orders yet. Customers can order from the Food Express Mart tab.
            </div>
          ) : (
            orders.map((ord) => (
              <div
                key={ord.id}
                className="rounded-2xl border border-zinc-200 bg-white p-5 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-bold text-zinc-900">{ord.orderNumber}</span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded bg-zinc-100 text-zinc-700 capitalize">
                      {ord.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-600">
                    {ord.customerName} · {ord.deliveryAddress} · Slot: {ord.scheduledSlot}
                  </p>
                  <p className="text-xs text-zinc-500">
                    {ord.itemsJson.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-sm text-zinc-900 mr-2">৳{ord.totalAmount}</span>
                  {['packing', 'out_for_delivery', 'delivered'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={busy || ord.status === st}
                      onClick={() => updateOrderStatus(ord.id, st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border capitalize ${
                        ord.status === st
                          ? 'bg-[#E21B70] border-[#E21B70] text-white'
                          : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                      }`}
                    >
                      {st.replace(/_/g, ' ')}
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleAddProduct} className="lg:col-span-4 rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
              <Plus className="w-4 h-4 text-[#E21B70]" />
              Add Grocery / Mart Product
            </h3>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Product Name"
              className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
            />
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
            >
              {MART_CATS.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
            <textarea
              rows={2}
              required
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short product description"
              className="w-full p-3 rounded-lg border border-zinc-300 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={10}
                value={price}
                onChange={(e) => setPrice(Number(e.target.value))}
                placeholder="Price (৳)"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
              />
              <input
                type="number"
                min={0}
                max={70}
                value={discountPercent}
                onChange={(e) => setDiscountPercent(Number(e.target.value))}
                placeholder="Discount %"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                placeholder="Unit (e.g. 1 kg)"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <input
                type="number"
                min={0}
                value={stockQuantity}
                onChange={(e) => setStockQuantity(Number(e.target.value))}
                placeholder="Stock Qty"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-10 rounded-xl bg-[#E21B70] text-white text-xs font-semibold"
            >
              Publish Product
            </button>
          </form>

          <div className="lg:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {products.map((p) => (
              <div key={p.id} className="rounded-2xl border border-zinc-200 bg-white p-4 flex gap-3 items-start">
                <FoodImage src={p.imageUrl} alt={p.name} className="w-16 h-16 rounded-xl object-cover shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-semibold text-[#E21B70]">{p.category}</p>
                  <p className="text-sm font-bold text-zinc-900 truncate">{p.name}</p>
                  <p className="text-xs text-zinc-500">
                    ৳{p.price} · {p.discountPercent}% off · <Package className="w-3 h-3 inline" /> {p.stockQuantity} left
                  </p>
                  <div className="flex gap-1.5 mt-2">
                    <button
                      type="button"
                      onClick={() => adjustStock(p, 10)}
                      className="px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-zinc-200 text-xs font-semibold text-zinc-800"
                    >
                      +10 Stock
                    </button>
                    <button
                      type="button"
                      onClick={() => adjustStock(p, -5)}
                      className="px-2.5 py-1 rounded-lg border border-zinc-200 text-xs font-semibold text-zinc-700"
                    >
                      -5
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
