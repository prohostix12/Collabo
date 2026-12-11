import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeft, ChevronDown, Search, Package, RotateCcw, CreditCard, UserCircle, Store, Smartphone,
  Phone, Mail, MessageSquare, X, CheckCircle2, ArrowRight, Clock, Lightbulb,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../services/api';

const SUPPORT_PHONE = '+918448119359';
const SUPPORT_PHONE_DISPLAY = '+91 84481 19359';
const SUPPORT_EMAIL = 'collaboproh@gmail.com';

// Topic → ticket category the backend accepts.
const TOPICS = [
  { id: 'orders', label: 'Orders & delivery', icon: Package, category: 'other', hint: 'Tracking, delays, wrong or missing items' },
  { id: 'returns', label: 'Returns & refunds', icon: RotateCcw, category: 'other', hint: 'Return a product or check a refund' },
  { id: 'payments', label: 'Payments & wallet', icon: CreditCard, category: 'payment', hint: 'Failed payments, wallet, COD' },
  { id: 'account', label: 'Account & login', icon: UserCircle, category: 'account', hint: 'Password, email, profile' },
  { id: 'seller', label: 'Selling & referrals', icon: Store, category: 'partnership', hint: 'Seller account, earnings, invites' },
  { id: 'app', label: 'App & website', icon: Smartphone, category: 'technical', hint: 'Something is not working' },
];

// Answers follow the published Shipping, Return and Terms pages.
const FAQS = [
  { topic: 'orders', q: 'Where is my order?', a: 'Open My Orders and select the order. Once it ships you will see the courier, AWB number and tracking status there. We also email you a tracking link when it is dispatched.', keys: 'track tracking where status shipped awb courier' },
  { topic: 'orders', q: 'How long does delivery take?', a: 'Orders are processed within 1–2 business days. Standard delivery then takes 5–7 business days, Express 2–3 business days, and Same-Day applies to select cities when you order before 12 PM. Remote areas can take 2–5 extra days.', keys: 'delivery time days how long late delay when arrive' },
  { topic: 'orders', q: 'What does shipping cost?', a: 'Standard shipping is free on orders above ₹1,500 and ₹99 below that. Cash on Delivery adds a ₹49 handling fee. Any extra charge for heavy items is shown at checkout.', keys: 'shipping charge cost fee free delivery cod' },
  { topic: 'orders', q: 'Can I cancel my order?', a: 'Yes, before it ships you get a full refund. After it ships we can try to stop it with the courier, but that is not guaranteed. After delivery, use the return process instead.', keys: 'cancel cancellation stop order' },
  { topic: 'orders', q: 'I received a damaged or wrong item', a: 'Do not accept a visibly damaged package. If you find damage after opening, take photos and raise a return request within 48 hours. We arrange a replacement or full refund at no cost to you.', keys: 'damaged broken wrong defective missing item received' },
  { topic: 'returns', q: 'How do I return a product?', a: 'Go to My Orders, select the order and choose Request Return. Pick a reason, add photos if the item is damaged, and submit. Our team reviews it within 24–48 hours and arranges pickup if approved.', keys: 'return how request send back' },
  { topic: 'returns', q: 'What is the return window?', a: 'You can return an item within 7 days of delivery if it is unused and in its original packaging with tags and accessories. Some items, such as perishables, opened hygiene products and customised goods, cannot be returned.', keys: 'return window days policy eligible' },
  { topic: 'returns', q: 'When will I get my refund?', a: 'After we receive and inspect the item: prepaid orders (UPI/card/netbanking) are refunded to the original method in 5–7 business days, wallet payments in 3–5 business days, and COD orders by bank transfer or store credit in 7–10 business days. Reward points are restored immediately.', keys: 'refund money back when how long credited' },
  { topic: 'returns', q: 'Who pays for return shipping?', a: 'We cover it for defective or wrong items. For a change of mind the shipping cost is deducted from your refund.', keys: 'return shipping cost pay pickup' },
  { topic: 'payments', q: 'My payment failed but money was deducted', a: 'This usually reverses automatically within 5–7 business days. If your order was not created and the amount has not returned, raise a ticket with the payment time and amount and we will check it.', keys: 'payment failed deducted money debited not confirmed' },
  { topic: 'payments', q: 'Which payment methods can I use?', a: 'UPI, cards, netbanking and wallets through our secure checkout, plus Cash on Delivery on eligible orders.', keys: 'payment methods upi card cod cash pay' },
  { topic: 'payments', q: 'How does the Collabo wallet work?', a: 'Your wallet shows your balance in the header. Rewards and referral earnings are credited there. Tap Know more on the wallet for the full details.', keys: 'wallet balance rewards credit earnings withdraw' },
  { topic: 'account', q: 'I did not get the verification email', a: 'Check your spam folder first. On the login screen you can resend the verification email. Make sure the address you registered with is spelled correctly.', keys: 'verify verification email not received resend' },
  { topic: 'account', q: 'How do I change my password or details?', a: 'Open My Account, then Profile. You can update your name, mobile number, date of birth and password there.', keys: 'change password forgot reset profile name phone update' },
  { topic: 'account', q: 'How do I delete my account?', a: 'My Account → Profile has a delete account option. Raise a ticket if you need help with it.', keys: 'delete account remove close' },
  { topic: 'seller', q: 'How do I start selling on Collabo?', a: 'Open Sell on Collabo from the top bar, register your store and submit your details for verification. Once approved you can add products from your seller dashboard.', keys: 'sell seller start register store vendor' },
  { topic: 'seller', q: 'How do referrals and Invite Friends work?', a: 'Tap Invite Friends to get your personal code or link. When people sign up or buy through it you earn rewards, shown in your wallet. Know more on the wallet explains the rates.', keys: 'refer referral invite friends earn commission code' },
  { topic: 'app', q: 'The app or website is not working properly', a: 'Refresh the page or update the app first. If the problem continues, raise a ticket and tell us what you were doing, the device and any error shown. A screenshot helps a lot.', keys: 'bug error crash not working slow app website' },
  { topic: 'app', q: 'A product shows currently unavailable', a: 'It is out of stock. Tap Notify Me on the product and we will email you as soon as it is back.', keys: 'unavailable out of stock notify restock' },
];

