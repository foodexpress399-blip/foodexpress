import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  Bike,
  Briefcase,
  Clock,
  Headphones,
  Home,
  LayoutGrid,
  Leaf,
  Loader2,
  LogOut,
  MapPin,
  Menu,
  Moon,
  Search,
  ShieldCheck,
  ShoppingBag,
  ShoppingBasket,
  Sparkles,
  Store,
  Sun,
  Tag,
  Trophy,
  User as UserIcon,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { ThemeProvider, useTheme } from './hooks/useTheme';
import { RealtimeMessage, useRealtime } from './hooks/useRealtime';
import { apiFetch } from './lib/api';
import {
  CartItem,
  Coupon,
  DeliveryZone,
  FoodCategory,
  FoodItem,
  OrderRecord,
  PlatformSettings,
  Promotion,
  Restaurant,
} from './types';
import { CustomerPortal } from './components/customer/CustomerPortal';
import { CommerceHub, HubTab } from './components/customer/CommerceHub';
import { CartCheckoutDrawer } from './components/customer/CartCheckoutDrawer';
import { AIAssistantDrawer } from './components/customer/AIAssistantDrawer';
import { LocationPermissionModal } from './components/customer/LocationPermissionModal';
import { RestaurantPortal } from './components/partner/RestaurantPortal';
import { MartVendorPortal } from './components/mart/MartVendorPortal';
import { RiderPortal } from './components/rider/RiderPortal';
import { AdminPortal } from './components/admin/AdminPortal';
import { SupportPortal } from './components/support/SupportPortal';
import { OfflineIndicator, PWAInstallButton } from './components/shared/PWAWidgets';
import { AppSidebar } from './components/shared/AppSidebar';
import { PartnerApplicationModal } from './components/shared/PartnerApplicationModal';

type PortalKey = 'customer' | 'mart' | 'partner' | 'rider' | 'admin' | 'support';
type CustomerSubView = 'browse' | 'hub' | 'orders' | 'account';

interface CatalogResponse {
  categories: FoodCategory[];
  restaurants: Restaurant[];
  trendingItems: FoodItem[];
  allItems: FoodItem[];
  promotions: Promotion[];
  coupons: Coupon[];
  deliveryZones: DeliveryZone[];
  platformSettings?: PlatformSettings;
}

const PORTAL_NAV: { key: PortalKey; label: string }[] = [
  { key: 'customer', label: 'Order Food' },
  { key: 'mart', label: 'Mart Vendor' },
  { key: 'partner', label: 'Partner' },
  { key: 'rider', label: 'Rider' },
  { key: 'admin', label: 'Master Admin' },
  { key: 'support', label: 'Support' },
];

const LOCATION_PROMPT_KEY = 'fe_location_prompt_handled';
const CONFIRMED_LOCATION_KEY = 'fe_confirmed_location_v2';

function loadConfirmedLocation(): { address: string; coords: { lat: number; lng: number } | null } {
  try {
    const raw = localStorage.getItem(CONFIRMED_LOCATION_KEY);
    if (!raw) return { address: '', coords: null };
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.address === 'string' &&
      parsed.coords &&
      typeof parsed.coords.lat === 'number' &&
      typeof parsed.coords.lng === 'number'
    ) {
      return { address: parsed.address, coords: parsed.coords };
    }
  } catch {
    // ignore storage errors
  }
  return { address: '', coords: null };
}

