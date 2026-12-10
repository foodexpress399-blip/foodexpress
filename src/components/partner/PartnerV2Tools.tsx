import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Boxes,
  CalendarHeart,
  ChefHat,
  Leaf,
  Loader2,
  MessageSquareHeart,
  QrCode,
  TrendingUp,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  DynamicPricingRule,
  EventBooking,
  FoodItem,
  InventoryItem,
  KitchenStage,
  OrderRecord,
  PriceHistoryEntry,
  Restaurant,
} from '../../types';
import { RestaurantQRModal } from '../shared/RestaurantQRModal';

interface PartnerV2ToolsProps {
  restaurant: Restaurant;
  menu: FoodItem[];
  orders: OrderRecord[];
  isAuthenticated: boolean;
  onRequireAuth: () => Promise<boolean>;
  onMutated: () => Promise<void>;
}

const KITCHEN_STAGES: { key: KitchenStage; label: string }[] = [
  { key: 'order_received', label: '1. Received' },
  { key: 'order_accepted', label: '2. Accepted' },
  { key: 'preparing_ingredients', label: '3. Prep' },
  { key: 'cooking', label: '4. Cooking' },
  { key: 'packaging', label: '5. Packaging' },
  { key: 'ready_for_pickup', label: '6. Ready' },
  { key: 'picked_up', label: '7. Picked Up' },
];

