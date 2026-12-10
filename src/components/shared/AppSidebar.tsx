import React, { useEffect, useState } from 'react';
import {
  Award,
  Bike,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Clock,
  Headphones,
  Home,
  Leaf,
  MapPin,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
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
  UserPlus,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { HubTab } from '../customer/CommerceHub';

export type SidebarPortalKey = 'customer' | 'mart' | 'partner' | 'rider' | 'admin' | 'support';
export type SidebarCustomerView = 'browse' | 'hub' | 'orders' | 'account';

interface AppSidebarProps {
  brandName: string;
  logoUrl?: string;
  primaryColor?: string;
  activePortal: SidebarPortalKey;
  customerSubView: SidebarCustomerView;
  hubTab: HubTab;
  cartItemCount: number;
  activeOrdersCount: number;
  hasPartnerAlert: boolean;
  theme: 'light' | 'dark';
  collapsed: boolean;
  mobileOpen: boolean;
  onToggleCollapse: () => void;
  onCloseMobile: () => void;
  onToggleTheme: () => void;
  onSelectHome: () => void;
  onSelectHubTab: (tab: HubTab) => void;
  onSelectOrders: () => void;
  onSelectAccount: () => void;
  onOpenCart: () => void;
  onOpenSearchAI: () => void;
  onOpenLocation: () => void;
  onSelectPortal: (portal: SidebarPortalKey) => void;
  onOpenPartnerApply: (type: 'restaurant' | 'mart_vendor' | 'rider') => void;
}

interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active: boolean;
  badge?: number;
  dot?: boolean;
  onClick: () => void;
}

