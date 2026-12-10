import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Filter,
  History,
  MapPin,
  MessageSquare,
  Pencil,
  Receipt,
  RotateCcw,
  Search,
  Star,
  Truck,
  X,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { OrderRecord, OrderStatus } from '../../types';

interface OrderHistoryProps {
  orders: OrderRecord[];
  onRefreshOrders: () => Promise<void>;
  onRefreshCatalog?: () => Promise<void>;
  onReorder: (order: OrderRecord) => void;
  onInspectOrder: (orderId: number) => void;
  onOpenSupportForOrder: (order: OrderRecord) => void;
  onBrowseRestaurants: () => void;
  isAuthenticated: boolean;
  onRequireAuth: () => void;
}

type OrderStatusFilter = 'all' | 'completed' | 'in_progress' | 'cancelled';
type FeedbackFilter = 'all' | 'reviewed' | 'needs_feedback';
type SortOption = 'newest' | 'status' | 'highest' | 'lowest';

interface ReviewDraft {
  rating: number;
  riderRating: number;
  comment: string;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Poor',
  2: 'Fair',
  3: 'Good',
  4: 'Very Good',
  5: 'Excellent',
};

const CANCELLED_STATUSES = new Set<OrderStatus>([
  'cancelled',
  'customer_cancelled',
  'admin_cancelled',
  'restaurant_rejected',
  'delivery_failed',
  'refund_requested',
  'refund_processing',
  'refunded',
]);

function getOrderStatusGroup(status: OrderStatus): Exclude<OrderStatusFilter, 'all'> {
  if (status === 'delivered') return 'completed';
  if (CANCELLED_STATUSES.has(status)) return 'cancelled';
  return 'in_progress';
}

function getStatusRank(status: OrderStatus): number {
  const group = getOrderStatusGroup(status);
  if (group === 'in_progress') return 0;
  if (group === 'completed') return 1;
  return 2;
}

function formatStatusLabel(status: OrderStatus): string {
  const labels: Record<OrderStatus, string> = {
    placed: 'Order Placed',
    confirmed: 'Confirmed',
    preparing: 'Preparing',
    ready: 'Ready for Pickup',
    rider_assigned: 'Rider Assigned',
    rider_accepted: 'Rider Accepted',
    picked_up: 'Picked Up',
    on_the_way: 'On the Way',
    delivered: 'Delivered',
    restaurant_rejected: 'Restaurant Rejected',
    customer_cancelled: 'Cancelled by You',
    admin_cancelled: 'Cancelled by Admin',
    rider_rejected: 'Reassigning Rider',
    delivery_failed: 'Delivery Failed',
    refund_requested: 'Refund Requested',
    refund_processing: 'Refund Processing',
    refunded: 'Refunded',
    cancelled: 'Cancelled',
  };
  return labels[status] || status.replace(/_/g, ' ');
}

function formatOrderDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getOrderTimestamp(order: OrderRecord): string {
  const group = getOrderStatusGroup(order.status);
  if (group === 'completed') {
    const deliveredStep = [...order.statusHistory]
      .reverse()
      .find((step) => step.status === 'delivered');
    return `Delivered ${formatOrderDate(deliveredStep?.createdAt || order.updatedAt || order.createdAt)}`;
  }
  if (group === 'cancelled') {
    return `Updated ${formatOrderDate(order.updatedAt || order.createdAt)}`;
  }
  return `Placed ${formatOrderDate(order.createdAt)}`;
}

const StarDisplay: React.FC<{ value: number; size?: 'sm' | 'md' }> = ({ value, size = 'sm' }) => {
  const cls = size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((star) => (
        <Star
          key={star}
          className={`${cls} ${
            star <= value
              ? 'text-amber-500 fill-amber-500'
              : 'text-zinc-300 dark:text-zinc-700'
          }`}
        />
      ))}
    </span>
  );
};

