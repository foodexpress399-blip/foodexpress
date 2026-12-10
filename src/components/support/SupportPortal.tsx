import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, MessageSquare, Plus, Send, Sparkles } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { OrderRecord, SupportTicket } from '../../types';

interface SupportPortalProps {
  orders: OrderRecord[];
  prefillOrder: OrderRecord | null;
  onClearPrefillOrder: () => void;
  realtimeTick: number;
  isAuthenticated: boolean;
  onRequireAuth: () => Promise<boolean>;
}

export const SupportPortal: React.FC<SupportPortalProps> = ({
  orders,
  prefillOrder,
  onClearPrefillOrder,
  realtimeTick,
  isAuthenticated,
  onRequireAuth,
}) => {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [chatInput, setChatInput] = useState('');
  const [senderMode, setSenderMode] = useState<'support' | 'customer'>('support');
  const [showNewForm, setShowNewForm] = useState(false);

  // New ticket form
  const [category, setCategory] = useState('missing_item');
  const [priority, setPriority] = useState<'low' | 'medium' | 'high' | 'urgent'>('high');
  const [orderId, setOrderId] = useState<string>('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');

  // AI Copilot state
  const [aiDraftLoading, setAiDraftLoading] = useState(false);
  const [aiSuggestion, setAiSuggestion] = useState<{
    draftReply: string;
    suggestedAction: string;
    recommendedRefundAmount: number;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    try {
      const list = await apiFetch<SupportTicket[]>('/api/support/tickets');
      setTickets(list);
      if (list.length > 0 && selectedId === null) {
        setSelectedId(list[0].id);
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to load support tickets.');
    }
  }, [selectedId]);

  useEffect(() => {
    loadTickets();
  }, [loadTickets, realtimeTick]);

  useEffect(() => {
    if (prefillOrder) {
      setShowNewForm(true);
      setOrderId(String(prefillOrder.id));
      setSubject(`Issue with order ${prefillOrder.orderNumber} (${prefillOrder.restaurantName})`);
      onClearPrefillOrder();
    }
  }, [prefillOrder, onClearPrefillOrder]);

  const activeTicket = tickets.find((t) => t.id === selectedId) ?? tickets[0] ?? null;
  const filteredTickets =
    statusFilter === 'all' ? tickets : tickets.filter((t) => t.status === statusFilter);

  const ensureAuth = async () => {
    if (isAuthenticated) return true;
    return await onRequireAuth();
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(await ensureAuth())) return;
    setError(null);
    try {
      const created = await apiFetch<SupportTicket>('/api/support/tickets', {
        method: 'POST',
        body: JSON.stringify({
          orderId: orderId ? Number(orderId) : undefined,
          category,
          priority,
          subject: subject.trim(),
          description: description.trim(),
        }),
      });
      setSubject('');
      setDescription('');
      setShowNewForm(false);
      await loadTickets();
      setSelectedId(created.id);
    } catch (err: any) {
      setError(err?.message || 'Failed to create ticket.');
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeTicket || !chatInput.trim() || !(await ensureAuth())) return;
    const text = chatInput.trim();
    setChatInput('');
    try {
      await apiFetch(`/api/support/tickets/${activeTicket.id}/messages`, {
        method: 'POST',
        body: JSON.stringify({ text, senderRole: senderMode }),
      });
      await loadTickets();
    } catch (err: any) {
      setError(err?.message || 'Failed to send chat message.');
    }
  };

  const handleUpdateTicket = async (patch: { status?: string; priority?: string; assignedTo?: string }) => {
    if (!activeTicket || !(await ensureAuth())) return;
    await apiFetch(`/api/support/tickets/${activeTicket.id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
    await loadTickets();
  };

  const runAICopilot = async () => {
    if (!activeTicket || !(await ensureAuth())) return;
    setAiDraftLoading(true);
    setError(null);
    try {
      const res = await apiFetch<any>('/api/ai/support-assist', {
        method: 'POST',
        body: JSON.stringify({ ticketId: activeTicket.id }),
      });
      setAiSuggestion(res);
    } catch (err: any) {
      setError(err?.message || 'AI Support Copilot unavailable.');
    } finally {
      setAiDraftLoading(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 pb-24 md:pb-12 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-200 pb-5">
        <div>
          <p className="text-xs font-medium text-zinc-500">Customer Care & Resolution Center</p>
          <h1 className="text-2xl font-extrabold text-zinc-900 mt-0.5">Customer Support Desk</h1>
        </div>
        <button
          type="button"
          onClick={() => setShowNewForm(!showNewForm)}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
        >
          <Plus className="w-4 h-4" />
          {showNewForm ? 'Close Ticket Form' : 'New Support Ticket'}
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700">
          {error}
        </div>
      )}

      {showNewForm && (
        <form
          onSubmit={handleCreateTicket}
          className="bg-white rounded-2xl border border-zinc-200 p-6 max-w-2xl space-y-3"
        >
          <h2 className="text-sm font-bold text-zinc-900">Open a Support Ticket</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-10 px-3 rounded-lg border border-zinc-300 text-xs bg-white"
            >
              <option value="missing_item">Missing Item</option>
              <option value="wrong_item">Wrong Item</option>
              <option value="late_delivery">Late Delivery</option>
              <option value="refund_request">Refund Request</option>
              <option value="restaurant_issue">Restaurant Complaint</option>
              <option value="rider_issue">Rider Complaint</option>
              <option value="general">General Inquiry</option>
            </select>
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as any)}
              className="h-10 px-3 rounded-lg border border-zinc-300 text-xs bg-white"
            >
              <option value="low">Low Priority</option>
              <option value="medium">Medium Priority</option>
              <option value="high">High Priority</option>
              <option value="urgent">Urgent Priority</option>
            </select>
            <select
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              className="h-10 px-3 rounded-lg border border-zinc-300 text-xs bg-white"
            >
              <option value="">Related Order (Optional)</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} — {o.restaurantName}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Brief subject"
            className="w-full h-10 px-3 rounded-lg border border-zinc-300 text-sm"
          />
          <textarea
            rows={3}
            required
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what happened so our team can resolve it fast..."
            className="w-full px-3 py-2 rounded-lg border border-zinc-300 text-sm"
          />
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold"
          >
            Submit Ticket
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Ticket List */}
        <div className="lg:col-span-4 space-y-3">
          <div className="flex items-center gap-1 p-1 bg-zinc-100 rounded-lg">
            {['all', 'open', 'in_progress', 'resolved'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`flex-1 py-1.5 rounded-md text-xs font-semibold capitalize ${
                  statusFilter === st ? 'bg-white text-zinc-900 shadow-sm' : 'text-zinc-600'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>

          <div className="space-y-2.5">
            {filteredTickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setSelectedId(t.id);
                  setAiSuggestion(null);
                }}
                className={`w-full text-left p-4 rounded-xl border transition-colors ${
                  activeTicket?.id === t.id
                    ? 'bg-white border-rose-600 shadow-sm'
                    : 'bg-white border-zinc-200 hover:border-zinc-300'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold text-zinc-900">{t.ticketNumber}</span>
                  <span className="capitalize font-medium text-rose-700">{t.priority}</span>
                </div>
                <p className="text-sm font-semibold text-zinc-900 mt-1 line-clamp-1">{t.subject}</p>
                <p className="text-xs text-zinc-500 mt-1">
                  {t.customerName} · {t.category.replace('_', ' ')} · {t.status.replace('_', ' ')}
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* Live Chat & Ticket Resolution */}
        <div className="lg:col-span-8">
          {!activeTicket ? (
            <div className="bg-white rounded-2xl border border-zinc-200 p-10 text-center text-sm text-zinc-500">
              <MessageSquare className="w-8 h-8 text-zinc-300 mx-auto mb-2" />
              Select a support ticket to open live chat and resolution controls.
            </div>
          ) : (
            <div className="bg-white rounded-2xl border border-zinc-200 flex flex-col overflow-hidden">
              <div className="p-5 border-b border-zinc-200 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-mono text-zinc-500">
                      {activeTicket.ticketNumber}
                      {activeTicket.orderNumber ? ` · Order ${activeTicket.orderNumber}` : ''}
                    </p>
                    <h2 className="text-lg font-bold text-zinc-900 mt-0.5">{activeTicket.subject}</h2>
                    <p className="text-xs text-zinc-600 mt-0.5">
                      Customer: {activeTicket.customerName} · Assigned to {activeTicket.assignedTo || 'Unassigned'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={activeTicket.status}
                      onChange={(e) => handleUpdateTicket({ status: e.target.value })}
                      className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs bg-white font-medium"
                    >
                      <option value="open">Open</option>
                      <option value="in_progress">In Progress</option>
                      <option value="resolved">Resolved</option>
                      <option value="closed">Closed</option>
                    </select>
                    <select
                      value={activeTicket.priority}
                      onChange={(e) => handleUpdateTicket({ priority: e.target.value })}
                      className="h-9 px-2.5 rounded-lg border border-zinc-300 text-xs bg-white font-medium"
                    >
                      <option value="low">Low</option>
                      <option value="medium">Medium</option>
                      <option value="high">High</option>
                      <option value="urgent">Urgent</option>
                    </select>
                    <button
                      type="button"
                      disabled={aiDraftLoading}
                      onClick={runAICopilot}
                      className="h-9 px-3 rounded-lg bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      {aiDraftLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5 text-rose-400" />
                      )}
                      AI Draft
                    </button>
                  </div>
                </div>

                {aiSuggestion && (
                  <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-rose-900">
                        AI Support Copilot · Recommended Refund: ৳{aiSuggestion.recommendedRefundAmount}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setSenderMode('support');
                          setChatInput(aiSuggestion.draftReply);
                        }}
                        className="font-semibold text-rose-700 hover:underline"
                      >
                        Insert into Reply
                      </button>
                    </div>
                    <p className="text-rose-900">{aiSuggestion.draftReply}</p>
                    <p className="text-rose-700">Action: {aiSuggestion.suggestedAction}</p>
                  </div>
                )}
              </div>

              {/* Messages */}
              <div className="p-5 space-y-3 max-h-[380px] overflow-y-auto bg-zinc-50/50">
                {(activeTicket.messagesJson ?? []).map((msg) => {
                  const isSupport = msg.role === 'support';
                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isSupport ? 'items-end' : 'items-start'}`}
                    >
                      <span className="text-[11px] text-zinc-400 mb-1">
                        {msg.sender} ({msg.role})
                      </span>
                      <div
                        className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                          isSupport
                            ? 'bg-zinc-900 text-white rounded-br-sm'
                            : 'bg-white border border-zinc-200 text-zinc-800 rounded-bl-sm'
                        }`}
                      >
                        {msg.text}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Reply Box */}
              <form
                onSubmit={handleSendMessage}
                className="p-4 border-t border-zinc-200 bg-white flex flex-wrap sm:flex-nowrap items-center gap-2"
              >
                <select
                  value={senderMode}
                  onChange={(e) => setSenderMode(e.target.value as any)}
                  aria-label="Reply as role"
                  className="h-10 px-2.5 rounded-lg border border-zinc-300 text-xs bg-white font-medium"
                >
                  <option value="support">Reply as Agent</option>
                  <option value="customer">Reply as Customer</option>
                </select>
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Type a real-time support message..."
                  className="flex-1 h-10 px-3.5 rounded-lg border border-zinc-300 text-sm focus:outline-none focus:border-rose-600"
                />
                <button
                  type="submit"
                  disabled={!chatInput.trim()}
                  className="h-10 px-4 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              </form>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