interface NavGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  brandName,
  logoUrl,
  primaryColor = '#E21B70',
  activePortal,
  customerSubView,
  hubTab,
  cartItemCount,
  activeOrdersCount,
  hasPartnerAlert,
  theme,
  collapsed,
  mobileOpen,
  onToggleCollapse,
  onCloseMobile,
  onToggleTheme,
  onSelectHome,
  onSelectHubTab,
  onSelectOrders,
  onSelectAccount,
  onOpenCart,
  onOpenSearchAI,
  onOpenLocation,
  onSelectPortal,
  onOpenPartnerApply,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('fe_app_sidebar_groups');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {
      order: true,
      services: true,
      portals: true,
    };
  });

  useEffect(() => {
    try {
      localStorage.setItem('fe_app_sidebar_groups', JSON.stringify(expandedGroups));
    } catch {
      // ignore
    }
  }, [expandedGroups]);

  const navAndClose = (fn: () => void) => () => {
    fn();
    onCloseMobile();
  };

  const groups: NavGroup[] = [
    {
      id: 'order',
      label: 'Order & Discover',
      items: [
        {
          id: 'home',
          label: 'Home & Order Food',
          icon: Home,
          active: activePortal === 'customer' && customerSubView === 'browse',
          onClick: navAndClose(onSelectHome),
        },
        {
          id: 'search_ai',
          label: 'Search Food & AI',
          icon: Sparkles,
          active: false,
          onClick: navAndClose(onOpenSearchAI),
        },
        {
          id: 'express_mart',
          label: 'Food Express Mart',
          icon: ShoppingBasket,
          active: activePortal === 'customer' && customerSubView === 'hub' && hubTab === 'mart',
          onClick: navAndClose(() => onSelectHubTab('mart')),
        },
        {
          id: 'offers',
          label: 'Offers & Rewards',
          icon: Tag,
          active: activePortal === 'customer' && customerSubView === 'hub' && hubTab === 'rewards',
          onClick: navAndClose(() => onSelectHubTab('rewards')),
        },
        {
          id: 'cart',
          label: 'My Cart',
          icon: ShoppingBag,
          active: false,
          badge: cartItemCount,
          onClick: navAndClose(onOpenCart),
        },
        {
          id: 'orders',
          label: 'My Orders & History',
          icon: Clock,
          active: activePortal === 'customer' && customerSubView === 'orders',
          badge: activeOrdersCount,
          onClick: navAndClose(onSelectOrders),
        },
      ],
    },
    {
      id: 'services',
      label: 'More Services',
      items: [
        {
          id: 'rescue',
          label: 'Food Rescue',
          icon: Leaf,
          active: activePortal === 'customer' && customerSubView === 'hub' && hubTab === 'rescue',
          onClick: navAndClose(() => onSelectHubTab('rescue')),
        },
        {
          id: 'group',
          label: 'Group Order',
          icon: Users,
          active: activePortal === 'customer' && customerSubView === 'hub' && hubTab === 'group',
          onClick: navAndClose(() => onSelectHubTab('group')),
        },
        {
          id: 'rankings',
          label: 'Top Rankings',
          icon: Trophy,
          active: activePortal === 'customer' && customerSubView === 'hub' && hubTab === 'rankings',
          onClick: navAndClose(() => onSelectHubTab('rankings')),
        },
        {
          id: 'catering',
          label: 'Catering & Events',
          icon: Briefcase,
          active:
            activePortal === 'customer' &&
            customerSubView === 'hub' &&
            (hubTab === 'catering' || hubTab === 'events'),
          onClick: navAndClose(() => onSelectHubTab('catering')),
        },
        {
          id: 'location',
          label: 'Delivery Location',
          icon: MapPin,
          active: false,
          onClick: navAndClose(onOpenLocation),
        },
        {
          id: 'account',
          label: 'My Account',
          icon: UserIcon,
          active: activePortal === 'customer' && customerSubView === 'account',
          onClick: navAndClose(onSelectAccount),
        },
      ],
    },
    {
      id: 'portals',
      label: 'Partner & Rider Apps',
      items: [
        {
          id: 'portal_partner',
          label: 'Restaurant Partner',
          icon: Store,
          active: activePortal === 'partner',
          dot: hasPartnerAlert,
          onClick: navAndClose(() => onSelectPortal('partner')),
        },
        {
          id: 'portal_mart',
          label: 'Mart Vendor Portal',
          icon: ShoppingBasket,
          active: activePortal === 'mart',
          onClick: navAndClose(() => onSelectPortal('mart')),
        },
        {
          id: 'portal_rider',
          label: 'Delivery Rider App',
          icon: Bike,
          active: activePortal === 'rider',
          onClick: navAndClose(() => onSelectPortal('rider')),
        },
        {
          id: 'apply_partner',
          label: 'Become a Partner',
          icon: UserPlus,
          active: false,
          onClick: navAndClose(() => onOpenPartnerApply('restaurant')),
        },
        {
          id: 'portal_support',
          label: 'Customer Support',
          icon: Headphones,
          active: activePortal === 'support',
          onClick: navAndClose(() => onSelectPortal('support')),
        },
      ],
    },
  ];

  const q = searchQuery.trim().toLowerCase();
  const visibleGroups = groups
    .map((g) => ({
      ...g,
      items: q ? g.items.filter((i) => i.label.toLowerCase().includes(q)) : g.items,
    }))
    .filter((g) => g.items.length > 0);

  const toggleGroup = (id: string) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderContent = (isMobile: boolean) => {
    const isIconOnly = !isMobile && collapsed;
    return (
      <div className="flex flex-col h-full bg-[#F9F9F9] dark:bg-zinc-950 border-r border-zinc-200 dark:border-zinc-800 select-none">
        {/* Top Brand + Collapse Toggle */}
        <div className="h-16 px-3 flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800 shrink-0">
          {!isIconOnly && (
            <button
              type="button"
              onClick={navAndClose(onSelectHome)}
              className="flex items-center gap-2.5 min-w-0 focus:outline-none"
            >
              {logoUrl ? (
                <img src={logoUrl} alt={brandName} className="w-8 h-8 rounded-lg object-cover shrink-0" />
              ) : (
                <span
                  className="w-8 h-8 rounded-lg text-white flex items-center justify-center shrink-0 shadow-xs"
                  style={{ backgroundColor: primaryColor }}
                >
                  <UtensilsCrossed className="w-4 h-4" />
                </span>
              )}
              <span className="font-display font-extrabold text-sm tracking-tight text-zinc-900 dark:text-white truncate">
                {brandName}
              </span>
            </button>
          )}

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="p-2 rounded-lg text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={isIconOnly ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={isIconOnly ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors ${
                isIconOnly ? 'mx-auto' : ''
              }`}
            >
              {isIconOnly ? <PanelLeftOpen className="w-4 h-4" /> : <PanelLeftClose className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Search Navigation */}
        {!isIconOnly && (
          <div className="px-3 pt-3 pb-1 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search navigation..."
                className="w-full h-8 pl-8 pr-7 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs text-zinc-900 dark:text-white placeholder:text-zinc-400 focus:outline-none focus:border-[#E21B70]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* Independently Scrollable Menu Groups */}
        <nav aria-label="Primary sidebar navigation" className="flex-1 overflow-y-auto px-2.5 py-2 space-y-3">
          {visibleGroups.map((group) => {
            const isOpen = Boolean(q) || Boolean(expandedGroups[group.id]);
            return (
              <div key={group.id} className="space-y-0.5">
                {!isIconOnly && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className="w-full flex items-center justify-between px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-300"
                  >
                    <span>{group.label}</span>
                    {isOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  </button>
                )}
                {(isIconOnly || isOpen) &&
                  group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={isIconOnly ? item.label : undefined}
                        onClick={item.onClick}
                        className={`w-full flex items-center ${
                          isIconOnly ? 'justify-center px-2 py-2.5' : 'justify-between gap-2 px-2.5 py-2'
                        } rounded-lg text-xs font-medium transition-colors ${
                          item.active
                            ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 font-semibold shadow-xs'
                            : 'text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/60 dark:hover:bg-zinc-900'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-4 h-4 shrink-0" />
                          {!isIconOnly && <span className="truncate">{item.label}</span>}
                        </span>
                        {!isIconOnly && item.badge !== undefined && item.badge > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-[#E21B70] text-white font-mono text-[10px] font-bold shrink-0">
                            {item.badge}
                          </span>
                        )}
                        {!isIconOnly && item.dot && (
                          <span className="w-2 h-2 rounded-full bg-[#E21B70] shrink-0" />
                        )}
                      </button>
                    );
                  })}
              </div>
            );
          })}
          {!isIconOnly && visibleGroups.length === 0 && (
            <p className="text-[11px] text-zinc-500 text-center py-4">No menu items match "{searchQuery}".</p>
          )}
        </nav>

        {/* Bottom Super Admin Control Center & Theme Switch */}
        <div className="p-2.5 border-t border-zinc-200/80 dark:border-zinc-800 space-y-1.5 shrink-0">
          <button
            type="button"
            title={isIconOnly ? 'Super Admin Control Center' : undefined}
            onClick={navAndClose(() => onSelectPortal('admin'))}
            className={`w-full flex items-center ${
              isIconOnly ? 'justify-center px-2 py-2.5' : 'gap-2.5 px-2.5 py-2'
            } rounded-lg text-xs font-semibold transition-colors ${
              activePortal === 'admin'
                ? 'bg-[#E21B70] text-white'
                : 'bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-zinc-900 dark:text-zinc-100 hover:border-[#E21B70]'
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0 text-[#E21B70]" />
            {!isIconOnly && <span className="truncate">Super Admin Center</span>}
          </button>

          <button
            type="button"
            title={isIconOnly ? `Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Mode` : undefined}
            onClick={onToggleTheme}
            className={`w-full flex items-center ${
              isIconOnly ? 'justify-center px-2 py-2' : 'gap-2.5 px-2.5 py-1.5'
            } rounded-lg text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-200/60 dark:hover:bg-zinc-900 transition-colors`}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 shrink-0 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 shrink-0" />
            )}
            {!isIconOnly && <span>{theme === 'dark' ? 'Light Mode' : 'Dark Mode'}</span>}
          </button>
        </div>
      </div>
    );
  };

  return (
    <>
      {/* Desktop Fixed Left Sidebar */}
      <aside
        className={`hidden md:block shrink-0 sticky top-0 h-screen z-40 transition-all duration-200 ${
          collapsed ? 'w-[68px]' : 'w-[256px]'
        }`}
      >
        {renderContent(false)}
      </aside>

      {/* Mobile Slide-In Left Sidebar Drawer */}
      <div
        className={`md:hidden fixed inset-0 z-50 transition-opacity duration-200 ${
          mobileOpen ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <div className="absolute inset-0 bg-black/50" onClick={onCloseMobile} />
        <div
          className={`relative w-72 max-w-[85vw] h-full transition-transform duration-200 ${
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {renderContent(true)}
        </div>
      </div>
    </>
  );
};