const StarRatingInput: React.FC<{
  label: string;
  value: number;
  onChange: (val: number) => void;
  showDescriptor?: boolean;
}> = ({ label, value, onChange, showDescriptor = false }) => {
  const [hovered, setHovered] = useState<number | null>(null);
  const displayValue = hovered ?? value;

  return (
    <div className="flex flex-wrap items-center justify-between sm:justify-start gap-2.5">
      <span className="text-xs font-medium text-zinc-600 dark:text-zinc-400 whitespace-nowrap">
        {label}
      </span>
      <div
        className="flex items-center gap-0.5"
        role="radiogroup"
        aria-label={label}
        onMouseLeave={() => setHovered(null)}
      >
        {[1, 2, 3, 4, 5].map((star) => {
          const active = star <= displayValue;
          return (
            <button
              key={star}
              type="button"
              role="radio"
              aria-checked={star === value}
              aria-label={`Rate ${star} out of 5 stars (${RATING_LABELS[star]})`}
              onMouseEnter={() => setHovered(star)}
              onClick={() => onChange(star)}
              className="p-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E21B70] transition-transform hover:scale-110"
            >
              <Star
                className={`w-4 h-4 transition-colors ${
                  active
                    ? 'text-amber-500 fill-amber-500'
                    : 'text-zinc-300 dark:text-zinc-700'
                }`}
              />
            </button>
          );
        })}
        <span className="ml-1.5 text-xs font-mono tabular-nums font-semibold text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
          {displayValue > 0 ? `${displayValue}.0` : 'Select'}
        </span>
        {showDescriptor && displayValue > 0 && (
          <span className="text-xs text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
            · {RATING_LABELS[displayValue]}
          </span>
        )}
      </div>
    </div>
  );
};

