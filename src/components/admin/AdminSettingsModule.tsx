import React, { useState } from 'react';
import {
  KeyRound,
  Loader2,
  Moon,
  Plus,
  Save,
  Shield,
  ShieldCheck,
  Sun,
  Upload,
  UserPlus,
} from 'lucide-react';
import { adminApiFetch } from '../../lib/api';
import { useTheme } from '../../hooks/useTheme';
import { AdminPrincipal, DeliveryPricingRule, DeliveryZone, PartnerCategory, PlatformSettings } from '../../types';

const ALL_PERMISSIONS: { key: string; label: string }[] = [
  { key: 'businesses', label: 'Restaurants & Businesses' },
  { key: 'menus', label: 'Food & Menus' },
  { key: 'orders', label: 'Order Management' },
  { key: 'customers', label: 'Customers' },
  { key: 'riders', label: 'Riders' },
  { key: 'finance', label: 'Finance & Payouts' },
  { key: 'marketing', label: 'Marketing & Notifications' },
  { key: 'settings', label: 'Platform Settings' },
  { key: 'admins', label: 'Admin Accounts & Roles' },
  { key: 'audit', label: 'Audit Logs' },
];

const PAYMENT_OPTIONS = [
  { key: 'cod', label: 'Cash on Delivery' },
  { key: 'bkash', label: 'bKash' },
  { key: 'nagad', label: 'Nagad' },
  { key: 'card', label: 'Credit / Debit Card' },
  { key: 'wallet', label: 'Food Express Wallet' },
];

interface AdminAccountRow {
  id: number;
  email: string;
  username: string;
  fullName: string;
  role: string;
  permissionsJson: string[];
  twoFactorEnabled: boolean;
  isActive: boolean;
  lastLoginAt: string | null;
}

