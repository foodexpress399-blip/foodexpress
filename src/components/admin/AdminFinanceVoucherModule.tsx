import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  X,
} from 'lucide-react';
import { adminApiFetch, getStoredAdminToken } from '../../lib/api';
import { MartVendor, PaymentVoucher, Restaurant, Rider } from '../../types';

interface AdminFinanceVoucherModuleProps {
  restaurants: Restaurant[];
  riders: Rider[];
  martVendors?: MartVendor[];
  initialTab?: 'overview' | 'partners' | 'vouchers' | 'refunds' | 'ledger';
  preselectRiderId?: number | null;
  onRefreshParent: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

export const AdminFinanceVoucherModule: React.FC<AdminFinanceVoucherModuleProps> = ({
  restaurants,
  riders,
  martVendors = [],
  initialTab = 'overview',
  preselectRiderId,
  onRefreshParent,
  onNotice,
  onError,
}) => {
  const [subTab, setSubTab] = useState<'overview' | 'partners' | 'vouchers' | 'refunds' | 'ledger'>(initialTab);
  const [loading, setLoading] = useState(true);
  const [partnerFinTab, setPartnerFinTab] = useState<'restaurants' | 'martVendors' | 'riders'>('restaurants');
  const [partnerFinance, setPartnerFinance] = useState<any>(null);
  const [ledgerData, setLedgerData] = useState<{
    summary: {
      orderCount: number;
      gmv: number;
      commissionEarned: number;
      deliveryFees: number;
      serviceFees: number;
      grossRevenue: number;
      riderCosts: number;
      platformDiscounts: number;
      refundsTotal: number;
      netProfit: number;
      vouchersPaid: number;
      vouchersPending: number;
    };
    transactions: any[];
    vouchers: PaymentVoucher[];
    settlements: any[];
    refunds: any[];
  } | null>(null);

  // Filters
  const [filterRiderId, setFilterRiderId] = useState('');
  const [filterRestaurantId, setFilterRestaurantId] = useState('');
  const [filterEntryType, setFilterEntryType] = useState('all');
  const [filterFrom, setFilterFrom] = useState('');
  const [filterTo, setFilterTo] = useState('');
  const [voucherTypeFilter, setVoucherTypeFilter] = useState('all');
  const [voucherStatusFilter, setVoucherStatusFilter] = useState('all');

  // Generate Voucher Form
  const [genType, setGenType] = useState<'rider' | 'restaurant' | 'mart_vendor' | 'business_partner'>('rider');
  const [genPartnerId, setGenPartnerId] = useState('');
  const [genPeriod, setGenPeriod] = useState(() => {
    const d = new Date();
    return `${d.toLocaleString('en-US', { month: 'short' })} ${d.getFullYear()} Cycle`;
  });
  const [genMethod, setGenMethod] = useState<'bank_transfer' | 'bkash' | 'nagad' | 'cash'>('bkash');
  const [genDest, setGenDest] = useState('');
  const [genNotes, setGenNotes] = useState('');
  const [genBusy, setGenBusy] = useState(false);

  // Printable Voucher Modal
  const [printVoucher, setPrintVoucher] = useState<PaymentVoucher | null>(null);

  useEffect(() => {
    setSubTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (preselectRiderId) {
      setSubTab('vouchers');
      setGenType('rider');
      setGenPartnerId(String(preselectRiderId));
    }
  }, [preselectRiderId]);

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filterRiderId) qs.set('riderId', filterRiderId);
      if (filterRestaurantId) qs.set('restaurantId', filterRestaurantId);
      if (filterEntryType !== 'all') qs.set('entryType', filterEntryType);
      if (filterFrom) qs.set('from', filterFrom);
      if (filterTo) qs.set('to', filterTo);