const STATUS_STYLE = {
  open: 'bg-blue-100 text-blue-700',
  in_progress: 'bg-amber-100 text-amber-700',
  resolved: 'bg-emerald-100 text-emerald-700',
  closed: 'bg-slate-100 text-slate-500',
};
const STATUS_LABEL = { open: 'Open', in_progress: 'In progress', resolved: 'Resolved', closed: 'Closed' };
const ORDER_LABEL = {
  pending: 'Pending', processing: 'Processing', shipped: 'Shipped', delivered: 'Delivered', cancelled: 'Cancelled',
  return_requested: 'Return requested', returned: 'Returned', refunded: 'Refunded', return_rejected: 'Return declined',
};

const tokens = (s) => (s || '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);

function matchFaqs(text, limit) {
  const words = tokens(text);
  if (!words.length) return [];
  return FAQS
    .map((f) => {
      const hay = `${f.q} ${f.keys}`.toLowerCase();
      return { f, score: words.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.f);
}

const card = 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl';
const input = 'w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 px-3 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white';

function Faq({ item }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border-b last:border-b-0 border-slate-100 dark:border-slate-800">
      <button onClick={() => setOpen(!open)} className="w-full flex items-center justify-between gap-3 text-left py-3.5 px-1" aria-expanded={open}>
        <span className="text-[13px] font-bold text-slate-800 dark:text-slate-100">{item.q}</span>
        <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <p className="text-[12.5px] leading-relaxed text-slate-600 dark:text-slate-300 pb-4 px-1">{item.a}</p>}
    </div>
  );
}

/**
 * Customer Help Center: search answers, jump to a topic, get help on a specific
 * order, then raise a ticket. Tickets use the existing /support/tickets/ API.
 */
export default function HelpCenter({ user, orders = [], tickets = [], onBack, onOpenOrders, onTicketsChanged, onCancelTicket }) {
  const [query, setQuery] = useState('');
  const [topic, setTopic] = useState(null);
  const [formOpen, setFormOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [formTopic, setFormTopic] = useState('orders');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const [sentTicket, setSentTicket] = useState(null);

  const rawName = user?.first_name || user?.username || '';
  const firstName = rawName.includes('@') ? '' : rawName.split(' ')[0];
  const recentOrders = orders.slice(0, 3);

  const results = useMemo(() => (query.trim().length > 1 ? matchFaqs(query, 8) : []), [query]);
  const topicFaqs = useMemo(() => FAQS.filter((f) => f.topic === topic), [topic]);
  const suggestions = useMemo(() => (formOpen ? matchFaqs(`${subject} ${message}`, 2) : []), [formOpen, subject, message]);

  const openForm = ({ order, topicId, text } = {}) => {
    setSentTicket(null);
    setFormOpen(true);
    if (order) setOrderId(order);
    if (topicId) setFormTopic(topicId);
    if (text) setSubject(text);
    setTimeout(() => document.getElementById('help-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const submit = async () => {
    if (subject.trim().length < 5) { toast.error('Please add a short subject (at least 5 characters)'); return; }
    if (message.trim().length < 10) { toast.error('Please describe the problem (at least 10 characters)'); return; }
    const t = TOPICS.find((x) => x.id === formTopic) || TOPICS[0];
    const header = orderId ? `Order: ${orderId}\nTopic: ${t.label}\n\n` : `Topic: ${t.label}\n\n`;
    setSending(true);
    try {
      const res = await api.post('/support/tickets/', {
        subject: subject.trim(), category: t.category, message: header + message.trim(), priority: 'medium',
      });
      setSentTicket(res.data?.ticket_number || 'created');
      setSubject(''); setMessage(''); setOrderId('');
      onTicketsChanged?.();
    } catch (err) {
      const d = err.response?.data;
      toast.error(d?.subject?.[0] || d?.message?.[0] || d?.detail || d?.error || 'Could not send your request. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const callUs = () => { window.location.href = `tel:${SUPPORT_PHONE}`; };

  return (
    <div className="space-y-6 pt-5">
      {/* Hero */}
      <div className="rounded-2xl px-5 sm:px-8 py-5 sm:py-6 text-white" style={{ background: 'linear-gradient(120deg,#0b3d4a 0%,#1B5E6B 55%,#2a8a99 100%)' }}>
        <div className="flex items-center gap-3 mb-4">
          <button onClick={onBack} className="flex items-center justify-center w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 transition-colors" aria-label="Go back">
            <ChevronLeft className="w-5 h-5" />
          </button>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">{firstName ? `Hi, ${firstName}.` : 'Hi there.'} How can we help?</h1>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 z-10 pointer-events-none" />
            <input
              value={query}
              onChange={(e) => { setQuery(e.target.value); setTopic(null); }}
              placeholder="Search help, e.g. refund, tracking, payment failed"
              className="w-full h-11 rounded-xl pl-11 pr-10 text-sm font-semibold text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-orange-400"
            />
            {query && (
              <button onClick={() => setQuery('')} aria-label="Clear search" className="absolute right-3 top-1/2 -translate-y-1/2 p-1 rounded-full hover:bg-slate-100 z-10">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            )}
          </div>
          <button
            onClick={() => openForm()}
            className="h-11 shrink-0 px-5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-colors shadow-md"
          >
            <MessageSquare className="w-4 h-4" /> Raise a ticket
          </button>
        </div>
      </div>

      {/* Search results */}
      {query.trim().length > 1 && (
        <div className={`${card} p-5`}>
          <h2 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2">
            {results.length ? `${results.length} answer${results.length === 1 ? '' : 's'} for "${query.trim()}"` : `No answers found for "${query.trim()}"`}
          </h2>
          {results.map((f) => <Faq key={f.q} item={f} />)}
          {!results.length && <p className="text-xs text-slate-500">Try different words, or contact us and we will help directly.</p>}
          <button onClick={() => openForm({ text: query.trim() })} className="mt-3 text-xs font-bold text-orange-600 hover:underline flex items-center gap-1">
            Didn't find it? Contact us <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Recent orders */}
      {recentOrders.length > 0 && (
        <div className={`${card} p-5`}>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-base font-black dark:text-white">Need help with an order?</h2>
            <button onClick={onOpenOrders} className="text-xs font-bold text-orange-600 hover:underline">All orders</button>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {recentOrders.map((o) => {
              const first = o.items?.[0];
              const name = first?.product_details?.name || first?.product_name || 'Your order';
              const more = (o.items?.length || 1) - 1;
              return (
                <div key={o.id || o.order_id} className="border border-slate-200 dark:border-slate-700 rounded-xl p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black text-slate-500">{o.order_id}</span>
                    <span className="text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">{ORDER_LABEL[o.status] || o.status}</span>
                  </div>
                  <p className="text-[13px] font-bold text-slate-800 dark:text-slate-100 line-clamp-2">{name}{more > 0 ? ` + ${more} more` : ''}</p>
                  <p className="text-[11px] text-slate-400">{new Date(o.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })} · ₹{Number(o.final_amount).toLocaleString()}</p>
                  <button
                    onClick={() => openForm({ order: o.order_id, topicId: 'orders', text: `Problem with order ${o.order_id}` })}
                    className="mt-auto text-xs font-black text-orange-600 hover:text-orange-700 text-left flex items-center gap-1"
                  >
                    Get help with this order <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Topics */}
      <div className={`${card} p-5`}>
        <h2 className="text-base font-black dark:text-white">What brings you here today?</h2>
        <p className="text-xs text-slate-500 mt-0.5 mb-4">Choose a topic to see quick answers.</p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {TOPICS.map((t) => {
            const Icon = t.icon;
            const active = topic === t.id;
            return (
              <button
                key={t.id}
                onClick={() => { setTopic(active ? null : t.id); setQuery(''); }}
                className={`text-left rounded-xl border p-3.5 transition-all ${active ? 'border-orange-400 bg-orange-50 dark:bg-orange-900/10' : 'border-slate-200 dark:border-slate-700 hover:border-orange-300 hover:shadow-sm'}`}
              >
                <Icon className={`w-5 h-5 mb-2 ${active ? 'text-orange-600' : 'text-[#1B5E6B]'}`} />
                <p className="text-[13px] font-black text-slate-800 dark:text-slate-100">{t.label}</p>
                <p className="text-[11px] text-slate-500 mt-0.5 hidden sm:block">{t.hint}</p>
              </button>
            );
          })}
        </div>
        {topic && !query && (
          <div className="mt-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            {topicFaqs.map((f) => <Faq key={f.q} item={f} />)}
            <button onClick={() => openForm({ topicId: topic })} className="mt-3 text-xs font-bold text-orange-600 hover:underline flex items-center gap-1">
              Still need help? Contact us <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Contact options */}
      <div className="grid gap-3 sm:grid-cols-3">
        <button onClick={() => openForm()} className={`${card} p-4 text-left hover:border-orange-300 hover:shadow-sm transition-all`}>
          <MessageSquare className="w-5 h-5 text-orange-600 mb-2" />
          <p className="text-[13px] font-black dark:text-white">Raise a request</p>
          <p className="text-[11px] text-slate-500 mt-0.5">Tell us what happened. We reply within 24 hours on business days.</p>
        </button>
        <button onClick={callUs} className={`${card} p-4 text-left hover:border-orange-300 hover:shadow-sm transition-all`}>
          <Phone className="w-5 h-5 text-[#1B5E6B] mb-2" />
          <p className="text-[13px] font-black dark:text-white">Call us</p>
          <p className="text-[11px] text-slate-500 mt-0.5">{SUPPORT_PHONE_DISPLAY}</p>
        </button>
        <a href={`mailto:${SUPPORT_EMAIL}`} className={`${card} p-4 text-left hover:border-orange-300 hover:shadow-sm transition-all block`}>
          <Mail className="w-5 h-5 text-[#1B5E6B] mb-2" />
          <p className="text-[13px] font-black dark:text-white">Email us</p>
          <p className="text-[11px] text-slate-500 mt-0.5 break-all">{SUPPORT_EMAIL}</p>
        </a>
      </div>

      {/* Request form */}
      {formOpen && (
        <div id="help-form" className={`${card} p-5 sm:p-6 scroll-mt-24`}>
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-base font-black dark:text-white">Contact support</h2>
              <p className="text-xs text-slate-500 mt-0.5">The more detail you share, the faster we can fix it.</p>
            </div>
            <button onClick={() => setFormOpen(false)} aria-label="Close" className="p-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800"><X className="w-4 h-4 text-slate-500" /></button>
          </div>

          {sentTicket ? (
            <div className="text-center py-8">
              <CheckCircle2 className="w-12 h-12 text-emerald-500 mx-auto mb-3" />
              <p className="text-base font-black dark:text-white">Request sent</p>
              <p className="text-xs text-slate-500 mt-1">
                {sentTicket !== 'created' && <>Your ticket number is <span className="font-black text-slate-700 dark:text-slate-200">{sentTicket}</span>. </>}
                We will reply here and keep you posted.
              </p>
              <button onClick={() => { setSentTicket(null); setFormOpen(false); }} className="mt-4 text-xs font-bold text-orange-600 hover:underline">Done</button>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500">Topic</label>
                  <select value={formTopic} onChange={(e) => setFormTopic(e.target.value)} className={input}>
                    {TOPICS.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] font-bold text-slate-500">Related order (optional)</label>
                  <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className={input}>
                    <option value="">Not about a specific order</option>
                    {orders.slice(0, 30).map((o) => <option key={o.id || o.order_id} value={o.order_id}>{o.order_id} · {ORDER_LABEL[o.status] || o.status}</option>)}
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500">Subject</label>
                <input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Brief summary of the problem" maxLength={200} className={input} />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500">What happened?</label>
                <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} placeholder="Describe the problem, what you expected, and anything we should know." className={`${input} resize-none`} />
              </div>

              {suggestions.length > 0 && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800/50 p-3.5">
                  <p className="text-[11px] font-black text-amber-700 flex items-center gap-1.5 mb-1"><Lightbulb className="w-3.5 h-3.5" /> This might already answer it</p>
                  {suggestions.map((f) => <Faq key={f.q} item={f} />)}
                </div>
              )}

              <button onClick={submit} disabled={sending} className="w-full sm:w-auto px-8 bg-orange-500 hover:bg-orange-600 text-white font-black text-xs py-3 rounded-xl transition-colors disabled:opacity-50">
                {sending ? 'Sending…' : 'Send request'}
              </button>
            </div>
          )}
        </div>
      )}

      {/* My requests */}
      <div className={`${card} p-5`}>
        <h2 className="text-base font-black dark:text-white mb-1">Your requests</h2>
        {tickets.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center">You have not contacted us yet. Anything you send will show up here with our replies.</p>
        ) : (
          <div className="space-y-3 mt-3 max-h-[560px] overflow-y-auto pr-1">
            {tickets.map((t) => (
              <div key={t.id} className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-xl border border-slate-100 dark:border-slate-700/50 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black text-slate-400 tracking-wider">{t.ticket_number}</span>
                  <span className={`text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-full ${STATUS_STYLE[t.status] || STATUS_STYLE.closed}`}>{STATUS_LABEL[t.status] || t.status}</span>
                </div>
                <h3 className="text-[13px] font-bold dark:text-white">{t.subject}</h3>
                <p className="text-[11px] text-slate-500 line-clamp-2 whitespace-pre-line">{t.message}</p>
                <p className="text-[10px] text-slate-400 flex items-center gap-1"><Clock className="w-3 h-3" />{new Date(t.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                {t.admin_reply && (
                  <div className="p-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-xl">
                    <span className="text-[10px] font-black text-emerald-600 uppercase tracking-wider">Reply from Collabo</span>
                    <p className="text-[12px] text-slate-700 dark:text-slate-300 mt-1 whitespace-pre-line">{t.admin_reply}</p>
                  </div>
                )}
                {(t.status === 'open' || t.status === 'in_progress') && onCancelTicket && (
                  <button onClick={() => onCancelTicket(t)} className="text-[11px] font-bold text-rose-500 hover:text-rose-600 flex items-center gap-1">
                    <X className="w-3 h-3" /> Cancel request
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Policies */}
      <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5 text-[11px] font-semibold text-slate-500 pb-2">
        <Link to="/return-policy" className="hover:text-orange-600">Return & Refund Policy</Link>
        <Link to="/shipping-policy" className="hover:text-orange-600">Shipping Policy</Link>
        <Link to="/terms" className="hover:text-orange-600">Terms of Service</Link>
        <Link to="/privacy" className="hover:text-orange-600">Privacy Policy</Link>
      </div>
    </div>
  );
}
