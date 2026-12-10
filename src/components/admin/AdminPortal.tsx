import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowLeft,
  Award,
  BarChart3,
  Bell,
  Bike,
  Briefcase,
  Building2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Eye,
  EyeOff,
  FileText,
  Headphones,
  KeyRound,
  LayoutDashboard,
  Leaf,
  Loader2,
  LogOut,
  MapPin,
  Megaphone,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Percent,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  ShoppingBasket,
  Sparkles,
  Star,
  Store,
  Trash2,
  Users,
  UtensilsCrossed,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { adminApiFetch, getStoredAdminToken, setStoredAdminToken } from '../../lib/api';
import { RealtimeMessage, useRealtime } from '../../hooks/useRealtime';
import {
  AdminAuditLog,
  AdminPrincipal,
  CateringOrder,
  CorporateAccount,
  Coupon,
  DeliveryPricingRule,
  DeliveryZone,
  EventBooking,
  FoodCategory,
  FoodItem,
  FoodRescueListing,
  InventoryItem,
  MartOrder,
  MartProduct,
  MartVendor,
  OrderRecord,
  PartnerApplication,
  PartnerCategory,
  PaymentVoucher,
  PlatformSettings,
  Promotion,
  Restaurant,
  Rider,
  SupportTicket,
} from '../../types';
import { AdminLoginView } from './AdminLoginView';
import { AdminBusinessModule } from './AdminBusinessModule';
import { AdminMenuModule } from './AdminMenuModule';
import { AdminSettingsModule } from './AdminSettingsModule';
import { AdminIntelligenceModule } from './AdminIntelligenceModule';
import { AdminOrderCommandModule } from './AdminOrderCommandModule';
import { AdminRiderPartnerModule } from './AdminRiderPartnerModule';
import { AdminRiderPerformanceModule } from './AdminRiderPerformanceModule';
import { AdminReviewsModule } from './AdminReviewsModule';
import { AdminPartnerDirectoryModule } from './AdminPartnerDirectoryModule';
import { AdminFinanceVoucherModule } from './AdminFinanceVoucherModule';
import { AdminNotificationsModule } from './AdminNotificationsModule';
import { AdminOperationsCatalogModule } from './AdminOperationsCatalogModule';

interface AdminPortalProps {
  onCatalogMutated: () => Promise<void>;
  onExitAdmin?: () => void;
  isAuthenticated?: boolean;
  onRequireAuth?: () => Promise<boolean>;
}

type AdminSectionKey =
  | 'overview'
  | 'intelligence'
  | 'orders_all'
  | 'orders_live'
  | 'orders_unassigned'
  | 'orders_mart'
  | 'menus'
  | 'partners_restaurants'
  | 'partners_directory'
  | 'partners_applications'
  | 'partners_mart_vendors'
  | 'partners_other'
  | 'mart_catalog'
  | 'inventory'
  | 'riders_all'
  | 'riders_earnings'
  | 'riders_operations'
  | 'riders_performance'
  | 'reviews'
  | 'customers'
  | 'support'
  | 'finance_overview'
  | 'finance_partners'
  | 'finance_ledger'
  | 'finance_refunds'
  | 'vouchers'
  | 'reports'
  | 'notifications'
  | 'food_rescue'
  | 'catering_events'
  | 'marketing'
  | 'settings_platform'
  | 'settings_pricing'
  | 'settings_partner_categories'
  | 'settings_admins'
  | 'settings_zones'
  | 'audit';

interface AdminOverviewData {
  kpis: {
    totalCustomers: number;
    totalRestaurants: number;
    activeRestaurants: number;
    pendingRestaurants: number;
    totalRiders: number;
    activeRiders: number;
    todaysOrders: number;
    pendingOrders: number;
    completedOrders: number;
    cancelledOrders: number;
    grossOrderValue: number;
    commissionRevenue: number;
    deliveryRevenue: number;
    serviceRevenue: number;
    taxCollected: number;
    platformRevenue: number;
    totalRefunds: number;
  };
  financialSeries: { day: string; gmv: number; commission: number; delivery: number }[];
  users: {
    id: number;
    email: string;
    fullName: string;
    phone: string;
    role: string;
    isActive: boolean;
    walletBalance: number;
    loyaltyPoints: number;
    orderCount: number;
  }[];
  restaurants: Restaurant[];
  riders: Rider[];
  orders: OrderRecord[];
  categories: FoodCategory[];
  foodItems: FoodItem[];
  refunds: { id: number; orderId: number; amount: number; reason: string; status: string; createdAt: string }[];
  settlements: any[];
  riderPayouts: any[];
  coupons: Coupon[];
  promotions: Promotion[];
  zones: DeliveryZone[];
  deliveryPricingRules?: DeliveryPricingRule[];
  auditLogs: AdminAuditLog[];
  adminAccounts: {
    id: number;
    email: string;
    username: string;
    fullName: string;
    role: string;
    permissionsJson: string[];
    twoFactorEnabled: boolean;
    isActive: boolean;
    lastLoginAt: string | null;
  }[];
  platformSettings: PlatformSettings;
}

interface OperationsSnapshot {
  martProducts: MartProduct[];
  martOrders: MartOrder[];
  inventoryItems: InventoryItem[];
  foodRescueListings: FoodRescueListing[];
  corporateAccounts: CorporateAccount[];
  cateringOrders: CateringOrder[];
  eventBookings: EventBooking[];
  supportTickets: SupportTicket[];
  partnerCategories: PartnerCategory[];
  partnerApplications: PartnerApplication[];
  martVendors: MartVendor[];
  vouchers: PaymentVoucher[];
  unreadNotifications: number;
}

interface SidebarGroup {
  id: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  defaultKey: AdminSectionKey;
  children?: { key: AdminSectionKey; label: string }[];
  badge?: number;
}

function playNotificationChime() {
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1320, ctx.currentTime + 0.14);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    // Ignore autoplay errors
  }
}

