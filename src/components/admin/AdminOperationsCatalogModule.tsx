import React, { useState } from 'react';
import {
  Briefcase,
  Calendar,
  Download,
  Headphones,
  Leaf,
  Package,
  Send,
  ShoppingBasket,
} from 'lucide-react';
import { adminApiFetch, getStoredAdminToken } from '../../lib/api';
import {
  CateringOrder,
  CorporateAccount,
  EventBooking,
  FoodRescueListing,
  InventoryItem,
  MartProduct,
  SupportTicket,
} from '../../types';

interface AdminOperationsCatalogModuleProps {
  mode: 'mart' | 'inventory' | 'rescue' | 'catering' | 'reports' | 'support';
  martProducts: MartProduct[];
  inventoryItems: InventoryItem[];
  rescueListings: FoodRescueListing[];
  corporateAccounts: CorporateAccount[];
  cateringOrders: CateringOrder[];
  eventBookings: EventBooking[];
  supportTickets: SupportTicket[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminOperationsCatalogModule: React.FC<AdminOperationsCatalogModuleProps> = ({
  mode,
  martProducts,
  inventoryItems,
  rescueListings,
  corporateAccounts,
  cateringOrders,
  eventBookings,
  supportTickets,
  onRefresh,
  onNotice,
  onError,
}) => {
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(supportTickets[0]?.id ?? null);
  const [replyText, setReplyText] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);

  const selectedTicket = supportTickets.find((t) => t.id === selectedTicketId) ?? supportTickets[0] ?? null;

  const handleTicketUpdate = async (ticketId: number, patch: Record<string, unknown>) => {
    setReplyBusy(true);
    try {
      await adminApiFetch(`/api/admin/support/tickets/${ticketId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setReplyText('');
      onNotice('Support ticket updated.');
      await onRefresh();
    } catch (err: any) {
      onError(err?.message || 'Unable to update support ticket.');
    } finally {
      setReplyBusy(false);
    }
  };

  const downloadReport = async (type: 'orders' | 'restaurants' | 'riders' | 'profit' | 'financial') => {
    try {
      const token = getStoredAdminToken();
      const url =
        type === 'financial'
          ? '/api/admin/reports/financial.csv'
          : `/api/v2/admin/reports/${type}/csv`;
      const resp = await fetch(url, {
        headers: token ? { 'X-Admin-Session': token } : {},
      });
      if (!resp.ok) throw new Error('Unable to export report.');
      const text = await resp.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = `food-express-${type}-report-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(blobUrl);
      onNotice(`Exported ${type} CSV report.`);
    } catch (err: any) {
      onError(err?.message || 'Export failed.');
    }
  };

  if (mode === 'mart') {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-2">
            <ShoppingBasket className="w-4 h-4 text-rose-600" /> Food Express Mart Catalog ({martProducts.length} products)
          </h3>
        </div>
        {martProducts.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">
            No Mart products listed yet. Products published by verified Mart Vendors appear here for centralized stock & price control.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                <tr>
                  <th className="py-3 px-4 font-semibold">Product</th>
                  <th className="py-3 px-4 font-semibold">Vendor & Category</th>
                  <th className="py-3 px-4 font-semibold">Price</th>
                  <th className="py-3 px-4 font-semibold">Stock</th>
                  <th className="py-3 px-4 font-semibold">Availability</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {martProducts.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4 font-bold text-zinc-900 dark:text-white">{p.name}</td>
                    <td className="py-3 px-4 text-zinc-600 dark:text-zinc-400">{p.vendorName} · {p.category}</td>
                    <td className="py-3 px-4 font-mono tabular-nums font-semibold">৳{p.price} / {p.unit}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{p.stockQuantity}</td>
                    <td className="py-3 px-4 font-semibold">{p.isAvailable ? 'Available' : 'Out of Stock'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  if (mode === 'inventory') {
    const lowStock = inventoryItems.filter((i) => i.stockQuantity <= i.minStockLevel);
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            <p className="text-xs text-zinc-500">Tracked Inventory SKUs</p>
            <p className="text-xl font-extrabold font-mono mt-1">{inventoryItems.length}</p>
          </div>
          <div className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
            <p className="text-xs text-zinc-500">Low Stock Alerts</p>
            <p className="text-xl font-extrabold font-mono text-amber-600 mt-1">{lowStock.length}</p>
          </div>
        </div>
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          {inventoryItems.length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">
              <Package className="w-7 h-7 text-zinc-400 mx-auto mb-2" />
              No partner inventory records added yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Ingredient / Item</th>
                    <th className="py-3 px-4 font-semibold">Category & Supplier</th>
                    <th className="py-3 px-4 font-semibold">Stock / Min</th>
                    <th className="py-3 px-4 font-semibold">Expiry</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {inventoryItems.map((it) => (
                    <tr key={it.id}>
                      <td className="py-3 px-4 font-bold text-zinc-900 dark:text-white">{it.ingredientName}</td>
                      <td className="py-3 px-4 text-zinc-500">{it.category} · {it.supplierName}</td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        {it.stockQuantity} {it.unit} (min {it.minStockLevel})
                      </td>
                      <td className="py-3 px-4 font-mono">{it.expiryDate || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (mode === 'rescue') {
    return (
      <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
        <div className="px-5 py-4 border-b border-zinc-200 dark:border-zinc-800">
          <h3 className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-2">
            <Leaf className="w-4 h-4 text-emerald-600" /> Food Rescue Surplus Listings ({rescueListings.length})
          </h3>
        </div>
        {rescueListings.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">
            No active surplus food rescue listings from verified partner kitchens yet.
          </div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {rescueListings.map((r) => (
              <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-bold text-zinc-900 dark:text-white">{r.title}</p>
                  <p className="text-zinc-500">{r.restaurantName} · Qty {r.availableQuantity} · Expires {r.expiresAt}</p>
                </div>
                <div className="font-mono font-bold">
                  <span className="line-through text-zinc-400 mr-2">৳{r.originalPrice}</span>
                  <span className="text-emerald-600">৳{r.discountedPrice}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (mode === 'catering') {
    return (
      <div className="space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 font-bold text-xs flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-rose-600" /> Office Catering Orders ({cateringOrders.length}) · Corporate Accounts ({corporateAccounts.length})
            </div>
            {cateringOrders.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">No corporate catering orders recorded yet.</div>
            ) : (
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {cateringOrders.map((c) => (
                  <div key={c.id} className="p-3.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-zinc-900 dark:text-white">{c.companyName} — {c.mealPlan}</p>
                      <p className="text-zinc-500">{c.restaurantName} · {c.headcount} guests · {c.recurringSchedule}</p>
                    </div>
                    <span className="font-mono font-bold">৳{c.totalAmount}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 font-bold text-xs flex items-center gap-2">
              <Calendar className="w-4 h-4 text-rose-600" /> Event Catering Bookings ({eventBookings.length})
            </div>
            {eventBookings.length === 0 ? (
              <div className="p-8 text-center text-xs text-zinc-500">No event bookings submitted yet.</div>
            ) : (
              <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {eventBookings.map((ev) => (
                  <div key={ev.id} className="p-3.5 flex items-center justify-between text-xs">
                    <div>
                      <p className="font-bold text-zinc-900 dark:text-white">{ev.bookingNumber} · {ev.eventType}</p>
                      <p className="text-zinc-500">{ev.customerName} · {ev.eventDate} · {ev.guestCount} guests</p>
                    </div>
                    <span className="font-mono font-bold uppercase">{ev.status}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'reports') {
    const reports: { key: 'financial' | 'orders' | 'restaurants' | 'riders' | 'profit'; title: string; desc: string }[] = [
      { key: 'financial', title: 'Complete Financial Settlement Report (CSV)', desc: 'Verified orders, GMV, commissions, delivery fees, settlements & refunds.' },
      { key: 'orders', title: 'Order Operations Report (CSV)', desc: 'All orders with customer, restaurant, rider assignment, road distance & status.' },
      { key: 'restaurants', title: 'Restaurant Partner Revenue Report (CSV)', desc: 'Per-restaurant verified sales, commission rates, ratings & net payout.' },
      { key: 'riders', title: 'Rider Fleet Earnings & Performance Report (CSV)', desc: 'Rider profiles, completed deliveries, scores & verified net earnings.' },
      { key: 'profit', title: 'Platform Profit & Loss Report (CSV)', desc: 'Audited unit economics, operating expenses, discounts & net margin.' },
    ];
    return (
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {reports.map((r) => (
          <div key={r.key} className="p-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-col justify-between gap-4">
            <div>
              <h4 className="text-sm font-bold text-zinc-900 dark:text-white">{r.title}</h4>
              <p className="text-xs text-zinc-500 mt-1">{r.desc}</p>
            </div>
            <button
              type="button"
              onClick={() => downloadReport(r.key)}
              className="h-9 px-3.5 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>
        ))}
      </div>
    );
  }

  // SUPPORT & TICKETS DESK INSIDE SUPER ADMIN
  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 font-bold text-xs flex items-center gap-2">
          <Headphones className="w-4 h-4 text-rose-600" /> Support Queue ({supportTickets.length})
        </div>
        {supportTickets.length === 0 ? (
          <div className="p-10 text-center text-xs text-zinc-500">No support tickets submitted yet.</div>
        ) : (
          <div className="divide-y divide-zinc-200 dark:divide-zinc-800 max-h-[540px] overflow-y-auto">
            {supportTickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTicketId(t.id)}
                className={`w-full text-left p-3.5 text-xs transition-colors ${
                  selectedTicket?.id === t.id ? 'bg-rose-50/40 dark:bg-rose-950/20' : 'hover:bg-zinc-50 dark:hover:bg-zinc-900/50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-zinc-900 dark:text-white">{t.ticketNumber}</span>
                  <span className="uppercase font-semibold text-zinc-500">{t.status}</span>
                </div>
                <p className="font-semibold text-zinc-800 dark:text-zinc-200 mt-1">{t.subject}</p>
                <p className="text-[11px] text-zinc-500 mt-0.5">{t.customerName} · {t.priority} priority</p>
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="lg:col-span-7 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-4">
        {!selectedTicket ? (
          <div className="py-16 text-center text-xs text-zinc-500">Select a support ticket to inspect and respond.</div>
        ) : (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-zinc-200 dark:border-zinc-800">
              <div>
                <p className="font-mono text-xs text-zinc-500">{selectedTicket.ticketNumber} · {selectedTicket.customerName}</p>
                <h3 className="text-base font-bold text-zinc-900 dark:text-white">{selectedTicket.subject}</h3>
              </div>
              <select
                value={selectedTicket.status}
                onChange={(e) => handleTicketUpdate(selectedTicket.id, { status: e.target.value })}
                className="h-8 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold"
              >
                <option value="open">Open</option>
                <option value="in_progress">In Progress</option>
                <option value="resolved">Resolved</option>
                <option value="closed">Closed</option>
              </select>
            </div>

            <div className="space-y-2 max-h-72 overflow-y-auto">
              {(selectedTicket.messagesJson || []).map((m) => (
                <div
                  key={m.id}
                  className={`p-3 rounded-lg text-xs border ${
                    m.role === 'support'
                      ? 'bg-zinc-900 text-white border-zinc-800 dark:bg-zinc-800'
                      : 'bg-zinc-50 dark:bg-zinc-900 border-zinc-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="font-bold text-[11px] opacity-80">{m.sender}</div>
                  <p className="mt-1">{m.text}</p>
                </div>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (replyText.trim()) handleTicketUpdate(selectedTicket.id, { replyText: replyText.trim() });
              }}
              className="flex gap-2"
            >
              <input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Write official Super Admin support reply..."
                className="flex-1 h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs"
              />
              <button
                type="submit"
                disabled={replyBusy || !replyText.trim()}
                className="h-9 px-4 rounded-lg bg-rose-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" /> Reply
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
};
