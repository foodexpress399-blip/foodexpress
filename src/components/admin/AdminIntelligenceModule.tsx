import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bike,
  Calculator,
  Download,
  Flame,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import { adminApiFetch as adminFetch, getStoredAdminToken as getAdminSessionToken } from '../../lib/api';
import { FraudAlertRecord, OrderRecord } from '../../types';
import { DeliveryMap, MapMarkerPoint } from '../shared/DeliveryMap';

interface AdminIntelligenceModuleProps {
  orders: OrderRecord[];
  onMutated: () => Promise<void>;
}

export const AdminIntelligenceModule: React.FC<AdminIntelligenceModuleProps> = ({
  orders,
  onMutated,
}) => {
  const [tab, setTab] = useState<'command' | 'heatmap' | 'profit' | 'fraud' | 'dispatch'>('command');
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const [cmdData, setCmdData] = useState<any>(null);
  const [heatmapData, setHeatmapData] = useState<any>(null);
  const [heatmapArea, setHeatmapArea] = useState('All');
  const [profitData, setProfitData] = useState<any>(null);
  const [fraudAlerts, setFraudAlerts] = useState<FraudAlertRecord[]>([]);

  // Expense form
  const [expCategory, setExpCategory] = useState('marketing');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState(2500);

  // Smart Rider Dispatch state (F03)
  const [dispatchOrderId, setDispatchOrderId] = useState<number>(orders[0]?.id ?? 0);
  const [dispatchRecs, setDispatchRecs] = useState<any[]>([]);
  const [overrideReason, setOverrideReason] = useState('');

  const loadTab = useCallback(async () => {
    setLoading(true);
    try {
      if (tab === 'command') {
        setCmdData(await adminFetch('/api/v2/analytics/command-center'));
      } else if (tab === 'heatmap') {
        setHeatmapData(await adminFetch(`/api/v2/analytics/heatmap?area=${encodeURIComponent(heatmapArea)}`));
      } else if (tab === 'profit') {
        setProfitData(await adminFetch('/api/v2/analytics/profit'));
      } else if (tab === 'fraud') {
        setFraudAlerts(await adminFetch('/api/v2/admin/fraud-alerts'));
      } else if (tab === 'dispatch' && dispatchOrderId) {
        const res = await adminFetch<{ recommendations: any[] }>(
          `/api/v2/dispatch/recommendations/${dispatchOrderId}`
        );
        setDispatchRecs(res.recommendations ?? []);
      }
    } catch {
      // ignore non-fatal
    } finally {
      setLoading(false);
    }
  }, [tab, heatmapArea, dispatchOrderId]);

  useEffect(() => {
    loadTab();
  }, [loadTab]);

  const addExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    await adminFetch('/api/v2/analytics/expenses', {
      method: 'POST',
      body: JSON.stringify({ category: expCategory, description: expDesc, amount: expAmount }),
    });
    setExpDesc('');
    setMsg('Platform operating expense recorded and Profit Calculator recalculated.');
    await loadTab();
  };

  const reviewFraud = async (id: number, status: 'investigating' | 'resolved' | 'dismissed') => {
    await adminFetch(`/api/v2/admin/fraud-alerts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status, adminNote: `Reviewed by Master Admin (${status})` }),
    });
    setMsg(`Fraud alert #${id} marked as ${status}.`);
    await loadTab();
  };

  const assignRider = async (riderId: number) => {
    if (!dispatchOrderId) return;
    await adminFetch('/api/v2/admin/dispatch/assign', {
      method: 'POST',
      body: JSON.stringify({
        orderId: dispatchOrderId,
        riderId,
        overrideReason: overrideReason.trim() || 'Smart Dispatch selection',
      }),
    });
    setMsg(`Rider #${riderId} assigned to Order #${dispatchOrderId} via Smart Dispatch.`);
    await Promise.all([loadTab(), onMutated()]);
  };

  const downloadCsv = async (type: string) => {
    const token = getAdminSessionToken();
    const res = await fetch(`/api/v2/admin/reports/${type}/csv`, {
      credentials: 'include',
      headers: token ? { 'X-Admin-Session': token } : {},
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `food-express-${type}-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const heatmapMarkers: MapMarkerPoint[] = (heatmapData?.points ?? []).map((p: any, i: number) => ({
    id: `heat-${i}`,
    lat: p.lat,
    lng: p.lng,
    label: `${p.area} (${p.demandLevel})`,
    sublabel: `${p.orderCount} orders · GMV ৳${p.gmv.toLocaleString()} · Intensity ${p.intensityScore}/100`,
    kind: p.orderCount >= 3 ? 'restaurant' : 'customer',
  }));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { key: 'command', label: 'Command Center', icon: Activity },
              { key: 'heatmap', label: 'Demand Heatmap', icon: Flame },
              { key: 'profit', label: 'Profit Calculator', icon: Calculator },
              { key: 'fraud', label: 'Fraud Alerts', icon: ShieldAlert },
              { key: 'dispatch', label: 'Smart Rider Dispatch', icon: Bike },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold border ${
                  tab === t.key
                    ? 'bg-[#E21B70] border-[#E21B70] text-white'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Multi-Report CSV Exports */}
        <div className="flex flex-wrap items-center gap-1.5">
          {['orders', 'restaurants', 'riders', 'mart', 'expenses'].map((rep) => (
            <button
              key={rep}
              type="button"
              onClick={() => downloadCsv(rep)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 text-[11px] font-semibold text-zinc-700 capitalize"
            >
              <Download className="w-3 h-3" />
              {rep} CSV
            </button>
          ))}
        </div>
      </div>

      {msg && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
          {msg}
        </div>
      )}

      {loading && (
        <div className="py-8 flex justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-[#E21B70]" />
        </div>
      )}

      {/* F04: LIVE BUSINESS COMMAND CENTER */}
      {!loading && tab === 'command' && cmdData && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: 'Active Food Orders', value: cmdData.kpis.activeFoodOrders },
              { label: 'Mart Orders', value: cmdData.kpis.martOrdersCount },
              { label: 'Catering & Events', value: cmdData.kpis.cateringContracts + cmdData.kpis.eventBookingsCount },
              { label: 'Open Fraud Alerts', value: cmdData.kpis.openFraudAlerts },
              { label: 'Online Fleet Riders', value: cmdData.kpis.onlineRiders },
              { label: 'Food Rescue Orders', value: cmdData.kpis.rescueOrdersCount },
              { label: 'AI Engine Calls Logged', value: cmdData.kpis.aiCallsLogged },
            ].map((k) => (
              <div key={k.label} className="rounded-2xl border border-zinc-200 bg-white p-4">
                <p className="text-xs text-zinc-500">{k.label}</p>
                <p className="text-2xl font-mono font-bold text-zinc-900 mt-1">{k.value}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-2.5">
              <h4 className="text-sm font-bold text-zinc-900">Live Ecosystem Activity Feed</h4>
              {(cmdData.activityFeed ?? []).length === 0 ? (
                <p className="text-xs text-zinc-500">No live order activity recorded yet.</p>
              ) : (
                (cmdData.activityFeed ?? []).map((ev: any) => (
                  <div key={ev.id} className="text-xs border-b border-zinc-100 pb-2 last:border-b-0">
                    <p className="font-semibold text-zinc-900">{ev.title}</p>
                    <p className="text-zinc-500">{ev.subtitle}</p>
                  </div>
                ))
              )}
            </div>

            <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-2.5">
              <h4 className="text-sm font-bold text-zinc-900">AI Business Intelligence Usage Logs</h4>
              {(cmdData.aiUsageLogs ?? []).length === 0 ? (
                <p className="text-xs text-zinc-500">AI queries will appear here once customers or partners run AI features.</p>
              ) : (
                cmdData.aiUsageLogs.slice(0, 10).map((log: any) => (
                  <div key={log.id} className="text-xs flex justify-between border-b border-zinc-100 pb-1.5">
                    <span className="text-zinc-800 truncate">
                      <strong>{log.serviceName}</strong> · {log.promptSummary}
                    </span>
                    <span className="font-mono text-zinc-500 shrink-0 ml-2">{log.latencyMs}ms</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* F16: INTERACTIVE DEMAND HEATMAP */}
      {!loading && tab === 'heatmap' && heatmapData && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-500">{heatmapData.privacyNote}</p>
            <select
              value={heatmapArea}
              onChange={(e) => setHeatmapArea(e.target.value)}
              className="h-9 px-3 rounded-lg border border-zinc-300 text-xs"
            >
              <option value="All">All Dhaka Zones</option>
              <option value="Gulshan & Banani">Gulshan & Banani</option>
              <option value="Dhanmondi">Dhanmondi</option>
              <option value="Uttara">Uttara</option>
            </select>
          </div>

          <DeliveryMap
            center={{ lat: 23.7925, lng: 90.4078 }}
            zoom={12}
            markers={heatmapMarkers}
            heightClass="h-80"
          />

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(heatmapData.points ?? []).map((pt: any) => (
              <div key={pt.area} className="rounded-xl border border-zinc-200 bg-white p-4 text-xs space-y-1">
                <div className="flex justify-between font-bold text-zinc-900">
                  <span>{pt.area}</span>
                  <span className="text-[#E21B70]">{pt.demandLevel}</span>
                </div>
                <p className="text-zinc-600">
                  {pt.orderCount} orders · GMV ৳{pt.gmv.toLocaleString()} · {pt.activeRestaurants} kitchens
                </p>
                <div className="w-full h-2 rounded-full bg-zinc-100 overflow-hidden mt-1.5">
                  <div
                    className="h-full bg-[#E21B70]"
                    style={{ width: `${Math.min(100, pt.intensityScore)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* F22: PROFIT CALCULATOR WATERFALL */}
      {!loading && tab === 'profit' && profitData && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
            <div>
              <h4 className="text-base font-bold text-zinc-900">Platform Profitability Waterfall (Decimal-Safe Ledger)</h4>
              <p className="text-xs text-zinc-500">
                Strict financial accounting — GMV (Gross Merchandise Value) is informational only and NEVER treated as platform revenue or profit.
              </p>
            </div>
            <div className="space-y-2 text-xs">
              {[
                { label: 'Gross Merchandise Value — GMV (Informational Only)', val: profitData.summary.totalGmv, bold: true },
                { label: 'Total Platform Revenue (Commissions + Delivery Fees + Service Fees)', val: profitData.summary.grossPlatformRevenue, positive: true, bold: true },
                { label: 'Less: Delivery Rider Payout Costs (Independent of Customer Fee)', val: -profitData.summary.riderCosts },
                { label: 'Less: Platform-Funded Discounts & Promos', val: -profitData.summary.platformDiscounts },
                { label: 'Less: Payment Gateway Processing Fees', val: -profitData.summary.gatewayFees },
                { label: 'Less: Platform-Funded Customer Refunds', val: -profitData.summary.totalRefunds },
                {
                  label: `= Platform Contribution Profit (${profitData.summary.contributionMarginPercent ?? 0}% margin)`,
                  val: profitData.summary.platformContributionProfit ?? 0,
                  bold: true,
                  positive: (profitData.summary.platformContributionProfit ?? 0) >= 0,
                },
                { label: 'Less: Operating Expenses (Marketing, Support, Cloud & Maps Infra)', val: -profitData.summary.operatingExpenses },
              ].map((row) => (
                <div key={row.label} className="flex justify-between py-1.5 border-b border-zinc-100">
                  <span className={row.bold ? 'font-bold text-zinc-900' : 'text-zinc-700'}>{row.label}</span>
                  <span
                    className={`font-mono font-semibold ${
                      row.val < 0 ? 'text-rose-600' : row.positive ? 'text-emerald-700' : 'text-zinc-900'
                    }`}
                  >
                    {row.val < 0 ? `-৳${Math.abs(row.val).toLocaleString()}` : `৳${row.val.toLocaleString()}`}
                  </span>
                </div>
              ))}
              <div className="flex justify-between pt-2 text-base font-bold text-zinc-900">
                <span>Net Operating Profit ({profitData.summary.marginPercent}%)</span>
                <span
                  className={`font-mono ${
                    profitData.summary.netPlatformContribution >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {profitData.summary.netPlatformContribution < 0
                    ? `-৳${Math.abs(profitData.summary.netPlatformContribution).toLocaleString()}`
                    : `৳${profitData.summary.netPlatformContribution.toLocaleString()}`}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2">
              {(profitData.segments ?? []).map((seg: any) => (
                <div key={seg.name} className="p-3 rounded-xl bg-zinc-50 border border-zinc-200 text-xs">
                  <p className="font-semibold text-zinc-900">{seg.name}</p>
                  <p className="font-mono text-zinc-700 mt-0.5">৳{seg.gmv.toLocaleString()}</p>
                  <p className="text-[11px] text-zinc-500">{seg.orders} records</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={addExpense} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-3">
              <h4 className="text-sm font-bold text-zinc-900">Log Operating Expense</h4>
              <select
                value={expCategory}
                onChange={(e) => setExpCategory(e.target.value)}
                className="w-full h-9 px-3 rounded-lg border border-zinc-300 text-xs"
              >
                <option value="marketing">Marketing & Promos</option>
                <option value="rider_subsidy">Rider Subsidy</option>
                <option value="support_ops">Support & Operations</option>
                <option value="cloud_infra">Cloud & Maps Infra</option>
                <option value="payment_gateway">Payment Gateway Fees</option>
              </select>
              <input
                type="text"
                required
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                placeholder="Expense description"
                className="w-full h-9 px-3 rounded-lg border border-zinc-300 text-xs"
              />
              <input
                type="number"
                min={10}
                value={expAmount}
                onChange={(e) => setExpAmount(Number(e.target.value))}
                placeholder="Amount (৳)"
                className="w-full h-9 px-3 rounded-lg border border-zinc-300 text-xs font-mono"
              />
              <button type="submit" className="w-full h-9 rounded-lg bg-[#E21B70] text-white text-xs font-semibold">
                Add Expense & Recalculate
              </button>
            </form>

            <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-2 max-h-60 overflow-y-auto">
              <h4 className="text-xs font-bold text-zinc-700">Logged Operating Expenses</h4>
              {(profitData.expenses ?? []).length === 0 ? (
                <p className="text-xs text-zinc-500">No operating expenses logged yet.</p>
              ) : (
                (profitData.expenses ?? []).map((ex: any) => (
                  <div key={ex.id} className="text-xs flex justify-between border-b border-zinc-100 pb-1.5">
                    <span className="text-zinc-700">
                      <strong className="capitalize">{ex.category.replace(/_/g, ' ')}</strong>: {ex.description}
                    </span>
                    <span className="font-mono font-semibold text-zinc-900 ml-2 shrink-0">
                      ৳{ex.amount.toLocaleString()}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* F18: EXPLAINABLE FRAUD DETECTION QUEUE */}
      {!loading && tab === 'fraud' && (
        <div className="space-y-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
            Human-in-the-loop Governance: Risk indicators below are explainable alerts for Master Admin review. AI never automatically suspends accounts or deducts funds.
          </div>
          {fraudAlerts.length === 0 ? (
            <div className="rounded-2xl border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-500">
              No fraud alerts recorded yet.
            </div>
          ) : (
            fraudAlerts.map((a) => (
            <div key={a.id} className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-zinc-900">
                  Alert #{a.id} · {a.alertType.replace(/_/g, ' ').toUpperCase()} · Risk Score {a.riskScore}/100 ({a.riskLevel})
                </span>
                <span className="px-2 py-0.5 rounded bg-zinc-100 text-zinc-800 font-semibold uppercase">
                  {a.status}
                </span>
              </div>
              <p className="text-zinc-700">{a.explanation}</p>
              <ul className="list-disc pl-4 text-zinc-600 space-y-0.5">
                {(a.indicatorsJson ?? []).map((ind, i) => (
                  <li key={i}>{ind}</li>
                ))}
              </ul>
              <div className="flex flex-wrap gap-2 pt-2">
                {(['investigating', 'resolved', 'dismissed'] as const).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => reviewFraud(a.id, st)}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-semibold capitalize ${
                      a.status === st
                        ? 'bg-zinc-900 border-zinc-900 text-white'
                        : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400'
                    }`}
                  >
                    Mark {st}
                  </button>
                ))}
              </div>
            </div>
          )))}
        </div>
      )}

      {/* F03: SMART RIDER ASSIGNMENT & ADMIN OVERRIDE */}
      {!loading && tab === 'dispatch' && (
        <div className="rounded-2xl border border-zinc-200 bg-white p-5 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <select
              value={dispatchOrderId}
              onChange={(e) => setDispatchOrderId(Number(e.target.value))}
              className="h-10 px-3 rounded-lg border border-zinc-300 text-xs"
            >
              {orders.slice(0, 15).map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} · {o.restaurantName} ({o.status})
                </option>
              ))}
            </select>
            <input
              type="text"
              value={overrideReason}
              onChange={(e) => setOverrideReason(e.target.value)}
              placeholder="Optional Admin dispatch override note"
              className="h-10 px-3 rounded-lg border border-zinc-300 text-xs"
            />
          </div>

          <div className="space-y-2">
            {dispatchRecs.map((rec: any) => (
              <div
                key={rec.rider.id}
                className="p-3.5 rounded-xl border border-zinc-200 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div>
                  <p className="font-bold text-zinc-900">
                    {rec.rider.fullName} · Match Score{' '}
                    <span className="font-mono text-[#E21B70]">{rec.matchScore}/100</span>
                  </p>
                  <p className="text-zinc-500">{rec.reason}</p>
                </div>
                <button
                  type="button"
                  onClick={() => assignRider(rec.rider.id)}
                  className="px-3.5 py-2 rounded-lg bg-[#E21B70] hover:bg-[#c81662] text-white font-semibold"
                >
                  Assign Rider
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