export const PartnerV2Tools: React.FC<PartnerV2ToolsProps> = ({
  restaurant,
  menu,
  orders,
  isAuthenticated,
  onRequireAuth,
  onMutated,
}) => {
  const [subTab, setSubTab] = useState<'kitchen' | 'inventory' | 'pricing' | 'ai' | 'rescue_events'>('kitchen');
  const [qrOpen, setQrOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Inventory state (F11)
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [invSummary, setInvSummary] = useState<{
    lowStockCount: number;
    expiringSoonCount: number;
    totalInventoryValue: number;
    totalWastageValue: number;
  } | null>(null);
  const [newIngName, setNewIngName] = useState('');
  const [newIngStock, setNewIngStock] = useState(12);
  const [newIngUnit, setNewIngUnit] = useState('kg');
  const [newIngPrice, setNewIngPrice] = useState(320);
  const [newIngSupplier, setNewIngSupplier] = useState('Dhaka Fresh Wholesale');
  const [newIngExpiry, setNewIngExpiry] = useState('2026-12-28');

  // Dynamic Pricing state (F10)
  const [pricingRules, setPricingRules] = useState<DynamicPricingRule[]>([]);
  const [priceHistory, setPriceHistory] = useState<PriceHistoryEntry[]>([]);
  const [ruleName, setRuleName] = useState('Afternoon Happy Hour');
  const [ruleItemId, setRuleItemId] = useState<number>(menu[0]?.id ?? 0);
  const [rulePct, setRulePct] = useState(-10);
  const [ruleHours, setRuleHours] = useState('2:00 PM – 5:00 PM');
  const [applyNow, setApplyNow] = useState(true);

  // AI Analyst & Sentiment state (F12 & F13)
  const [analystReport, setAnalystReport] = useState<any>(null);
  const [sentimentReport, setSentimentReport] = useState<any>(null);

  // Food Rescue & Events state (F23 & F21)
  const [rescueTitle, setRescueTitle] = useState('Chef Surplus Dinner Combo');
  const [rescueOrig, setRescueOrig] = useState(500);
  const [rescueDisc, setRescueDisc] = useState(240);
  const [rescueQty, setRescueQty] = useState(6);
  const [rescueAllergens, setRescueAllergens] = useState('Contains dairy, gluten');
  const [eventsList, setEventsList] = useState<EventBooking[]>([]);
  const [quotePerGuest, setQuotePerGuest] = useState(650);
  const [quoteSummary, setQuoteSummary] = useState('Signature Kacchi, Roast, Kabab & Dessert Buffet');

  const notify = (text: string) => {
    setMsg(text);
    setErr(null);
    setTimeout(() => setMsg((p) => (p === text ? null : p)), 4000);
  };

  const loadModuleData = useCallback(async () => {
    try {
      const [invData, dpData, evData] = await Promise.all([
        apiFetch<{ items: InventoryItem[]; summary: any }>(`/api/v2/inventory?restaurantId=${restaurant.id}`),
        apiFetch<{ rules: DynamicPricingRule[]; history: PriceHistoryEntry[] }>(
          `/api/v2/restaurants/${restaurant.id}/dynamic-pricing`
        ),
        apiFetch<EventBooking[]>('/api/v2/events'),
      ]);
      setInventory(invData.items);
      setInvSummary(invData.summary);
      setPricingRules(dpData.rules);
      setPriceHistory(dpData.history);
      setEventsList(evData);
    } catch {
      // non-fatal
    }
  }, [restaurant.id]);

  useEffect(() => {
    loadModuleData();
  }, [loadModuleData]);

  const ensureAuth = async () => {
    if (isAuthenticated) return true;
    return await onRequireAuth();
  };

  const updateKitchenStage = async (orderId: number, stage: KitchenStage) => {
    if (!(await ensureAuth())) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v2/orders/${orderId}/kitchen-stage`, {
        method: 'PATCH',
        body: JSON.stringify({ stage }),
      });
      notify(`Kitchen stage updated to ${stage.replace(/_/g, ' ')}.`);
      await onMutated();
    } catch (e: any) {
      setErr(e?.message || 'Failed to update kitchen stage.');
    } finally {
      setBusy(false);
    }
  };

  const addInventoryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    setBusy(true);
    try {
      await apiFetch('/api/v2/inventory', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: restaurant.id,
          ownerScope: 'restaurant',
          ingredientName: newIngName,
          stockQuantity: newIngStock,
          unit: newIngUnit,
          purchasePrice: newIngPrice,
          supplierName: newIngSupplier,
          expiryDate: newIngExpiry,
          minStockLevel: 5,
        }),
      });
      setNewIngName('');
      notify('Ingredient added to Smart Inventory.');
      await loadModuleData();
    } catch (e: any) {
      setErr(e?.message || 'Could not add ingredient.');
    } finally {
      setBusy(false);
    }
  };

  const recordMovement = async (itemId: number, movementType: 'purchase' | 'consumption' | 'wastage', qty: number) => {
    if (!(await ensureAuth())) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v2/inventory/${itemId}/movement`, {
        method: 'POST',
        body: JSON.stringify({ movementType, quantity: qty }),
      });
      notify(`Logged ${movementType} (${qty}).`);
      await loadModuleData();
    } catch (e: any) {
      setErr(e?.message || 'Failed to log stock movement.');
    } finally {
      setBusy(false);
    }
  };

  const createPricingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    setBusy(true);
    setErr(null);
    try {
      await apiFetch(`/api/v2/restaurants/${restaurant.id}/dynamic-pricing`, {
        method: 'POST',
        body: JSON.stringify({
          foodItemId: ruleItemId || menu[0]?.id || null,
          ruleName,
          ruleType: 'time_of_day',
          adjustmentPercent: rulePct,
          activeHours: ruleHours,
          applyNow,
        }),
      });
      notify('Dynamic pricing rule saved & price history logged.');
      await Promise.all([loadModuleData(), onMutated()]);
    } catch (e: any) {
      setErr(e?.message || 'Rule violates admin min/max policy.');
    } finally {
      setBusy(false);
    }
  };

  const runBusinessAnalyst = async () => {
    if (!(await ensureAuth())) return;
    setBusy(true);
    setErr(null);
    try {
      const data = await apiFetch('/api/v2/ai/business-analyst', {
        method: 'POST',
        body: JSON.stringify({ restaurantId: restaurant.id }),
      });
      setAnalystReport(data);
    } catch (e: any) {
      setErr(e?.message || 'AI Business Analyst unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const runReviewAnalyzer = async () => {
    if (!(await ensureAuth())) return;
    setBusy(true);
    setErr(null);
    try {
      const data = await apiFetch('/api/v2/ai/review-analyzer', {
        method: 'POST',
        body: JSON.stringify({ restaurantId: restaurant.id }),
      });
      setSentimentReport(data);
    } catch (e: any) {
      setErr(e?.message || 'AI Review Analyzer unavailable.');
    } finally {
      setBusy(false);
    }
  };

  const publishFoodRescue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    setBusy(true);
    setErr(null);
    try {
      await apiFetch('/api/v2/rescue/listings', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: restaurant.id,
          title: rescueTitle,
          description: 'Freshly prepared surplus kitchen portions sealed hot today.',
          originalPrice: rescueOrig,
          discountedPrice: rescueDisc,
          availableQuantity: rescueQty,
          fulfillmentType: 'both',
          allergens: rescueAllergens,
          expiresInHours: 5,
        }),
      });
      notify('Surplus Food Rescue offer published live!');
    } catch (e: any) {
      setErr(e?.message || 'Failed to publish Food Rescue offer.');
    } finally {
      setBusy(false);
    }
  };

  const submitEventQuote = async (eventId: number) => {
    if (!(await ensureAuth())) return;
    setBusy(true);
    try {
      await apiFetch(`/api/v2/events/${eventId}/quotes`, {
        method: 'POST',
        body: JSON.stringify({
          providerName: restaurant.name,
          pricePerGuest: quotePerGuest,
          menuSummary: quoteSummary,
        }),
      });
      notify(`Quotation sent from ${restaurant.name}!`);
      await loadModuleData();
    } catch (e: any) {
      setErr(e?.message || 'Failed to submit quotation.');
    } finally {
      setBusy(false);
    }
  };

  const activeOrders = orders.filter((o) => !['delivered', 'cancelled'].includes(o.status));

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 pb-4">
        <div>
          <h3 className="text-base font-bold text-zinc-900">Partner V2 Smart Operations Suite</h3>
          <p className="text-xs text-zinc-500">
            7-Stage Live Kitchen, QR Menu, Smart Inventory, Dynamic Pricing, AI Analyst, Food Rescue & Events
          </p>
        </div>
        <button
          type="button"
          onClick={() => setQrOpen(true)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
        >
          <QrCode className="w-4 h-4" />
          Digital QR Menu
        </button>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { key: 'kitchen', label: `Live Kitchen (${activeOrders.length})`, icon: ChefHat },
            { key: 'inventory', label: `Smart Inventory (${invSummary?.lowStockCount ?? 0} low)`, icon: Boxes },
            { key: 'pricing', label: 'Dynamic Pricing', icon: TrendingUp },
            { key: 'ai', label: 'AI Analyst & Reviews', icon: BarChart3 },
            { key: 'rescue_events', label: 'Food Rescue & Events', icon: Leaf },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubTab(t.key)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                subTab === t.key
                  ? 'bg-[#E21B70] border-[#E21B70] text-white'
                  : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:border-zinc-400'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
          {msg}
        </div>
      )}
      {err && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
          {err}
        </div>
      )}

      {/* 1. 7-STAGE LIVE KITCHEN STATUS */}
      {subTab === 'kitchen' && (
        <div className="space-y-3">
          {activeOrders.length === 0 ? (
            <p className="text-xs text-zinc-500">No active kitchen orders right now.</p>
          ) : (
            activeOrders.map((ord) => (
              <div key={ord.id} className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/50 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono font-bold text-zinc-900">
                    {ord.orderNumber} · {ord.customerName}
                  </span>
                  <span className="text-zinc-500">
                    {ord.items.map((i) => `${i.quantity}× ${i.itemName}`).join(', ')}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-1.5">
                  {KITCHEN_STAGES.map((st) => {
                    const active = (ord.kitchenStage || 'order_received') === st.key;
                    return (
                      <button
                        key={st.key}
                        type="button"
                        disabled={busy}
                        onClick={() => updateKitchenStage(ord.id, st.key)}
                        className={`px-2 py-2 rounded-lg text-[11px] font-semibold border transition-colors ${
                          active
                            ? 'bg-[#E21B70] border-[#E21B70] text-white'
                            : 'bg-white border-zinc-200 text-zinc-700 hover:border-[#E21B70]'
                        }`}
                      >
                        {st.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* 2. SMART INVENTORY */}
      {subTab === 'inventory' && (
        <div className="space-y-4">
          {invSummary && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-zinc-500">Stock Value</p>
                <p className="font-mono font-bold text-zinc-900 text-base">
                  ৳{invSummary.totalInventoryValue.toLocaleString()}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
                <p className="text-amber-800">Low Stock Alerts</p>
                <p className="font-mono font-bold text-amber-900 text-base">{invSummary.lowStockCount}</p>
              </div>
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200">
                <p className="text-rose-800">Expiring Soon</p>
                <p className="font-mono font-bold text-rose-900 text-base">{invSummary.expiringSoonCount}</p>
              </div>
              <div className="p-3 rounded-xl bg-zinc-50 border border-zinc-200">
                <p className="text-zinc-500">Wastage Value</p>
                <p className="font-mono font-bold text-zinc-900 text-base">
                  ৳{invSummary.totalWastageValue.toLocaleString()}
                </p>
              </div>
            </div>
          )}

          <div className="space-y-2">
            {inventory.map((it) => (
              <div
                key={it.id}
                className="p-3.5 rounded-xl border border-zinc-200 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-bold text-zinc-900 flex items-center gap-1.5">
                    {it.ingredientName}
                    {it.isLowStock && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px]">
                        LOW STOCK
                      </span>
                    )}
                    {it.isExpiringSoon && (
                      <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] inline-flex items-center gap-0.5">
                        <AlertTriangle className="w-3 h-3" /> EXPIRING
                      </span>
                    )}
                  </p>
                  <p className="text-zinc-500">
                    {it.stockQuantity} {it.unit} (Min {it.minStockLevel}) · ৳{it.purchasePrice}/{it.unit} · Supplier:{' '}
                    {it.supplierName} · Exp: {it.expiryDate} · Wastage: {it.wastageQuantity} {it.unit}
                  </p>
                </div>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => recordMovement(it.id, 'purchase', 5)}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold"
                  >
                    +5 Restock
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => recordMovement(it.id, 'consumption', 2)}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-100 text-zinc-800 font-semibold"
                  >
                    -2 Used
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => recordMovement(it.id, 'wastage', 1)}
                    className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-semibold"
                  >
                    Log Waste (-1)
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={addInventoryItem} className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-zinc-200">
            <input
              type="text"
              required
              value={newIngName}
              onChange={(e) => setNewIngName(e.target.value)}
              placeholder="Ingredient name"
              className="col-span-2 h-9 px-3 rounded-lg border border-zinc-300 text-xs"
            />
            <input
              type="number"
              value={newIngStock}
              onChange={(e) => setNewIngStock(Number(e.target.value))}
              placeholder="Qty"
              className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs font-mono"
            />
            <input
              type="text"
              value={newIngUnit}
              onChange={(e) => setNewIngUnit(e.target.value)}
              placeholder="Unit"
              className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs"
            />
            <input
              type="number"
              value={newIngPrice}
              onChange={(e) => setNewIngPrice(Number(e.target.value))}
              placeholder="৳ Cost"
              className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="h-9 rounded-lg bg-zinc-900 text-white text-xs font-semibold"
            >
              + Add Stock
            </button>
          </form>
        </div>
      )}

      {/* 3. SMART DYNAMIC PRICING */}
      {subTab === 'pricing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form onSubmit={createPricingRule} className="lg:col-span-5 space-y-3 p-4 rounded-xl bg-zinc-50 border border-zinc-200">
            <p className="text-xs font-bold text-zinc-900">Create Bounded Dynamic Pricing Rule</p>
            <p className="text-[11px] text-zinc-500">
              Admin guardrail policy: adjustments must remain between -30% and +15%. Never alters confirmed past orders.
            </p>
            <input
              type="text"
              required
              value={ruleName}
              onChange={(e) => setRuleName(e.target.value)}
              placeholder="Rule name"
              className="w-full h-9 px-3 rounded-lg border border-zinc-300 text-xs"
            />
            <select
              value={ruleItemId || menu[0]?.id || 0}
              onChange={(e) => setRuleItemId(Number(e.target.value))}
              className="w-full h-9 px-3 rounded-lg border border-zinc-300 text-xs"
            >
              {menu.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} (Current: ৳{m.basePrice})
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={-30}
                max={15}
                value={rulePct}
                onChange={(e) => setRulePct(Number(e.target.value))}
                placeholder="% (-30 to +15)"
                className="h-9 px-3 rounded-lg border border-zinc-300 text-xs font-mono"
              />
              <input
                type="text"
                value={ruleHours}
                onChange={(e) => setRuleHours(e.target.value)}
                placeholder="Active hours"
                className="h-9 px-3 rounded-lg border border-zinc-300 text-xs"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-zinc-700">
              <input type="checkbox" checked={applyNow} onChange={(e) => setApplyNow(e.target.checked)} />
              Apply adjustment to live menu item & log Price History
            </label>
            <button
              type="submit"
              disabled={busy}
              className="w-full h-9 rounded-lg bg-[#E21B70] text-white text-xs font-semibold"
            >
              Save Dynamic Rule
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            <p className="text-xs font-bold text-zinc-900">Active Rules & Price History Log</p>
            {pricingRules.map((r) => (
              <div key={r.id} className="p-3 rounded-xl border border-zinc-200 text-xs flex justify-between items-center">
                <div>
                  <p className="font-bold text-zinc-900">{r.ruleName}</p>
                  <p className="text-zinc-500">
                    {r.activeHours} · Bounds [{r.minAllowedPercent}% to +{r.maxAllowedPercent}%]
                  </p>
                </div>
                <span
                  className={`font-mono font-bold px-2 py-1 rounded ${
                    r.adjustmentPercent < 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-800'
                  }`}
                >
                  {r.adjustmentPercent > 0 ? `+${r.adjustmentPercent}%` : `${r.adjustmentPercent}%`}
                </span>
              </div>
            ))}
            {priceHistory.length > 0 && (
              <div className="pt-2 space-y-1.5">
                <p className="text-[11px] font-semibold text-zinc-500">Recent Price Changes</p>
                {priceHistory.slice(0, 5).map((ph) => (
                  <div key={ph.id} className="text-[11px] text-zinc-600 flex justify-between border-b border-zinc-100 pb-1">
                    <span>{ph.reason}</span>
                    <span className="font-mono">
                      ৳{ph.previousPrice} → ৳{ph.newPrice}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. AI BUSINESS ANALYST & REVIEW SENTIMENT ANALYZER */}
      {subTab === 'ai' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/50 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
                <BarChart3 className="w-4 h-4 text-[#E21B70]" />
                AI Business Analyst
              </h4>
              <button
                type="button"
                disabled={busy}
                onClick={runBusinessAnalyst}
                className="px-3 py-1.5 rounded-lg bg-[#E21B70] text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Run Live Analysis
              </button>
            </div>
            {analystReport ? (
              <div className="space-y-2.5 text-xs text-zinc-700">
                <p className="font-medium text-zinc-900">{analystReport.executiveSummary}</p>
                <p>
                  <strong>Best Sellers:</strong> {analystReport.bestSellingAnalysis}
                </p>
                <p>
                  <strong>Peak Staffing:</strong> {analystReport.peakHourStaffingAdvice}
                </p>
                <div>
                  <strong>Pricing & Margin Tips:</strong>
                  <ul className="list-disc pl-4 mt-1 space-y-0.5">
                    {(analystReport.pricingAndMarginTips ?? []).map((t: string, i: number) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
                <div>
                  <strong>Inventory & Wastage Tips:</strong>
                  <ul className="list-disc pl-4 mt-1 space-y-0.5">
                    {(analystReport.inventoryAndWastageTips ?? []).map((t: string, i: number) => (
                      <li key={i}>{t}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                Click Run Live Analysis to evaluate your real order revenue, top/slow sellers, cancellations, and ingredient wastage.
              </p>
            )}
          </div>

          <div className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/50 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
                <MessageSquareHeart className="w-4 h-4 text-[#E21B70]" />
                AI Review Sentiment Analyzer
              </h4>
              <button
                type="button"
                disabled={busy}
                onClick={runReviewAnalyzer}
                className="px-3 py-1.5 rounded-lg bg-zinc-900 text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Analyze Reviews
              </button>
            </div>
            {sentimentReport ? (
              <div className="space-y-2.5 text-xs text-zinc-700">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-zinc-900">{sentimentReport.overallSentiment}</span>
                  <span className="font-mono font-bold text-[#E21B70]">
                    Score: {sentimentReport.sentimentScore}/100
                  </span>
                </div>
                <p>{sentimentReport.summary}</p>
                {sentimentReport.praisedHighlights?.length > 0 && (
                  <div>
                    <strong>Praised Highlights:</strong>
                    <ul className="list-disc pl-4 mt-1">
                      {sentimentReport.praisedHighlights.map((p: string, i: number) => (
                        <li key={i}>{p}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {sentimentReport.complaintCategories?.length > 0 && (
                  <div className="space-y-1">
                    <strong>Categorized Feedback:</strong>
                    {sentimentReport.complaintCategories.map((c: any, i: number) => (
                      <div key={i} className="p-2 rounded-lg bg-white border border-zinc-200">
                        <span className="font-bold text-zinc-900">{c.category}</span> ({c.severity}): {c.insight}
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-[11px] text-zinc-500 italic">
                  Policy: Genuine customer reviews are preserved verbatim for marketplace integrity.
                </p>
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                Analyze customer ratings across food quality, packaging, delivery speed, service, and rider conduct.
              </p>
            )}
          </div>
        </div>
      )}

      {/* 5. FOOD RESCUE PUBLISHER & EVENT QUOTATIONS */}
      {subTab === 'rescue_events' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={publishFoodRescue} className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/50 space-y-3">
            <h4 className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
              <Leaf className="w-4 h-4 text-emerald-600" />
              Publish Surplus Food Rescue Pack
            </h4>
            <input
              type="text"
              required
              value={rescueTitle}
              onChange={(e) => setRescueTitle(e.target.value)}
              placeholder="Surplus pack title"
              className="w-full h-9 px-3 rounded-lg border border-zinc-300 text-xs"
            />
            <div className="grid grid-cols-3 gap-2">
              <input
                type="number"
                value={rescueOrig}
                onChange={(e) => setRescueOrig(Number(e.target.value))}
                placeholder="Original ৳"
                className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs font-mono"
              />
              <input
                type="number"
                value={rescueDisc}
                onChange={(e) => setRescueDisc(Number(e.target.value))}
                placeholder="Rescue ৳"
                className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs font-mono"
              />
              <input
                type="number"
                value={rescueQty}
                onChange={(e) => setRescueQty(Number(e.target.value))}
                placeholder="Qty"
                className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs font-mono"
              />
            </div>
            <input
              type="text"
              required
              value={rescueAllergens}
              onChange={(e) => setRescueAllergens(e.target.value)}
              placeholder="Allergen disclosure (required)"
              className="w-full h-9 px-3 rounded-lg border border-zinc-300 text-xs"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full h-9 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
            >
              Publish Surplus Deal (Auto-Expires in 5h)
            </button>
          </form>

          <div className="p-4 rounded-xl border border-zinc-200 bg-zinc-50/50 space-y-3">
            <h4 className="text-sm font-bold text-zinc-900 flex items-center gap-1.5">
              <CalendarHeart className="w-4 h-4 text-[#E21B70]" />
              Open Event Catering Requests
            </h4>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                value={quotePerGuest}
                onChange={(e) => setQuotePerGuest(Number(e.target.value))}
                placeholder="৳ / guest"
                className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs font-mono"
              />
              <input
                type="text"
                value={quoteSummary}
                onChange={(e) => setQuoteSummary(e.target.value)}
                placeholder="Proposed buffet menu"
                className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs"
              />
            </div>
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {eventsList.map((ev) => (
                <div key={ev.id} className="p-2.5 rounded-lg bg-white border border-zinc-200 flex items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-zinc-900">
                      {ev.eventType} · {ev.guestCount} guests ({ev.eventDate})
                    </p>
                    <p className="text-zinc-500">Budget ৳{ev.budget.toLocaleString()} · {ev.location}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => submitEventQuote(ev.id)}
                    className="px-2.5 py-1.5 rounded-lg bg-zinc-900 text-white font-semibold shrink-0"
                  >
                    Send Quote
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <RestaurantQRModal restaurantIdOrSlug={qrOpen ? restaurant.id : null} onClose={() => setQrOpen(false)} />
    </div>
  );
};