const FoodExpressShell: React.FC = () => {
  const { firebaseUser, me, authError, signInWithGoogle, logout, refreshMe } = useAuth();
  const { theme, toggleTheme, setBrandColor } = useTheme();

  const [activePortal, setActivePortal] = useState<PortalKey>('customer');
  const [customerSubView, setCustomerSubView] = useState<CustomerSubView>('browse');
  const [hubTab, setHubTab] = useState<HubTab>('mart');
  const [initialGroupCode, setInitialGroupCode] = useState<string | null>(null);
  const [mobilePortalsOpen, setMobilePortalsOpen] = useState(false);

  // ChatGPT-style Left Sidebar state (persisted in localStorage)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fe_app_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [partnerApplyOpen, setPartnerApplyOpen] = useState(false);
  const [partnerApplyType, setPartnerApplyType] = useState<'restaurant' | 'mart_vendor' | 'rider'>('restaurant');

  useEffect(() => {
    try {
      localStorage.setItem('fe_app_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [sidebarCollapsed]);

  // Catalog & Orders state
  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);
  const [activeRestaurantId, setActiveRestaurantId] = useState<number | null>(null);

  // Real GPS & Geocoded Location state (zero hardcoded fake coordinates)
  const initialLoc = loadConfirmedLocation();
  const [selectedZone, setSelectedZone] = useState<DeliveryZone | null>(null);
  const [deliveryAddress, setDeliveryAddress] = useState<string>(initialLoc.address);
  const [deliveryCoords, setDeliveryCoords] = useState<{ lat: number; lng: number } | null>(
    initialLoc.coords
  );
  const [locationPromptOpen, setLocationPromptOpen] = useState(false);

  // Multi-Restaurant Cart & Drawers state
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [appliedCouponCode, setAppliedCouponCode] = useState('');

  // Cross-portal realtime & handoff state
  const [incomingOrderAlert, setIncomingOrderAlert] = useState<OrderRecord | null>(null);
  const [prefillSupportOrder, setPrefillSupportOrder] = useState<OrderRecord | null>(null);
  const [supportRealtimeTick, setSupportRealtimeTick] = useState(0);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, 3500);
  }, []);

  const loadCatalog = useCallback(
    async (coords?: { lat: number; lng: number } | null) => {
      const target = coords !== undefined ? coords : deliveryCoords;
      try {
        setCatalogError(null);
        const query =
          target && Number.isFinite(target.lat) && Number.isFinite(target.lng)
            ? `?lat=${encodeURIComponent(target.lat)}&lng=${encodeURIComponent(target.lng)}`
            : '';
        const data = await apiFetch<CatalogResponse>(`/api/catalog${query}`);
        setCatalog(data);
        if (data.platformSettings?.primaryColor) {
          setBrandColor(data.platformSettings.primaryColor);
        }
      } catch (err: any) {
        setCatalogError(err?.message || 'Unable to load restaurants right now.');
      } finally {
        setCatalogLoading(false);
      }
    },
    [deliveryCoords, setBrandColor]
  );

  const loadOrders = useCallback(async () => {
    try {
      const list = await apiFetch<OrderRecord[]>('/api/orders');
      setOrders(list);
      setSelectedOrderId((prev) => prev ?? list[0]?.id ?? null);
    } catch {
      // Non-fatal on background refresh
    }
  }, []);

  useEffect(() => {
    loadCatalog();
    loadOrders();
  }, [loadCatalog, loadOrders]);

  // Parse QR Digital Menu (?menu=slug) and Group Order (?group=CODE) deep links
  useEffect(() => {
    if (!catalog) return;
    const params = new URLSearchParams(window.location.search);
    const menuSlug = params.get('menu');
    const groupCode = params.get('group');
    if (menuSlug) {
      const matched = catalog.restaurants.find(
        (r) => r.slug === menuSlug || String(r.id) === menuSlug
      );
      if (matched) {
        setActivePortal('customer');
        setCustomerSubView('browse');
        setActiveRestaurantId(matched.id);
      }
    } else if (groupCode) {
      setActivePortal('customer');
      setCustomerSubView('hub');
      setHubTab('group');
      setInitialGroupCode(groupCode.toUpperCase());
    }
  }, [catalog]);

  // Show polite mobile/desktop Location Permission modal on first customer visit
  useEffect(() => {
    if (!catalog || activePortal !== 'customer') return;
    if (catalog.platformSettings?.featuresJson?.locationPromptEnabled === false) return;
    try {
      const handled = localStorage.getItem(LOCATION_PROMPT_KEY);
      if (!handled) {
        const timer = window.setTimeout(() => setLocationPromptOpen(true), 600);
        return () => window.clearTimeout(timer);
      }
    } catch {
      // ignore storage restrictions
    }
  }, [catalog, activePortal]);

  // Real-time WebSocket event handler
  const handleRealtimeEvent = useCallback(
    (msg: RealtimeMessage) => {
      if (msg.event === 'order:created' && msg.payload) {
        const created = msg.payload as OrderRecord;
        setOrders((prev) => {
          if (prev.some((o) => o.id === created.id)) return prev;
          return [created, ...prev];
        });
        setIncomingOrderAlert(created);
      } else if (msg.event === 'order:updated' && msg.payload) {
        const updated = msg.payload as OrderRecord;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updated.id);
          return exists ? prev.map((o) => (o.id === updated.id ? updated : o)) : [updated, ...prev];
        });
      } else if (msg.event === 'rider:location' && msg.payload) {
        const { riderId, lat, lng } = msg.payload as { riderId: number; lat: number; lng: number };
        setOrders((prev) =>
          prev.map((o) =>
            o.riderId === riderId && o.rider
              ? { ...o, rider: { ...o.rider, currentLat: lat, currentLng: lng } }
              : o
          )
        );
      } else if (
        msg.event === 'catalog:updated' ||
        msg.event === 'settings:updated' ||
        msg.event === 'review:updated'
      ) {
        loadCatalog();
      } else if (msg.event === 'notification:broadcast' && msg.payload?.title) {
        showToast(`${msg.payload.title}: ${msg.payload.body || ''}`);
        refreshMe();
      } else if (
        msg.event === 'ticket:created' ||
        msg.event === 'ticket:message' ||
        msg.event === 'ticket:updated'
      ) {
        setSupportRealtimeTick((n) => n + 1);
      }
    },
    [loadCatalog, refreshMe, showToast]
  );

  useRealtime(handleRealtimeEvent);

  // Multi-Restaurant Cart operations (supports items from multiple kitchens in one checkout)
  const handleAddToCart = useCallback(
    (item: CartItem) => {
      setCart((prev) => {
        const existing = prev.find((c) => c.cartKey === item.cartKey);
        if (existing) {
          return prev.map((c) =>
            c.cartKey === item.cartKey ? { ...c, quantity: c.quantity + item.quantity } : c
          );
        }
        return [...prev, item];
      });
      showToast(`Added ${item.name} (${item.restaurantName}) to your bag`);
    },
    [showToast]
  );

  const handleQuickAddFoodItem = useCallback(
    (item: FoodItem) => {
      const defaultVariant = item.variants?.find((v) => v.isDefault) ?? item.variants?.[0];
      const variantDelta = defaultVariant?.priceDelta ?? 0;
      const unitPrice = item.basePrice + variantDelta;
      const restaurantName =
        item.restaurantName ||
        catalog?.restaurants.find((r) => r.id === item.restaurantId)?.name ||
        'Partner Kitchen';

      handleAddToCart({
        cartKey: `${item.id}-${defaultVariant?.id ?? 'base'}-`,
        foodItemId: item.id,
        restaurantId: item.restaurantId,
        restaurantName,
        name: item.name,
        imageUrl: item.imageUrl,
        basePrice: item.basePrice,
        variantId: defaultVariant?.id,
        variantName: defaultVariant?.name,
        variantDelta,
        addons: [],
        quantity: 1,
        unitPrice,
        specialInstructions: '',
      });
    },
    [catalog, handleAddToCart]
  );

  const handleUpdateQty = (cartKey: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => (c.cartKey === cartKey ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const handleRemoveItem = (cartKey: string) => {
    setCart((prev) => prev.filter((c) => c.cartKey !== cartKey));
  };

  const handleOrdersPlaced = (newOrders: OrderRecord[], sessionNumber?: string) => {
    if (newOrders.length === 0) return;
    setOrders((prev) => {
      const newIds = new Set(newOrders.map((o) => o.id));
      return [...newOrders, ...prev.filter((o) => !newIds.has(o.id))];
    });
    setSelectedOrderId(newOrders[0].id);
    setCart([]);
    setAppliedCouponCode('');
    setCartOpen(false);
    setActivePortal('customer');
    setCustomerSubView('orders');
    refreshMe();
    showToast(
      newOrders.length > 1
        ? `Multi-restaurant checkout ${sessionNumber || ''} placed (${newOrders.length} live orders)`
        : `Order ${newOrders[0].orderNumber} placed — tracking live`
    );
  };

  const handleChangeLocation = (
    zone: DeliveryZone | null,
    address: string,
    coords: { lat: number; lng: number }
  ) => {
    setSelectedZone(zone);
    setDeliveryAddress(address);
    setDeliveryCoords(coords);
    setLocationPromptOpen(false);
    try {
      localStorage.setItem(LOCATION_PROMPT_KEY, '1');
      localStorage.setItem(CONFIRMED_LOCATION_KEY, JSON.stringify({ address, coords }));
    } catch {
      // ignore
    }
    loadCatalog(coords);
    showToast(`Delivery location set: ${address}`);
  };

  const cartItemCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const cartSubtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
  const activeOrdersCount = orders.filter(
    (o) => !['delivered', 'cancelled'].includes(o.status)
  ).length;

  const settings = catalog?.platformSettings ?? null;
  const brandName = settings?.platformName || 'Food Express';
  const brandWords = brandName.split(' ');
  const brandFirst = brandWords[0] || 'Food';
  const brandRest = brandWords.slice(1).join(' ');

  const primaryCtaClick = () => {
    if (activePortal === 'customer') {
      setCartOpen(true);
    } else {
      setActivePortal('customer');
      setCustomerSubView('browse');
    }
  };

  // Dedicated Full-Screen Super Admin Control Center (with its own 18-section ChatGPT-style Admin Sidebar)
  if (activePortal === 'admin') {
    return (
      <div className="min-h-screen bg-[#FAFAFA] dark:bg-black text-zinc-900 dark:text-zinc-100">
        <AdminPortal
          onCatalogMutated={async () => {
            await Promise.all([loadCatalog(), loadOrders(), refreshMe()]);
          }}
          onExitAdmin={() => {
            setActivePortal('customer');
            setCustomerSubView('browse');
          }}
        />
        <OfflineIndicator />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#FAFAFA] dark:bg-black text-zinc-900 dark:text-zinc-100">
      {/* ChatGPT-Style Collapsible Left Sidebar */}
      <AppSidebar
        brandName={brandName}
        logoUrl={settings?.logoUrl || undefined}
        primaryColor={settings?.primaryColor || '#E21B70'}
        activePortal={activePortal}
        customerSubView={customerSubView}
        hubTab={hubTab}
        cartItemCount={cartItemCount}
        activeOrdersCount={activeOrdersCount}
        hasPartnerAlert={Boolean(incomingOrderAlert)}
        theme={theme}
        collapsed={sidebarCollapsed}
        mobileOpen={mobileSidebarOpen}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleTheme={toggleTheme}
        onSelectHome={() => {
          setActivePortal('customer');
          setCustomerSubView('browse');
          setActiveRestaurantId(null);
        }}
        onSelectHubTab={(tab) => {
          setActivePortal('customer');
          setCustomerSubView('hub');
          setHubTab(tab);
        }}
        onSelectOrders={() => {
          setActivePortal('customer');
          setCustomerSubView('orders');
        }}
        onSelectAccount={() => {
          setActivePortal('customer');
          setCustomerSubView('account');
        }}
        onOpenCart={() => setCartOpen(true)}
        onOpenSearchAI={() => setAiOpen(true)}
        onOpenLocation={() => setLocationPromptOpen(true)}
        onSelectPortal={(portal) => setActivePortal(portal)}
        onOpenPartnerApply={(type) => {
          setPartnerApplyType(type);
          setPartnerApplyOpen(true);
        }}
      />

      {/* Right Main Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        {/* Clean Customer-First Top Header — Primary Ordering Actions Always Visible */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-zinc-950/95 backdrop-blur border-b border-zinc-200 dark:border-zinc-800">
          <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
            {/* Left: Hamburger Menu Toggle + Mobile Brand */}
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setMobileSidebarOpen(true)}
                aria-label="Open navigation sidebar"
                className="md:hidden p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300"
              >
                <Menu className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSidebarCollapsed((c) => !c)}
                aria-label="Toggle left sidebar"
                title="Toggle left sidebar"
                className="hidden md:inline-flex p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900"
              >
                <Menu className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setActivePortal('customer');
                  setCustomerSubView('browse');
                  setActiveRestaurantId(null);
                }}
                className="md:hidden flex items-center gap-2 focus:outline-none"
              >
                <span
                  className="w-8 h-8 rounded-lg text-white flex items-center justify-center"
                  style={{ backgroundColor: settings?.primaryColor || '#E21B70' }}
                >
                  <UtensilsCrossed className="w-4 h-4" />
                </span>
                <span className="font-display font-extrabold text-base tracking-tight text-zinc-900 dark:text-white">
                  {brandFirst}{' '}
                  {brandRest && (
                    <span style={{ color: settings?.primaryColor || '#E21B70' }}>{brandRest}</span>
                  )}
                </span>
              </button>

              {/* Primary Customer Homepage Navigation (NEVER hidden inside management menus) */}
              {activePortal === 'customer' ? (
                <nav
                  aria-label="Primary customer actions"
                  className="hidden lg:flex items-center gap-1"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerSubView('browse');
                      setActiveRestaurantId(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      customerSubView === 'browse'
                        ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <Home className="w-3.5 h-3.5" />
                    Order Food & Restaurants
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerSubView('hub');
                      setHubTab('mart');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      customerSubView === 'hub' && hubTab === 'mart'
                        ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <ShoppingBasket className="w-3.5 h-3.5" />
                    Express Mart
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerSubView('hub');
                      setHubTab('rewards');
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      customerSubView === 'hub' && hubTab === 'rewards'
                        ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <Tag className="w-3.5 h-3.5" />
                    Offers
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomerSubView('orders')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                      customerSubView === 'orders'
                        ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                        : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                    }`}
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Orders{activeOrdersCount > 0 ? ` (${activeOrdersCount})` : ''}
                  </button>
                  {settings?.featuresJson?.aiConcierge !== false && (
                    <button
                      type="button"
                      onClick={() => setAiOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-[#E21B70] hover:bg-[#E21B70]/10 transition-colors"
                    >
                      <Search className="w-3.5 h-3.5" />
                      Search Food
                    </button>
                  )}
                </nav>
              ) : (
                <div className="hidden sm:flex items-center gap-2 text-xs font-semibold text-zinc-700 dark:text-zinc-200">
                  {activePortal === 'mart' && <ShoppingBasket className="w-4 h-4 text-[#E21B70]" />}
                  {activePortal === 'partner' && <Store className="w-4 h-4 text-[#E21B70]" />}
                  {activePortal === 'rider' && <Bike className="w-4 h-4 text-[#E21B70]" />}
                  {activePortal === 'support' && <Headphones className="w-4 h-4 text-[#E21B70]" />}
                  <span>
                    {activePortal === 'mart' && 'Food Express Mart Vendor Portal'}
                    {activePortal === 'partner' && 'Restaurant Partner Dashboard'}
                    {activePortal === 'rider' && 'Delivery Rider App'}
                    {activePortal === 'support' && 'Customer Support Desk'}
                  </span>
                </div>
              )}
            </div>

            {/* Right: Location + Cart Primary CTA + Account */}
            <div className="flex items-center gap-2 shrink-0">
              {activePortal === 'customer' && (
                <button
                  type="button"
                  onClick={() => setLocationPromptOpen(true)}
                  className="hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900 max-w-[190px]"
                >
                  <MapPin className="w-3.5 h-3.5 text-[#E21B70] shrink-0" />
                  <span className="truncate">
                    {deliveryAddress || selectedZone?.name || 'Set Location'}
                  </span>
                </button>
              )}

              <PWAInstallButton />

              {firebaseUser ? (
                <button
                  type="button"
                  onClick={logout}
                  title={`Sign out (${me?.user.fullName || firebaseUser.email})`}
                  className="hidden sm:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={signInWithGoogle}
                  className="hidden sm:inline-flex px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:bg-zinc-50 text-xs font-semibold text-zinc-800 dark:text-zinc-200 whitespace-nowrap"
                >
                  Sign in
                </button>
              )}

              {activePortal === 'customer' ? (
                <button
                  type="button"
                  onClick={primaryCtaClick}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-xs sm:text-sm font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 tabular-nums"
                >
                  <ShoppingBag className="w-4 h-4" />
                  {cartItemCount > 0 ? `Cart (${cartItemCount}) · ৳${cartSubtotal}` : 'My Cart'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={primaryCtaClick}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-900 dark:bg-white hover:opacity-90 text-white dark:text-zinc-950 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
                >
                  Order Food
                </button>
              )}
            </div>
          </div>
        </header>

      {/* Inline Auth or Catalog Error Banner */}
      {(authError || catalogError) && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 lg:px-8 pt-4">
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 flex items-center justify-between gap-3">
            <span>{authError || catalogError}</span>
            {catalogError && (
              <button
                type="button"
                onClick={() => loadCatalog()}
                className="px-3 py-1 rounded-lg bg-rose-700 text-white text-xs font-semibold shrink-0"
              >
                Retry
              </button>
            )}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 w-full pb-24 md:pb-12">
        {catalogLoading && !catalog ? (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-24 flex flex-col items-center justify-center gap-3 text-zinc-500">
            <Loader2 className="w-8 h-8 animate-spin text-[#E21B70]" />
            <p className="text-sm font-medium">Loading kitchens and live menus...</p>
          </div>
        ) : (
          <>
            {activePortal === 'customer' && customerSubView === 'hub' && catalog && (
              <CommerceHub
                initialTab={hubTab}
                initialGroupCode={initialGroupCode}
                restaurants={catalog.restaurants}
                allItems={catalog.allItems}
                deliveryAddress={deliveryAddress}
                deliveryArea={selectedZone?.name || deliveryAddress || ''}
                defaultPhone={me?.user.phone || ''}
                isAuthenticated={Boolean(firebaseUser)}
                onRequireAuth={signInWithGoogle}
                onOpenRestaurant={(restId) => {
                  setActiveRestaurantId(restId);
                  setCustomerSubView('browse');
                }}
                onOrderCreated={(newOrd) => handleOrdersPlaced([newOrd])}
                onRefreshMe={refreshMe}
              />
            )}

            {activePortal === 'customer' && customerSubView !== 'hub' && catalog && (
              <CustomerPortal
                subView={customerSubView}
                onChangeSubView={(v) => setCustomerSubView(v)}
                categories={catalog.categories}
                restaurants={catalog.restaurants}
                allItems={catalog.allItems}
                trendingItems={catalog.trendingItems}
                promotions={catalog.promotions}
                coupons={catalog.coupons}
                zones={catalog.deliveryZones}
                orders={orders}
                selectedOrderId={selectedOrderId}
                onSelectOrder={setSelectedOrderId}
                onRefreshOrders={loadOrders}
                onRefreshCatalog={loadCatalog}
                cart={cart}
                onAddToCart={handleAddToCart}
                onOpenCart={() => setCartOpen(true)}
                onApplyCouponAndOpenCart={(code) => {
                  setAppliedCouponCode(code);
                  setCartOpen(true);
                }}
                onOpenAI={() => setAiOpen(true)}
                onOpenSupportForOrder={(order) => {
                  setPrefillSupportOrder(order);
                  setActivePortal('support');
                }}
                selectedZone={selectedZone}
                deliveryAddress={deliveryAddress}
                deliveryCoords={deliveryCoords}
                onOpenLocationModal={() => setLocationPromptOpen(true)}
                onChangeLocation={handleChangeLocation}
                me={me}
                onSignIn={signInWithGoogle}
                onRefreshMe={refreshMe}
                activeRestaurantId={activeRestaurantId}
                onSelectRestaurant={setActiveRestaurantId}
              />
            )}

            {activePortal === 'mart' && (
              <MartVendorPortal
                isAuthenticated={Boolean(firebaseUser)}
                onRequireAuth={signInWithGoogle}
              />
            )}

            {activePortal === 'partner' && catalog && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
                <RestaurantPortal
                  restaurants={catalog.restaurants}
                  incomingOrderAlert={incomingOrderAlert}
                  onDismissAlert={() => setIncomingOrderAlert(null)}
                  onCatalogMutated={async () => {
                    await Promise.all([loadCatalog(), loadOrders()]);
                  }}
                  isAuthenticated={Boolean(firebaseUser)}
                  onRequireAuth={signInWithGoogle}
                />
              </div>
            )}

            {activePortal === 'rider' && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
                <RiderPortal
                  orders={orders}
                  onRefreshOrders={loadOrders}
                  isAuthenticated={Boolean(firebaseUser)}
                  onRequireAuth={signInWithGoogle}
                />
              </div>
            )}

            {activePortal === 'support' && (
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
                <SupportPortal
                  orders={orders}
                  prefillOrder={prefillSupportOrder}
                  onClearPrefillOrder={() => setPrefillSupportOrder(null)}
                  realtimeTick={supportRealtimeTick}
                  isAuthenticated={Boolean(firebaseUser)}
                  onRequireAuth={signInWithGoogle}
                />
              </div>
            )}
          </>
        )}
      </main>

      {/* Quiet Editorial Footer reflecting live Master Admin Contact & Support Settings */}
      <footer className="hidden md:block bg-white border-t border-zinc-200 mt-auto">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-zinc-500">
          <div className="space-y-1">
            <p className="font-display font-bold text-sm text-zinc-900">
              {brandName} · {settings?.businessAddress || 'Dhaka Delivery Network'}
            </p>
            <p>
              Support: {settings?.supportEmail || 'support@foodexpress.bd'} ·{' '}
              {settings?.supportPhone || '+880 9612-345679'} ({settings?.supportHours || '24/7 Live Support'})
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            {PORTAL_NAV.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setActivePortal(p.key)}
                className="hover:text-zinc-900 transition-colors font-medium"
              >
                {p.label}
              </button>
            ))}
            <a
              href="https://cloud.google.com/maps-platform/terms"
              target="_blank"
              rel="noreferrer"
              className="hover:text-zinc-900 transition-colors"
            >
              Maps Terms
            </a>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white border-t border-zinc-200 grid grid-cols-5 px-1"
      >
        <button
          type="button"
          onClick={() => {
            setActivePortal('customer');
            setCustomerSubView('browse');
            setMobilePortalsOpen(false);
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            activePortal === 'customer' && customerSubView === 'browse'
              ? 'text-[#E21B70]'
              : 'text-zinc-500'
          }`}
        >
          <UtensilsCrossed className="w-5 h-5" />
          Browse
        </button>
        <button
          type="button"
          onClick={() => {
            setActivePortal('customer');
            setCustomerSubView('orders');
            setMobilePortalsOpen(false);
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            activePortal === 'customer' && customerSubView === 'orders'
              ? 'text-[#E21B70]'
              : 'text-zinc-500'
          }`}
        >
          <Clock className="w-5 h-5" />
          Orders
        </button>
        <button
          type="button"
          onClick={() => {
            setAiOpen(true);
            setMobilePortalsOpen(false);
          }}
          className="flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold text-zinc-600"
        >
          <Sparkles className="w-5 h-5 text-[#E21B70]" />
          Concierge
        </button>
        <button
          type="button"
          onClick={() => {
            setActivePortal('customer');
            setCustomerSubView('account');
            setMobilePortalsOpen(false);
          }}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            activePortal === 'customer' && customerSubView === 'account'
              ? 'text-[#E21B70]'
              : 'text-zinc-500'
          }`}
        >
          <UserIcon className="w-5 h-5" />
          Account
        </button>
        <button
          type="button"
          onClick={() => setMobilePortalsOpen((v) => !v)}
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold ${
            activePortal !== 'customer' || mobilePortalsOpen ? 'text-[#E21B70]' : 'text-zinc-500'
          }`}
        >
          <LayoutGrid className="w-5 h-5" />
          Portals
        </button>
      </nav>

      {/* Mobile Ecosystem Portal Switcher Sheet */}
      {mobilePortalsOpen && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-black/50 flex items-end"
          onClick={() => setMobilePortalsOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-2xl p-5 pb-8 space-y-3 shadow-2xl border-t border-zinc-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-1">
              <h3 className="font-display font-bold text-base text-zinc-900">Switch Ecosystem App</h3>
              <button
                type="button"
                onClick={() => setMobilePortalsOpen(false)}
                className="p-2 text-zinc-500"
                aria-label="Close portals menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { key: 'customer' as PortalKey, label: 'Customer App', icon: UtensilsCrossed },
                { key: 'mart' as PortalKey, label: 'Mart Vendor', icon: ShoppingBasket },
                { key: 'partner' as PortalKey, label: 'Restaurant Partner', icon: Store },
                { key: 'rider' as PortalKey, label: 'Delivery Rider', icon: Bike },
                { key: 'admin' as PortalKey, label: 'Master Admin', icon: ShieldCheck },
                { key: 'support' as PortalKey, label: 'Support Desk', icon: Headphones },
              ].map((entry) => {
                const Icon = entry.icon;
                const active = activePortal === entry.key;
                return (
                  <button
                    key={entry.key}
                    type="button"
                    onClick={() => {
                      setActivePortal(entry.key);
                      setMobilePortalsOpen(false);
                    }}
                    className={`flex items-center gap-2.5 p-3.5 rounded-xl border text-left text-sm font-semibold transition-colors ${
                      active
                        ? 'border-[#E21B70] bg-[#E21B70]/5 text-[#E21B70]'
                        : 'border-zinc-200 bg-white text-zinc-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {entry.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Mobile & Desktop Location Permission Onboarding Modal */}
      <LocationPermissionModal
        open={locationPromptOpen}
        zones={catalog?.deliveryZones ?? []}
        savedAddresses={me?.addresses ?? []}
        currentAddress={deliveryAddress}
        currentCoords={deliveryCoords}
        platformName={brandName}
        onConfirmLocation={handleChangeLocation}
        onDismiss={() => {
          setLocationPromptOpen(false);
          try {
            localStorage.setItem(LOCATION_PROMPT_KEY, '1');
          } catch {
            // ignore
          }
        }}
      />

      {/* Multi-Restaurant Cart & Checkout Slide-Over Drawer */}
      <CartCheckoutDrawer
        open={cartOpen}
        onClose={() => setCartOpen(false)}
        cart={cart}
        restaurants={catalog?.restaurants ?? []}
        selectedZone={selectedZone}
        deliveryAddress={deliveryAddress}
        deliveryCoords={deliveryCoords}
        savedAddresses={me?.addresses ?? []}
        availableCoupons={catalog?.coupons ?? []}
        walletBalance={me?.profile.walletBalance ?? 0}
        defaultPhone={me?.user.phone ?? ''}
        appliedCouponCode={appliedCouponCode}
        onChangeCouponCode={setAppliedCouponCode}
        onUpdateQty={handleUpdateQty}
        onRemoveItem={handleRemoveItem}
        onClearCart={() => setCart([])}
        isAuthenticated={Boolean(firebaseUser)}
        onRequireAuth={signInWithGoogle}
        onOrdersPlaced={handleOrdersPlaced}
        onOpenLocationModal={() => setLocationPromptOpen(true)}
        platformSettings={settings}
      />

      {/* AI Food Concierge & Photo Search Drawer */}
      <AIAssistantDrawer
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        locationLabel={deliveryAddress || selectedZone?.name || 'Location not set'}
        onOpenRestaurant={(restId) => {
          setActivePortal('customer');
          setCustomerSubView('browse');
          setActiveRestaurantId(restId);
          setAiOpen(false);
        }}
        onQuickAddItem={(item) => {
          handleQuickAddFoodItem(item);
          setAiOpen(false);
          setCartOpen(true);
        }}
        onApplyCoupon={(code) => {
          setAppliedCouponCode(code);
          setAiOpen(false);
          setCartOpen(true);
        }}
      />

      {/* Subtle Floating Toast */}
      {toast && (
        <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 rounded-xl bg-zinc-900 text-white px-4 py-2.5 text-sm font-medium shadow-lg flex items-center gap-3">
          <span>{toast}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-zinc-400 hover:text-white"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Partner Registration & Application Modal (Requires Super Admin Approval) */}
      <PartnerApplicationModal
        open={partnerApplyOpen}
        initialType={partnerApplyType}
        onClose={() => setPartnerApplyOpen(false)}
        onSubmitted={(msg) => showToast(msg)}
      />

      <OfflineIndicator />
      </div>
    </div>
  );
};

export default function App() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <FoodExpressShell />
      </AuthProvider>
    </ThemeProvider>
  );
}
