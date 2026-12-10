import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Briefcase,
  CalendarHeart,
  Check,
  Clock,
  Copy,
  Leaf,
  Loader2,
  Lock,
  Plus,
  ShoppingBasket,
  Star,
  Trophy,
  Users,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import {
  CateringOrder,
  CorporateAccount,
  EventBooking,
  FoodItem,
  FoodRescueListing,
  GroupOrder,
  MartOrder,
  MartProduct,
  OrderRecord,
  Restaurant,
  RewardRule,
} from '../../types';
import { FoodImage } from '../shared/FoodImage';

export type HubTab = 'mart' | 'rescue' | 'group' | 'rewards' | 'rankings' | 'catering' | 'events';

interface CommerceHubProps {
  initialTab?: HubTab;
  initialGroupCode?: string | null;
  restaurants: Restaurant[];
  allItems: FoodItem[];
  deliveryAddress: string;
  deliveryArea: string;
  defaultPhone: string;
  isAuthenticated: boolean;
  onRequireAuth: () => Promise<boolean>;
  onOpenRestaurant: (restaurantId: number) => void;
  onOrderCreated: (order: OrderRecord) => void;
  onRefreshMe: () => Promise<void>;
}

const MART_CATEGORIES = [
  'All',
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

function formatCountdown(expiresAtIso: string): string {
  const diffMs = new Date(expiresAtIso).getTime() - Date.now();
  if (diffMs <= 0) return 'Expired';
  const hrs = Math.floor(diffMs / 3600000);
  const mins = Math.floor((diffMs % 3600000) / 60000);
  return `${hrs}h ${mins}m left`;
}

export const CommerceHub: React.FC<CommerceHubProps> = ({
  initialTab = 'mart',
  initialGroupCode,
  restaurants,
  allItems,
  deliveryAddress,
  deliveryArea,
  defaultPhone,
  isAuthenticated,
  onRequireAuth,
  onOpenRestaurant,
  onOrderCreated,
  onRefreshMe,
}) => {
  const [tab, setTab] = useState<HubTab>(initialTab);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Mart state
  const [martCategory, setMartCategory] = useState('All');
  const [martProducts, setMartProducts] = useState<MartProduct[]>([]);
  const [martOrders, setMartOrders] = useState<MartOrder[]>([]);
  const [martCart, setMartCart] = useState<
    { product: MartProduct; variation: string; price: number; quantity: number }[]
  >([]);
  const [martSlot, setMartSlot] = useState('Express 30–45 min');

  // Food Rescue state
  const [rescueListings, setRescueListings] = useState<FoodRescueListing[]>([]);

  // Group Orders state
  const [groupOrders, setGroupOrders] = useState<GroupOrder[]>([]);
  const [selectedGroupCode, setSelectedGroupCode] = useState<string>(initialGroupCode || '');
  const [newGrpTitle, setNewGrpTitle] = useState('Team Dinner Order');
  const [newGrpHost, setNewGrpHost] = useState('');
  const [newGrpRestId, setNewGrpRestId] = useState<number>(restaurants[0]?.id ?? 1);
  const [newGrpBudget, setNewGrpBudget] = useState(3500);
  const [memberName, setMemberName] = useState('');
  const [selectedDishId, setSelectedDishId] = useState<number>(0);
  const [copiedCode, setCopiedCode] = useState(false);

  // Rewards state
  const [rewardsData, setRewardsData] = useState<{
    rules: RewardRule | null;
    userRewards: {
      loyaltyPoints: number;
      lifetimePoints: number;
      membershipTier: string;
      walletBalance: number;
      cashbackEarned: number;
      referralCode: string;
      transactions: { id: number; pointsDelta: number; description: string; createdAt: string }[];
    } | null;
  }>({ rules: null, userRewards: null });
  const [redeemPoints, setRedeemPoints] = useState(100);

  // Rankings state
  const [rankings, setRankings] = useState<Record<string, (Restaurant & { orderVolume: number; avgItemPrice: number })[]>>({});
  const [rankingTab, setRankingTab] = useState<'topRated' | 'mostPopular' | 'fastDelivery' | 'bestValue' | 'trending'>('topRated');

  // Catering state
  const [cateringData, setCateringData] = useState<{
    corporateAccounts: CorporateAccount[];
    cateringOrders: CateringOrder[];
  }>({ corporateAccounts: [], cateringOrders: [] });
  const [corpName, setCorpName] = useState('');
  const [corpContact, setCorpContact] = useState('');
  const [corpEmail, setCorpEmail] = useState('');
  const [corpPhone, setCorpPhone] = useState(defaultPhone || '+880 1711-000000');
  const [catHeadcount, setCatHeadcount] = useState(30);
  const [catBudgetHead, setCatBudgetHead] = useState(350);
  const [catMealPlan, setCatMealPlan] = useState('Executive Lunch Box + Drink');
  const [catRestId, setCatRestId] = useState<number>(restaurants[0]?.id ?? 1);

  // Event Bookings state
  const [events, setEvents] = useState<EventBooking[]>([]);
  const [evtType, setEvtType] = useState('Wedding');
  const [evtDate, setEvtDate] = useState('2026-12-20');
  const [evtTime, setEvtTime] = useState('7:30 PM');
  const [evtLocation, setEvtLocation] = useState('Gulshan Convention Center, Dhaka');
  const [evtGuests, setEvtGuests] = useState(100);
  const [evtBudget, setEvtBudget] = useState(85000);
  const [evtPrefs, setEvtPrefs] = useState('Kacchi Biryani, Chicken Roast, Borhani, Firni');
  const [evtCustomerName, setEvtCustomerName] = useState('');

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialGroupCode) {
      setTab('group');
      setSelectedGroupCode(initialGroupCode);
    }
  }, [initialGroupCode]);

  const loadTabData = useCallback(async (targetTab: HubTab) => {
    setErrorMsg(null);
    try {
      if (targetTab === 'mart') {
        const [prods, ords] = await Promise.all([
          apiFetch<MartProduct[]>('/api/v2/mart/products'),
          apiFetch<MartOrder[]>('/api/v2/mart/orders'),
        ]);
        setMartProducts(prods);
        setMartOrders(ords);
      } else if (targetTab === 'rescue') {
        const list = await apiFetch<FoodRescueListing[]>('/api/v2/rescue/listings');
        setRescueListings(list);
      } else if (targetTab === 'group') {
        const list = await apiFetch<GroupOrder[]>('/api/v2/group-orders');
        setGroupOrders(list);
        if (!selectedGroupCode && list[0]) setSelectedGroupCode(list[0].shareCode);
      } else if (targetTab === 'rewards') {
        const data = await apiFetch<typeof rewardsData>('/api/v2/rewards');
        setRewardsData(data);
      } else if (targetTab === 'rankings') {
        const data = await apiFetch<typeof rankings>('/api/v2/rankings');
        setRankings(data);
      } else if (targetTab === 'catering') {
        const data = await apiFetch<typeof cateringData>('/api/v2/catering');
        setCateringData(data);
      } else if (targetTab === 'events') {
        const data = await apiFetch<EventBooking[]>('/api/v2/events');
        setEvents(data);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load module data.');
    }
  }, [selectedGroupCode]);

  useEffect(() => {
    loadTabData(tab);
  }, [tab, loadTabData]);

  const notify = (msg: string) => {
    setStatusMsg(msg);
    setErrorMsg(null);
    setTimeout(() => setStatusMsg((prev) => (prev === msg ? null : prev)), 4000);
  };

  // Mart actions
  const addToMartCart = (p: MartProduct) => {
    const variation = p.variationsJson?.[0]?.label ?? p.unit;
    const rawPrice = p.variationsJson?.[0]?.price ?? p.price;
    const unitPrice = Math.round(rawPrice * (1 - p.discountPercent / 100));
    setMartCart((prev) => {
      const idx = prev.findIndex((x) => x.product.id === p.id && x.variation === variation);
      if (idx >= 0) {
        return prev.map((x, i) => (i === idx ? { ...x, quantity: x.quantity + 1 } : x));
      }
      return [...prev, { product: p, variation, price: unitPrice, quantity: 1 }];
    });
  };

  const checkoutMart = async () => {
    if (martCart.length === 0) return;
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const ord = await apiFetch<MartOrder>('/api/v2/mart/orders', {
        method: 'POST',
        body: JSON.stringify({
          deliveryAddress,
          deliveryArea,
          scheduledSlot: martSlot,
          paymentMethod: 'cod',
          items: martCart.map((c) => ({
            productId: c.product.id,
            variation: c.variation,
            quantity: c.quantity,
          })),
        }),
      });
      setMartCart([]);
      notify(`Mart Order ${ord.orderNumber} placed (${martSlot}) — ৳${ord.totalAmount}`);
      await loadTabData('mart');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Mart checkout failed.');
    } finally {
      setBusy(false);
    }
  };

  // Rescue action
  const reserveRescue = async (listing: FoodRescueListing, fulfillmentType: 'pickup' | 'delivery') => {
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const ord = await apiFetch<{ orderNumber: string; totalAmount: number }>('/api/v2/rescue/orders', {
        method: 'POST',
        body: JSON.stringify({ listingId: listing.id, quantity: 1, fulfillmentType }),
      });
      notify(`Rescued ${listing.title} (${ord.orderNumber}) · ৳${ord.totalAmount}`);
      await loadTabData('rescue');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not reserve Food Rescue pack.');
    } finally {
      setBusy(false);
    }
  };

  // Group order actions
  const activeGroup = groupOrders.find((g) => g.shareCode === selectedGroupCode) ?? groupOrders[0] ?? null;
  const activeGroupMenu = activeGroup ? allItems.filter((i) => i.restaurantId === activeGroup.restaurantId) : [];

  const createGroupOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    try {
      const created = await apiFetch<GroupOrder>('/api/v2/group-orders', {
        method: 'POST',
        body: JSON.stringify({
          hostName: newGrpHost.trim() || 'Group Host',
          restaurantId: newGrpRestId,
          title: newGrpTitle.trim(),
          budgetLimit: newGrpBudget,
          deadlineAt: 'Today, 8:00 PM',
          paymentResponsibility: 'host_pays',
        }),
      });
      setSelectedGroupCode(created.shareCode);
      notify(`Created group order ${created.shareCode} — share link with friends!`);
      await loadTabData('group');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not create group order.');
    } finally {
      setBusy(false);
    }
  };

  const addGroupItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeGroup) return;
    const dishId = selectedDishId || activeGroupMenu[0]?.id;
    if (!dishId) return;
    setBusy(true);
    setErrorMsg(null);
    try {
      await apiFetch(`/api/v2/group-orders/${activeGroup.shareCode}/items`, {
        method: 'POST',
        body: JSON.stringify({
          memberName: memberName.trim() || 'Team Member',
          foodItemId: dishId,
          quantity: 1,
        }),
      });
      setMemberName('');
      notify('Dish added to group cart!');
      await loadTabData('group');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not add dish to group order.');
    } finally {
      setBusy(false);
    }
  };

  const submitGroupOrder = async (shareCode: string) => {
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ order: OrderRecord }>(`/api/v2/group-orders/${shareCode}/checkout`, {
        method: 'POST',
        body: JSON.stringify({ deliveryAddress, deliveryArea, contactPhone: defaultPhone || '+880 1711-234567' }),
      });
      notify(`Group order converted to live order ${res.order.orderNumber}!`);
      onOrderCreated(res.order);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to checkout group order.');
    } finally {
      setBusy(false);
    }
  };

  // Rewards redeem
  const handleRedeemPoints = async () => {
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch<{ creditBdt: number }>('/api/v2/rewards/redeem', {
        method: 'POST',
        body: JSON.stringify({ points: redeemPoints }),
      });
      notify(`Redeemed ${redeemPoints} pts for ৳${res.creditBdt} Food Express Wallet credit!`);
      await Promise.all([loadTabData('rewards'), onRefreshMe()]);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Points redemption failed.');
    } finally {
      setBusy(false);
    }
  };

  // Catering actions
  const submitCorporateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    try {
      await apiFetch('/api/v2/catering/corporate', {
        method: 'POST',
        body: JSON.stringify({
          companyName: corpName,
          contactName: corpContact,
          contactEmail: corpEmail,
          contactPhone: corpPhone,
          billingType: 'monthly_invoice',
          monthlyBudget: 180000,
        }),
      });
      setCorpName('');
      setCorpContact('');
      setCorpEmail('');
      notify('Corporate catering account registered & approved!');
      await loadTabData('catering');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const submitCateringSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    try {
      const acct = cateringData.corporateAccounts[0];
      const ord = await apiFetch<CateringOrder>('/api/v2/catering/orders', {
        method: 'POST',
        body: JSON.stringify({
          corporateAccountId: acct?.id ?? null,
          companyName: acct?.companyName || corpName || 'Dhaka Corporate Office',
          restaurantId: catRestId,
          department: 'All Staff',
          headcount: catHeadcount,
          mealPlan: catMealPlan,
          budgetPerHead: catBudgetHead,
        }),
      });
      notify(`Catering contract ${ord.invoiceNumber} scheduled for ৳${ord.totalAmount.toLocaleString()}!`);
      await loadTabData('catering');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Catering schedule failed.');
    } finally {
      setBusy(false);
    }
  };

  // Event Booking actions
  const submitEventRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    try {
      const created = await apiFetch<EventBooking>('/api/v2/events', {
        method: 'POST',
        body: JSON.stringify({
          customerName: evtCustomerName.trim() || 'Event Host',
          contactPhone: defaultPhone || '+880 1711-234567',
          eventType: evtType,
          eventDate: evtDate,
          eventTime: evtTime,
          location: evtLocation,
          guestCount: evtGuests,
          foodPreferences: evtPrefs,
          budget: evtBudget,
        }),
      });
      notify(`Event booking ${created.bookingNumber} submitted for kitchen quotations!`);
      await loadTabData('events');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Could not submit event booking.');
    } finally {
      setBusy(false);
    }
  };

  const confirmEventQuote = async (eventId: number, quoteIndex: number) => {
    if (!isAuthenticated) {
      const ok = await onRequireAuth();
      if (!ok) return;
    }
    setBusy(true);
    try {
      await apiFetch(`/api/v2/events/${eventId}/confirm`, {
        method: 'POST',
        body: JSON.stringify({ quoteIndex }),
      });
      notify('Event quotation confirmed & 25% deposit logged!');
      await loadTabData('events');
    } catch (err: any) {
      setErrorMsg(err?.message || 'Confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  const TABS: { key: HubTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { key: 'mart', label: 'Express Mart', icon: ShoppingBasket },
    { key: 'rescue', label: 'Food Rescue', icon: Leaf },
    { key: 'group', label: 'Group Order', icon: Users },
    { key: 'rewards', label: 'Rewards', icon: Award },
    { key: 'rankings', label: 'Rankings', icon: Trophy },
    { key: 'catering', label: 'Office Catering', icon: Briefcase },
    { key: 'events', label: 'Event Booking', icon: CalendarHeart },
  ];

  const martSubtotal = martCart.reduce((s, c) => s + c.price * c.quantity, 0);
  const filteredMartProducts =
    martCategory === 'All' ? martProducts : martProducts.filter((p) => p.category === martCategory);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-zinc-900">Food Express Commerce Hub</h1>
          <p className="text-sm text-zinc-500">
            Groceries, surplus food rescue, group ordering, loyalty rewards, rankings, corporate catering & events.
          </p>
        </div>
      </div>

      {/* Horizontal Module Navigation */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        {TABS.map((t) => {
          const Icon = t.icon;
          const active = tab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border transition-colors whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#E21B70] border-[#E21B70] text-white'
                  : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
              }`}
            >
              <Icon className="w-4 h-4" />
              {t.label}
            </button>
          );
        })}
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800">
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700">
          {errorMsg}
        </div>
      )}

      {/* ==================== F19: FOOD EXPRESS MART ==================== */}
      {tab === 'mart' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
              {MART_CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setMartCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border whitespace-nowrap ${
                    martCategory === cat
                      ? 'bg-zinc-900 border-zinc-900 text-white'
                      : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {filteredMartProducts.map((p) => {
                const finalPrice = Math.round(p.price * (1 - p.discountPercent / 100));
                return (
                  <div
                    key={p.id}
                    className="rounded-2xl border border-zinc-200 bg-white p-4 flex gap-3.5 items-start"
                  >
                    <FoodImage
                      src={p.imageUrl}
                      alt={p.name}
                      className="w-20 h-20 rounded-xl object-cover shrink-0"
                    />
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] font-semibold text-[#E21B70]">{p.category}</p>
                      <h3 className="text-sm font-bold text-zinc-900 leading-snug">{p.name}</h3>
                      <p className="text-xs text-zinc-500 mt-0.5 line-clamp-2">{p.description}</p>
                      <div className="flex items-center justify-between gap-2 mt-2.5">
                        <div>
                          <span className="text-sm font-mono font-bold text-zinc-900">৳{finalPrice}</span>
                          {p.discountPercent > 0 && (
                            <span className="text-xs font-mono text-zinc-400 line-through ml-1.5">
                              ৳{p.price}
                            </span>
                          )}
                          <span className="text-[11px] text-zinc-500 block">
                            {p.unit} · {p.stockQuantity} in stock
                          </span>
                        </div>
                        <button
                          type="button"
                          disabled={p.stockQuantity <= 0}
                          onClick={() => addToMartCart(p)}
                          className="px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 disabled:opacity-40 text-white text-xs font-semibold"
                        >
                          + Add
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-4 space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-zinc-900">Separate Mart Cart</h3>
                <span className="text-xs font-mono text-zinc-500">{martCart.length} item(s)</span>
              </div>
              {martCart.length === 0 ? (
                <p className="text-xs text-zinc-500">Add fresh groceries or household essentials to check out independently from restaurant meals.</p>
              ) : (
                <>
                  <div className="space-y-2.5">
                    {martCart.map((c) => (
                      <div key={c.product.id} className="flex items-center justify-between text-xs gap-2">
                        <span className="text-zinc-800 truncate">
                          {c.quantity}× {c.product.name}
                        </span>
                        <span className="font-mono font-semibold text-zinc-900 shrink-0">
                          ৳{c.price * c.quantity}
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="space-y-2 pt-2 border-t border-zinc-200">
                    <label className="text-xs font-semibold text-zinc-700 block">Delivery Slot</label>
                    <select
                      value={martSlot}
                      onChange={(e) => setMartSlot(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg border border-zinc-300 text-xs"
                    >
                      <option>Express 30–45 min</option>
                      <option>Today, 5:00 PM – 6:00 PM</option>
                      <option>Tomorrow Morning, 8:00 AM – 9:30 AM</option>
                    </select>
                    <div className="flex justify-between text-xs text-zinc-600 pt-1">
                      <span>Delivery (Free over ৳1000)</span>
                      <span className="font-mono">{martSubtotal >= 1000 ? 'Free' : '৳40'}</span>
                    </div>
                    <div className="flex justify-between text-sm font-bold text-zinc-900">
                      <span>Mart Total</span>
                      <span className="font-mono">৳{martSubtotal + (martSubtotal >= 1000 ? 0 : 40)}</span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={checkoutMart}
                      className="w-full h-10 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Place Mart Order
                    </button>
                  </div>
                </>
              )}
            </div>

            {martOrders.length > 0 && (
              <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
                <h3 className="text-sm font-bold text-zinc-900">Recent Mart Orders</h3>
                {martOrders.slice(0, 4).map((mo) => (
                  <div key={mo.id} className="text-xs border-b border-zinc-100 pb-2 last:border-b-0 last:pb-0">
                    <div className="flex justify-between font-semibold text-zinc-900">
                      <span className="font-mono">{mo.orderNumber}</span>
                      <span className="font-mono">৳{mo.totalAmount}</span>
                    </div>
                    <p className="text-zinc-500 capitalize">
                      {mo.status.replace(/_/g, ' ')} · {mo.scheduledSlot}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== F23: FOOD RESCUE ==================== */}
      {tab === 'rescue' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900 flex items-center justify-between gap-3">
            <div>
              <p className="font-bold text-sm">Zero-Waste Surplus Food Rescue</p>
              <p className="mt-0.5">
                Every pack below is clearly marked as fresh kitchen surplus, safety-checked today, includes allergen disclosures, and automatically hides upon expiry.
              </p>
            </div>
            <Leaf className="w-6 h-6 text-emerald-600 shrink-0" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {rescueListings.map((r) => {
              const savingsPct = Math.round(((r.originalPrice - r.discountedPrice) / r.originalPrice) * 100);
              return (
                <div key={r.id} className="rounded-2xl border border-zinc-200 bg-white overflow-hidden flex flex-col">
                  <div className="relative h-44">
                    <FoodImage src={r.imageUrl} alt={r.title} className="w-full h-full object-cover" />
                    <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-xs font-bold">
                      -{savingsPct}% Surplus Deal
                    </span>
                    <span className="absolute top-3 right-3 px-2.5 py-1 rounded-lg bg-zinc-900/90 text-white text-xs font-mono inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {formatCountdown(r.expiresAt)}
                    </span>
                  </div>
                  <div className="p-4 flex-1 flex flex-col justify-between space-y-3">
                    <div>
                      <p className="text-xs font-semibold text-[#E21B70]">{r.restaurantName}</p>
                      <h3 className="text-base font-bold text-zinc-900 mt-0.5">{r.title}</h3>
                      <p className="text-xs text-zinc-600 mt-1">{r.description}</p>
                      <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2">
                        Allergens: {r.allergens} · Safety Verified
                      </p>
                    </div>
                    <div className="space-y-2.5 pt-2 border-t border-zinc-100">
                      <div className="flex items-baseline justify-between">
                        <div>
                          <span className="text-lg font-mono font-bold text-zinc-900">৳{r.discountedPrice}</span>
                          <span className="text-xs font-mono text-zinc-400 line-through ml-2">
                            ৳{r.originalPrice}
                          </span>
                        </div>
                        <span className="text-xs font-semibold text-emerald-700">
                          {r.availableQuantity} packs left
                        </span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => reserveRescue(r, 'pickup')}
                          className="flex-1 h-9 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
                        >
                          Reserve Pickup
                        </button>
                        {(r.fulfillmentType === 'delivery' || r.fulfillmentType === 'both') && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => reserveRescue(r, 'delivery')}
                            className="flex-1 h-9 rounded-lg bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold"
                          >
                            Delivery (+৳35)
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== F02: GROUP ORDERING ==================== */}
      {tab === 'group' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={createGroupOrder} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-zinc-900">Start a New Group Order</h3>
              <input
                type="text"
                required
                value={newGrpTitle}
                onChange={(e) => setNewGrpTitle(e.target.value)}
                placeholder="Group order title (e.g. Friday Office Lunch)"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <input
                type="text"
                required
                value={newGrpHost}
                onChange={(e) => setNewGrpHost(e.target.value)}
                placeholder="Your Name (Host)"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <select
                value={newGrpRestId}
                onChange={(e) => setNewGrpRestId(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.area})
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <label className="text-xs text-zinc-600 shrink-0">Budget Limit (৳):</label>
                <input
                  type="number"
                  min={500}
                  value={newGrpBudget}
                  onChange={(e) => setNewGrpBudget(Number(e.target.value))}
                  className="flex-1 h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold"
              >
                Create Shareable Group Cart
              </button>
            </form>

            <div className="rounded-2xl border border-zinc-200 bg-white p-4 space-y-2">
              <p className="text-xs font-bold text-zinc-700">Active Group Sessions</p>
              {groupOrders.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => setSelectedGroupCode(g.shareCode)}
                  className={`w-full text-left p-3 rounded-xl border text-xs transition-colors ${
                    activeGroup?.id === g.id
                      ? 'border-[#E21B70] bg-rose-50/50'
                      : 'border-zinc-200 hover:border-zinc-400'
                  }`}
                >
                  <div className="flex items-center justify-between font-bold text-zinc-900">
                    <span>{g.title}</span>
                    <span className="font-mono text-[#E21B70]">{g.shareCode}</span>
                  </div>
                  <p className="text-zinc-500 mt-0.5">
                    {g.restaurantName} · {g.members.length} participants · ৳{Math.round(g.totalAmount)} / ৳{g.budgetLimit}
                  </p>
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7">
            {activeGroup && (
              <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-zinc-100 text-zinc-700">
                      CODE: {activeGroup.shareCode} · {activeGroup.status.toUpperCase()}
                    </span>
                    <h3 className="text-lg font-bold text-zinc-900 mt-1">{activeGroup.title}</h3>
                    <p className="text-xs text-zinc-500">
                      Host: {activeGroup.hostName} · Kitchen: {activeGroup.restaurantName} · Deadline: {activeGroup.deadlineAt}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const shareUrl = `${window.location.origin}/?group=${activeGroup.shareCode}`;
                      navigator.clipboard?.writeText(shareUrl);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-zinc-200 text-xs font-semibold text-zinc-800"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedCode ? 'Link Copied' : 'Copy Invite Link'}
                  </button>
                </div>

                {/* Participant Cart Breakdown */}
                <div className="space-y-2.5">
                  <div className="flex justify-between text-xs font-semibold text-zinc-700">
                    <span>Participants ({activeGroup.members.length})</span>
                    <span className="font-mono">
                      ৳{Math.round(activeGroup.totalAmount)} / ৳{activeGroup.budgetLimit} budget
                    </span>
                  </div>
                  {activeGroup.members.map((m) => (
                    <div key={m.id} className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 text-xs">
                      <div className="flex justify-between font-bold text-zinc-900">
                        <span>{m.memberName}</span>
                        <span className="font-mono">৳{Math.round(m.subtotal)}</span>
                      </div>
                      <p className="text-zinc-600 mt-0.5">
                        {m.itemsJson.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                      </p>
                    </div>
                  ))}
                </div>

                {activeGroup.status === 'open' && (
                  <form onSubmit={addGroupItem} className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-zinc-200">
                    <input
                      type="text"
                      required
                      value={memberName}
                      onChange={(e) => setMemberName(e.target.value)}
                      placeholder="Participant Name"
                      className="sm:col-span-4 h-10 px-3 rounded-lg border border-zinc-300 text-xs"
                    />
                    <select
                      value={selectedDishId || activeGroupMenu[0]?.id || 0}
                      onChange={(e) => setSelectedDishId(Number(e.target.value))}
                      className="sm:col-span-5 h-10 px-3 rounded-lg border border-zinc-300 text-xs"
                    >
                      {activeGroupMenu.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name} (৳{d.basePrice})
                        </option>
                      ))}
                    </select>
                    <button
                      type="submit"
                      disabled={busy}
                      className="sm:col-span-3 h-10 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Dish
                    </button>
                  </form>
                )}

                {activeGroup.status !== 'ordered' && (
                  <div className="flex flex-wrap gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/v2/group-orders/${activeGroup.shareCode}/lock`, { method: 'POST' });
                        await loadTabData('group');
                      }}
                      className="px-4 py-2.5 rounded-xl border border-zinc-200 text-xs font-semibold text-zinc-800 inline-flex items-center gap-1.5"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      {activeGroup.status === 'open' ? 'Lock Group Cart' : 'Unlock Group Cart'}
                    </button>
                    <button
                      type="button"
                      disabled={busy || activeGroup.members.length === 0}
                      onClick={() => submitGroupOrder(activeGroup.shareCode)}
                      className="flex-1 px-4 py-2.5 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold"
                    >
                      Finalize & Submit Group Order · ৳{Math.round(activeGroup.totalAmount)}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================== F05: FOOD EXPRESS REWARDS ==================== */}
      {tab === 'rewards' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-semibold text-[#E21B70]">Food Express Rewards Tier</p>
                  <h3 className="text-2xl font-bold text-zinc-900 mt-0.5">
                    {rewardsData.userRewards?.membershipTier ?? 'Bronze'} Member
                  </h3>
                </div>
                <div className="text-right">
                  <p className="text-xs text-zinc-500">Available Points</p>
                  <p className="text-2xl font-mono font-bold text-zinc-900">
                    {rewardsData.userRewards?.loyaltyPoints ?? 0} pts
                  </p>
                </div>
              </div>

              {rewardsData.rules && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {[
                    { name: 'Bronze', min: rewardsData.rules.bronzeMin, perk: `${rewardsData.rules.pointsPer100Bdt} pts / ৳100` },
                    { name: 'Silver', min: rewardsData.rules.silverMin, perk: 'Priority support & birthday bonus' },
                    { name: 'Gold', min: rewardsData.rules.goldMin, perk: `Free delivery ≥ ৳${rewardsData.rules.goldFreeDeliveryMin}` },
                    { name: 'Platinum', min: rewardsData.rules.platinumMin, perk: `${rewardsData.rules.platinumCashbackPercent}% instant wallet cashback` },
                  ].map((tier) => (
                    <div
                      key={tier.name}
                      className={`p-3 rounded-xl border text-xs ${
                        rewardsData.userRewards?.membershipTier === tier.name
                          ? 'border-[#E21B70] bg-rose-50/50'
                          : 'border-zinc-200 bg-zinc-50'
                      }`}
                    >
                      <p className="font-bold text-zinc-900">{tier.name}</p>
                      <p className="font-mono text-[11px] text-zinc-500">{tier.min}+ pts</p>
                      <p className="text-[11px] text-zinc-600 mt-1">{tier.perk}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-3 border-t border-zinc-200 flex flex-wrap items-center gap-3">
                <input
                  type="number"
                  step={50}
                  min={100}
                  value={redeemPoints}
                  onChange={(e) => setRedeemPoints(Number(e.target.value))}
                  className="w-32 h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleRedeemPoints}
                  className="px-4 h-10 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold"
                >
                  Redeem to Wallet (৳
                  {Math.round((redeemPoints / 100) * (rewardsData.rules?.bdtPer100Points ?? 25))})
                </button>
                {!isAuthenticated && (
                  <button
                    type="button"
                    onClick={() => onRequireAuth()}
                    className="text-xs font-semibold text-[#E21B70] hover:underline"
                  >
                    Sign in to track & redeem points
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-bold text-zinc-900">Points Activity Ledger</h3>
            {rewardsData.userRewards?.transactions?.length ? (
              rewardsData.userRewards.transactions.map((t) => (
                <div key={t.id} className="flex items-center justify-between text-xs border-b border-zinc-100 pb-2">
                  <span className="text-zinc-700">{t.description}</span>
                  <span
                    className={`font-mono font-bold ${
                      t.pointsDelta >= 0 ? 'text-emerald-600' : 'text-rose-600'
                    }`}
                  >
                    {t.pointsDelta >= 0 ? `+${t.pointsDelta}` : t.pointsDelta} pts
                  </span>
                </div>
              ))
            ) : (
              <p className="text-xs text-zinc-500">Sign in and place orders to earn points automatically on every checkout.</p>
            )}
          </div>
        </div>
      )}

      {/* ==================== F17: RESTAURANT RANKING SYSTEM ==================== */}
      {tab === 'rankings' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { key: 'topRated', label: 'Top Rated' },
                { key: 'mostPopular', label: 'Most Popular' },
                { key: 'fastDelivery', label: 'Fast Delivery' },
                { key: 'bestValue', label: 'Best Value' },
                { key: 'trending', label: 'Trending Now' },
              ] as const
            ).map((rt) => (
              <button
                key={rt.key}
                type="button"
                onClick={() => setRankingTab(rt.key)}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold border ${
                  rankingTab === rt.key
                    ? 'bg-zinc-900 border-zinc-900 text-white'
                    : 'bg-white border-zinc-200 text-zinc-700'
                }`}
              >
                {rt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(rankings[rankingTab] ?? []).map((r, idx) => (
              <button
                key={r.id}
                type="button"
                onClick={() => onOpenRestaurant(r.id)}
                className="text-left rounded-2xl border border-zinc-200 bg-white overflow-hidden hover:border-[#E21B70] transition-colors"
              >
                <div className="relative h-36">
                  <FoodImage src={r.coverImageUrl} alt={r.name} className="w-full h-full object-cover" />
                  <span className="absolute top-3 left-3 w-8 h-8 rounded-xl bg-zinc-900 text-white font-mono font-bold text-sm flex items-center justify-center">
                    #{idx + 1}
                  </span>
                </div>
                <div className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-zinc-900 truncate">{r.name}</h3>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-zinc-900">
                      <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                      {r.rating}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 mt-1">
                    {r.area} · {r.avgPrepTimeMins} min prep · Avg dish ৳{r.avgItemPrice}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ==================== F20: OFFICE CATERING ==================== */}
      {tab === 'catering' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={submitCorporateAccount} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-zinc-900">Register Corporate Account</h3>
              <input
                type="text"
                required
                value={corpName}
                onChange={(e) => setCorpName(e.target.value)}
                placeholder="Company Name"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <input
                type="text"
                required
                value={corpContact}
                onChange={(e) => setCorpContact(e.target.value)}
                placeholder="HR / Admin Contact Name"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <input
                type="email"
                required
                value={corpEmail}
                onChange={(e) => setCorpEmail(e.target.value)}
                placeholder="Work Email"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <input
                type="tel"
                required
                value={corpPhone}
                onChange={(e) => setCorpPhone(e.target.value)}
                placeholder="Phone (+880...)"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-xl bg-zinc-900 text-white text-xs font-semibold"
              >
                Activate Corporate Account
              </button>
            </form>

            <form onSubmit={submitCateringSchedule} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-zinc-900">Schedule Recurring / Bulk Office Meals</h3>
              <select
                value={catRestId}
                onChange={(e) => setCatRestId(Number(e.target.value))}
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              >
                {restaurants.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                value={catMealPlan}
                onChange={(e) => setCatMealPlan(e.target.value)}
                placeholder="Meal plan description"
                className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={5}
                  value={catHeadcount}
                  onChange={(e) => setCatHeadcount(Number(e.target.value))}
                  placeholder="Employees"
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
                />
                <input
                  type="number"
                  min={150}
                  value={catBudgetHead}
                  onChange={(e) => setCatBudgetHead(Number(e.target.value))}
                  placeholder="৳ / head"
                  className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="w-full h-10 rounded-xl bg-[#E21B70] text-white text-xs font-semibold"
              >
                Schedule & Issue Invoice · ৳{(catHeadcount * catBudgetHead).toLocaleString()}
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 space-y-4">
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-bold text-zinc-900">Active Corporate Accounts & Monthly Invoices</h3>
              {cateringData.corporateAccounts.map((c) => (
                <div key={c.id} className="p-3.5 rounded-xl bg-zinc-50 border border-zinc-200 text-xs">
                  <div className="flex justify-between font-bold text-zinc-900">
                    <span>{c.companyName}</span>
                    <span className="font-mono text-emerald-700">Budget ৳{c.monthlyBudget.toLocaleString()}/mo</span>
                  </div>
                  <p className="text-zinc-500 mt-0.5">
                    {c.contactName} ({c.contactEmail}) · Billing: {c.billingType.replace(/_/g, ' ')}
                  </p>
                </div>
              ))}
              {cateringData.cateringOrders.map((co) => (
                <div key={co.id} className="p-3.5 rounded-xl border border-zinc-200 text-xs space-y-1">
                  <div className="flex justify-between font-bold text-zinc-900">
                    <span>
                      {co.companyName} · {co.headcount} Staff
                    </span>
                    <span className="font-mono">৳{co.totalAmount.toLocaleString()}</span>
                  </div>
                  <p className="text-zinc-600">
                    {co.restaurantName} · {co.mealPlan} · {co.recurringSchedule}
                  </p>
                  <p className="font-mono text-[11px] text-zinc-500">
                    Invoice {co.invoiceNumber} · Status: {co.status} ({co.paymentStatus})
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== F21: EVENT FOOD BOOKING ==================== */}
      {tab === 'events' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={submitEventRequest} className="lg:col-span-5 rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-bold text-zinc-900">Book Food for an Event</h3>
            <input
              type="text"
              required
              value={evtCustomerName}
              onChange={(e) => setEvtCustomerName(e.target.value)}
              placeholder="Organizer Name"
              className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
            />
            <select
              value={evtType}
              onChange={(e) => setEvtType(e.target.value)}
              className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
            >
              {['Wedding', 'Birthday', 'Corporate Event', 'Meeting', 'Party', 'Family Gathering'].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                required
                value={evtDate}
                onChange={(e) => setEvtDate(e.target.value)}
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
              <input
                type="text"
                required
                value={evtTime}
                onChange={(e) => setEvtTime(e.target.value)}
                placeholder="Time (e.g. 7:30 PM)"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm"
              />
            </div>
            <input
              type="text"
              required
              value={evtLocation}
              onChange={(e) => setEvtLocation(e.target.value)}
              placeholder="Venue address"
              className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="number"
                min={10}
                value={evtGuests}
                onChange={(e) => setEvtGuests(Number(e.target.value))}
                placeholder="Guests"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
              />
              <input
                type="number"
                min={5000}
                value={evtBudget}
                onChange={(e) => setEvtBudget(Number(e.target.value))}
                placeholder="Budget (৳)"
                className="h-10 px-3 rounded-lg border border-zinc-300 text-sm font-mono"
              />
            </div>
            <textarea
              rows={2}
              required
              value={evtPrefs}
              onChange={(e) => setEvtPrefs(e.target.value)}
              placeholder="Preferred dishes, cuisines & serving requirements"
              className="w-full p-3 rounded-lg border border-zinc-300 text-sm"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full h-10 rounded-xl bg-[#E21B70] text-white text-xs font-semibold"
            >
              Request Event Quotations
            </button>
          </form>

          <div className="lg:col-span-7 space-y-4">
            {events.map((ev) => (
              <div key={ev.id} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-mono text-zinc-500">
                      {ev.bookingNumber} · {ev.eventType} · {ev.status.toUpperCase()}
                    </span>
                    <h4 className="text-base font-bold text-zinc-900">
                      {ev.guestCount} Guests · {ev.eventDate} ({ev.eventTime})
                    </h4>
                    <p className="text-xs text-zinc-600">{ev.location}</p>
                  </div>
                  <span className="font-mono text-sm font-bold text-zinc-900">
                    Budget ৳{ev.budget.toLocaleString()}
                  </span>
                </div>
                <p className="text-xs text-zinc-600">Menu prefs: {ev.foodPreferences}</p>

                {ev.quotationsJson?.length > 0 ? (
                  <div className="space-y-2 pt-2 border-t border-zinc-100">
                    <p className="text-xs font-semibold text-zinc-700">Partner Quotations</p>
                    {ev.quotationsJson.map((q, qi) => (
                      <div
                        key={qi}
                        className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-bold text-zinc-900">
                            {q.providerName} · ৳{q.pricePerGuest}/guest (Total ৳{q.totalPrice.toLocaleString()})
                          </p>
                          <p className="text-zinc-600">{q.menuSummary}</p>
                        </div>
                        {ev.status !== 'confirmed' ? (
                          <button
                            type="button"
                            onClick={() => confirmEventQuote(ev.id, qi)}
                            className="px-3 py-1.5 rounded-lg bg-[#E21B70] text-white font-semibold"
                          >
                            Confirm (25% Deposit)
                          </button>
                        ) : (
                          <span className="text-emerald-700 font-semibold">
                            Confirmed · Deposit ৳{ev.depositAmount.toLocaleString()}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500 italic">Awaiting quotations from Restaurant Partners.</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