export const OrderHistory: React.FC<OrderHistoryProps> = ({
  orders,
  onRefreshOrders,
  onRefreshCatalog,
  onReorder,
  onInspectOrder,
  onOpenSupportForOrder,
  onBrowseRestaurants,
  isAuthenticated,
  onRequireAuth,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>('all');
  const [feedbackFilter, setFeedbackFilter] = useState<FeedbackFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('newest');
  const [expandedOrderIds, setExpandedOrderIds] = useState<Record<number, boolean>>({});

  // Independent per-order star-rating & text-review draft state
  const [draftsByOrderId, setDraftsByOrderId] = useState<Record<number, ReviewDraft>>({});
  const [editingOrderIds, setEditingOrderIds] = useState<Record<number, boolean>>({});
  const [submittingOrderId, setSubmittingOrderId] = useState<number | null>(null);
  const [errorByOrderId, setErrorByOrderId] = useState<Record<number, string>>({});
  const [savedNoticeByOrderId, setSavedNoticeByOrderId] = useState<Record<number, string>>({});

  const summary = useMemo(() => {
    let completedCount = 0;
    let inProgressCount = 0;
    let cancelledCount = 0;
    let totalSpent = 0;
    let totalItemsCount = 0;

    for (const ord of orders) {
      const group = getOrderStatusGroup(ord.status);
      if (group === 'completed') completedCount += 1;
      else if (group === 'in_progress') inProgressCount += 1;
      else cancelledCount += 1;

      if (group !== 'cancelled') {
        totalSpent += Number(ord.totalAmount || 0);
      }
      totalItemsCount += ord.items.reduce((itemSum, i) => itemSum + i.quantity, 0);
    }

    const completedOrders = orders.filter((ord) => ord.status === 'delivered');
    const reviewedOrders = completedOrders.filter((ord) => Boolean(ord.review));
    const avgFoodRating =
      reviewedOrders.length > 0
        ? reviewedOrders.reduce((sum, ord) => sum + (ord.review?.rating ?? 0), 0) /
          reviewedOrders.length
        : null;
    const riderRated = reviewedOrders.filter((ord) => ord.review?.riderRating != null);
    const avgDeliveryRating =
      riderRated.length > 0
        ? riderRated.reduce((sum, ord) => sum + (ord.review?.riderRating ?? 0), 0) /
          riderRated.length
        : null;

    return {
      totalCount: orders.length,
      completedCount,
      inProgressCount,
      cancelledCount,
      totalSpent,
      totalItemsCount,
      reviewedCount: reviewedOrders.length,
      avgFoodRating,
      avgDeliveryRating,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = orders.filter((ord) => {
      const group = getOrderStatusGroup(ord.status);
      if (statusFilter !== 'all' && group !== statusFilter) return false;

      if (feedbackFilter === 'reviewed' && !ord.review) return false;
      if (feedbackFilter === 'needs_feedback' && (group !== 'completed' || ord.review)) {
        return false;
      }

      if (!q) return true;
      const matchesRest = (ord.restaurantName || '').toLowerCase().includes(q);
      const matchesNum = ord.orderNumber.toLowerCase().includes(q);
      const matchesAddr = ord.deliveryAddress.toLowerCase().includes(q);
      const matchesStatus = formatStatusLabel(ord.status).toLowerCase().includes(q);
      const matchesItem = ord.items.some((i) => i.itemName.toLowerCase().includes(q));
      const matchesComment = (ord.review?.comment || '').toLowerCase().includes(q);
      return (
        matchesRest ||
        matchesNum ||
        matchesAddr ||
        matchesStatus ||
        matchesItem ||
        matchesComment
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'status') {
        const rankDiff = getStatusRank(a.status) - getStatusRank(b.status);
        if (rankDiff !== 0) return rankDiff;
      }
      if (sortBy === 'highest') return b.totalAmount - a.totalAmount;
      if (sortBy === 'lowest') return a.totalAmount - b.totalAmount;
      return (
        new Date(b.updatedAt || b.createdAt).getTime() -
        new Date(a.updatedAt || a.createdAt).getTime()
      );
    });
  }, [orders, searchQuery, statusFilter, feedbackFilter, sortBy]);

  const getDraft = (order: OrderRecord): ReviewDraft => {
    const existingDraft = draftsByOrderId[order.id];
    if (existingDraft) return existingDraft;
    if (order.review) {
      return {
        rating: order.review.rating,
        riderRating: order.review.riderRating ?? 5,
        comment: order.review.comment,
      };
    }
    return { rating: 0, riderRating: 5, comment: '' };
  };

  const updateDraft = (order: OrderRecord, patch: Partial<ReviewDraft>) => {
    setDraftsByOrderId((prev) => ({
      ...prev,
      [order.id]: { ...getDraft(order), ...patch },
    }));
    if (errorByOrderId[order.id]) {
      setErrorByOrderId((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });
    }
  };

  const toggleExpand = (orderId: number) => {
    setExpandedOrderIds((prev) => ({ ...prev, [orderId]: !prev[orderId] }));
  };

  const startEditingReview = (order: OrderRecord) => {
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }
    setDraftsByOrderId((prev) => ({
      ...prev,
      [order.id]: {
        rating: order.review?.rating ?? 5,
        riderRating: order.review?.riderRating ?? 5,
        comment: order.review?.comment ?? '',
      },
    }));
    setEditingOrderIds((prev) => ({ ...prev, [order.id]: true }));
    setErrorByOrderId((prev) => {
      const next = { ...prev };
      delete next[order.id];
      return next;
    });
  };

  const cancelEditingReview = (orderId: number) => {
    setEditingOrderIds((prev) => ({ ...prev, [orderId]: false }));
    setErrorByOrderId((prev) => {
      const next = { ...prev };
      delete next[orderId];
      return next;
    });
  };

  const handleSubmitReview = async (e: React.FormEvent, order: OrderRecord) => {
    e.preventDefault();
    if (!isAuthenticated) {
      onRequireAuth();
      return;
    }

    const draft = getDraft(order);
    if (draft.rating < 1 || draft.rating > 5) {
      setErrorByOrderId((prev) => ({
        ...prev,
        [order.id]: `Please choose a 1 to 5 star rating for ${order.restaurantName || 'this restaurant'}.`,
      }));
      return;
    }

    const trimmedComment = draft.comment.trim();
    if (trimmedComment.length < 3) {
      setErrorByOrderId((prev) => ({
        ...prev,
        [order.id]: 'Please write a short text review (at least 3 characters).',
      }));
      return;
    }

    setSubmittingOrderId(order.id);
    setErrorByOrderId((prev) => {
      const next = { ...prev };
      delete next[order.id];
      return next;
    });

    try {
      const res = await apiFetch<{
        restaurantRating?: number;
        restaurantReviewCount?: number;
        updated?: boolean;
      }>('/api/reviews', {
        method: 'POST',
        body: JSON.stringify({
          restaurantId: order.restaurantId,
          orderId: order.id,
          riderId: order.riderId ?? undefined,
          rating: draft.rating,
          riderRating: order.riderId ? draft.riderRating : undefined,
          comment: trimmedComment,
        }),
      });

      setEditingOrderIds((prev) => ({ ...prev, [order.id]: false }));
      setDraftsByOrderId((prev) => {
        const next = { ...prev };
        delete next[order.id];
        return next;
      });

      const restLabel = order.restaurantName || 'the restaurant';
      const ratingNote =
        res.restaurantRating != null
          ? ` (${restLabel} is now rated ${res.restaurantRating.toFixed(1)} ★)`
          : '';
      setSavedNoticeByOrderId((prev) => ({
        ...prev,
        [order.id]: res.updated
          ? `Your review for ${restLabel} was updated${ratingNote}.`
          : `Review saved and linked to ${restLabel}${ratingNote}.`,
      }));

      await Promise.all([
        onRefreshOrders(),
        onRefreshCatalog ? onRefreshCatalog() : Promise.resolve(),
      ]);
    } catch (err: any) {
      setErrorByOrderId((prev) => ({
        ...prev,
        [order.id]: err?.message || 'Unable to submit your review right now.',
      }));
    } finally {
      setSubmittingOrderId(null);
    }
  };

  if (orders.length === 0) {
    return (
      <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 px-6 py-14 text-center max-w-2xl mx-auto">
        <History className="w-9 h-9 text-zinc-400 dark:text-zinc-500 mx-auto mb-3.5" />
        <h2 className="text-xl font-bold text-zinc-900 dark:text-zinc-100">
          No orders in your history yet
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400 mt-2 max-w-md mx-auto leading-relaxed">
          {isAuthenticated
            ? 'Your in-progress, completed, and cancelled orders will appear here with itemized receipts, total cost breakdowns, and restaurant rating forms.'
            : 'Sign in to view your order history, filter by delivery status, and rate completed restaurant orders.'}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          {!isAuthenticated && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="px-5 py-2.5 rounded-lg bg-[#E21B70] hover:bg-[#c81662] text-white text-sm font-semibold transition-colors whitespace-nowrap"
            >
              Sign In
            </button>
          )}
          <button
            type="button"
            onClick={onBrowseRestaurants}
            className={`px-5 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
              isAuthenticated
                ? 'bg-[#E21B70] hover:bg-[#c81662] text-white'
                : 'border border-zinc-300 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800'
            }`}
          >
            Browse Restaurants
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Quiet Editorial Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Orders</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
            {summary.totalCount}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 font-mono tabular-nums">
            {summary.completedCount} completed · {summary.inProgressCount} active ·{' '}
            {summary.cancelledCount} cancelled
          </p>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Total Spent</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
            ৳{Math.round(summary.totalSpent).toLocaleString()}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 font-mono tabular-nums">
            {summary.totalItemsCount} items ordered
          </p>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Restaurant Reviews</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
            {summary.reviewedCount} / {summary.completedCount}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
            Completed orders rated
          </p>
        </div>

        <div className="bg-white dark:bg-zinc-900 rounded-xl border border-zinc-200 dark:border-zinc-800 p-4">
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Average Rating Given</p>
          <p className="text-2xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100 mt-1">
            {summary.avgFoodRating !== null ? `${summary.avgFoodRating.toFixed(1)} ★` : '—'}
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 font-mono tabular-nums">
            {summary.avgDeliveryRating !== null
              ? `Delivery avg ${summary.avgDeliveryRating.toFixed(1)} ★`
              : 'Rate any completed order'}
          </p>
        </div>
      </div>

      {/* Search, Status Filtering Dropdown, Feedback Filter & Sort Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search by restaurant, dish, order number, or status..."
            className="w-full h-10 pl-10 pr-9 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#E21B70]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 p-1"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Primary Order Status Filtering Dropdown */}
          <div className="relative inline-flex items-center">
            <Filter className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400 absolute left-3 pointer-events-none" />
            <label htmlFor="order-history-status-filter" className="sr-only">
              Filter orders by status
            </label>
            <select
              id="order-history-status-filter"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as OrderStatusFilter)}
              aria-label="Filter orders by status"
              className="h-10 pl-8 pr-8 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-semibold text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-[#E21B70] cursor-pointer"
            >
              <option value="all">All Statuses ({summary.totalCount})</option>
              <option value="completed">Completed ({summary.completedCount})</option>
              <option value="in_progress">In Progress ({summary.inProgressCount})</option>
              <option value="cancelled">Cancelled ({summary.cancelledCount})</option>
            </select>
          </div>

          {/* Interactive Review Filter Segmented Control */}
          <div
            role="group"
            aria-label="Filter order history by review status"
            className="inline-flex items-center p-1 rounded-lg bg-zinc-100 dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800"
          >
            {(
              [
                { id: 'all', label: 'All Reviews' },
                { id: 'reviewed', label: `Reviewed (${summary.reviewedCount})` },
                {
                  id: 'needs_feedback',
                  label: `Needs Review (${Math.max(0, summary.completedCount - summary.reviewedCount)})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFeedbackFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  feedbackFilter === tab.id
                    ? 'bg-white dark:bg-zinc-800 text-zinc-900 dark:text-white shadow-xs'
                    : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Sort Dropdown */}
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortOption)}
            aria-label="Sort orders"
            className="h-10 px-3 rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none focus:border-[#E21B70] cursor-pointer"
          >
            <option value="newest">Sort: Most Recent</option>
            <option value="status">Sort: Order Status</option>
            <option value="highest">Sort: Highest Total</option>
            <option value="lowest">Sort: Lowest Total</option>
          </select>
        </div>
      </div>

      {/* Filtered Empty State */}
      {filteredOrders.length === 0 ? (
        <div className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            No orders match your current filter
          </p>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {statusFilter !== 'all'
              ? `You currently have no ${
                  statusFilter === 'completed'
                    ? 'completed'
                    : statusFilter === 'in_progress'
                    ? 'in-progress'
                    : 'cancelled'
                } orders matching these criteria.`
              : 'Try clearing your search term or switching back to all statuses.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setStatusFilter('all');
              setFeedbackFilter('all');
            }}
            className="px-4 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors"
          >
            Reset Filters
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredOrders.map((order) => {
            const group = getOrderStatusGroup(order.status);
            const isCompleted = group === 'completed';
            const isInProgress = group === 'in_progress';
            const isCancelled = group === 'cancelled';
            const isExpanded = Boolean(expandedOrderIds[order.id]);
            const totalUnits = order.items.reduce((sum, i) => sum + i.quantity, 0);
            const orderTimestamp = getOrderTimestamp(order);
            const review = order.review ?? null;
            const isEditing = Boolean(editingOrderIds[order.id]);
            const showForm = isCompleted && (!review || isEditing);
            const draft = getDraft(order);
            const isSubmitting = submittingOrderId === order.id;
            const orderError = errorByOrderId[order.id];
            const orderSavedNotice = savedNoticeByOrderId[order.id];

            const statusColorClass = isCompleted
              ? 'text-emerald-700 dark:text-emerald-400'
              : isInProgress
              ? 'text-[#E21B70] dark:text-rose-400'
              : 'text-red-600 dark:text-red-400';

            const statusCategoryLabel = isCompleted
              ? 'Completed'
              : isInProgress
              ? `In Progress · ${formatStatusLabel(order.status)}`
              : `Cancelled · ${formatStatusLabel(order.status)}`;

            return (
              <article
                key={order.id}
                className="bg-white dark:bg-zinc-900 rounded-2xl border border-zinc-200 dark:border-zinc-800 overflow-hidden transition-colors"
              >
                <div className="p-5 sm:p-6 space-y-5">
                  {/* Top Order Summary Header */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-100 truncate">
                        {order.restaurantName || 'Partner Kitchen'}
                      </h3>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className={`font-semibold ${statusColorClass}`}>
                          {statusCategoryLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-zinc-700 dark:text-zinc-300">
                          {order.orderNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{orderTimestamp}</span>
                        <span aria-hidden="true">·</span>
                        <span className="uppercase">{order.paymentMethod}</span>
                        <span aria-hidden="true">·</span>
                        <span className="capitalize">{order.paymentStatus}</span>
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-baseline sm:items-end justify-between gap-1 shrink-0">
                      <span className="text-xs text-zinc-500 dark:text-zinc-400">Total Cost</span>
                      <span className="text-xl font-bold font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                        ৳{Math.round(order.totalAmount).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Two-Column Content: Items Left + Status-Specific Right Column */}
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pt-4 border-t border-zinc-100 dark:border-zinc-800/80">
                    {/* Left: Ordered Items & Delivery Address */}
                    <div className="lg:col-span-6 space-y-3">
                      <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                        Items Ordered ({totalUnits})
                      </p>
                      <ul className="space-y-1.5">
                        {(isExpanded ? order.items : order.items.slice(0, 4)).map((item) => (
                          <li
                            key={item.id}
                            className="flex items-start justify-between gap-4 text-sm"
                          >
                            <div className="min-w-0">
                              <span className="font-medium text-zinc-900 dark:text-zinc-100">
                                {item.quantity}× {item.itemName}
                              </span>
                              {item.variantName && (
                                <span className="text-xs text-zinc-500 dark:text-zinc-400 ml-1.5">
                                  ({item.variantName})
                                </span>
                              )}
                              {isExpanded && item.addonsJson?.length > 0 && (
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5">
                                  Add-ons: {item.addonsJson.map((a) => a.name).join(', ')}
                                </p>
                              )}
                              {isExpanded && item.specialInstructions && (
                                <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-0.5 italic">
                                  Note: {item.specialInstructions}
                                </p>
                              )}
                            </div>
                            <span className="font-mono tabular-nums text-zinc-700 dark:text-zinc-300 shrink-0">
                              ৳{Math.round(item.totalPrice).toLocaleString()}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {!isExpanded && order.items.length > 4 && (
                        <button
                          type="button"
                          onClick={() => toggleExpand(order.id)}
                          className="text-xs font-semibold text-[#E21B70] hover:underline"
                        >
                          +{order.items.length - 4} more item
                          {order.items.length - 4 === 1 ? '' : 's'}
                        </button>
                      )}

                      <div className="pt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500 dark:text-zinc-400">
                        <span className="inline-flex items-center gap-1 min-w-0">
                          <MapPin className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                          <span className="truncate max-w-[260px]">{order.deliveryAddress}</span>
                        </span>
                        {order.rider && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              Rider: {order.rider.fullName} ({order.rider.vehicleType})
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Right: Completed Review Form / In-Progress Live Status / Cancelled Details */}
                    <div className="lg:col-span-6 lg:pl-6 lg:border-l lg:border-zinc-100 dark:lg:border-zinc-800/80 space-y-3">
                      {isCompleted && (
                        <>
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                              {showForm
                                ? isEditing
                                  ? `Update Review for ${order.restaurantName || 'Restaurant'}`
                                  : `Rate & Review ${order.restaurantName || 'Restaurant'}`
                                : 'Published Restaurant & Delivery Feedback'}
                            </p>
                            {review && !isEditing && (
                              <button
                                type="button"
                                onClick={() => startEditingReview(order)}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-[#E21B70] transition-colors whitespace-nowrap"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit Review
                              </button>
                            )}
                          </div>

                          {orderSavedNotice && (
                            <div className="flex items-center justify-between gap-2 text-xs text-emerald-700 dark:text-emerald-400 py-1">
                              <span className="inline-flex items-center gap-1.5 font-medium">
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                {orderSavedNotice}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setSavedNoticeByOrderId((prev) => {
                                    const next = { ...prev };
                                    delete next[order.id];
                                    return next;
                                  })
                                }
                                aria-label="Dismiss confirmation"
                                className="p-0.5 hover:opacity-75"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}

                          {showForm ? (
                            <form
                              onSubmit={(e) => handleSubmitReview(e, order)}
                              className="space-y-3"
                              noValidate
                            >
                              <div className="space-y-2">
                                <StarRatingInput
                                  label="Restaurant Rating"
                                  value={draft.rating}
                                  onChange={(val) => updateDraft(order, { rating: val })}
                                  showDescriptor
                                />
                                {order.riderId && (
                                  <StarRatingInput
                                    label={`Delivery (${order.rider?.fullName || 'Rider'})`}
                                    value={draft.riderRating}
                                    onChange={(val) => updateDraft(order, { riderRating: val })}
                                  />
                                )}
                              </div>

                              <div className="space-y-1">
                                <label
                                  htmlFor={`order-review-text-${order.id}`}
                                  className="sr-only"
                                >
                                  Write a review for {order.restaurantName || 'this restaurant'}
                                </label>
                                <textarea
                                  id={`order-review-text-${order.id}`}
                                  rows={2}
                                  maxLength={500}
                                  value={draft.comment}
                                  onChange={(e) => updateDraft(order, { comment: e.target.value })}
                                  placeholder={`Share your feedback on food taste, packaging, and delivery from ${
                                    order.restaurantName || 'this restaurant'
                                  }...`}
                                  className="w-full rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 py-2 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-[#E21B70]"
                                />
                                <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                                  <span>
                                    Saved directly to {order.restaurantName || 'restaurant'} profile
                                  </span>
                                  <span className="font-mono tabular-nums">
                                    {draft.comment.length}/500
                                  </span>
                                </div>
                              </div>

                              {orderError && (
                                <p
                                  role="alert"
                                  className="text-xs font-medium text-red-600 dark:text-red-400"
                                >
                                  {orderError}
                                </p>
                              )}

                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <button
                                  type="submit"
                                  disabled={isSubmitting}
                                  className="px-4 py-2 rounded-lg bg-[#E21B70] hover:bg-[#c81662] disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap"
                                >
                                  {isSubmitting
                                    ? 'Saving Review...'
                                    : isEditing
                                    ? 'Update Review'
                                    : 'Submit Review'}
                                </button>
                                {isEditing && (
                                  <button
                                    type="button"
                                    onClick={() => cancelEditingReview(order.id)}
                                    className="px-3.5 py-2 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs font-semibold text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap"
                                  >
                                    Cancel
                                  </button>
                                )}
                              </div>
                            </form>
                          ) : (
                            review && (
                              <div className="space-y-2">
                                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                                  <span className="inline-flex items-center gap-1.5 font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                                    <StarDisplay value={review.rating} />
                                    <span>{review.rating}.0</span>
                                    <span className="font-sans font-normal text-zinc-500 dark:text-zinc-400">
                                      ({RATING_LABELS[review.rating] || 'Rated'})
                                    </span>
                                  </span>
                                  {review.riderRating != null && (
                                    <>
                                      <span
                                        className="text-zinc-300 dark:text-zinc-700"
                                        aria-hidden="true"
                                      >
                                        ·
                                      </span>
                                      <span className="inline-flex items-center gap-1 font-semibold text-zinc-900 dark:text-zinc-100 font-mono tabular-nums">
                                        <Truck className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" />
                                        Delivery {review.riderRating}.0 ★
                                      </span>
                                    </>
                                  )}
                                </div>

                                <p className="text-sm text-zinc-700 dark:text-zinc-300 leading-relaxed">
                                  “{review.comment}”
                                </p>

                                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                  Associated with {order.restaurantName || 'restaurant'} · Reviewed{' '}
                                  {formatOrderDate(review.createdAt)}
                                </p>
                              </div>
                            )
                          )}
                        </>
                      )}

                      {isInProgress && (
                        <div className="space-y-3">
                          <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                            Live Delivery Progress
                          </p>
                          <div className="space-y-1.5">
                            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-2">
                              <Clock className="w-4 h-4 text-[#E21B70] shrink-0" />
                              {formatStatusLabel(order.status)}
                              {order.estimatedArrivalMins > 0 && (
                                <span className="font-mono tabular-nums text-xs font-normal text-zinc-500 dark:text-zinc-400">
                                  · Est. {order.estimatedArrivalMins} min
                                </span>
                              )}
                            </p>
                            {order.deliveryOtp && (
                              <p className="text-xs text-zinc-600 dark:text-zinc-400">
                                Delivery OTP:{' '}
                                <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100">
                                  {order.deliveryOtp}
                                </span>
                              </p>
                            )}
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                              Star rating and text review will unlock automatically as soon as your
                              order is delivered.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onInspectOrder(order.id)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#E21B70] hover:bg-[#c81662] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            Track Live Order
                          </button>
                        </div>
                      )}

                      {isCancelled && (
                        <div className="space-y-2.5">
                          <p className="text-xs font-semibold text-zinc-500 dark:text-zinc-400">
                            Cancellation & Refund Status
                          </p>
                          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100 inline-flex items-center gap-2">
                            <XCircle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
                            {formatStatusLabel(order.status)}
                          </p>
                          {order.cancelReason ? (
                            <p className="text-xs text-zinc-600 dark:text-zinc-400 leading-relaxed">
                              Reason: {order.cancelReason}
                            </p>
                          ) : (
                            <p className="text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                              This order was not completed. Need help with a refund or reordering?
                              Contact Customer Support below.
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Expanded Full Receipt & Cost Breakdown */}
                  {isExpanded && (
                    <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800/80 grid grid-cols-1 md:grid-cols-12 gap-5">
                      <div className="md:col-span-6 space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                          Delivery Summary
                        </p>
                        <p>
                          Destination:{' '}
                          <span className="text-zinc-800 dark:text-zinc-200">
                            {order.deliveryAddress}
                            {order.deliveryArea ? `, ${order.deliveryArea}` : ''}
                          </span>
                        </p>
                        {order.roadDistanceKm != null && Number(order.roadDistanceKm) > 0 && (
                          <p>
                            Road Distance:{' '}
                            <span className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                              {Number(order.roadDistanceKm).toFixed(2)} km
                            </span>
                          </p>
                        )}
                        {order.deliveryInstructions && (
                          <p>
                            Instructions:{' '}
                            <span className="text-zinc-800 dark:text-zinc-200">
                              {order.deliveryInstructions}
                            </span>
                          </p>
                        )}
                        {order.payment?.transactionRef && (
                          <p>
                            Transaction Ref:{' '}
                            <span className="font-mono text-zinc-800 dark:text-zinc-200">
                              {order.payment.transactionRef}
                            </span>
                          </p>
                        )}
                      </div>

                      <div className="md:col-span-6 space-y-1.5 text-xs text-zinc-600 dark:text-zinc-400">
                        <p className="font-semibold text-zinc-900 dark:text-zinc-100 mb-2">
                          Cost Breakdown
                        </p>
                        <div className="flex justify-between">
                          <span>Items Subtotal</span>
                          <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                            ৳{Math.round(order.subtotal).toLocaleString()}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>Delivery Fee</span>
                          <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                            {order.deliveryFee > 0 ? `৳${Math.round(order.deliveryFee)}` : 'Free'}
                          </span>
                        </div>
                        {order.serviceFee > 0 && (
                          <div className="flex justify-between">
                            <span>Service Fee</span>
                            <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                              ৳{Math.round(order.serviceFee)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between">
                          <span>VAT / Tax</span>
                          <span className="font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                            ৳{Math.round(order.taxAmount)}
                          </span>
                        </div>
                        {order.discountAmount > 0 && (
                          <div className="flex justify-between text-emerald-700 dark:text-emerald-400 font-medium">
                            <span>
                              Discount{order.couponCode ? ` (${order.couponCode})` : ''}
                            </span>
                            <span className="font-mono tabular-nums">
                              -৳{Math.round(order.discountAmount)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between text-sm font-bold text-zinc-900 dark:text-zinc-100 pt-2 border-t border-zinc-200/70 dark:border-zinc-800">
                          <span>{isCancelled ? 'Order Total' : 'Total Paid'}</span>
                          <span className="font-mono tabular-nums">
                            ৳{Math.round(order.totalAmount).toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Footer Action Bar */}
                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800/80 flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onReorder(order)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-zinc-900 hover:bg-zinc-800 dark:bg-white dark:hover:bg-zinc-200 text-white dark:text-zinc-950 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        Reorder Items
                      </button>
                      <button
                        type="button"
                        onClick={() => onInspectOrder(order.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-500 text-zinc-800 dark:text-zinc-200 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Receipt className="w-3.5 h-3.5" />
                        Timeline & Map
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenSupportForOrder(order)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-500 text-zinc-800 dark:text-zinc-200 text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        Support
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleExpand(order.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 px-2 py-1.5 transition-colors whitespace-nowrap"
                    >
                      {isExpanded ? (
                        <>
                          Hide Receipt Details
                          <ChevronUp className="w-4 h-4" />
                        </>
                      ) : (
                        <>
                          Full Receipt & Cost Breakdown
                          <ChevronDown className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