      const [res, pSummary] = await Promise.all([
        adminApiFetch<any>(`/api/admin/finance/ledger?${qs.toString()}`),
        adminApiFetch<any>('/api/admin/finance/partner-summary'),
      ]);
      setLedgerData(res);
      setPartnerFinance(pSummary);
    } catch (err: any) {
      onError(err?.message || 'Unable to load financial ledger.');
    } finally {
      setLoading(false);
    }
  }, [filterRiderId, filterRestaurantId, filterEntryType, filterFrom, filterTo, onError]);

  useEffect(() => {
    loadLedger();
  }, [loadLedger]);

  const handleGenerateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!genPartnerId) {
      onError('Please select a partner before generating a payment voucher.');
      return;
    }
    setGenBusy(true);
    try {
      const created = await adminApiFetch<PaymentVoucher>('/api/admin/vouchers/generate', {
        method: 'POST',
        body: JSON.stringify({
          partnerType: genType,
          partnerId: Number(genPartnerId),
          periodLabel: genPeriod,
          paymentMethod: genMethod,
          payoutDestination: genDest,
          notes: genNotes,
        }),
      });
      onNotice(`Official Payment Voucher ${created.voucherNumber} generated (৳${Number(created.netPayableAmount).toFixed(2)}).`);
      setGenNotes('');
      setPrintVoucher(created);
      await Promise.all([loadLedger(), onRefreshParent()]);
    } catch (err: any) {
      onError(err?.message || 'Unable to generate voucher.');
    } finally {
      setGenBusy(false);
    }
  };

  const handleVoucherStatus = async (voucher: PaymentVoucher, status: 'approved' | 'paid' | 'void') => {
    try {
      await adminApiFetch(`/api/admin/vouchers/${voucher.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onNotice(`Voucher ${voucher.voucherNumber} updated to ${status.toUpperCase()}.`);
      await Promise.all([loadLedger(), onRefreshParent()]);
    } catch (err: any) {
      onError(err?.message || 'Unable to update voucher status.');
    }
  };

  const handleRefundDecision = async (refundId: number, status: 'approved' | 'rejected') => {
    try {
      await adminApiFetch(`/api/admin/refunds/${refundId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, adminNote: `Reviewed by Master Admin (${status})` }),
      });
      onNotice(`Refund #${refundId} marked as ${status}.`);
      await Promise.all([loadLedger(), onRefreshParent()]);
    } catch (err: any) {
      onError(err?.message || 'Unable to process refund.');
    }
  };

  const downloadCsv = async () => {
    try {
      const token = getStoredAdminToken();
      const resp = await fetch('/api/admin/reports/financial.csv', {
        headers: token ? { 'X-Admin-Session': token } : {},
      });
      if (!resp.ok) throw new Error('Unable to export CSV report.');
      const text = await resp.text();
      const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `food-express-finance-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onNotice('Financial CSV report downloaded.');
    } catch (err: any) {
      onError(err?.message || 'CSV download failed.');
    }
  };

  const downloadVoucherText = (v: PaymentVoucher) => {
    const content = [
      '============================================================',
      '               FOOD EXPRESS — OFFICIAL PAYMENT VOUCHER      ',
      '============================================================',
      `Voucher Number    : ${v.voucherNumber}`,
      `Payment Reference : ${v.paymentReference}`,
      `Status            : ${v.status.toUpperCase()}`,
      `Partner Type      : ${v.partnerType.replace(/_/g, ' ').toUpperCase()}`,
      `Partner Name      : ${v.partnerName}`,
      `Settlement Period : ${v.periodLabel}`,
      `Payment Method    : ${v.paymentMethod.replace(/_/g, ' ').toUpperCase()}`,
      `Payout Account    : ${v.payoutDestination || 'On File'}`,
      `Generated Date    : ${new Date(v.createdAt).toLocaleString()}`,
      v.paidAt ? `Paid Timestamp    : ${new Date(v.paidAt).toLocaleString()}` : '',
      '------------------------------------------------------------',
      `Gross Amount              : BDT ${Number(v.grossAmount).toFixed(2)}`,
      `Delivery Payments         : BDT ${Number(v.deliveryPayments).toFixed(2)}`,
      `Incentives & Bonuses      : BDT ${Number(v.incentivesAndBonuses).toFixed(2)}`,
      `Tips                      : BDT ${Number(v.tipsAmount).toFixed(2)}`,
      `Adjustments               : BDT ${Number(v.adjustmentsAmount).toFixed(2)}`,
      `Platform Commission       : -BDT ${Number(v.commissionAmount).toFixed(2)}`,
      `Deductions / Penalties    : -BDT ${Number(v.deductionsAndPenalties).toFixed(2)}`,
      '------------------------------------------------------------',
      `NET PAYABLE AMOUNT        : BDT ${Number(v.netPayableAmount).toFixed(2)}`,
      '============================================================',
      `Verified Source Records   : ${(v.sourceRecordIdsJson || []).length} record(s)`,
      v.notes ? `Notes: ${v.notes}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${v.voucherNumber}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredVouchers = (ledgerData?.vouchers || []).filter((v) => {
    if (voucherTypeFilter !== 'all' && v.partnerType !== voucherTypeFilter) return false;
    if (voucherStatusFilter !== 'all' && v.status !== voucherStatusFilter) return false;
    return true;
  });

  const s = ledgerData?.summary;

  return (
    <div className="space-y-5">
      {/* Sub-Tabs & Export */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 border border-zinc-200 dark:border-zinc-800 rounded-xl p-1 bg-white dark:bg-zinc-950">
          {[
            { key: 'overview', label: 'Finance Overview & P&L' },
            { key: 'partners', label: 'Partner-Wise Financials' },
            { key: 'vouchers', label: `Payment Vouchers (${ledgerData?.vouchers?.length ?? 0})` },
            { key: 'refunds', label: `Refunds & Disputes (${ledgerData?.refunds?.length ?? 0})` },
            { key: 'ledger', label: 'Transactions Ledger' },
          ].map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setSubTab(t.key as any)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                subTab === t.key
                  ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={downloadCsv}
            className="h-9 px-3.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-zinc-50 dark:hover:bg-zinc-900"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" /> Export Finance CSV
          </button>
          <button
            type="button"
            onClick={loadLedger}
            className="h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Filters Row */}
      <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 flex flex-wrap items-center gap-2.5 text-xs">
        <select
          value={filterRestaurantId}
          onChange={(e) => setFilterRestaurantId(e.target.value)}
          className="h-8 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
        >
          <option value="">All Restaurants</option>
          {restaurants.map((r) => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </select>
        <select
          value={filterRiderId}
          onChange={(e) => setFilterRiderId(e.target.value)}
          className="h-8 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
        >
          <option value="">All Riders</option>
          {riders.map((r) => (
            <option key={r.id} value={r.id}>{r.fullName}</option>
          ))}
        </select>
        <select
          value={filterEntryType}
          onChange={(e) => setFilterEntryType(e.target.value)}
          className="h-8 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
        >
          <option value="all">All Transaction Types</option>
          <option value="customer_payment">Customer Payment</option>
          <option value="restaurant_commission">Commission</option>
          <option value="restaurant_settlement">Restaurant Settlement</option>
          <option value="rider_earning">Rider Payout</option>
          <option value="refund_platform">Refund</option>
        </select>
        <input
          type="date"
          value={filterFrom}
          onChange={(e) => setFilterFrom(e.target.value)}
          className="h-8 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
        />
        <span className="text-zinc-400">to</span>
        <input
          type="date"
          value={filterTo}
          onChange={(e) => setFilterTo(e.target.value)}
          className="h-8 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
        />
        {(filterRiderId || filterRestaurantId || filterFrom || filterTo || filterEntryType !== 'all') && (
          <button
            type="button"
            onClick={() => {
              setFilterRiderId('');
              setFilterRestaurantId('');
              setFilterEntryType('all');
              setFilterFrom('');
              setFilterTo('');
            }}
            className="text-rose-600 dark:text-rose-400 font-semibold ml-auto"
          >
            Reset Filters
          </button>
        )}
      </div>

      {/* FINANCE OVERVIEW */}
      {subTab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Gross Merchandise Value (GMV)', val: `৳${(s?.gmv ?? 0).toFixed(2)}`, sub: `${s?.orderCount ?? 0} verified orders` },
              { label: 'Platform Gross Revenue', val: `৳${(s?.grossRevenue ?? 0).toFixed(2)}`, sub: `Comm ৳${(s?.commissionEarned ?? 0).toFixed(0)} · Deliv ৳${(s?.deliveryFees ?? 0).toFixed(0)}` },
              { label: 'Estimated Net Profit', val: `৳${(s?.netProfit ?? 0).toFixed(2)}`, sub: `After rider cost, discounts & refunds` },
              { label: 'Vouchers Paid / Pending', val: `৳${(s?.vouchersPaid ?? 0).toFixed(2)}`, sub: `Pending approval/payout: ৳${(s?.vouchersPending ?? 0).toFixed(2)}` },
            ].map((card) => (
              <div key={card.label} className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950">
                <p className="text-xs text-zinc-500">{card.label}</p>
                <p className="text-xl font-extrabold font-mono tabular-nums text-zinc-900 dark:text-white mt-1">{card.val}</p>
                <p className="text-[11px] text-zinc-400 mt-1">{card.sub}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 text-xs space-y-2">
            <h4 className="text-sm font-bold text-zinc-900 dark:text-white">Verified Profit & Loss Breakdown</h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-1.5">
                <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-900">
                  <span className="text-zinc-500">Restaurant Commission Earned</span>
                  <span className="font-mono font-semibold text-zinc-900 dark:text-white">৳{(s?.commissionEarned ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-900">
                  <span className="text-zinc-500">Delivery Fee Revenue</span>
                  <span className="font-mono font-semibold text-zinc-900 dark:text-white">৳{(s?.deliveryFees ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-900">
                  <span className="text-zinc-500">Service Fee Revenue</span>
                  <span className="font-mono font-semibold text-zinc-900 dark:text-white">৳{(s?.serviceFees ?? 0).toFixed(2)}</span>
                </div>
              </div>
              <div className="space-y-1.5">
                <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-900">
                  <span className="text-zinc-500">Rider Delivery Payout Liability</span>
                  <span className="font-mono font-semibold text-rose-600">-৳{(s?.riderCosts ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-900">
                  <span className="text-zinc-500">Platform-Funded Discounts</span>
                  <span className="font-mono font-semibold text-rose-600">-৳{(s?.platformDiscounts ?? 0).toFixed(2)}</span>
                </div>
                <div className="flex justify-between py-1 border-b border-zinc-100 dark:border-zinc-900">
                  <span className="text-zinc-500">Approved / Processed Refunds</span>
                  <span className="font-mono font-semibold text-rose-600">-৳{(s?.refundsTotal ?? 0).toFixed(2)}</span>
                </div>
              </div>
            </div>
            <div className="pt-3 mt-2 border-t border-zinc-200 dark:border-zinc-800 rounded-lg bg-zinc-50 dark:bg-zinc-900 p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-bold text-zinc-900 dark:text-white">
                  Rider Earnings vs FOOD EXPRESS Platform Profit Separation
                </p>
                <p className="text-[11px] text-zinc-500">
                  {partnerFinance?.separationSummary?.note ||
                    'Rider Earnings are treated strictly as delivery payout liability and are never counted as Platform Profit.'}
                </p>
              </div>
              <div className="flex items-center gap-4 font-mono">
                <div>
                  <span className="text-[10px] text-zinc-500 block">Total Rider Earnings</span>
                  <span className="font-bold text-amber-600 dark:text-amber-400">
                    ৳{(partnerFinance?.separationSummary?.totalRiderEarnings ?? s?.riderCosts ?? 0).toFixed(2)}
                  </span>
                </div>
                <div>
                  <span className="text-[10px] text-zinc-500 block">Platform Net Profit</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">
                    ৳{(partnerFinance?.separationSummary?.platformNetProfit ?? s?.netProfit ?? 0).toFixed(2)}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* PARTNER-WISE FINANCIAL DASHBOARD */}
      {subTab === 'partners' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 text-xs">
              {[
                { key: 'restaurants', label: `Restaurants (${partnerFinance?.restaurants?.length ?? 0})` },
                { key: 'martVendors', label: `Mart Vendors (${partnerFinance?.martVendors?.length ?? 0})` },
                { key: 'riders', label: `Rider Partners (${partnerFinance?.riders?.length ?? 0})` },
              ].map((pt) => (
                <button
                  key={pt.key}
                  type="button"
                  onClick={() => setPartnerFinTab(pt.key as any)}
                  className={`px-3 py-1.5 rounded-lg font-semibold ${
                    partnerFinTab === pt.key
                      ? 'bg-zinc-900 text-white dark:bg-white dark:text-zinc-950'
                      : 'text-zinc-600 dark:text-zinc-400'
                  }`}
                >
                  {pt.label}
                </button>
              ))}
            </div>
            <span className="text-[11px] text-zinc-500">
              Decimal-safe PostgreSQL ledger · Duplicate payments & vouchers blocked
            </span>
          </div>

          <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-x-auto">
            {((partnerFinance?.[partnerFinTab] || []) as any[]).length === 0 ? (
              <div className="p-10 text-center text-xs text-zinc-500">
                No verified partners found in this category yet. Real financial profiles appear automatically when partners are onboarded.
              </div>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="bg-zinc-50 dark:bg-zinc-900 text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Partner</th>
                    <th className="py-3 px-4 font-semibold">Orders / Trips</th>
                    <th className="py-3 px-4 font-semibold">Total Sales</th>
                    <th className="py-3 px-4 font-semibold">Platform Comm.</th>
                    <th className="py-3 px-4 font-semibold">Deductions / Refunds</th>
                    <th className="py-3 px-4 font-semibold">Net Payable</th>
                    <th className="py-3 px-4 font-semibold">Pending / Paid</th>
                    <th className="py-3 px-4 font-semibold text-right">Voucher</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {((partnerFinance?.[partnerFinTab] || []) as any[]).map((p: any) => (
                    <tr key={`${p.partnerType}-${p.partnerId}`} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                      <td className="py-3 px-4">
                        <div className="font-bold text-zinc-900 dark:text-white">{p.partnerName}</div>
                        <div className="text-[11px] text-zinc-500 font-mono">
                          {p.partnerCode} · {p.status}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">{p.orderCount}</td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        {p.partnerType === 'rider' ? '—' : `৳${Number(p.totalSales).toFixed(2)}`}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-zinc-700 dark:text-zinc-300">
                        {p.partnerType === 'rider' ? '৳0.00' : `৳${Number(p.platformCommission).toFixed(2)}`}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-rose-600">
                        -৳{(Number(p.deductions) + Number(p.refundAdjustments)).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums font-bold text-zinc-900 dark:text-white">
                        ৳{Number(p.netPayable).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums">
                        <span className="text-amber-600">৳{Number(p.pendingSettlement).toFixed(2)}</span> /{' '}
                        <span className="text-emerald-600">৳{Number(p.completedSettlement).toFixed(2)}</span>
                        <div className="text-[10px] text-zinc-500">
                          Outstanding: ৳{Number(p.outstandingPayable).toFixed(2)}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right space-x-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setGenType(p.partnerType);
                            setGenPartnerId(String(p.partnerId));
                            setSubTab('vouchers');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                        >
                          Generate Voucher
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* PAYMENT VOUCHERS CENTER */}
      {subTab === 'vouchers' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Generator Form */}
          <form
            onSubmit={handleGenerateVoucher}
            className="xl:col-span-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-5 space-y-3.5 text-xs h-fit"
          >
            <div>
              <h3 className="text-sm font-bold text-zinc-900 dark:text-white flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-rose-600" /> Generate Duplicate-Proof Voucher
              </h3>
              <p className="text-[11px] text-zinc-500 mt-0.5">
                Calculates strictly from verified, unvouchered database records to prevent duplicate payouts.
              </p>
            </div>

            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Partner Category</span>
              <select
                value={genType}
                onChange={(e) => {
                  setGenType(e.target.value as any);
                  setGenPartnerId('');
                }}
                className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="rider">Rider Partner</option>
                <option value="restaurant">Restaurant Partner</option>
                <option value="mart_vendor">Mart Vendor</option>
                <option value="business_partner">Other Business Partner</option>
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Select Partner</span>
              <select
                required
                value={genPartnerId}
                onChange={(e) => setGenPartnerId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="">Choose verified partner...</option>
                {genType === 'rider' &&
                  riders.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.fullName} ({r.riderCode || `#${r.id}`})
                    </option>
                  ))}
                {genType === 'restaurant' &&
                  restaurants.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                {(genType === 'mart_vendor' || genType === 'business_partner') &&
                  martVendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.storeName} ({v.vendorCode})
                    </option>
                  ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Settlement Period Label</span>
              <input
                required
                value={genPeriod}
                onChange={(e) => setGenPeriod(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-zinc-500 font-medium">Payment Method</span>
                <select
                  value={genMethod}
                  onChange={(e) => setGenMethod(e.target.value as any)}
                  className="w-full h-9 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                >
                  <option value="bkash">bKash</option>
                  <option value="nagad">Nagad</option>
                  <option value="bank_transfer">Bank Transfer</option>
                  <option value="cash">Cash</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-zinc-500 font-medium">Payout Account</span>
                <input
                  value={genDest}
                  onChange={(e) => setGenDest(e.target.value)}
                  placeholder="Default on file"
                  className="w-full h-9 px-2.5 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
                />
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-zinc-500 font-medium">Voucher Note</span>
              <input
                value={genNotes}
                onChange={(e) => setGenNotes(e.target.value)}
                placeholder="Optional audit note"
                className="w-full h-9 px-3 rounded-lg bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800"
              />
            </label>

            <button
              type="submit"
              disabled={genBusy}
              className="w-full h-10 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700 disabled:opacity-50"
            >
              {genBusy ? 'Calculating & Generating...' : 'Generate Official Payment Voucher'}
            </button>
          </form>

          {/* Voucher List */}
          <div className="xl:col-span-8 space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={voucherTypeFilter}
                onChange={(e) => setVoucherTypeFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="all">All Partner Types</option>
                <option value="rider">Riders</option>
                <option value="restaurant">Restaurants</option>
                <option value="mart_vendor">Mart Vendors</option>
                <option value="business_partner">Business Partners</option>
              </select>
              <select
                value={voucherStatusFilter}
                onChange={(e) => setVoucherStatusFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200 dark:border-zinc-800"
              >
                <option value="all">All Voucher Statuses</option>
                <option value="pending">Pending</option>
                <option value="approved">Approved</option>
                <option value="paid">Paid</option>
                <option value="void">Void</option>
              </select>
            </div>

            <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
              {filteredVouchers.length === 0 ? (
                <div className="p-10 text-center text-xs text-zinc-500">
                  No payment vouchers generated yet. Generate a voucher from verified rider earnings or restaurant settlements on the left.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                      <tr>
                        <th className="py-3 px-4 font-semibold">Voucher & Ref</th>
                        <th className="py-3 px-4 font-semibold">Partner & Period</th>
                        <th className="py-3 px-4 font-semibold">Net Payable</th>
                        <th className="py-3 px-4 font-semibold">Status</th>
                        <th className="py-3 px-4 font-semibold text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                      {filteredVouchers.map((v) => (
                        <tr key={v.id} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                          <td className="py-3 px-4 font-mono">
                            <div className="font-bold text-zinc-900 dark:text-white">{v.voucherNumber}</div>
                            <div className="text-[11px] text-zinc-500">{v.paymentReference}</div>
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-semibold text-zinc-900 dark:text-white">{v.partnerName}</div>
                            <div className="text-[11px] text-zinc-500 uppercase">
                              {v.partnerType.replace(/_/g, ' ')} · {v.periodLabel} · {v.paymentMethod}
                            </div>
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums font-bold text-zinc-900 dark:text-white">
                            ৳{Number(v.netPayableAmount).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 uppercase font-semibold">{v.status}</td>
                          <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => setPrintVoucher(v)}
                              className="px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 font-semibold"
                            >
                              View / Print
                            </button>
                            {v.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() => handleVoucherStatus(v, 'approved')}
                                className="px-2 py-1 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 font-semibold"
                              >
                                Approve
                              </button>
                            )}
                            {(v.status === 'pending' || v.status === 'approved') && (
                              <button
                                type="button"
                                onClick={() => handleVoucherStatus(v, 'paid')}
                                className="px-2 py-1 rounded-lg bg-emerald-600 text-white font-semibold"
                              >
                                Mark Paid
                              </button>
                            )}
                            {v.status !== 'paid' && v.status !== 'void' && (
                              <button
                                type="button"
                                onClick={() => handleVoucherStatus(v, 'void')}
                                className="px-2 py-1 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 dark:text-rose-400 font-semibold"
                              >
                                Void
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* REFUNDS */}
      {subTab === 'refunds' && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          {(ledgerData?.refunds || []).length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">No customer refund requests recorded.</div>
          ) : (
            <div className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {(ledgerData?.refunds || []).map((rf) => (
                <div key={rf.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <p className="font-bold text-zinc-900 dark:text-white">
                      Refund #{rf.id} · Order #{rf.orderId} · <span className="font-mono">৳{rf.amount}</span>
                    </p>
                    <p className="text-zinc-500 mt-0.5">{rf.reason} · Status: <strong className="uppercase">{rf.status}</strong></p>
                  </div>
                  {rf.status === 'pending' && (
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleRefundDecision(rf.id, 'approved')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold"
                      >
                        Approve & Credit Wallet
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRefundDecision(rf.id, 'rejected')}
                        className="px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-600 font-semibold"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TRANSACTIONS LEDGER */}
      {subTab === 'ledger' && (
        <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 overflow-hidden">
          {loading ? (
            <div className="p-10 text-center text-xs text-zinc-500">Loading financial ledger...</div>
          ) : (ledgerData?.transactions || []).length === 0 ? (
            <div className="p-10 text-center text-xs text-zinc-500">No financial transactions match the selected filters.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="py-3 px-4 font-semibold">Reference</th>
                    <th className="py-3 px-4 font-semibold">Type</th>
                    <th className="py-3 px-4 font-semibold">Description</th>
                    <th className="py-3 px-4 font-semibold">Direction</th>
                    <th className="py-3 px-4 font-semibold text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {(ledgerData?.transactions || []).map((tx) => (
                    <tr key={tx.id}>
                      <td className="py-2.5 px-4 font-mono text-[11px]">{tx.transactionRef}</td>
                      <td className="py-2.5 px-4 uppercase font-semibold">{String(tx.entryType).replace(/_/g, ' ')}</td>
                      <td className="py-2.5 px-4 text-zinc-600 dark:text-zinc-400">{tx.description}</td>
                      <td className="py-2.5 px-4 uppercase">{tx.direction}</td>
                      <td className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${tx.direction === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {tx.direction === 'credit' ? '+' : '-'}৳{Number(tx.amount).toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* OFFICIAL VOUCHER RECEIPT MODAL */}
      {printVoucher && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 p-6 space-y-4">
            <div className="flex items-start justify-between border-b border-zinc-200 dark:border-zinc-800 pb-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600">
                  Food Express — Official Payment Voucher
                </p>
                <h3 className="text-lg font-extrabold font-mono text-zinc-900 dark:text-white mt-0.5">
                  {printVoucher.voucherNumber}
                </h3>
                <p className="text-xs text-zinc-500">Ref: {printVoucher.paymentReference}</p>
              </div>
              <button type="button" onClick={() => setPrintVoucher(null)}>
                <X className="w-4 h-4 text-zinc-500" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-zinc-500">Payee</span>
                <p className="font-bold text-zinc-900 dark:text-white">{printVoucher.partnerName}</p>
              </div>
              <div>
                <span className="text-zinc-500">Period & Status</span>
                <p className="font-bold uppercase text-zinc-900 dark:text-white">
                  {printVoucher.periodLabel} · {printVoucher.status}
                </p>
              </div>
              <div>
                <span className="text-zinc-500">Payment Method</span>
                <p className="font-semibold uppercase text-zinc-900 dark:text-white">{printVoucher.paymentMethod.replace(/_/g, ' ')}</p>
              </div>
              <div>
                <span className="text-zinc-500">Payout Account</span>
                <p className="font-mono text-zinc-900 dark:text-white">{printVoucher.payoutDestination || 'On File'}</p>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3.5 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-zinc-500">Gross / Delivery Payments</span>
                <span className="font-mono tabular-nums">৳{Number(printVoucher.grossAmount).toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Incentives, Bonuses & Tips</span>
                <span className="font-mono tabular-nums">
                  ৳{(Number(printVoucher.incentivesAndBonuses) + Number(printVoucher.tipsAmount)).toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Adjustments</span>
                <span className="font-mono tabular-nums">৳{Number(printVoucher.adjustmentsAmount).toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-rose-600">
                <span>Commission & Penalties</span>
                <span className="font-mono tabular-nums">
                  -৳{(Number(printVoucher.commissionAmount) + Number(printVoucher.deductionsAndPenalties)).toFixed(2)}
                </span>
              </div>
              <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 flex justify-between text-sm font-extrabold text-zinc-900 dark:text-white">
                <span>Net Payable</span>
                <span className="font-mono tabular-nums">৳{Number(printVoucher.netPayableAmount).toFixed(2)}</span>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2">
              <button
                type="button"
                onClick={() => downloadVoucherText(printVoucher)}
                className="px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" /> Download Voucher
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3.5 py-2 rounded-lg bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print Voucher
              </button>
              {printVoucher.status !== 'paid' && printVoucher.status !== 'void' && (
                <button
                  type="button"
                  onClick={async () => {
                    await handleVoucherStatus(printVoucher, 'paid');
                    setPrintVoucher(null);
                  }}
                  className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Mark Paid
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