export const AdminPortal: React.FC<AdminPortalProps> = ({ onCatalogMutated, onExitAdmin }) => {
  const [authChecking, setAuthChecking] = useState(true);
  const [hasAdminAccount, setHasAdminAccount] = useState(true);
  const [platformName, setPlatformName] = useState('Food Express');
  const [adminPrincipal, setAdminPrincipal] = useState<AdminPrincipal | null>(null);

  const [data, setData] = useState<AdminOverviewData | null>(null);
  const [ops, setOps] = useState<OperationsSnapshot | null>(null);
  const [loading, setLoading] = useState(false);
  const [activeSection, setActiveSection] = useState<AdminSectionKey>('overview');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fe_admin_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('fe_admin_sidebar_groups');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {
      dashboard: true,
      orders_food: true,
      restaurants: false,
      mart: false,
      riders: false,
      delivery: true,
      finance: false,
      ecosystem: false,
    };
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [menuRestaurantId, setMenuRestaurantId] = useState<number | null>(null);
  const [focusOrderId, setFocusOrderId] = useState<number | null>(null);
  const [voucherRiderId, setVoucherRiderId] = useState<number | null>(null);
  const [unreadNotifs, setUnreadNotifs] = useState(0);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [liveAlertBanner, setLiveAlertBanner] = useState<{ title: string; body: string; orderId?: number | null } | null>(null);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Mandatory first-login temporary password replacement state
  const [rotCurrentPassword, setRotCurrentPassword] = useState('');
  const [rotNewPassword, setRotNewPassword] = useState('');
  const [rotConfirmPassword, setRotConfirmPassword] = useState('');
  const [rotShowPass, setRotShowPass] = useState(false);
  const [rotBusy, setRotBusy] = useState(false);
  const [rotError, setRotError] = useState<string | null>(null);

  // Customers & Marketing & Audit local states
  const [viewingCustomerId, setViewingCustomerId] = useState<number | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponTitle, setCouponTitle] = useState('');
  const [couponType, setCouponType] = useState<'percentage' | 'fixed' | 'free_delivery'>('percentage');
  const [couponValue, setCouponValue] = useState('20');
  const [couponMin, setCouponMin] = useState('300');
  const [bannerTitle, setBannerTitle] = useState('');
  const [bannerSubtitle, setBannerSubtitle] = useState('');
  const [bannerCoupon, setBannerCoupon] = useState('');
  const [auditQuery, setAuditQuery] = useState('');

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  useEffect(() => {
    try {
      localStorage.setItem('fe_admin_sidebar_collapsed', sidebarCollapsed ? '1' : '0');
    } catch {
      // ignore
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    try {
      localStorage.setItem('fe_admin_sidebar_groups', JSON.stringify(expandedGroups));
    } catch {
      // ignore
    }
  }, [expandedGroups]);

  const showNotice = useCallback((msg: string) => {
    setNotice(msg);
    setError(null);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? null : prev)), 4000);
  }, []);

  const showError = useCallback((msg: string) => {
    setError(msg);
    window.setTimeout(() => setError((prev) => (prev === msg ? null : prev)), 5000);
  }, []);

  const checkAdminSession = useCallback(async () => {
    setAuthChecking(true);
    try {
      const status = await adminApiFetch<{
        hasAdminAccount: boolean;
        authenticated?: boolean;
        admin?: AdminPrincipal | null;
        platformName: string;
      }>('/api/admin/auth/status');
      setHasAdminAccount(status.hasAdminAccount);
      setPlatformName(status.platformName || 'Food Express');

      // Primary authentication via HTTP-only session cookie (with optional header fallback)
      if (status.authenticated && status.admin) {
        setAdminPrincipal(status.admin);
      } else if (status.hasAdminAccount && getStoredAdminToken()) {
        try {
          const meRes = await adminApiFetch<{ admin: AdminPrincipal }>('/api/admin/auth/me');
          setAdminPrincipal(meRes.admin);
        } catch {
          setStoredAdminToken(null);
          setAdminPrincipal(null);
        }
      } else {
        setAdminPrincipal(null);
      }
    } catch (err: any) {
      showError(err?.message || 'Unable to verify Master Admin authentication status.');
    } finally {
      setAuthChecking(false);
    }
  }, [showError]);

  const loadAllAdminData = useCallback(async () => {
    if (!adminPrincipal || adminPrincipal.mustChangePassword) return;
    setLoading(true);
    try {
      const [overviewRes, opsRes] = await Promise.all([
        adminApiFetch<AdminOverviewData>('/api/admin/overview'),
        adminApiFetch<OperationsSnapshot>('/api/admin/operations/snapshot'),
      ]);
      setData(overviewRes);
      setOps(opsRes);
      setUnreadNotifs(opsRes.unreadNotifications || 0);
      setPlatformName(overviewRes.platformSettings?.platformName || 'Food Express');
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('authentication')) {
        setStoredAdminToken(null);
        setAdminPrincipal(null);
      } else {
        showError(err?.message || 'Unable to load Super Admin Control Center.');
      }
    } finally {
      setLoading(false);
    }
  }, [adminPrincipal, showError]);

  useEffect(() => {
    checkAdminSession();
  }, [checkAdminSession]);

  useEffect(() => {
    if (adminPrincipal && !adminPrincipal.mustChangePassword) {
      loadAllAdminData();
    }
  }, [adminPrincipal, loadAllAdminData]);

  // Real-time WebSocket alerts for New Orders, Rider Rejections, Partner Applications
  const handleRealtime = useCallback(
    (msg: RealtimeMessage) => {
      if (!adminPrincipal || adminPrincipal.mustChangePassword) return;
      if (msg.event === 'admin:notification') {
        const payload = msg.payload as any;
        setUnreadNotifs((c) => c + 1);
        setLiveAlertBanner({
          title: payload?.title || 'New Super Admin Alert',
          body: payload?.body || 'Action required in Food Express Control Center.',
          orderId: payload?.orderId ?? null,
        });
        if (soundEnabledRef.current) {
          playNotificationChime();
        }
        loadAllAdminData();
      } else if (msg.event === 'order:created' || msg.event === 'order:updated' || msg.event === 'partner:updated') {
        loadAllAdminData();
      }
    },
    [adminPrincipal, loadAllAdminData]
  );

  useRealtime(handleRealtime);

  const refreshAllAndCatalog = async () => {
    await Promise.all([loadAllAdminData(), onCatalogMutated()]);
  };

  const handleLogout = async () => {
    try {
      await adminApiFetch('/api/admin/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    } finally {
      setStoredAdminToken(null);
      setAdminPrincipal(null);
      setData(null);
      setOps(null);
    }
  };

  const handleForceRotatePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setRotError(null);
    if (rotNewPassword !== rotConfirmPassword) {
      setRotError('New password and confirmation do not match.');
      return;
    }
    setRotBusy(true);
    try {
      await adminApiFetch('/api/admin/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword: rotCurrentPassword, newPassword: rotNewPassword }),
      });
      setRotCurrentPassword('');
      setRotNewPassword('');
      setRotConfirmPassword('');
      const meRes = await adminApiFetch<{ admin: AdminPrincipal }>('/api/admin/auth/me');
      setAdminPrincipal(meRes.admin);
      showNotice('Super Admin password updated securely. All prior sessions revoked.');
    } catch (err: any) {
      setRotError(err?.message || 'Unable to update password.');
    } finally {
      setRotBusy(false);
    }
  };

  if (authChecking) {
    return (
      <div className="py-24 flex flex-col items-center justify-center gap-3 text-zinc-500">
        <Loader2 className="w-7 h-7 animate-spin text-rose-600" />
        <p className="text-xs font-medium">Verifying Master Admin session...</p>
      </div>
    );
  }

  if (!adminPrincipal) {
    return (
      <div className="min-h-screen bg-zinc-50 dark:bg-black flex flex-col">
        {onExitAdmin && (
          <div className="p-4">
            <button
              type="button"
              onClick={onExitAdmin}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Food Express
            </button>
          </div>
        )}
        <AdminLoginView
          hasAdminAccount={hasAdminAccount}
          platformName={platformName}
          onAuthenticated={(principal) => {
            setHasAdminAccount(true);
            setAdminPrincipal(principal);
          }}
        />
      </div>
    );
  }

  // Mandatory first-login temporary password replacement gate (server-enforced)
  if (adminPrincipal.mustChangePassword) {
    return (
      <div className="max-w-lg mx-auto py-12 px-4">
        <div className="rounded-2xl border border-rose-200 dark:border-rose-900 bg-white dark:bg-zinc-950 p-7 space-y-5">
          <div className="flex items-start gap-3">
            <div className="w-11 h-11 rounded-xl bg-rose-50 dark:bg-rose-950 text-rose-600 flex items-center justify-center shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
                Mandatory First-Login Security Rotation
              </p>
              <h2 className="text-xl font-extrabold text-zinc-900 dark:text-white mt-0.5">
                Set Your Permanent Super Admin Password
              </h2>
              <p className="text-xs text-zinc-500 mt-1">
                Signed in as <strong>{adminPrincipal.fullName}</strong>. Replace the initial temporary password with a strong permanent password before activating the Super Admin Control Center.
              </p>
            </div>
          </div>

          {rotError && (
            <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
              {rotError}
            </div>
          )}

          <form onSubmit={handleForceRotatePassword} className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">Current Temporary Password</span>
              <div className="relative">
                <input
                  type={rotShowPass ? 'text' : 'password'}
                  required
                  value={rotCurrentPassword}
                  onChange={(e) => setRotCurrentPassword(e.target.value)}
                  className="w-full h-10 pl-3 pr-10 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
                <button
                  type="button"
                  onClick={() => setRotShowPass((s) => !s)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-500"
                >
                  {rotShowPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                New Permanent Password (10+ chars, upper, lower, number, symbol)
              </span>
              <input
                type={rotShowPass ? 'text' : 'password'}
                required
                minLength={10}
                value={rotNewPassword}
                onChange={(e) => setRotNewPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </label>
            <label className="block space-y-1">
              <span className="font-semibold text-zinc-700 dark:text-zinc-300">Confirm Permanent Password</span>
              <input
                type={rotShowPass ? 'text' : 'password'}
                required
                minLength={10}
                value={rotConfirmPassword}
                onChange={(e) => setRotConfirmPassword(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </label>
            <div className="flex items-center justify-between pt-2">
              <button
                type="button"
                onClick={handleLogout}
                className="px-4 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 font-semibold"
              >
                Sign Out
              </button>
              <button
                type="submit"
                disabled={rotBusy}
                className="px-5 py-2.5 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50"
              >
                {rotBusy ? 'Updating...' : 'Save Permanent Password & Enter'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  const unassignedOrdersCount = (data?.orders || []).filter(
    (o) =>
      !o.riderId &&
      !['delivered', 'cancelled', 'admin_cancelled', 'customer_cancelled', 'restaurant_rejected', 'refunded'].includes(
        o.status
      )
  ).length;

  const pendingAppsCount = (ops?.partnerApplications || []).filter(
    (a) => a.status === 'pending' || a.status === 'info_requested'
  ).length;

  const pendingPaymentsCount = (ops?.vouchers || []).filter(
    (v) => v.status === 'pending' || v.status === 'approved'
  ).length;

  const activeDeliveriesCount = (data?.orders || []).filter((o) =>
    ['rider_assigned', 'rider_accepted', 'picked_up', 'on_the_way'].includes(o.status)
  ).length;

  const activeMartVendorsCount = (ops?.martVendors || []).filter((v) => v.status === 'active').length;

  const estimatedPlatformProfit = Math.round(
    ((data?.kpis.platformRevenue ?? 0) -
      (data?.orders || []).reduce((s, o) => s + Number(o.riderCostAmount || 0), 0) -
      (data?.kpis.totalRefunds ?? 0)) *
      100
  ) / 100;

  // 18-Section ChatGPT-Style Super Admin Control Center Sidebar
  const SIDEBAR_GROUPS: SidebarGroup[] = [
    {
      id: 'sec_1',
      label: '1. Admin Dashboard',
      icon: LayoutDashboard,
      defaultKey: 'overview',
      children: [
        { key: 'overview', label: 'Admin Overview' },
        { key: 'intelligence', label: 'Live Command Center' },
      ],
    },
    {
      id: 'sec_2',
      label: '2. Order Management',
      icon: ClipboardList,
      defaultKey: 'orders_all',
      badge: data?.kpis.pendingOrders || 0,
      children: [
        { key: 'orders_all', label: 'All Orders & Details' },
        { key: 'orders_live', label: 'New & Live Pipeline' },
        { key: 'orders_unassigned', label: `Unassigned Orders (${unassignedOrdersCount})` },
        { key: 'orders_mart', label: 'Mart Orders' },
      ],
    },
    {
      id: 'sec_3',
      label: '3. Restaurant Partners',
      icon: Store,
      defaultKey: 'partners_restaurants',
      badge: pendingAppsCount,
      children: [
        { key: 'partners_restaurants', label: 'All Restaurant Partners' },
        { key: 'partners_applications', label: `New Partner Applications (${pendingAppsCount})` },
        { key: 'partners_directory', label: 'Profiles, Verification & Docs' },
      ],
    },
    {
      id: 'sec_4',
      label: '4. Mart Vendors',
      icon: ShoppingBasket,
      defaultKey: 'partners_mart_vendors',
      children: [
        { key: 'partners_mart_vendors', label: 'All Mart Vendors & Profiles' },
        { key: 'mart_catalog', label: 'Product Categories & Pricing' },
        { key: 'inventory', label: 'Inventory, Low Stock & Expiry' },
        { key: 'orders_mart', label: 'Mart Orders & Fulfillment' },
      ],
    },
    {
      id: 'sec_5',
      label: '5. Rider Partners',
      icon: Bike,
      defaultKey: 'riders_all',
      children: [
        { key: 'riders_all', label: 'All Riders, Profiles & Docs' },
        { key: 'riders_earnings', label: 'Rider Earnings & Deductions' },
        { key: 'riders_operations', label: 'Live GPS, Status & Attendance' },
      ],
    },
    {
      id: 'sec_6',
      label: '6. Rider Performance & Scores',
      icon: Award,
      defaultKey: 'riders_performance',
      children: [
        { key: 'riders_performance', label: 'Riding Score & Rankings' },
      ],
    },
    {
      id: 'sec_7',
      label: '7. Reviews & Ratings',
      icon: Star,
      defaultKey: 'reviews',
      children: [
        { key: 'reviews', label: 'Restaurant, Food & Rider Reviews' },
      ],
    },
    {
      id: 'sec_8',
      label: '8. Customer Management',
      icon: Users,
      defaultKey: 'customers',
      children: [
        { key: 'customers', label: 'All Customers & Order History' },
      ],
    },
    {
      id: 'sec_9',
      label: '9. Food & Menu Management',
      icon: UtensilsCrossed,
      defaultKey: 'menus',
      children: [
        { key: 'menus', label: 'Categories, Items & Pricing' },
        { key: 'food_rescue', label: 'Food Rescue Offers' },
        { key: 'catering_events', label: 'Office Catering & Events' },
      ],
    },
    {
      id: 'sec_10',
      label: '10. Delivery Management',
      icon: MapPin,
      defaultKey: 'orders_unassigned',
      badge: unassignedOrdersCount,
      children: [
        { key: 'orders_unassigned', label: 'Manual Rider Selection & Assign' },
        { key: 'settings_zones', label: 'Delivery Zones' },
        { key: 'settings_pricing', label: 'Road-Distance Delivery Charges' },
      ],
    },
    {
      id: 'sec_11',
      label: '11. Earnings & Finance',
      icon: Wallet,
      defaultKey: 'finance_overview',
      children: [
        { key: 'finance_overview', label: 'Platform Revenue & Profit (P&L)' },
        { key: 'finance_ledger', label: 'Transactions Ledger' },
        { key: 'finance_refunds', label: 'Refunds & Adjustments' },
      ],
    },
    {
      id: 'sec_12',
      label: '12. Payment Vouchers',
      icon: FileText,
      defaultKey: 'vouchers',
      badge: pendingPaymentsCount,
      children: [
        { key: 'vouchers', label: `All Partner Vouchers (${pendingPaymentsCount})` },
      ],
    },
    {
      id: 'sec_13',
      label: '13. Commission & Settlements',
      icon: Percent,
      defaultKey: 'finance_partners',
      children: [
        { key: 'finance_partners', label: 'Partner-Wise Financials & Settlements' },
      ],
    },
    {
      id: 'sec_14',
      label: '14. Reports & Analytics',
      icon: BarChart3,
      defaultKey: 'reports',
      children: [
        { key: 'reports', label: 'Financial Reports & CSV Export' },
        { key: 'intelligence', label: 'AI BI & Demand Analytics' },
      ],
    },
    {
      id: 'sec_15',
      label: '15. Notifications & Complaints',
      icon: Bell,
      defaultKey: 'notifications',
      badge: unreadNotifs,
      children: [
        { key: 'notifications', label: `Live Alerts & Orders (${unreadNotifs})` },
        { key: 'support', label: 'Complaints & Support Desk' },
      ],
    },
    {
      id: 'sec_16',
      label: '16. Marketing & Promotions',
      icon: Megaphone,
      defaultKey: 'marketing',
      children: [
        { key: 'marketing', label: 'Coupons & Homepage Banners' },
      ],
    },
    {
      id: 'sec_17',
      label: '17. Platform Settings',
      icon: Settings,
      defaultKey: 'settings_platform',
      children: [
        { key: 'settings_platform', label: 'Branding & General Settings' },
        { key: 'settings_partner_categories', label: 'Partner Categories' },
        { key: 'partners_other', label: 'Other Business Partners' },
      ],
    },
    {
      id: 'sec_18',
      label: '18. Admin Security & Audit Logs',
      icon: ShieldCheck,
      defaultKey: 'settings_admins',
      children: [
        { key: 'settings_admins', label: 'Admin Password & Staff RBAC' },
        { key: 'audit', label: 'Login & Activity Audit Logs' },
      ],
    },
  ];

  const normalizedSidebarQuery = sidebarSearch.trim().toLowerCase();
  const visibleSidebarGroups = SIDEBAR_GROUPS.map((group) => {
    if (!normalizedSidebarQuery) return group;
    const groupMatches = group.label.toLowerCase().includes(normalizedSidebarQuery);
    if (!group.children) {
      return groupMatches ? group : null;
    }
    const matchingChildren = group.children.filter((c) =>
      c.label.toLowerCase().includes(normalizedSidebarQuery)
    );
    if (groupMatches) return group;
    if (matchingChildren.length > 0) return { ...group, children: matchingChildren };
    return null;
  }).filter((g): g is SidebarGroup => Boolean(g));

  const selectSection = (key: AdminSectionKey) => {
    setActiveSection(key);
    setMobileNavOpen(false);
  };

  const toggleGroup = (group: SidebarGroup) => {
    if (sidebarCollapsed) {
      setSidebarCollapsed(false);
      if (group.children) {
        setExpandedGroups((prev) => ({ ...prev, [group.id]: true }));
      } else {
        selectSection(group.defaultKey);
      }
      return;
    }
    if (!group.children) {
      selectSection(group.defaultKey);
      return;
    }
    setExpandedGroups((prev) => ({ ...prev, [group.id]: !prev[group.id] }));
  };

  const handleToggleCustomer = async (userId: number, currentActive: boolean) => {
    try {
      await adminApiFetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !currentActive }),
      });
      showNotice(`Customer account ${!currentActive ? 'activated' : 'suspended'}.`);
      await loadAllAdminData();
    } catch (err: any) {
      showError(err?.message || 'Unable to update customer status.');
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiFetch('/api/admin/coupons', {
        method: 'POST',
        body: JSON.stringify({
          code: couponCode.trim().toUpperCase(),
          title: couponTitle.trim(),
          description: `${couponTitle.trim()} — min order ৳${couponMin}`,
          discountType: couponType,
          discountValue: Number(couponValue),
          minOrderAmount: Number(couponMin),
          maxDiscount: 500,
        }),
      });
      setCouponCode('');
      setCouponTitle('');
      showNotice('Promo coupon created.');
      await refreshAllAndCatalog();
    } catch (err: any) {
      showError(err?.message || 'Unable to create coupon.');
    }
  };

  const handleCreateBanner = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiFetch('/api/admin/promotions', {
        method: 'POST',
        body: JSON.stringify({
          title: bannerTitle.trim(),
          subtitle: bannerSubtitle.trim(),
          badgeText: 'FEATURED',
          couponCode: bannerCoupon.trim().toUpperCase() || null,
          imageUrl: '/src/assets/images/dish_artisan_pizza_1795293019576.jpg',
        }),
      });
      setBannerTitle('');
      setBannerSubtitle('');
      setBannerCoupon('');
      showNotice('Promotional banner published.');
      await refreshAllAndCatalog();
    } catch (err: any) {
      showError(err?.message || 'Unable to create banner.');
    }
  };

  const activeGroupLabel =
    SIDEBAR_GROUPS.find(
      (g) => g.defaultKey === activeSection || g.children?.some((c) => c.key === activeSection)
    )?.label || 'Super Admin Control Center';

  const renderSidebarContent = (isMobile = false) => {
    const collapsed = !isMobile && sidebarCollapsed;
    return (
      <div className="flex flex-col h-full bg-white dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800">
        <div className="px-3.5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
          {!collapsed ? (
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#E21B70]">
                Super Admin Control Center
              </p>
              <p className="text-sm font-extrabold text-zinc-900 dark:text-white mt-0.5 truncate">
                {platformName}
              </p>
            </div>
          ) : (
            <div className="w-8 h-8 rounded-lg bg-[#E21B70] text-white flex items-center justify-center mx-auto">
              <ShieldCheck className="w-4 h-4" />
            </div>
          )}

          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileNavOpen(false)}
              className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden lg:inline-flex p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-500 hover:text-zinc-900 dark:hover:text-white"
            >
              {collapsed ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Searchable Sidebar Input */}
        {!collapsed && (
          <div className="px-3 pt-3 pb-1.5">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Search admin modules..."
                className="w-full h-8 pl-8 pr-7 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#E21B70]"
              />
              {sidebarSearch && (
                <button
                  type="button"
                  onClick={() => setSidebarSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto px-2.5 py-2 space-y-0.5">
          {visibleSidebarGroups.map((group) => {
            const Icon = group.icon;
            const isGroupActive =
              group.defaultKey === activeSection || group.children?.some((c) => c.key === activeSection);
            const isExpanded = Boolean(normalizedSidebarQuery) || Boolean(expandedGroups[group.id]);

            return (
              <div key={group.id}>
                <button
                  type="button"
                  title={collapsed ? group.label : undefined}
                  onClick={() => toggleGroup(group)}
                  className={`w-full flex items-center ${
                    collapsed ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-2.5 py-2'
                  } rounded-lg text-xs font-semibold transition-colors ${
                    isGroupActive && !group.children
                      ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                      : isGroupActive
                      ? 'text-[#E21B70] bg-rose-50/70 dark:bg-rose-950/25'
                      : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-900'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Icon className="w-4 h-4 shrink-0" />
                    {!collapsed && <span className="truncate">{group.label}</span>}
                  </span>
                  {!collapsed && (
                    <span className="flex items-center gap-1.5 shrink-0">
                      {group.badge !== undefined && group.badge > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-[#E21B70] text-white font-mono text-[10px] font-bold">
                          {group.badge}
                        </span>
                      )}
                      {group.children &&
                        (isExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />)}
                    </span>
                  )}
                </button>

                {!collapsed && group.children && isExpanded && (
                  <div className="ml-4 pl-2.5 mt-0.5 mb-1 border-l border-zinc-200 dark:border-zinc-800 space-y-0.5">
                    {group.children.map((child) => (
                      <button
                        key={child.key}
                        type="button"
                        onClick={() => selectSection(child.key)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-md text-xs transition-colors ${
                          activeSection === child.key
                            ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 font-semibold'
                            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-zinc-900'
                        }`}
                      >
                        {child.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {visibleSidebarGroups.length === 0 && !collapsed && (
            <p className="text-[11px] text-zinc-500 px-3 py-4 text-center">
              No sidebar modules match "{sidebarSearch}".
            </p>
          )}
        </nav>

        <div className="p-2.5 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5 text-xs">
          {!collapsed && (
            <div className="px-2 pb-1">
              <p className="font-bold text-zinc-900 dark:text-white truncate">{adminPrincipal.fullName}</p>
              <p className="text-[11px] text-zinc-500 font-mono truncate">
                {adminPrincipal.role === 'super_admin' ? 'Super Admin' : adminPrincipal.role}
              </p>
            </div>
          )}
          {onExitAdmin && (
            <button
              type="button"
              onClick={onExitAdmin}
              title="Back to Customer Website"
              className="w-full h-8 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-900"
            >
              <ArrowLeft className="w-3.5 h-3.5 shrink-0" />
              {!collapsed && <span>Customer Website</span>}
            </button>
          )}
          <button
            type="button"
            onClick={() => selectSection('settings_admins')}
            title="Change Admin Password & Security"
            className="w-full h-8 rounded-lg border border-zinc-200 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-zinc-100 dark:hover:bg-zinc-900"
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Change Password</span>}
          </button>
          <button
            type="button"
            onClick={handleLogout}
            title="Secure Sign Out"
            className="w-full h-8 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-90"
          >
            <LogOut className="w-3.5 h-3.5 shrink-0" />
            {!collapsed && <span>Secure Logout</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-screen bg-zinc-50 dark:bg-black overflow-hidden">
      {/* Desktop Fixed Expandable/Collapsible Sidebar */}
      <aside
        className={`hidden lg:block shrink-0 h-full transition-all duration-200 ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[276px]'
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-72 h-full">{renderSidebarContent(true)}</div>
          <div className="flex-1 bg-black/50" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Independently Scrollable Main Consolidated Workspace */}
      <main className="flex-1 min-w-0 h-full overflow-y-auto p-4 sm:p-6 space-y-5">
        {/* Top Breadcrumb Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-zinc-200 dark:border-zinc-800">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div>
              <p className="text-[11px] font-medium text-zinc-500">
                Super Admin Control Center · {activeGroupLabel}
              </p>
              <h1 className="text-xl font-extrabold text-zinc-900 dark:text-white capitalize">
                {activeSection.replace(/_/g, ' ')}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSoundEnabled((s) => !s)}
              title="Toggle instant order notification chime"
              className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold inline-flex items-center gap-1"
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-600" /> : <VolumeX className="w-3.5 h-3.5 text-zinc-400" />}
            </button>
            <button
              type="button"
              onClick={() => selectSection('notifications')}
              className="h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Bell className="w-3.5 h-3.5 text-rose-600" />
              Alerts
              {unreadNotifs > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white font-mono text-[10px]">
                  {unreadNotifs}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={loadAllAdminData}
              className="h-9 px-3 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold"
            >
              {loading ? 'Syncing...' : 'Sync Live Data'}
            </button>
          </div>
        </div>

        {/* Real-Time New Order / Alert Banner */}
        {liveAlertBanner && (
          <div className="p-3.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-bold text-rose-900 dark:text-rose-200">{liveAlertBanner.title}</p>
              <p className="text-rose-700 dark:text-rose-300 mt-0.5">{liveAlertBanner.body}</p>
            </div>
            <div className="flex items-center gap-2">
              {liveAlertBanner.orderId && (
                <button
                  type="button"
                  onClick={() => {
                    setFocusOrderId(liveAlertBanner.orderId!);
                    selectSection('orders_all');
                    setLiveAlertBanner(null);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold"
                >
                  View & Assign Order
                </button>
              )}
              <button
                type="button"
                onClick={() => setLiveAlertBanner(null)}
                className="p-1 text-rose-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {notice && (
          <div className="p-3 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
            {notice}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs font-semibold text-rose-800 dark:text-rose-200">
            {error}
          </div>
        )}

        {!data ? (
          <div className="py-20 text-center text-xs text-zinc-500">
            <Loader2 className="w-6 h-6 animate-spin text-rose-600 mx-auto mb-2" />
            Loading consolidated Super Admin Control Center...
          </div>
        ) : (
          <>
            {/* 1. DASHBOARD OVERVIEW */}
            {activeSection === 'overview' && (
              <div className="space-y-5">
                {unassignedOrdersCount > 0 && (
                  <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/20 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5">
                      <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                      <span className="font-semibold text-zinc-900 dark:text-white">
                        {unassignedOrdersCount} active order(s) require Admin rider assignment.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => selectSection('orders_unassigned')}
                      className="px-3.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                    >
                      Open Rider Assignment Queue
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { label: "Today's Orders", val: String(data.kpis.todaysOrders), sub: `${data.kpis.completedOrders} delivered · ${unassignedOrdersCount} unassigned` },
                    { label: 'Total Platform Revenue', val: `৳${data.kpis.platformRevenue.toFixed(0)}`, sub: `GMV ৳${data.kpis.grossOrderValue.toFixed(0)} · Comm ৳${data.kpis.commissionRevenue.toFixed(0)}` },
                    { label: 'Platform Profit', val: `৳${estimatedPlatformProfit.toFixed(0)}`, sub: `Excludes rider payouts & refunds` },
                    { label: 'Active Restaurants / Mart', val: `${data.kpis.activeRestaurants} / ${activeMartVendorsCount}`, sub: `${pendingAppsCount} pending applications` },
                    { label: 'Active Riders', val: `${data.kpis.activeRiders} / ${data.kpis.totalRiders}`, sub: `${activeDeliveriesCount} active deliveries` },
                    { label: 'Unassigned Orders', val: String(unassignedOrdersCount), sub: 'Ready for manual rider assignment' },
                    { label: 'Pending Payments', val: String(pendingPaymentsCount), sub: `${ops?.vouchers?.length ?? 0} total vouchers` },
                    { label: 'System Notifications', val: String(unreadNotifs), sub: `${data.kpis.totalCustomers} registered customers` },
                  ].map((k) => (
                    <div key={k.label} className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                      <p className="text-xs text-zinc-500">{k.label}</p>
                      <p className="text-2xl font-extrabold font-mono tabular-nums text-zinc-900 dark:text-white mt-1">{k.val}</p>
                      <p className="text-[11px] text-zinc-400 mt-1">{k.sub}</p>
                    </div>
                  ))}
                </div>

                {/* Financial Chart */}
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5">
                  <div className="flex items-center justify-between mb-4">
                    <div>
                      <h3 className="text-sm font-bold text-zinc-900 dark:text-white">
                        Verified GMV & Commission Trajectory
                      </h3>
                      <p className="text-xs text-zinc-500">Computed exclusively from persisted PostgreSQL orders</p>
                    </div>
                  </div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={data.financialSeries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" />
                        <XAxis dataKey="day" tick={{ fontSize: 11 }} />
                        <YAxis tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Area type="monotone" dataKey="gmv" stroke="#e11d48" fill="#e11d48" fillOpacity={0.12} name="GMV (৳)" />
                        <Area type="monotone" dataKey="commission" stroke="#10b981" fill="#10b981" fillOpacity={0.14} name="Commission (৳)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            )}

            {/* 2. ORDER MANAGEMENT */}
            {(activeSection === 'orders_all' ||
              activeSection === 'orders_live' ||
              activeSection === 'orders_unassigned' ||
              activeSection === 'orders_mart') && (
              <AdminOrderCommandModule
                orders={data.orders}
                martOrders={ops?.martOrders || []}
                initialSubView={
                  activeSection === 'orders_live'
                    ? 'live'
                    : activeSection === 'orders_unassigned'
                    ? 'unassigned'
                    : activeSection === 'orders_mart'
                    ? 'mart'
                    : 'all'
                }
                focusOrderId={focusOrderId}
                onClearFocusOrder={() => setFocusOrderId(null)}
                onRefresh={loadAllAdminData}
                onNotice={showNotice}
                onError={showError}
                isSuperAdmin={adminPrincipal.role === 'super_admin'}
              />
            )}

            {/* 3. PARTNER & VENDOR MANAGEMENT */}
            {activeSection === 'partners_restaurants' && (
              <AdminBusinessModule
                restaurants={data.restaurants}
                onRefresh={refreshAllAndCatalog}
                onOpenMenuForRestaurant={(restId: number) => {
                  setMenuRestaurantId(restId);
                  selectSection('menus');
                }}
                onNotice={showNotice}
                onError={showError}
              />
            )}

            {(activeSection === 'partners_directory' ||
              activeSection === 'partners_applications' ||
              activeSection === 'partners_mart_vendors' ||
              activeSection === 'partners_other') && (
              <AdminPartnerDirectoryModule
                initialTab={
                  activeSection === 'partners_applications'
                    ? 'applications'
                    : activeSection === 'partners_mart_vendors'
                    ? 'mart_vendors'
                    : activeSection === 'partners_other'
                    ? 'other_partners'
                    : 'directory'
                }
                onRefreshParent={refreshAllAndCatalog}
                onNotice={showNotice}
                onError={showError}
              />
            )}

            {/* E. RIDER PARTNER MANAGEMENT */}
            {(activeSection === 'riders_all' ||
              activeSection === 'riders_earnings' ||
              activeSection === 'riders_operations') && (
              <AdminRiderPartnerModule
                initialSection={
                  activeSection === 'riders_earnings'
                    ? 'earnings'
                    : activeSection === 'riders_operations'
                    ? 'operations'
                    : 'all'
                }
                onOpenVoucherForRider={(riderId) => {
                  setVoucherRiderId(riderId);
                  selectSection('vouchers');
                }}
                onRefreshParent={loadAllAdminData}
                onNotice={showNotice}
                onError={showError}
              />
            )}

            {/* 6. RIDER PERFORMANCE & SCORES */}
            {activeSection === 'riders_performance' && (
              <AdminRiderPerformanceModule onError={showError} />
            )}

            {/* 7. REVIEWS & RATINGS */}
            {activeSection === 'reviews' && (
              <AdminReviewsModule onError={showError} />
            )}

            {/* 5. MENU & FOOD CATALOG */}
            {activeSection === 'menus' && (
              <AdminMenuModule
                restaurants={data.restaurants}
                categories={data.categories}
                foodItems={data.foodItems}
                initialRestaurantId={menuRestaurantId}
                onRefresh={refreshAllAndCatalog}
                onNotice={showNotice}
                onError={showError}
              />
            )}

            {/* 6-9 & 15b & 16a: OPERATIONS CATALOG & SUPPORT */}
            {(activeSection === 'mart_catalog' ||
              activeSection === 'inventory' ||
              activeSection === 'food_rescue' ||
              activeSection === 'catering_events' ||
              activeSection === 'reports' ||
              activeSection === 'support') && (
              <AdminOperationsCatalogModule
                mode={
                  activeSection === 'mart_catalog'
                    ? 'mart'
                    : activeSection === 'inventory'
                    ? 'inventory'
                    : activeSection === 'food_rescue'
                    ? 'rescue'
                    : activeSection === 'catering_events'
                    ? 'catering'
                    : activeSection === 'reports'
                    ? 'reports'
                    : 'support'
                }
                martProducts={ops?.martProducts || []}
                inventoryItems={ops?.inventoryItems || []}
                rescueListings={ops?.foodRescueListings || []}
                corporateAccounts={ops?.corporateAccounts || []}
                cateringOrders={ops?.cateringOrders || []}
                eventBookings={ops?.eventBookings || []}
                supportTickets={ops?.supportTickets || []}
                onRefresh={loadAllAdminData}
                onNotice={showNotice}
                onError={showError}
              />
            )}

            {/* I. FINANCE, PARTNER FINANCIALS & PAYMENT VOUCHERS */}
            {(activeSection === 'finance_overview' ||
              activeSection === 'finance_partners' ||
              activeSection === 'finance_ledger' ||
              activeSection === 'finance_refunds' ||
              activeSection === 'vouchers') && (
              <AdminFinanceVoucherModule
                restaurants={data.restaurants}
                riders={data.riders}
                martVendors={ops?.martVendors || []}
                initialTab={
                  activeSection === 'vouchers'
                    ? 'vouchers'
                    : activeSection === 'finance_partners'
                    ? 'partners'
                    : activeSection === 'finance_refunds'
                    ? 'refunds'
                    : activeSection === 'finance_ledger'
                    ? 'ledger'
                    : 'overview'
                }
                preselectRiderId={voucherRiderId}
                onRefreshParent={loadAllAdminData}
                onNotice={showNotice}
                onError={showError}
              />
            )}

            {/* 12. CUSTOMERS & LOYALTY */}
            {activeSection === 'customers' && (
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
                {data.users.length === 0 ? (
                  <div className="p-10 text-center text-xs text-zinc-500">No customer accounts registered yet.</div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                        <tr>
                          <th className="py-3 px-4 font-semibold">Customer</th>
                          <th className="py-3 px-4 font-semibold">Role & Status</th>
                          <th className="py-3 px-4 font-semibold">Wallet & Loyalty</th>
                          <th className="py-3 px-4 font-semibold">Orders</th>
                          <th className="py-3 px-4 font-semibold text-right">Control</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {data.users.map((u) => (
                          <tr key={u.id}>
                            <td className="py-3 px-4">
                              <div className="font-bold text-zinc-900 dark:text-white">{u.fullName}</div>
                              <div className="text-[11px] text-zinc-500">{u.email} · {u.phone}</div>
                            </td>
                            <td className="py-3 px-4 uppercase font-semibold">
                              {u.role} · {u.isActive ? 'Active' : 'Suspended'}
                            </td>
                            <td className="py-3 px-4 font-mono tabular-nums">
                              ৳{u.walletBalance} · {u.loyaltyPoints} pts
                            </td>
                            <td className="py-3 px-4 font-mono">{u.orderCount}</td>
                            <td className="py-3 px-4 text-right space-x-1.5">
                              <button
                                type="button"
                                onClick={() => setViewingCustomerId(viewingCustomerId === u.id ? null : u.id)}
                                className="px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold"
                              >
                                Orders
                              </button>
                              <button
                                type="button"
                                onClick={() => handleToggleCustomer(u.id, u.isActive)}
                                className={`px-2.5 py-1 rounded-lg font-semibold ${
                                  u.isActive
                                    ? 'border border-rose-300 dark:border-rose-800 text-rose-600'
                                    : 'bg-emerald-600 text-white'
                                }`}
                              >
                                {u.isActive ? 'Suspend' : 'Activate'}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {/* 13. MARKETING & PROMOTIONS */}
            {activeSection === 'marketing' && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 text-xs">
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Promo Coupons ({data.coupons.length})</h3>
                  <form onSubmit={handleCreateCoupon} className="grid grid-cols-2 gap-2">
                    <input required placeholder="Code (e.g. WELCOME20)" value={couponCode} onChange={(e) => setCouponCode(e.target.value)} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono uppercase" />
                    <input required placeholder="Coupon Title" value={couponTitle} onChange={(e) => setCouponTitle(e.target.value)} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
                    <select value={couponType} onChange={(e) => setCouponType(e.target.value as any)} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800">
                      <option value="percentage">Percentage (%)</option>
                      <option value="fixed">Fixed BDT (৳)</option>
                      <option value="free_delivery">Free Delivery</option>
                    </select>
                    <input type="number" required placeholder="Value" value={couponValue} onChange={(e) => setCouponValue(e.target.value)} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
                    <input type="number" required placeholder="Min Order (৳)" value={couponMin} onChange={(e) => setCouponMin(e.target.value)} className="h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono" />
                    <button type="submit" className="h-9 rounded-lg bg-rose-600 text-white font-semibold inline-flex items-center justify-center gap-1">
                      <Plus className="w-3.5 h-3.5" /> Add Coupon
                    </button>
                  </form>
                  <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-zinc-200 dark:border-zinc-800 pt-2">
                    {data.coupons.map((c) => (
                      <div key={c.id} className="py-2.5 flex items-center justify-between">
                        <div>
                          <span className="font-mono font-bold text-zinc-900 dark:text-white">{c.code}</span>
                          <span className="text-zinc-500 ml-2">{c.title} · Min ৳{c.minOrderAmount}</span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminApiFetch(`/api/admin/coupons/${c.id}`, { method: 'DELETE' });
                            showNotice(`Deleted coupon ${c.code}.`);
                            await refreshAllAndCatalog();
                          }}
                          className="text-rose-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
                  <h3 className="text-sm font-bold text-zinc-900 dark:text-white">Homepage Banners ({data.promotions.length})</h3>
                  <form onSubmit={handleCreateBanner} className="space-y-2">
                    <input required placeholder="Banner Title" value={bannerTitle} onChange={(e) => setBannerTitle(e.target.value)} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
                    <input required placeholder="Subtitle" value={bannerSubtitle} onChange={(e) => setBannerSubtitle(e.target.value)} className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800" />
                    <div className="flex gap-2">
                      <input placeholder="Optional Coupon Code" value={bannerCoupon} onChange={(e) => setBannerCoupon(e.target.value)} className="flex-1 h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 font-mono uppercase" />
                      <button type="submit" className="h-9 px-4 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold">
                        Publish
                      </button>
                    </div>
                  </form>
                  <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border-t border-zinc-200 dark:border-zinc-800 pt-2">
                    {data.promotions.map((p) => (
                      <div key={p.id} className="py-2.5 flex items-center justify-between">
                        <div>
                          <p className="font-bold text-zinc-900 dark:text-white">{p.title}</p>
                          <p className="text-zinc-500">{p.subtitle}</p>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await adminApiFetch(`/api/admin/promotions/${p.id}`, { method: 'DELETE' });
                            showNotice('Banner removed.');
                            await refreshAllAndCatalog();
                          }}
                          className="text-rose-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* 14. NOTIFICATIONS & ALERTS */}
            {activeSection === 'notifications' && (
              <AdminNotificationsModule
                soundEnabled={soundEnabled}
                onToggleSound={() => setSoundEnabled((s) => !s)}
                onViewOrder={(orderId) => {
                  setFocusOrderId(orderId);
                  selectSection('orders_all');
                }}
                onViewPartnerApplications={() => selectSection('partners_applications')}
                onUnreadCountChange={setUnreadNotifs}
                onNotice={showNotice}
                onError={showError}
              />
            )}

            {/* 15. AI INTELLIGENCE */}
            {activeSection === 'intelligence' && (
              <AdminIntelligenceModule
                orders={data.orders}
                onMutated={loadAllAdminData}
              />
            )}

            {/* 16b. PLATFORM SETTINGS, PRICING, PARTNER CATEGORIES, RBAC & ZONES */}
            {(activeSection === 'settings_platform' ||
              activeSection === 'settings_pricing' ||
              activeSection === 'settings_partner_categories' ||
              activeSection === 'settings_admins' ||
              activeSection === 'settings_zones') && (
              <AdminSettingsModule
                currentAdmin={adminPrincipal}
                settings={data.platformSettings}
                zones={data.zones}
                deliveryPricingRules={data.deliveryPricingRules}
                partnerCategories={ops?.partnerCategories || []}
                initialSection={
                  activeSection === 'settings_pricing'
                    ? 'pricing'
                    : activeSection === 'settings_partner_categories'
                    ? 'partner_categories'
                    : activeSection === 'settings_admins'
                    ? 'admins'
                    : activeSection === 'settings_zones'
                    ? 'zones'
                    : 'platform'
                }
                adminAccounts={data.adminAccounts}
                onRefresh={refreshAllAndCatalog}
                onAdminUpdated={checkAdminSession}
                onNotice={showNotice}
                onError={showError}
              />
            )}

            {/* 16c. SECURITY & AUDIT LOGS */}
            {activeSection === 'audit' && (
              <div className="space-y-3">
                <div className="relative max-w-sm">
                  <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={auditQuery}
                    onChange={(e) => setAuditQuery(e.target.value)}
                    placeholder="Filter audit logs by action, actor, entity..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 text-xs"
                  />
                </div>
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                        <tr>
                          <th className="py-3 px-4 font-semibold">Timestamp</th>
                          <th className="py-3 px-4 font-semibold">Actor</th>
                          <th className="py-3 px-4 font-semibold">Action</th>
                          <th className="py-3 px-4 font-semibold">Entity</th>
                          <th className="py-3 px-4 font-semibold">IP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {data.auditLogs
                          .filter((a) => {
                            if (!auditQuery.trim()) return true;
                            const q = auditQuery.toLowerCase();
                            return `${a.actorUid} ${a.action} ${a.entityType} ${a.entityId}`.toLowerCase().includes(q);
                          })
                          .map((a) => (
                            <tr key={a.id}>
                              <td className="py-2.5 px-4 font-mono text-[11px] text-zinc-500">
                                {new Date(a.createdAt).toLocaleString()}
                              </td>
                              <td className="py-2.5 px-4 font-mono">{a.actorUid}</td>
                              <td className="py-2.5 px-4 font-semibold text-zinc-900 dark:text-white">{a.action}</td>
                              <td className="py-2.5 px-4 font-mono text-zinc-600 dark:text-zinc-400">
                                {a.entityType}:{a.entityId}
                              </td>
                              <td className="py-2.5 px-4 font-mono text-zinc-500">{a.ipAddress || '—'}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
};