interface AdminSettingsModuleProps {
  currentAdmin: AdminPrincipal;
  settings: PlatformSettings;
  zones: DeliveryZone[];
  deliveryPricingRules?: DeliveryPricingRule[];
  partnerCategories?: PartnerCategory[];
  initialSection?: 'platform' | 'pricing' | 'partner_categories' | 'account' | 'admins' | 'zones';
  adminAccounts: AdminAccountRow[];
  onRefresh: () => Promise<void>;
  onAdminUpdated: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminSettingsModule: React.FC<AdminSettingsModuleProps> = ({
  currentAdmin,
  settings,
  zones,
  deliveryPricingRules = [],
  partnerCategories = [],
  initialSection = 'platform',
  adminAccounts,
  onRefresh,
  onAdminUpdated,
  onNotice,
  onError,
}) => {
  const { theme, setTheme, setBrandColor } = useTheme();
  const [section, setSection] = useState<'platform' | 'pricing' | 'partner_categories' | 'account' | 'admins' | 'zones'>(initialSection);

  React.useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  const handleTogglePartnerCategory = async (cat: PartnerCategory) => {
    try {
      await adminApiFetch(`/api/admin/partner-categories/${cat.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isEnabled: !cat.isEnabled }),
      });
      onNotice(`${cat.name} ${!cat.isEnabled ? 'enabled' : 'disabled'} for partner onboarding.`);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to update partner category.');
    }
  };

  // Road-distance delivery pricing rule editor
  const activeRule = deliveryPricingRules[0] ?? null;
  const [ruleForm, setRuleForm] = useState({
    ruleName: activeRule?.ruleName ?? 'Standard Road-Distance Delivery Pricing',
    baseFee: Number(activeRule?.baseFee ?? 40),
    includedDistanceKm: Number(activeRule?.includedDistanceKm ?? 2),
    perKmRate: Number(activeRule?.perKmRate ?? 12),
    minDeliveryFee: Number(activeRule?.minDeliveryFee ?? 30),
    maxDeliveryFee: Number(activeRule?.maxDeliveryFee ?? 250),
    zoneSurcharge: Number(activeRule?.zoneSurcharge ?? 0),
    freeDeliveryThreshold: Number(activeRule?.freeDeliveryThreshold ?? 1500),
    maxDeliveryRadiusKm: Number(activeRule?.maxDeliveryRadiusKm ?? 12),
    riderBasePay: Number(activeRule?.riderBasePay ?? 45),
    riderPerKmPay: Number(activeRule?.riderPerKmPay ?? 8),
  });
  const [savingRule, setSavingRule] = useState(false);

  const handleSavePricingRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRule) {
      onError('No active delivery pricing rule record found.');
      return;
    }
    setSavingRule(true);
    try {
      await adminApiFetch(`/api/admin/pricing-rules/${activeRule.id}`, {
        method: 'PUT',
        body: JSON.stringify(ruleForm),
      });
      onNotice('Road-distance delivery pricing rules & rider pay rates saved.');
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to save delivery pricing rule.');
    } finally {
      setSavingRule(false);
    }
  };

  // Platform settings form
  const [form, setForm] = useState<PlatformSettings>(settings);
  const [savingSettings, setSavingSettings] = useState(false);

  // Admin Profile & Password
  const [profileName, setProfileName] = useState(currentAdmin.fullName);
  const [profileEmail, setProfileEmail] = useState(currentAdmin.email);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // 2FA TOTP Setup
  const [twoFactorSetup, setTwoFactorSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [twoFactorCode, setTwoFactorCode] = useState('');
  const [disable2faPassword, setDisable2faPassword] = useState('');

  // New Sub-Admin account
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminUsername, setNewAdminUsername] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<'admin' | 'operations' | 'finance' | 'support' | 'super_admin'>('operations');
  const [newAdminPerms, setNewAdminPerms] = useState<string[]>(['orders', 'riders', 'customers']);

  // New Delivery Zone
  const [zoneName, setZoneName] = useState('');
  const [zoneLat, setZoneLat] = useState('23.8103');
  const [zoneLng, setZoneLng] = useState('90.4125');
  const [zoneFee, setZoneFee] = useState('45');
  const [zoneRadius, setZoneRadius] = useState('6');
  const [zoneMin, setZoneMin] = useState('150');

  const canManageSettings =
    currentAdmin.role === 'super_admin' || currentAdmin.permissions.includes('settings');
  const canManageAdmins =
    currentAdmin.role === 'super_admin' || currentAdmin.permissions.includes('admins');

  const handleSavePlatformSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await adminApiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(form),
      });
      setBrandColor(form.primaryColor);
      onNotice('Platform settings saved and applied live.');
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleLogoUpload = (file: File | null) => {
    if (!file) return;
    if (file.size > 1_500_000) {
      onError('Logo file must be under 1.5 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, logoUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const togglePayment = (key: string) => {
    setForm((prev) => {
      const exists = prev.enabledPaymentMethodsJson.includes(key);
      if (exists && prev.enabledPaymentMethodsJson.length === 1) return prev;
      return {
        ...prev,
        enabledPaymentMethodsJson: exists
          ? prev.enabledPaymentMethodsJson.filter((k) => k !== key)
          : [...prev.enabledPaymentMethodsJson, key],
      };
    });
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiFetch('/api/admin/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({ fullName: profileName, email: profileEmail }),
      });
      onNotice('Admin profile updated.');
      await onAdminUpdated();
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Failed to update profile.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiFetch('/api/admin/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      onNotice('Password changed securely. All other admin sessions were revoked.');
    } catch (err: any) {
      onError(err?.message || 'Password change failed.');
    }
  };

  const handleCreateAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiFetch('/api/admin/accounts', {
        method: 'POST',
        body: JSON.stringify({
          fullName: newAdminName,
          email: newAdminEmail,
          username: newAdminUsername,
          password: newAdminPassword,
          role: newAdminRole,
          permissions: newAdminRole === 'super_admin' ? ALL_PERMISSIONS.map((p) => p.key) : newAdminPerms,
        }),
      });
      setNewAdminName('');
      setNewAdminEmail('');
      setNewAdminUsername('');
      setNewAdminPassword('');
      onNotice('Created new administrator account with explicit RBAC permissions.');
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Failed to create admin account.');
    }
  };

  const handleAddZone = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await adminApiFetch('/api/admin/zones', {
        method: 'POST',
        body: JSON.stringify({
          name: zoneName.trim(),
          city: 'Dhaka',
          centerLat: Number(zoneLat),
          centerLng: Number(zoneLng),
          baseDeliveryFee: Number(zoneFee),
          radiusKm: Number(zoneRadius),
          minOrderAmount: Number(zoneMin),
        }),
      });
      setZoneName('');
      onNotice(`Added delivery zone "${zoneName}".`);
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to add delivery zone.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'platform' as const, label: 'Platform & Branding' },
            { key: 'pricing' as const, label: 'Road-Distance Delivery Pricing' },
            { key: 'partner_categories' as const, label: 'Partner Categories' },
            { key: 'account' as const, label: 'My Profile, Password & 2FA' },
            { key: 'admins' as const, label: 'Admin Accounts & RBAC' },
            { key: 'zones' as const, label: 'Delivery Zones' },
          ].map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSection(s.key)}
              className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                section === s.key
                  ? 'bg-zinc-900 text-white'
                  : 'border border-zinc-200 text-zinc-600 hover:bg-zinc-50'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        {/* Theme Switch inside Settings */}
        <div className="flex items-center gap-1.5 rounded-xl border border-zinc-200 p-1 bg-white">
          <button
            type="button"
            onClick={() => setTheme('light')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
              theme === 'light' ? 'bg-zinc-900 text-white' : 'text-zinc-600'
            }`}
          >
            <Sun className="w-3.5 h-3.5" />
            Light
          </button>
          <button
            type="button"
            onClick={() => setTheme('dark')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1 ${
              theme === 'dark' ? 'bg-[#E21B70] text-white' : 'text-zinc-600'
            }`}
          >
            <Moon className="w-3.5 h-3.5" />
            Dark
          </button>
        </div>
      </div>

      {/* PLATFORM, BRANDING, PAYMENT, FEATURES & SECURITY SETTINGS */}
      {section === 'platform' && (
        <form onSubmit={handleSavePlatformSettings} className="space-y-5">
          <div className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
            <h3 className="font-display font-bold text-base text-zinc-900">
              Platform Identity & Contact Settings
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Platform Name</label>
                <input
                  value={form.platformName}
                  onChange={(e) => setForm({ ...form, platformName: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Primary Brand Color</label>
                <div className="flex gap-2 items-center">
                  <input
                    type="color"
                    value={form.primaryColor}
                    onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                    className="w-10 h-9 rounded-lg border border-zinc-200 p-0.5 cursor-pointer"
                  />
                  <input
                    value={form.primaryColor}
                    onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                    className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 text-sm font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Platform Logo URL / Upload</label>
                <div className="flex gap-2">
                  <input
                    value={form.logoUrl || ''}
                    onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                    placeholder="Optional logo image"
                    className="flex-1 px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                  />
                  <label className="px-3 py-2 rounded-xl border border-zinc-200 text-xs font-semibold cursor-pointer inline-flex items-center gap-1">
                    <Upload className="w-3.5 h-3.5" />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => handleLogoUpload(e.target.files?.[0] ?? null)}
                    />
                  </label>
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Contact Email</label>
                <input
                  value={form.contactEmail}
                  onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Contact Phone</label>
                <input
                  value={form.contactPhone}
                  onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Support Email</label>
                <input
                  value={form.supportEmail}
                  onChange={(e) => setForm({ ...form, supportEmail: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Support Phone</label>
                <input
                  value={form.supportPhone}
                  onChange={(e) => setForm({ ...form, supportPhone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Business Office Address</label>
                <input
                  value={form.businessAddress}
                  onChange={(e) => setForm({ ...form, businessAddress: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
              </div>
            </div>
          </div>

          {/* Pricing, Fees, Taxes & Delivery Defaults */}
          <div className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
            <h3 className="font-display font-bold text-base text-zinc-900">
              Delivery Pricing, Service Charges, Taxes & Security
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Default Min Order (৳)</label>
                <input
                  type="number"
                  value={form.defaultMinOrder}
                  onChange={(e) => setForm({ ...form, defaultMinOrder: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Default Delivery Fee (৳)</label>
                <input
                  type="number"
                  value={form.defaultDeliveryFee}
                  onChange={(e) => setForm({ ...form, defaultDeliveryFee: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Service Charge (৳)</label>
                <input
                  type="number"
                  value={form.serviceCharge}
                  onChange={(e) => setForm({ ...form, serviceCharge: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Platform Fee (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={form.platformFeePercent}
                  onChange={(e) => setForm({ ...form, platformFeePercent: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Tax / VAT (%)</label>
                <input
                  type="number"
                  step="0.5"
                  value={form.taxPercent}
                  onChange={(e) => setForm({ ...form, taxPercent: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Default Radius (km)</label>
                <input
                  type="number"
                  value={form.defaultDeliveryRadiusKm}
                  onChange={(e) => setForm({ ...form, defaultDeliveryRadiusKm: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Session Timeout (mins)</label>
                <input
                  type="number"
                  min="15"
                  value={form.sessionTimeoutMinutes}
                  onChange={(e) => setForm({ ...form, sessionTimeoutMinutes: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">Max Login Attempts</label>
                <input
                  type="number"
                  min="3"
                  max="10"
                  value={form.maxLoginAttempts}
                  onChange={(e) => setForm({ ...form, maxLoginAttempts: Number(e.target.value) })}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm tabular-nums"
                />
              </div>
            </div>

            {/* Payment Methods & Feature Flags */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-2">
              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-2">Enabled Payment Methods</label>
                <div className="flex flex-wrap gap-2">
                  {PAYMENT_OPTIONS.map((p) => {
                    const active = form.enabledPaymentMethodsJson.includes(p.key);
                    return (
                      <button
                        key={p.key}
                        type="button"
                        onClick={() => togglePayment(p.key)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                          active
                            ? 'bg-[#E21B70] text-white border-[#E21B70]'
                            : 'border-zinc-200 text-zinc-600'
                        }`}
                      >
                        {p.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-600 mb-2">Platform Feature Controls</label>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {(
                    [
                      ['aiConcierge', 'AI Food Concierge'],
                      ['scheduledDelivery', 'Scheduled Delivery'],
                      ['walletEnabled', 'Customer Wallet'],
                      ['reviewsEnabled', 'Ratings & Reviews'],
                      ['locationPromptEnabled', 'GPS Location Prompt'],
                      ['twoFactorRequiredForAdmins', 'Recommend Admin 2FA'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="inline-flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={Boolean(form.featuresJson[key])}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            featuresJson: { ...form.featuresJson, [key]: e.target.checked },
                          })
                        }
                      />
                      {label}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {canManageSettings && (
              <div className="pt-3 border-t border-zinc-200 flex justify-end">
                <button
                  type="submit"
                  disabled={savingSettings}
                  className="px-5 py-2.5 rounded-xl bg-[#E21B70] hover:bg-[#c81662] text-white text-sm font-semibold inline-flex items-center gap-2"
                >
                  {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                  Save Platform Settings
                </button>
              </div>
            )}
          </div>
        </form>
      )}

      {/* ROAD-DISTANCE DELIVERY PRICING RULES (GOOGLE ROUTES ENGINE) */}
      {section === 'pricing' && (
        <form onSubmit={handleSavePricingRule} className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-5">
          <div>
            <h3 className="font-display font-bold text-base text-zinc-900">
              Road-Distance Delivery Pricing &amp; Independent Rider Pay Rules
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Formula: <span className="font-mono">Base Fee + max(0, RoadDistanceKm - IncludedKm) × PerKmRate + ZoneSurcharge</span>, clamped between Min &amp; Max Delivery Fee. Rider pay is calculated independently of customer fee discounts.
            </p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="col-span-2 md:col-span-4">
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Rule Name</label>
              <input
                value={ruleForm.ruleName}
                onChange={(e) => setRuleForm({ ...ruleForm, ruleName: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            {[
              { key: 'baseFee', label: 'Base Delivery Fee (৳)' },
              { key: 'includedDistanceKm', label: 'Included Distance (km)' },
              { key: 'perKmRate', label: 'Per-km Rate (৳/km)' },
              { key: 'zoneSurcharge', label: 'Zone Surcharge (৳)' },
              { key: 'minDeliveryFee', label: 'Minimum Fee Clamp (৳)' },
              { key: 'maxDeliveryFee', label: 'Maximum Fee Clamp (৳)' },
              { key: 'freeDeliveryThreshold', label: 'Free Delivery Subtotal (৳)' },
              { key: 'maxDeliveryRadiusKm', label: 'Max Road Radius (km)' },
              { key: 'riderBasePay', label: 'Rider Base Pay (৳)' },
              { key: 'riderPerKmPay', label: 'Rider Per-km Pay (৳/km)' },
            ].map((field) => (
              <div key={field.key}>
                <label className="block text-xs font-semibold text-zinc-600 mb-1">{field.label}</label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={(ruleForm as any)[field.key]}
                  onChange={(e) =>
                    setRuleForm({ ...ruleForm, [field.key]: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm font-mono tabular-nums"
                />
              </div>
            ))}
          </div>

          {canManageSettings && (
            <div className="pt-3 border-t border-zinc-200 flex justify-end">
              <button
                type="submit"
                disabled={savingRule || !activeRule}
                className="px-5 py-2.5 rounded-xl bg-[#E21B70] hover:bg-[#c81662] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2"
              >
                {savingRule ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Delivery Pricing Rules
              </button>
            </div>
          )}
        </form>
      )}

      {/* PARTNER CATEGORIES GOVERNANCE (ADMIN TOGGLEABLE) */}
      {section === 'partner_categories' && (
        <div className="rounded-2xl bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800 p-5 space-y-4">
          <div>
            <h3 className="font-display font-bold text-base text-zinc-900 dark:text-white">
              Supported Partner & Vendor Categories
            </h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              Enable or disable which partner categories can apply and operate on Food Express. Regulated categories such as Pharmacy display compliance notes.
            </p>
          </div>
          {partnerCategories.length === 0 ? (
            <p className="text-xs text-zinc-500 py-6">Loading partner categories...</p>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800 border border-zinc-200 dark:border-zinc-800 rounded-xl">
              {partnerCategories.map((cat) => (
                <div key={cat.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5 max-w-2xl">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-zinc-900 dark:text-white">{cat.name}</span>
                      <span className="font-mono text-[11px] text-zinc-500">({cat.slug})</span>
                      <span className="font-mono text-[11px] text-zinc-500">· Default Comm {cat.defaultCommissionPercent}%</span>
                    </div>
                    {cat.description && <p className="text-zinc-500">{cat.description}</p>}
                    {cat.regulatoryNote && (
                      <p className="text-amber-600 dark:text-amber-400 font-medium">
                        Compliance Note: {cat.regulatoryNote}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTogglePartnerCategory(cat)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                      cat.isEnabled
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-zinc-100 dark:bg-zinc-900 text-zinc-600 dark:text-zinc-400 border-zinc-300 dark:border-zinc-700'
                    }`}
                  >
                    {cat.isEnabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ADMIN PROFILE, PASSWORD & 2FA TOTP */}
      {section === 'account' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <form onSubmit={handleSaveProfile} className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
            <h3 className="font-display font-bold text-base text-zinc-900">Admin Profile</h3>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Full Name</label>
              <input
                required
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Admin Email</label>
              <input
                type="email"
                required
                value={profileEmail}
                onChange={(e) => setProfileEmail(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <div className="text-xs text-zinc-500">
              Username: <strong className="text-zinc-900">{currentAdmin.username}</strong> · Role:{' '}
              <strong className="text-[#E21B70] uppercase">{currentAdmin.role}</strong>
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold"
            >
              Update Profile
            </button>
          </form>

          <form onSubmit={handleChangePassword} className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
            <h3 className="font-display font-bold text-base text-zinc-900 flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#E21B70]" />
              Change Admin Password
            </h3>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">Current Password</label>
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-zinc-600 mb-1">
                New Strong Password (10+ chars, upper, lower, number &amp; special char)
              </label>
              <input
                type="password"
                required
                minLength={10}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-zinc-200 text-sm"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-[#E21B70] text-white text-xs font-semibold"
            >
              Update Password & Revoke Other Sessions
            </button>
          </form>

          {/* Optional Two-Factor Authentication */}
          <div className="lg:col-span-2 rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display font-bold text-base text-zinc-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Two-Factor Authentication (TOTP Authenticator)
                </h3>
                <p className="text-xs text-zinc-500">
                  Add an extra 6-digit Google Authenticator / Authy code requirement on Master Admin sign-in.
                </p>
              </div>
              <span
                className={`text-xs font-bold ${
                  currentAdmin.twoFactorEnabled ? 'text-emerald-600' : 'text-zinc-500'
                }`}
              >
                {currentAdmin.twoFactorEnabled ? '2FA Enabled' : '2FA Disabled'}
              </span>
            </div>

            {currentAdmin.twoFactorEnabled ? (
              <div className="flex flex-wrap items-center gap-3">
                <input
                  type="password"
                  value={disable2faPassword}
                  onChange={(e) => setDisable2faPassword(e.target.value)}
                  placeholder="Enter current password to disable 2FA"
                  className="flex-1 min-w-[240px] px-3 py-2 rounded-xl border border-zinc-200 text-sm"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await adminApiFetch('/api/admin/auth/2fa/disable', {
                        method: 'POST',
                        body: JSON.stringify({ password: disable2faPassword }),
                      });
                      setDisable2faPassword('');
                      onNotice('Two-Factor Authentication disabled.');
                      await onAdminUpdated();
                    } catch (err: any) {
                      onError(err?.message || 'Unable to disable 2FA.');
                    }
                  }}
                  className="px-4 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-semibold"
                >
                  Disable 2FA
                </button>
              </div>
            ) : twoFactorSetup ? (
              <div className="rounded-xl bg-zinc-50 border border-zinc-200 p-4 space-y-3">
                <p className="text-xs text-zinc-600">
                  Add this secret key manually in Google Authenticator or Authy, then enter the generated 6-digit code:
                </p>
                <div className="font-mono text-sm font-bold text-zinc-900 bg-white border border-zinc-200 px-3 py-2 rounded-lg select-all">
                  {twoFactorSetup.secret}
                </div>
                <div className="text-[11px] font-mono text-zinc-500 break-all">
                  URI: {twoFactorSetup.otpauthUri}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={twoFactorCode}
                    onChange={(e) => setTwoFactorCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="Enter 6-digit code"
                    className="w-44 px-3 py-2 rounded-xl border border-zinc-200 text-sm font-mono tracking-widest"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await adminApiFetch('/api/admin/auth/2fa/verify', {
                          method: 'POST',
                          body: JSON.stringify({ code: twoFactorCode }),
                        });
                        setTwoFactorSetup(null);
                        setTwoFactorCode('');
                        onNotice('2FA activated for your Master Admin account!');
                        await onAdminUpdated();
                      } catch (err: any) {
                        onError(err?.message || 'Invalid 6-digit verification code.');
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                  >
                    Verify & Activate 2FA
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const data = await adminApiFetch<{ secret: string; otpauthUri: string }>(
                      '/api/admin/auth/2fa/setup',
                      { method: 'POST' }
                    );
                    setTwoFactorSetup(data);
                  } catch (err: any) {
                    onError(err?.message || 'Unable to generate 2FA secret.');
                  }
                }}
                className="px-4 py-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold"
              >
                Setup 2FA Authenticator
              </button>
            )}
          </div>
        </div>
      )}

      {/* ADDITIONAL ADMIN ACCOUNTS & RBAC PERMISSIONS */}
      {section === 'admins' && (
        <div className="space-y-5">
          {canManageAdmins && (
            <form onSubmit={handleCreateAdmin} className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-4">
              <h3 className="font-display font-bold text-base text-zinc-900 flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#E21B70]" />
                Add Administrator Account & Assign Explicit Permissions
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <input
                  required
                  value={newAdminName}
                  onChange={(e) => setNewAdminName(e.target.value)}
                  placeholder="Full Name"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <input
                  type="email"
                  required
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="Email"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <input
                  required
                  value={newAdminUsername}
                  onChange={(e) => setNewAdminUsername(e.target.value)}
                  placeholder="Username"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newAdminPassword}
                  onChange={(e) => setNewAdminPassword(e.target.value)}
                  placeholder="Strong Password"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <select
                  value={newAdminRole}
                  onChange={(e) => setNewAdminRole(e.target.value as any)}
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                >
                  <option value="operations">Operations Admin</option>
                  <option value="finance">Finance Admin</option>
                  <option value="support">Support Lead</option>
                  <option value="admin">General Admin</option>
                  {currentAdmin.role === 'super_admin' && (
                    <option value="super_admin">Super Admin (Full Access)</option>
                  )}
                </select>
              </div>

              {newAdminRole !== 'super_admin' && (
                <div>
                  <span className="block text-xs font-semibold text-zinc-600 mb-2">
                    Explicitly Assigned Module Permissions
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {ALL_PERMISSIONS.map((perm) => {
                      const checked = newAdminPerms.includes(perm.key);
                      return (
                        <label
                          key={perm.key}
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                            checked ? 'border-[#E21B70] bg-[#E21B70]/10 font-semibold' : 'border-zinc-200'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setNewAdminPerms((prev) =>
                                prev.includes(perm.key)
                                  ? prev.filter((p) => p !== perm.key)
                                  : [...prev, perm.key]
                              )
                            }
                          />
                          {perm.label}
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#E21B70] text-white text-xs font-semibold"
              >
                Create Admin Account
              </button>
            </form>
          )}

          <div className="rounded-2xl bg-white border border-zinc-200 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 border-b border-zinc-200 text-zinc-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Administrator</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Assigned Permissions</th>
                  <th className="px-4 py-3">2FA & Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {adminAccounts.map((acc) => (
                  <tr key={acc.id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-zinc-900">{acc.fullName}</div>
                      <div className="text-zinc-500">{acc.email} · @{acc.username}</div>
                    </td>
                    <td className="px-4 py-3 font-semibold uppercase text-[#E21B70]">{acc.role}</td>
                    <td className="px-4 py-3 text-zinc-600 max-w-xs">
                      {acc.role === 'super_admin'
                        ? 'All Modules (Super Admin)'
                        : acc.permissionsJson.join(', ') || 'None'}
                    </td>
                    <td className="px-4 py-3">
                      <div>2FA: {acc.twoFactorEnabled ? 'Enabled' : 'Off'}</div>
                      <div className={acc.isActive ? 'text-emerald-600 font-semibold' : 'text-rose-600 font-semibold'}>
                        {acc.isActive ? 'Active' : 'Suspended'}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canManageAdmins && acc.id !== currentAdmin.id && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await adminApiFetch(`/api/admin/accounts/${acc.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ isActive: !acc.isActive }),
                              });
                              onNotice(`Updated status for ${acc.username}.`);
                              await onRefresh();
                            } catch (err: any) {
                              onError(err?.message || 'Unable to update admin.');
                            }
                          }}
                          className="px-3 py-1 rounded-lg border border-zinc-200 font-semibold hover:bg-zinc-50"
                        >
                          {acc.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DELIVERY ZONES MANAGEMENT */}
      {section === 'zones' && (
        <div className="space-y-4">
          {canManageSettings && (
            <form onSubmit={handleAddZone} className="rounded-2xl bg-white border border-zinc-200 p-5 space-y-3">
              <h3 className="font-display font-bold text-sm text-zinc-900 flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#E21B70]" />
                Add Delivery Zone
              </h3>
              <div className="grid grid-cols-2 md:grid-cols-6 gap-2.5">
                <input
                  required
                  value={zoneName}
                  onChange={(e) => setZoneName(e.target.value)}
                  placeholder="Zone Name (e.g. Bashundhara)"
                  className="col-span-2 px-3 py-2 rounded-xl border border-zinc-200 text-xs"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={zoneLat}
                  onChange={(e) => setZoneLat(e.target.value)}
                  placeholder="Lat"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs tabular-nums"
                />
                <input
                  type="number"
                  step="0.0001"
                  value={zoneLng}
                  onChange={(e) => setZoneLng(e.target.value)}
                  placeholder="Lng"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs tabular-nums"
                />
                <input
                  type="number"
                  value={zoneFee}
                  onChange={(e) => setZoneFee(e.target.value)}
                  placeholder="Base Fee ৳"
                  className="px-3 py-2 rounded-xl border border-zinc-200 text-xs tabular-nums"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded-xl bg-[#E21B70] text-white text-xs font-semibold"
                >
                  Add Zone
                </button>
              </div>
            </form>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {zones.map((z) => (
              <div key={z.id} className="rounded-2xl bg-white border border-zinc-200 p-4 flex items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm text-zinc-900">{z.name}</div>
                  <div className="text-xs text-zinc-500 tabular-nums">
                    Fee ৳{z.baseDeliveryFee} · Min ৳{z.minOrderAmount} · Radius {z.radiusKm}km · Tax {Math.round(z.taxRate * 100)}%
                  </div>
                </div>
                {canManageSettings && (
                  <button
                    type="button"
                    onClick={async () => {
                      await adminApiFetch(`/api/admin/zones/${z.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isActive: !z.isActive }),
                      });
                      await onRefresh();
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                      z.isActive ? 'border-emerald-200 text-emerald-700' : 'border-zinc-200 text-zinc-500'
                    }`}
                  >
                    {z.isActive ? 'Active' : 'Disabled'}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="rounded-2xl bg-zinc-50 border border-zinc-200 p-4 text-xs text-zinc-600 flex items-start gap-2.5">
            <Shield className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              All Master Admin endpoints enforce server-side session expiration, RBAC permission verification,
              and complete before/after audit logging in PostgreSQL.
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
