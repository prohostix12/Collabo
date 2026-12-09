import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRight, BarChart3, Building2, CheckCircle2, ChevronDown,
  Copy, Check, Globe, Layers, Link2, Mail, Percent, Sparkles,
  TrendingUp, Users, Wallet, Zap, FileText, ExternalLink, Play,
} from 'lucide-react';

const HIGHLIGHTS = [
  { icon: Layers, value: 'Millions+', label: 'products & growing vendors' },
  { icon: Percent, value: '10%', label: 'direct referral reward' },
  { icon: Users, value: '3%', label: 'second-level reward' },
  { icon: Sparkles, value: 'Lifetime', label: 'eligible future earnings' },
  { icon: Wallet, value: 'Direct Bank', label: 'wallet & fast payouts' },
];

const TICKER_ITEMS = [
  { tier: '10% Direct', cat: 'Wireless Earbuds', reward: '+₹249.90' },
  { tier: '3% Level-2', cat: 'Korean Skincare Combo', reward: '+₹55.50' },
  { tier: '10% Direct', cat: 'Ceramic Cookware Set', reward: '+₹320.00' },
  { tier: '10% Direct', cat: 'Designer Ethnic Wear', reward: '+₹189.00' },
  { tier: '3% Level-2', cat: 'Smart LED Desk Lamp', reward: '+₹63.00' },
  { tier: '10% Direct', cat: 'Ergonomic Laptop Stand', reward: '+₹149.00' },
  { tier: 'Lifetime L1', cat: 'Repeat Home Order', reward: '+₹215.00' },
];

const INITIAL_CONVERSIONS = [
  { id: 'ORD-849210', product: 'Wireless ANC Earbuds Pro', level: 'L1 · 10%', orderValue: 2499, reward: 249.9, status: 'Credited', time: '12 mins ago' },
  { id: 'ORD-849184', product: 'Minimalist Ceramic Cookware Set', level: 'L1 · 10%', orderValue: 3200, reward: 320.0, status: 'Credited', time: '1 hr ago' },
  { id: 'ORD-849102', product: 'Korean Glass Skin Serum Combo', level: 'L2 · 3%', orderValue: 1850, reward: 55.5, status: 'Credited', time: '3 hrs ago' },
  { id: 'ORD-849047', product: 'Ergonomic Laptop Stand', level: 'L1 · 10%', orderValue: 1490, reward: 149.0, status: 'Pending Delivery', time: 'Today' },
  { id: 'ORD-848991', product: 'Smart LED Desk Lamp', level: 'L2 · 3%', orderValue: 2100, reward: 63.0, status: 'Credited', time: 'Yesterday' },
];

const SIMULATED_SALES_POOL = [
  { product: 'Portable Espresso Maker', level: 'L1 · 10%', orderValue: 2890, reward: 289.0 },
  { product: 'Linen Summer Co-ord Set', level: 'L2 · 3%', orderValue: 2200, reward: 66.0 },
  { product: 'Noise-Cancelling Headphones', level: 'L1 · 10%', orderValue: 3990, reward: 399.0 },
  { product: 'Vitamin C Glow Trio Kit', level: 'L2 · 3%', orderValue: 1650, reward: 49.5 },
];

const WEEKLY_BARS = [
  { day: 'Mon', l1: 3100, l2: 640 },
  { day: 'Tue', l1: 4200, l2: 890 },
  { day: 'Wed', l1: 3650, l2: 720 },
  { day: 'Thu', l1: 5100, l2: 1120 },
  { day: 'Fri', l1: 4680, l2: 980 },
  { day: 'Sat', l1: 6200, l2: 1410 },
  { day: 'Sun', l1: 5840, l2: 1290 },
];

const DEMO_LINKS = [
  { name: 'Storewide Referral Link', url: 'https://collabo.co.in/?ref=COLLABO10', clicks: 842, orders: 54, earned: 18420 },
  { name: 'Wireless ANC Earbuds Pro', url: 'https://collabo.co.in/product/142?ref=COLLABO10', clicks: 391, orders: 26, earned: 6490 },
  { name: 'Korean Glass Skin Serum Combo', url: 'https://collabo.co.in/product/218?ref=COLLABO10', clicks: 249, orders: 14, earned: 3540 },
];

const DEMO_PAYOUTS = [
  { id: 'PAY-90412', date: '28 Nov 2026', bank: 'HDFC Bank •••• 4821', amount: 12500, status: 'Paid to Bank' },
  { id: 'PAY-88734', date: '14 Nov 2026', bank: 'HDFC Bank •••• 4821', amount: 8950, status: 'Paid to Bank' },
  { id: 'PAY-86109', date: '01 Nov 2026', bank: 'HDFC Bank •••• 4821', amount: 6400, status: 'Paid to Bank' },
];

const FAQS = [
  {
    q: 'How do the 10% direct and 3% second-level referral rewards work?',
    a: 'When a shopper clicks your referral link and places an eligible order on Collabo, you earn a 10% direct (Level-1) referral reward on the order value. When shoppers you referred share Collabo with others and those second-level referrals place eligible orders, you earn an additional 3% (Level-2) reward automatically.',
  },
  {
    q: 'What does lifetime earning potential on eligible future purchases mean?',
    a: 'Once a new customer registers or shops through your referral attribution under the programme rules, your referral relationship stays linked to their account so you can continue earning rewards on their eligible future purchases — subject to active programme terms and product eligibility.',
  },
  {
    q: 'Is there any fee or minimum follower count required to join?',
    a: 'No. Joining the Collabo Affiliate Programme is 100% free with zero monthly fees. Established affiliate marketers, content creators, deal publishers, and everyday referrers can register and start sharing immediately.',
  },
  {
    q: 'How does the Collabo Wallet and bank withdrawal process work?',
    a: 'Your tracked referral commissions appear in real time inside your dashboard. Once an order is delivered and clears the standard return/cancellation window, the reward moves from Pending to your Available Wallet Balance. You can withdraw directly to your verified bank account (account number + IFSC, minimum withdrawal ₹100) or use your wallet balance at checkout.',
  },
  {
    q: 'What happens if a referred order is cancelled or returned?',
    a: 'Pending rewards are linked to completed, non-returned orders. If a customer cancels an order before delivery or completes a return/refund, the associated pending reward for that order is automatically adjusted so balances remain accurate and transparent.',
  },
  {
    q: 'Can I promote any product across Collabo?',
    a: 'Yes — you can share a storewide referral link or generate product-specific links across our growing catalog of millions of products and verified vendors spanning Fashion, Electronics, Home & Kitchen, Beauty, Kids, and more.',
  },
];

const PROGRAMME_TERMS = [
  'Direct referrals earn 10% and second-level referrals earn 3% on eligible completed orders, calculated on the net eligible product value.',
  'Lifetime attribution applies to eligible future purchases made by referred accounts in accordance with active Collabo Affiliate Programme terms.',
  'Commissions remain in Pending status until order delivery and completion of the return/cancellation window, after which they credit to your withdrawable Wallet.',
  'Bank withdrawals require valid bank account and IFSC details and are subject to minimum withdrawal thresholds (₹100) and standard verification.',
  'Self-referrals, fraudulent traffic, misleading claims, or policy violations may result in reward reversal or account suspension.',
  'Collabo reserves the right to update reward rates, eligible categories, or programme terms with prior notice on the platform.',
];

/* Rich Multi-Layer Animated Vector Scene Illustrations for the 4 Onboarding Steps */
function StepSvgIllustration({ type }) {
  switch (type) {
    case 'register':
      return (
        <svg viewBox="0 0 220 150" fill="none" className="w-full h-36 select-none" aria-hidden="true">
          <defs>
            <linearGradient id="regBg" x1="0" y1="0" x2="220" y2="150" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#EAF5F5" />
              <stop offset="100%" stopColor="#FFF5F0" />
            </linearGradient>
            <linearGradient id="phoneGrad" x1="72" y1="18" x2="148" y2="132" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#13384C" />
              <stop offset="100%" stopColor="#0C2538" />
            </linearGradient>
          </defs>
          <rect x="8" y="8" width="204" height="134" rx="24" fill="url(#regBg)" />
          <circle cx="52" cy="44" r="24" fill="#1B6B6B" fillOpacity="0.1" />
          <circle cx="172" cy="112" r="22" fill="#F26B3A" fillOpacity="0.12" />

          {/* Floating Phone Body */}
          <motion.g
            animate={{ y: [0, -4, 0] }}
            transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
          >
            <rect x="74" y="20" width="72" height="110" rx="16" fill="url(#phoneGrad)" />
            <rect x="80" y="28" width="60" height="94" rx="11" fill="#FFFFFF" />
            <rect x="100" y="23" width="20" height="3" rx="1.5" fill="#476678" />
            {/* Profile Avatar inside phone */}
            <circle cx="110" cy="54" r="13" fill="#EAF5F5" stroke="#1B6B6B" strokeWidth="2.2" />
            <circle cx="110" cy="50" r="4.5" fill="#1B6B6B" />
            <path d="M101 62C102.5 57.8 106 56 110 56C114 56 117.5 57.8 119 62" stroke="#1B6B6B" strokeWidth="2.2" strokeLinecap="round" />
            {/* Form Input Bars */}
            <rect x="90" y="74" width="40" height="6" rx="3" fill="#E2E8F0" />
            <rect x="90" y="85" width="32" height="6" rx="3" fill="#E2E8F0" />
            {/* Coral CTA pill inside phone */}
            <rect x="90" y="99" width="40" height="12" rx="6" fill="#F26B3A" />
            <rect x="100" y="103.5" width="20" height="3" rx="1.5" fill="#FFFFFF" />
          </motion.g>

          {/* Floating Verified Check Badge */}
          <motion.g
            animate={{ y: [0, -6, 0], scale: [1, 1.06, 1] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut' }}
          >
            <circle cx="152" cy="40" r="16" fill="#10B981" />
            <circle cx="152" cy="40" r="19" stroke="#10B981" strokeOpacity="0.25" strokeWidth="3" />
            <path d="M145.5 40L150 44.5L158.5 35.5" stroke="#FFFFFF" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          </motion.g>

          {/* Floating "2 min" Speed Pill */}
          <motion.g
            animate={{ y: [0, 5, 0] }}
            transition={{ duration: 3.2, repeat: Infinity, ease: 'easeInOut', delay: 0.4 }}
          >
            <rect x="24" y="88" width="54" height="24" rx="12" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="1.2" />
            <circle cx="36" cy="100" r="4" fill="#F26B3A" />
            <rect x="45" y="97.5" width="24" height="5" rx="2.5" fill="#0C2538" />
          </motion.g>

          {/* Sparkles */}
          <motion.path
            d="M52 34L54 39L59 41L54 43L52 48L50 43L45 41L50 39Z"
            fill="#F26B3A"
            animate={{ scale: [0.85, 1.15, 0.85], opacity: [0.7, 1, 0.7] }}
            transition={{ duration: 2.4, repeat: Infinity }}
            style={{ transformOrigin: '52px 41px' }}
          />
        </svg>
      );

    case 'links':
      return (
        <svg viewBox="0 0 220 150" fill="none" className="w-full h-36 select-none" aria-hidden="true">
          <defs>
            <linearGradient id="linkBg" x1="0" y1="0" x2="220" y2="150" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFF4EE" />
              <stop offset="100%" stopColor="#EAF5F5" />
            </linearGradient>
          </defs>
          <rect x="8" y="8" width="204" height="134" rx="24" fill="url(#linkBg)" />

          {/* Left Product Card */}
          <motion.g
            animate={{ y: [0, -5, 0] }}
            transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
          >
            <rect x="26" y="34" width="66" height="82" rx="14" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.5" />
            {/* Shopping Bag Icon inside card */}
            <rect x="42" y="52" width="34" height="32" rx="7" fill="#1B6B6B" />
            <path d="M51 52V47C51 42.6 54.6 39 59 39C63.4 39 67 42.6 67 47V52" stroke="#0C2538" strokeWidth="2.5" strokeLinecap="round" />
            <circle cx="59" cy="68" r="5" fill="#F26B3A" />
            <rect x="38" y="93" width="42" height="5" rx="2.5" fill="#CBD5E1" />
            <rect x="46" y="102" width="26" height="5" rx="2.5" fill="#1B6B6B" fillOpacity="0.4" />
          </motion.g>

          {/* Animated Dashed Connection Beam */}
          <motion.path
            d="M96 75H132"
            stroke="#F26B3A"
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray="5 6"
            animate={{ strokeDashoffset: [22, 0] }}
            transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
          />

          {/* Right Magic Referral Link Card */}
          <motion.g
            animate={{ y: [0, 5, 0] }}
            transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut', delay: 0.3 }}
          >
            <rect x="130" y="38" width="66" height="74" rx="14" fill="#0C2538" />
            {/* Chain Link Graphic */}
            <path d="M155 68H171" stroke="#F26B3A" strokeWidth="3" strokeLinecap="round" />
            <path d="M159 58H151C146 58 142 62 142 68C142 74 146 78 151 78H159" stroke="#5EEAD4" strokeWidth="3" strokeLinecap="round" />
            <path d="M167 58H175C180 58 184 62 184 68C184 74 180 78 175 78H167" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" />
            {/* Copy Pill */}
            <rect x="142" y="90" width="42" height="12" rx="6" fill="#F26B3A" />
            <rect x="151" y="94.5" width="24" height="3" rx="1.5" fill="#FFFFFF" />
          </motion.g>

          {/* Floating 10% Badge */}
          <motion.g
            animate={{ scale: [1, 1.08, 1] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: 'easeInOut' }}
            style={{ transformOrigin: '112px 42px' }}
          >
            <rect x="92" y="26" width="40" height="22" rx="11" fill="#F26B3A" />
            <text x="112" y="40.5" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="800">10%</text>
          </motion.g>
        </svg>
      );

    case 'share':
      return (
        <svg viewBox="0 0 220 150" fill="none" className="w-full h-36 select-none" aria-hidden="true">
          <defs>
            <linearGradient id="shareBg" x1="0" y1="0" x2="220" y2="150" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#EAF5F5" />
              <stop offset="100%" stopColor="#EFF6FF" />
            </linearGradient>
          </defs>
          <rect x="8" y="8" width="204" height="134" rx="24" fill="url(#shareBg)" />

          {/* Expanding Signal Ripples */}
          <motion.circle
            cx="110"
            cy="75"
            r="24"
            stroke="#1B6B6B"
            strokeWidth="2"
            animate={{ r: [22, 56], opacity: [0.55, 0] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: 'easeOut' }}
          />
          <motion.circle
            cx="110"
            cy="75"
            r="24"
            stroke="#F26B3A"
            strokeWidth="2"
            animate={{ r: [22, 56], opacity: [0.5, 0] }}
            transition={{ duration: 2.4, repeat: Infinity, ease: 'easeOut', delay: 1.2 }}
          />

          {/* Connector Lines */}
          <path d="M110 75L54 46" stroke="#1B6B6B" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 4" />
          <path d="M110 75L168 44" stroke="#F26B3A" strokeOpacity="0.4" strokeWidth="2" strokeDasharray="4 4" />
          <path d="M110 75L166 108" stroke="#1B6B6B" strokeOpacity="0.35" strokeWidth="2" strokeDasharray="4 4" />
          <path d="M110 75L54 106" stroke="#F26B3A" strokeOpacity="0.4" strokeWidth="2" strokeDasharray="4 4" />

          {/* Center Creator Broadcast Hub */}
          <circle cx="110" cy="75" r="22" fill="#0C2538" />
          <path d="M101 75L118 66L114 84L109 78L101 75Z" fill="#F26B3A" />
          <path d="M109 78L118 66" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" />

          {/* 4 Orbiting Audience Nodes */}
          {[
            { cx: 52, cy: 44, bg: '#F26B3A', delay: 0 },
            { cx: 168, cy: 44, bg: '#1B6B6B', delay: 0.4 },
            { cx: 168, cy: 108, bg: '#0C2538', delay: 0.8 },
            { cx: 52, cy: 108, bg: '#10B981', delay: 1.2 },
          ].map((node, i) => (
            <motion.g
              key={i}
              animate={{ y: [0, i % 2 === 0 ? -5 : 5, 0] }}
              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut', delay: node.delay }}
            >
              <circle cx={node.cx} cy={node.cy} r="14" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="1.5" />
              <circle cx={node.cx} cy={node.cy - 2} r="4" fill={node.bg} />
              <path
                d={`M${node.cx - 6} ${node.cy + 7}C${node.cx - 4.5} ${node.cy + 3.5} ${node.cx + 4.5} ${node.cy + 3.5} ${node.cx + 6} ${node.cy + 7}`}
                stroke={node.bg}
                strokeWidth="2"
                strokeLinecap="round"
              />
            </motion.g>
          ))}
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 220 150" fill="none" className="w-full h-36 select-none" aria-hidden="true">
          <defs>
            <linearGradient id="earnBg" x1="0" y1="0" x2="220" y2="150" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFF5F0" />
              <stop offset="100%" stopColor="#ECFDF5" />
            </linearGradient>
            <linearGradient id="walletGrad" x1="56" y1="54" x2="156" y2="122" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#1B6B6B" />
              <stop offset="100%" stopColor="#0C2538" />
            </linearGradient>
          </defs>
          <rect x="8" y="8" width="204" height="134" rx="24" fill="url(#earnBg)" />

          {/* Bank Card peeking out top of wallet */}
          <motion.g
            animate={{ y: [0, -4, 0] }}
            transition={{ duration: 3.4, repeat: Infinity, ease: 'easeInOut' }}
          >
            <rect x="74" y="38" width="76" height="44" rx="10" fill="#F26B3A" transform="rotate(-6 74 38)" />
            <rect x="84" y="48" width="18" height="11" rx="2.5" fill="#FDE68A" transform="rotate(-6 84 48)" />
          </motion.g>

          {/* Sleek Teal-Navy Wallet Body */}
          <rect x="56" y="58" width="102" height="66" rx="16" fill="url(#walletGrad)" />
          <rect x="122" y="80" width="42" height="22" rx="11" fill="#091C2B" stroke="#5EEAD4" strokeOpacity="0.4" strokeWidth="1.5" />
          <circle cx="134" cy="91" r="4.5" fill="#F26B3A" />

          {/* Floating Rupee Coin dropping into Wallet */}
          <motion.g
            animate={{ y: [0, 10, 0] }}
            transition={{ duration: 2.2, repeat: Infinity, ease: 'easeInOut' }}
          >
            <circle cx="96" cy="34" r="14" fill="#F59E0B" stroke="#FFFFFF" strokeWidth="2.5" />
            <text x="96" y="39" textAnchor="middle" fill="#FFFFFF" fontSize="13" fontWeight="900">₹</text>
          </motion.g>

          {/* Upward Growth Arrow Badge */}
          <motion.g
            animate={{ y: [0, -5, 0] }}
            transition={{ duration: 2.8, repeat: Infinity, ease: 'easeInOut', delay: 0.5 }}
          >
            <circle cx="174" cy="54" r="16" fill="#FFFFFF" stroke="#10B981" strokeWidth="2" />
            <path d="M167 59L173 53L176 56L181 49" stroke="#10B981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
            <path d="M177 49H181V53" stroke="#10B981" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          </motion.g>
        </svg>
      );
  }
}

/* Animated Two-Tier Referral Flow Diagram */
function ReferralFlowDiagram() {
  return (
    <div className="bg-white rounded-2xl border border-slate-200/80 p-5 sm:p-7 shadow-sm overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#1B6B6B]">Visual Reward Engine</span>
          <h3 className="text-base sm:text-lg font-extrabold text-[#0C2538]">How One Link Multiplies Into Lifetime Earnings</h3>
        </div>
        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          Auto-Attributed
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-11 items-center gap-3">
        {/* Node 1: You */}
        <motion.div
          whileHover={{ y: -3 }}
          className="md:col-span-3 rounded-2xl bg-[#0C2538] text-white p-4 text-center shadow-md"
        >
          <div className="w-10 h-10 rounded-xl bg-[#F26B3A] mx-auto flex items-center justify-center mb-2">
            <Sparkles className="w-5 h-5 text-white" />
          </div>
          <p className="text-xs font-extrabold">You Share Link</p>
          <p className="text-[11px] text-teal-200 mt-0.5">Instagram · YouTube · WhatsApp</p>
        </motion.div>

        {/* Animated Arrow 1 */}
        <div className="md:col-span-1 flex items-center justify-center py-1">
          <svg viewBox="0 0 60 24" className="w-12 h-6 hidden md:block" fill="none">
            <motion.path
              d="M2 12H54"
              stroke="#F26B3A"
              strokeWidth="2.5"
              strokeDasharray="6 6"
              animate={{ strokeDashoffset: [24, 0] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
            />
            <path d="M48 6L55 12L48 18" stroke="#F26B3A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <ArrowRight className="w-5 h-5 text-[#F26B3A] md:hidden rotate-90" />
        </div>

        {/* Node 2: Level 1 */}
        <motion.div
          whileHover={{ y: -3 }}
          className="md:col-span-3 rounded-2xl bg-[#FFF3EE] border border-[#F26B3A]/30 p-4 text-center"
        >
          <span className="inline-block text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-[#F26B3A] text-white mb-2">
            Level 1 · 10%
          </span>
          <p className="text-xs font-extrabold text-[#0C2538]">Direct Referrals Shop</p>
          <p className="text-[11px] text-slate-600 mt-0.5">You earn <strong className="text-[#F26B3A]">10%</strong> on eligible orders + future purchases</p>
        </motion.div>

        {/* Animated Arrow 2 */}
        <div className="md:col-span-1 flex items-center justify-center py-1">
          <svg viewBox="0 0 60 24" className="w-12 h-6 hidden md:block" fill="none">
            <motion.path
              d="M2 12H54"
              stroke="#1B6B6B"
              strokeWidth="2.5"
              strokeDasharray="6 6"
              animate={{ strokeDashoffset: [24, 0] }}
              transition={{ duration: 1.2, repeat: Infinity, ease: 'linear' }}
            />
            <path d="M48 6L55 12L48 18" stroke="#1B6B6B" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <ArrowRight className="w-5 h-5 text-[#1B6B6B] md:hidden rotate-90" />
        </div>

        {/* Node 3: Level 2 */}
        <motion.div
          whileHover={{ y: -3 }}
          className="md:col-span-3 rounded-2xl bg-[#EAF5F5] border border-[#1B6B6B]/30 p-4 text-center"
        >
          <span className="inline-block text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full bg-[#1B6B6B] text-white mb-2">
            Level 2 · 3%
          </span>
          <p className="text-xs font-extrabold text-[#0C2538]">Their Friends Shop</p>
          <p className="text-[11px] text-slate-600 mt-0.5">You earn <strong className="text-[#1B6B6B]">3%</strong> extra automatically in your Wallet</p>
        </motion.div>
      </div>
    </div>
  );
}

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    type: 'register',
    title: 'Register Free',
    desc: 'Create your Collabo account in under 2 minutes with your email and mobile number — zero joining fees.',
  },
  {
    step: '02',
    type: 'links',
    title: 'Pick Products & Copy Links',
    desc: 'Explore millions of products from our growing vendor network and generate your unique tracked referral links.',
  },
  {
    step: '03',
    type: 'share',
    title: 'Share Anywhere',
    desc: 'Share on Instagram, YouTube, WhatsApp, blogs, or Telegram. Every click and order is tracked in real time.',
  },
  {
    step: '04',
    type: 'wallet',
    title: 'Earn & Withdraw to Bank',
    desc: 'Receive 10% direct + 3% second-level rewards in your Collabo Wallet and withdraw directly to your bank account.',
  },
];

const fadeUp = {
  hidden: { opacity: 0, y: 24 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } },
};

const CreatorsPage = () => {
  const navigate = useNavigate();
  const [demoTab, setDemoTab] = useState('overview');
  const [copiedUrl, setCopiedUrl] = useState('');
  const [openFaq, setOpenFaq] = useState(0);

  // Interactive Dashboard Demo Live State
  const [conversions, setConversions] = useState(INITIAL_CONVERSIONS);
  const [demoStats, setDemoStats] = useState({
    clicks: 1482,
    l1Earned: 28450,
    l2Earned: 6120,
    wallet: 14820,
  });
  const [simIndex, setSimIndex] = useState(0);
  const [simToast, setSimToast] = useState(null);

  // Interactive Earnings Estimator
  const [directOrders, setDirectOrders] = useState(35);
  const [avgOrderValue, setAvgOrderValue] = useState(1500);
  const [l2Orders, setL2Orders] = useState(25);

  const estDirectMonthly = Math.round(directOrders * avgOrderValue * 0.10);
  const estL2Monthly = Math.round(l2Orders * avgOrderValue * 0.03);
  const estTotalMonthly = estDirectMonthly + estL2Monthly;
  const estAnnual = estTotalMonthly * 12;

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  const handleCopy = (url) => {
    try {
      navigator.clipboard?.writeText(url);
    } catch { /* ignore */ }
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(''), 1800);
  };

  const handleSimulateSale = () => {
    const template = SIMULATED_SALES_POOL[simIndex % SIMULATED_SALES_POOL.length];
    const newId = `ORD-${849300 + simIndex * 17}`;
    const newRow = {
      id: newId,
      ...template,
      status: 'Credited',
      time: 'Just now',
    };
    setConversions((prev) => [newRow, ...prev.slice(0, 5)]);
    setDemoStats((prev) => ({
      clicks: prev.clicks + 3,
      l1Earned: template.level.startsWith('L1') ? Math.round((prev.l1Earned + template.reward) * 100) / 100 : prev.l1Earned,
      l2Earned: template.level.startsWith('L2') ? Math.round((prev.l2Earned + template.reward) * 100) / 100 : prev.l2Earned,
      wallet: Math.round((prev.wallet + template.reward) * 100) / 100,
    }));
    setSimIndex((i) => i + 1);
    setSimToast(`+₹${template.reward.toFixed(2)} (${template.level}) credited from ${template.product}!`);
    setDemoTab('overview');
    setTimeout(() => setSimToast(null), 3200);
  };

  const scrollToSection = (id) => (e) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const maxWeeklyVal = Math.max(...WEEKLY_BARS.map((b) => b.l1 + b.l2));

  return (
    <div className="min-h-screen bg-white text-[#0C2538] overflow-x-hidden">
      {/* Inline keyframe for smooth marquee ticker */}
      <style>{`
        @keyframes collaboMarquee {
          0% { transform: translateX(0); }
          100% { transform: translateX(-50%); }
        }
        .collabo-marquee {
          display: flex;
          width: max-content;
          animation: collaboMarquee 32s linear infinite;
        }
        .collabo-marquee:hover {
          animation-play-state: paused;
        }
      `}</style>

      {/* Sticky Top Navbar — matching SellOnCollabo */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-gray-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link to="/" className="flex items-center gap-2">
              <img src="/collabo-logo.png" alt="Collabo" className="h-8 w-auto object-contain" />
            </Link>
            <span className="hidden sm:inline-flex items-center text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#EAF5F5] text-[#1B6B6B]">
              Affiliate Programme
            </span>
          </div>

          <nav className="hidden lg:flex items-center gap-6 text-[13px] font-semibold">
            <a href="#rewards" onClick={scrollToSection('rewards')} className="!text-slate-600 hover:!text-[#1B6B6B] transition-colors">Rewards</a>
            <a href="#dashboard-demo" onClick={scrollToSection('dashboard-demo')} className="!text-slate-600 hover:!text-[#1B6B6B] transition-colors">Dashboard Demo</a>
            <a href="#wallet" onClick={scrollToSection('wallet')} className="!text-slate-600 hover:!text-[#1B6B6B] transition-colors">Wallet &amp; Payouts</a>
            <a href="#how-it-works" onClick={scrollToSection('how-it-works')} className="!text-slate-600 hover:!text-[#1B6B6B] transition-colors">How It Works</a>
            <a href="#faq" onClick={scrollToSection('faq')} className="!text-slate-600 hover:!text-[#1B6B6B] transition-colors">FAQ &amp; Terms</a>
          </nav>

          <div className="flex items-center gap-2.5">
            <a
              href="mailto:info@collabo.co.in?subject=Collabo%20Affiliate%20Programme%20Enquiry"
              className="hidden sm:inline-flex items-center gap-1.5 text-[13px] font-semibold !text-[#0C2538] hover:!text-[#F26B3A] px-3 py-2 transition-colors"
            >
              <Mail className="w-3.5 h-3.5" /> Enquire
            </a>
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => navigate('/register')}
              className="bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-[13px] font-bold px-5 py-2.5 rounded-full shadow-sm transition-colors inline-flex items-center gap-1.5"
            >
              Register Free <ArrowRight className="w-3.5 h-3.5" />
            </motion.button>
          </div>
        </div>
      </header>

      {/* Clean Standard Two-Column Hero Section */}
      <div className="flex flex-col bg-gradient-to-b from-[#F8FBFD] via-white to-white">
        <section className="relative overflow-hidden">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 items-center gap-10 lg:gap-12">
              {/* Left Column: Clear Headline, Copy & CTAs */}
              <motion.div
                initial="hidden"
                animate="visible"
                variants={{
                  hidden: {},
                  visible: { transition: { staggerChildren: 0.08 } },
                }}
                className="lg:col-span-6"
              >
                <motion.div variants={fadeUp} className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EAF5F5] border border-[#1B6B6B]/20 text-[#1B6B6B] text-xs font-bold mb-5">
                  <Sparkles className="w-3.5 h-3.5" />
                  10% Direct · 3% Second-Level · Lifetime Potential
                </motion.div>

                <motion.h1 variants={fadeUp} className="text-3xl sm:text-5xl lg:text-[52px] font-extrabold text-[#0C2538] leading-[1.1] tracking-tight">
                  Already an Affiliate Marketer?{' '}
                  <span className="text-[#1B6B6B]">Discover Collabo.</span>
                </motion.h1>

                <motion.p variants={fadeUp} className="mt-5 text-[15px] sm:text-base text-slate-600 leading-relaxed max-w-xl">
                  Promote <strong className="text-[#0C2538]">millions of products</strong> from our growing vendor network. Earn <strong className="text-[#0C2538]">10% direct</strong> and <strong className="text-[#0C2538]">3% second-level</strong> rewards with lifetime earning potential on eligible future purchases — tracked in real time with direct bank payouts.
                </motion.p>

                <motion.div variants={fadeUp} className="mt-8 flex flex-wrap items-center gap-3.5">
                  <motion.button
                    whileHover={{ scale: 1.02, y: -1 }}
                    whileTap={{ scale: 0.98 }}
                    type="button"
                    onClick={() => navigate('/register')}
                    className="bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-sm font-bold px-7 py-3.5 rounded-xl shadow-[0_8px_20px_rgba(242,107,58,0.28)] transition-all inline-flex items-center gap-2"
                  >
                    Register &amp; Start Referring <ArrowRight className="w-4 h-4" />
                  </motion.button>
                  <motion.a
                    whileHover={{ scale: 1.02 }}
                    href="#dashboard-demo"
                    onClick={scrollToSection('dashboard-demo')}
                    className="border border-slate-300 bg-white !text-[#0C2538] hover:border-[#0C2538] text-sm font-bold px-6 py-3.5 rounded-xl transition-colors inline-flex items-center gap-2"
                  >
                    <Play className="w-3.5 h-3.5 text-[#1B6B6B] fill-[#1B6B6B]" /> Interactive Demo
                  </motion.a>
                </motion.div>

                <motion.div variants={fadeUp} className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-500">
                  <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-[#1B6B6B]" /> ₹0 Joining Fee</span>
                  <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-[#1B6B6B]" /> Real-Time Attribution</span>
                  <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4 text-[#1B6B6B]" /> Direct Bank Payouts</span>
                </motion.div>
              </motion.div>

              {/* Right Column: Clean Standard Bento Two-Card Editorial Layout */}
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
                className="lg:col-span-6"
              >
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch">
                  {/* Portrait Card */}
                  <div className="sm:col-span-7 rounded-2xl overflow-hidden border border-slate-200/90 shadow-lg bg-[#F5F2EE] h-[340px] sm:h-[400px] relative">
                    <img
                      src="/images/creators-hero-portrait.jpg"
                      alt="Collabo Affiliate Creator"
                      className="w-full h-full object-cover object-[55%_12%]"
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-[#0C2538]/55 via-transparent to-transparent pointer-events-none" />
                    <div className="absolute bottom-3.5 left-3.5 bg-white/95 backdrop-blur-md px-3 py-1.5 rounded-full shadow-sm border border-slate-200/70 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      <span className="text-[11px] font-bold text-[#0C2538]">Live Commission Tracking</span>
                    </div>
                  </div>

                  {/* Stacked SaaS Metric Cards */}
                  <div className="sm:col-span-5 flex flex-col justify-between gap-4">
                    {/* Top Dark Wallet Card */}
                    <div className="rounded-2xl bg-[#0C2538] text-white p-5 shadow-lg flex-1 flex flex-col justify-between">
                      <div>
                        <p className="text-[11px] font-bold uppercase tracking-wider text-teal-200">
                          Collabo Wallet
                        </p>
                        <p className="text-3xl font-extrabold mt-2">₹34,570</p>
                      </div>
                      <div className="mt-4">
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-400/20 text-emerald-200 text-[11px] font-bold">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                          +₹249.90 · 10% Direct Credited
                        </span>
                      </div>
                    </div>

                    {/* Bottom White Pillars Card */}
                    <div className="rounded-2xl bg-white border border-slate-200/90 p-5 shadow-md flex-1 flex flex-col justify-center space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xl font-extrabold text-[#F26B3A]">10%</span>
                        <span className="text-xs font-semibold text-slate-600 text-right">Direct referral reward</span>
                      </div>
                      <div className="h-px bg-slate-100" />
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xl font-extrabold text-[#1B6B6B]">3%</span>
                        <span className="text-xs font-semibold text-slate-600 text-right">Second-level reward</span>
                      </div>
                      <div className="h-px bg-slate-100" />
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-xl font-extrabold text-[#0C2538]">₹100</span>
                        <span className="text-xs font-semibold text-slate-600 text-right">Min bank withdrawal</span>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* 5-Column Icon Highlights Bar — matching /sell */}
        <section className="shrink-0 bg-white border-y border-gray-200/90">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-y-5 lg:gap-y-0 lg:divide-x divide-gray-200">
              {HIGHLIGHTS.map((item) => (
                <div key={item.label} className="flex items-center justify-center gap-3 px-3">
                  <item.icon className="w-7 h-7 text-[#0C2538] shrink-0" strokeWidth={1.6} />
                  <div className="text-left leading-tight">
                    <p className="text-[15px] sm:text-[16px] font-extrabold text-[#0C2538]">{item.value}</p>
                    <p className="text-[12px] text-gray-600 mt-0.5">{item.label}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Live Animated Commission Ticker Strip */}
        <div className="bg-[#0C2538] text-white py-2.5 overflow-hidden border-b border-slate-800">
          <div className="collabo-marquee gap-4">
            {[...TICKER_ITEMS, ...TICKER_ITEMS].map((item, idx) => (
              <div
                key={idx}
                className="inline-flex items-center gap-2.5 px-4 py-1 rounded-full bg-white/10 border border-white/10 text-xs mx-2 shrink-0"
              >
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${item.tier.includes('3%') ? 'bg-[#1B6B6B] text-white' : 'bg-[#F26B3A] text-white'
                  }`}>
                  {item.tier}
                </span>
                <span className="text-slate-200 font-medium">{item.cat}</span>
                <span className="font-extrabold text-emerald-300">{item.reward}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Rewards Structure: 10% Direct + 3% Second-Level + Lifetime + Animated Flow + Estimator */}
      <section id="rewards" className="bg-gradient-to-br from-[#F4FAFC] via-[#F8FBFD] to-[#ECF5F8] border-y border-slate-200/80 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-16 space-y-8">
          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.25 }}
            variants={fadeUp}
            className="text-center max-w-2xl mx-auto"
          >
            <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-[#1B6B6B] bg-[#EAF5F5] px-3 py-1 rounded-full mb-3">
              Two-Tier Commission Engine
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-[#0C2538] tracking-tight">
              Built for Serious Recurring Earnings
            </h2>
            <p className="text-sm text-slate-600 mt-2.5">
              Transparent commissions on every eligible sale — plus ongoing rewards as your referred community grows.
            </p>
          </motion.div>

          {/* Animated SVG Flow Illustration */}
          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            variants={fadeUp}
          >
            <ReferralFlowDiagram />
          </motion.div>

          {/* 3 Reward Cards */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                icon: Percent,
                iconBg: 'bg-[#FFF3EE] text-[#F26B3A]',
                stat: '10%',
                statColor: 'text-[#F26B3A]',
                tag: 'Direct Referral',
                title: 'Direct Referral Reward',
                desc: 'Earn a flat 10% reward on every eligible order placed through your storewide or product-specific referral link.',
              },
              {
                icon: Users,
                iconBg: 'bg-[#EAF5F5] text-[#1B6B6B]',
                stat: '3%',
                statColor: 'text-[#1B6B6B]',
                tag: 'Second-Level',
                title: 'Second-Level Referral Reward',
                desc: 'When your referred shoppers invite their friends and family, you earn an extra 3% reward on eligible second-level orders automatically.',
              },
              {
                icon: TrendingUp,
                iconBg: 'bg-indigo-50 text-indigo-600',
                stat: 'Lifetime',
                statColor: 'text-[#0C2538]',
                tag: 'Repeat Orders',
                title: 'Lifetime Earning Potential',
                desc: 'Keep earning on eligible future purchases made by your referred network, in accordance with Collabo programme terms.',
              },
            ].map((card, i) => (
              <motion.div
                key={card.title}
                initial={{ opacity: 0, y: 20 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ delay: i * 0.1, duration: 0.45 }}
                whileHover={{ y: -5 }}
                className="bg-white rounded-2xl p-6 sm:p-7 border border-slate-200/80 shadow-sm hover:shadow-lg transition-shadow"
              >
                <div className={`w-12 h-12 rounded-2xl ${card.iconBg} flex items-center justify-center mb-5`}>
                  <card.icon className="w-6 h-6" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span className={`text-4xl font-extrabold ${card.statColor}`}>{card.stat}</span>
                  <span className="text-xs font-bold uppercase tracking-wider text-slate-500">{card.tag}</span>
                </div>
                <h3 className="text-lg font-extrabold text-[#0C2538] mt-3">{card.title}</h3>
                <p className="text-[13.5px] text-slate-600 mt-2 leading-relaxed">{card.desc}</p>
              </motion.div>
            ))}
          </div>

          {/* Interactive Earnings Estimator */}
          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            variants={fadeUp}
            className="bg-white rounded-2xl border border-slate-200/90 p-6 sm:p-8 shadow-sm"
          >
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
              <div className="lg:col-span-7 space-y-5">
                <div>
                  <h3 className="text-lg font-extrabold text-[#0C2538]">Interactive Earnings Estimator</h3>
                  <p className="text-xs text-slate-500 mt-1">Slide to preview your 10% direct + 3% second-level monthly &amp; annual potential.</p>
                </div>

                <div>
                  <div className="flex justify-between text-xs font-bold text-[#0C2538] mb-1.5">
                    <span>Direct Referred Orders / month (10%)</span>
                    <span className="text-[#F26B3A]">{directOrders} orders</span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="300"
                    step="5"
                    value={directOrders}
                    onChange={(e) => setDirectOrders(Number(e.target.value))}
                    className="w-full accent-[#F26B3A] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-bold text-[#0C2538] mb-1.5">
                    <span>Second-Level Network Orders / month (3%)</span>
                    <span className="text-[#1B6B6B]">{l2Orders} orders</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="300"
                    step="5"
                    value={l2Orders}
                    onChange={(e) => setL2Orders(Number(e.target.value))}
                    className="w-full accent-[#1B6B6B] cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs font-bold text-[#0C2538] mb-1.5">
                    <span>Average Order Value</span>
                    <span className="text-[#0C2538]">₹{avgOrderValue.toLocaleString('en-IN')}</span>
                  </div>
                  <input
                    type="range"
                    min="300"
                    max="5000"
                    step="100"
                    value={avgOrderValue}
                    onChange={(e) => setAvgOrderValue(Number(e.target.value))}
                    className="w-full accent-[#0C2538] cursor-pointer"
                  />
                </div>
              </div>

              <div className="lg:col-span-5 bg-gradient-to-br from-[#0C2538] to-[#134E5E] text-white rounded-2xl p-6 space-y-4 shadow-lg">
                <p className="text-[11px] font-bold uppercase tracking-wider text-teal-200">Estimated Monthly Reward</p>
                <motion.p
                  key={estTotalMonthly}
                  initial={{ scale: 0.96, opacity: 0.7 }}
                  animate={{ scale: 1, opacity: 1 }}
                  className="text-4xl font-extrabold"
                >
                  ₹{estTotalMonthly.toLocaleString('en-IN')}
                </motion.p>
                <div className="space-y-2 pt-2 border-t border-white/10 text-xs">
                  <div className="flex justify-between text-slate-200">
                    <span>Direct (10% × {directOrders} orders)</span>
                    <span className="font-bold text-white">₹{estDirectMonthly.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-slate-200">
                    <span>Second-Level (3% × {l2Orders} orders)</span>
                    <span className="font-bold text-teal-200">₹{estL2Monthly.toLocaleString('en-IN')}</span>
                  </div>
                  <div className="flex justify-between text-slate-200 pt-2 border-t border-white/10">
                    <span>Projected Annual Potential</span>
                    <span className="font-extrabold text-[#FFB08E]">₹{estAnnual.toLocaleString('en-IN')} / yr</span>
                  </div>
                </div>
                <p className="text-[10px] text-slate-300/80">Illustrative estimate only. Actual earnings depend on eligible completed orders.</p>
              </div>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Genuine Interactive Dashboard Demonstration with Live Sale Simulator */}
      <section id="dashboard-demo" className="bg-white border-b border-gray-200 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-[#F26B3A] bg-[#FFF3EE] px-3 py-1 rounded-full mb-3">
                Genuine Interactive Demonstration
              </span>
              <h2 className="text-2xl sm:text-4xl font-extrabold text-[#0C2538] tracking-tight">
                Real-Time Referral Dashboard Preview
              </h2>
              <p className="text-sm text-slate-600 mt-2 max-w-2xl">
                Try clicking <strong className="text-[#0C2538]">Simulate New Sale</strong> or switch tabs below to experience real-time click tracking, Level-1 &amp; Level-2 payouts, and wallet settlements.
              </p>
            </div>
            <motion.button
              whileHover={{ scale: 1.04 }}
              whileTap={{ scale: 0.96 }}
              type="button"
              onClick={handleSimulateSale}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full bg-[#1B6B6B] hover:bg-[#145555] text-white text-xs font-bold shadow-md transition-colors self-start md:self-auto"
            >
              <Zap className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />
              Simulate New Referral Sale
            </motion.button>
          </div>

          {/* Browser-Framed Dashboard Demo */}
          <div className="rounded-2xl border border-slate-200 shadow-2xl overflow-hidden bg-[#F8FAFC] relative">
            {/* Live Simulated Toast Notification */}
            <AnimatePresence>
              {simToast && (
                <motion.div
                  initial={{ opacity: 0, y: -16, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -12 }}
                  className="absolute top-16 right-5 z-30 bg-emerald-600 text-white px-4 py-2.5 rounded-xl shadow-lg text-xs font-bold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{simToast}</span>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Window Top Bar */}
            <div className="bg-[#0C2538] px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-400" />
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" />
                <span className="ml-2 text-xs font-mono text-slate-300">collabo.co.in/affiliate-dashboard</span>
              </div>
              <div className="flex items-center gap-1.5 bg-white/10 p-1 rounded-lg">
                {[
                  { id: 'overview', label: 'Overview & Activity' },
                  { id: 'links', label: 'Referral Links' },
                  { id: 'wallet', label: 'Wallet & Withdrawals' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDemoTab(t.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-bold transition-colors ${demoTab === t.id
                        ? 'bg-[#F26B3A] text-white shadow-sm'
                        : 'text-slate-200 hover:bg-white/10'
                      }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Animated Tab Body */}
            <div className="p-5 sm:p-7">
              <AnimatePresence mode="wait">
                {demoTab === 'overview' && (
                  <motion.div
                    key="overview"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-6"
                  >
                    {/* KPI Row */}
                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                      {[
                        { label: 'Total Clicks (30d)', val: demoStats.clicks.toLocaleString('en-IN'), sub: '+18% this week', accent: 'text-[#0C2538]' },
                        { label: 'Level-1 Earnings (10%)', val: `₹${demoStats.l1Earned.toLocaleString('en-IN')}`, sub: 'Direct referrals', accent: 'text-[#F26B3A]' },
                        { label: 'Level-2 Earnings (3%)', val: `₹${demoStats.l2Earned.toLocaleString('en-IN')}`, sub: 'Network referrals', accent: 'text-[#1B6B6B]' },
                        { label: 'Available in Wallet', val: `₹${demoStats.wallet.toLocaleString('en-IN')}`, sub: 'Ready for bank transfer', accent: 'text-emerald-600' },
                      ].map((k) => (
                        <div key={k.label} className="bg-white rounded-xl p-4 border border-slate-200/80">
                          <p className="text-[11px] font-semibold text-slate-500">{k.label}</p>
                          <motion.p
                            key={k.val}
                            initial={{ scale: 1.06 }}
                            animate={{ scale: 1 }}
                            className={`text-2xl font-extrabold mt-1 ${k.accent}`}
                          >
                            {k.val}
                          </motion.p>
                          <p className="text-[11px] text-slate-400 mt-1">{k.sub}</p>
                        </div>
                      ))}
                    </div>

                    {/* 7-Day Animated Earnings Bar Chart + Conversions Split */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                      <div className="lg:col-span-4 bg-white rounded-xl border border-slate-200/80 p-4 flex flex-col justify-between">
                        <div className="flex items-center justify-between mb-3">
                          <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0C2538]">7-Day Earnings</h4>
                          <div className="flex items-center gap-2 text-[10px] font-bold">
                            <span className="inline-flex items-center gap-1 text-[#F26B3A]"><span className="w-2 h-2 rounded-sm bg-[#F26B3A]" />L1</span>
                            <span className="inline-flex items-center gap-1 text-[#1B6B6B]"><span className="w-2 h-2 rounded-sm bg-[#1B6B6B]" />L2</span>
                          </div>
                        </div>
                        <div className="h-44 flex items-end justify-between gap-2 pt-4">
                          {WEEKLY_BARS.map((bar, idx) => {
                            const l1Pct = Math.round((bar.l1 / maxWeeklyVal) * 100);
                            const l2Pct = Math.round((bar.l2 / maxWeeklyVal) * 100);
                            return (
                              <div key={bar.day} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end group">
                                <div className="w-full max-w-[26px] flex flex-col justify-end h-full gap-0.5">
                                  <motion.div
                                    initial={{ height: 0 }}
                                    whileInView={{ height: `${l2Pct}%` }}
                                    viewport={{ once: true }}
                                    transition={{ delay: idx * 0.06, duration: 0.5 }}
                                    title={`${bar.day} L2: ₹${bar.l2}`}
                                    className="w-full rounded-t-md bg-[#1B6B6B] group-hover:opacity-90"
                                  />
                                  <motion.div
                                    initial={{ height: 0 }}
                                    whileInView={{ height: `${l1Pct}%` }}
                                    viewport={{ once: true }}
                                    transition={{ delay: idx * 0.06, duration: 0.5 }}
                                    title={`${bar.day} L1: ₹${bar.l1}`}
                                    className="w-full rounded-b-sm bg-[#F26B3A] group-hover:opacity-90"
                                  />
                                </div>
                                <span className="text-[10px] font-bold text-slate-400">{bar.day}</span>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="lg:col-span-8 bg-white rounded-xl border border-slate-200/80 overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                          <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0C2538]">Real-Time Referral Conversions</h4>
                          <span className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /> Live Feed
                          </span>
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="bg-slate-50 text-[11px] text-slate-500 uppercase">
                              <tr>
                                <th className="px-4 py-2.5">Order ID</th>
                                <th className="px-4 py-2.5">Product</th>
                                <th className="px-4 py-2.5">Tier</th>
                                <th className="px-4 py-2.5">Reward</th>
                                <th className="px-4 py-2.5">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              <AnimatePresence initial={false}>
                                {conversions.map((row) => (
                                  <motion.tr
                                    key={row.id}
                                    initial={{ opacity: 0, backgroundColor: '#ECFDF5' }}
                                    animate={{ opacity: 1, backgroundColor: '#FFFFFF' }}
                                    transition={{ duration: 0.5 }}
                                    className="hover:bg-slate-50/70"
                                  >
                                    <td className="px-4 py-3 font-mono font-semibold text-slate-700">{row.id}</td>
                                    <td className="px-4 py-3 font-semibold text-[#0C2538]">{row.product}</td>
                                    <td className="px-4 py-3">
                                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${row.level.startsWith('L1') ? 'bg-[#FFF3EE] text-[#F26B3A]' : 'bg-[#EAF5F5] text-[#1B6B6B]'
                                        }`}>
                                        {row.level}
                                      </span>
                                    </td>
                                    <td className="px-4 py-3 font-extrabold text-emerald-600">+₹{row.reward.toFixed(2)}</td>
                                    <td className="px-4 py-3">
                                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${row.status === 'Credited' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                                        }`}>
                                        {row.status}
                                      </span>
                                    </td>
                                  </motion.tr>
                                ))}
                              </AnimatePresence>
                            </tbody>
                          </table>
                        </div>
                      </div>
                    </div>
                  </motion.div>
                )}

                {demoTab === 'links' && (
                  <motion.div
                    key="links"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="space-y-4"
                  >
                    <div className="bg-white rounded-xl border border-slate-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-extrabold text-[#0C2538]">Your Personal Storewide Referral Link</p>
                        <p className="text-xs font-mono text-[#1B6B6B] mt-1">https://collabo.co.in/?ref=COLLABO10</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy('https://collabo.co.in/?ref=COLLABO10')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0C2538] hover:bg-[#1B6B6B] text-white text-xs font-bold transition-colors self-start sm:self-auto"
                      >
                        {copiedUrl === 'https://collabo.co.in/?ref=COLLABO10' ? (
                          <><Check className="w-3.5 h-3.5" /> Copied</>
                        ) : (
                          <><Copy className="w-3.5 h-3.5" /> Copy Demo Link</>
                        )}
                      </button>
                    </div>

                    <div className="bg-white rounded-xl border border-slate-200/80 overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 text-[11px] text-slate-500 uppercase">
                            <tr>
                              <th className="px-4 py-2.5">Campaign / Product</th>
                              <th className="px-4 py-2.5">Clicks</th>
                              <th className="px-4 py-2.5">Orders</th>
                              <th className="px-4 py-2.5">Total Earned</th>
                              <th className="px-4 py-2.5 text-right">Action</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {DEMO_LINKS.map((item) => (
                              <tr key={item.name}>
                                <td className="px-4 py-3">
                                  <p className="font-bold text-[#0C2538]">{item.name}</p>
                                  <p className="text-[11px] font-mono text-slate-400">{item.url}</p>
                                </td>
                                <td className="px-4 py-3 font-semibold text-slate-700">{item.clicks}</td>
                                <td className="px-4 py-3 font-semibold text-slate-700">{item.orders}</td>
                                <td className="px-4 py-3 font-extrabold text-emerald-600">₹{item.earned.toLocaleString('en-IN')}</td>
                                <td className="px-4 py-3 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(item.url)}
                                    className="px-3 py-1 rounded-md border border-slate-200 hover:bg-slate-100 text-[11px] font-bold text-[#0C2538]"
                                  >
                                    {copiedUrl === item.url ? 'Copied!' : 'Copy'}
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </motion.div>
                )}

                {demoTab === 'wallet' && (
                  <motion.div
                    key="wallet"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    transition={{ duration: 0.22 }}
                    className="grid grid-cols-1 lg:grid-cols-12 gap-5"
                  >
                    <div className="lg:col-span-5 bg-white rounded-xl border border-slate-200/80 p-5 space-y-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-500">Available Wallet Balance</span>
                        <Wallet className="w-4 h-4 text-[#1B6B6B]" />
                      </div>
                      <p className="text-3xl font-extrabold text-[#0C2538]">₹{demoStats.wallet.toLocaleString('en-IN')}</p>
                      <div className="text-xs space-y-1.5 pt-2 border-t border-slate-100">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Pending Settlement</span>
                          <span className="font-bold text-amber-600">₹2,140.00</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Verified Bank Account</span>
                          <span className="font-bold text-[#0C2538]">HDFC •••• 4821</span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Minimum Withdrawal</span>
                          <span className="font-bold text-[#0C2538]">₹100</span>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate('/register')}
                        className="w-full py-2.5 rounded-lg bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-xs font-bold transition-colors"
                      >
                        Register to Activate Your Real Wallet
                      </button>
                    </div>

                    <div className="lg:col-span-7 bg-white rounded-xl border border-slate-200/80 overflow-hidden">
                      <div className="px-4 py-3 border-b border-slate-100">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0C2538]">Recent Bank Payout History (Demo)</h4>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {DEMO_PAYOUTS.map((p) => (
                          <div key={p.id} className="px-4 py-3.5 flex items-center justify-between gap-3 text-xs">
                            <div>
                              <p className="font-bold text-[#0C2538]">{p.bank}</p>
                              <p className="text-[11px] text-slate-400">{p.id} · {p.date}</p>
                            </div>
                            <div className="text-right">
                              <p className="font-extrabold text-[#0C2538]">₹{p.amount.toLocaleString('en-IN')}</p>
                              <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700">
                                {p.status}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </section>

      {/* Wallet & Bank Withdrawal Explanation with Bespoke 3D Editorial Illustration */}
      <section id="wallet" className="bg-[#F6FAFB] border-b border-slate-200/80 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            {/* Left: Bespoke 3D Wallet-to-Bank Illustration */}
            <motion.div
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.25 }}
              variants={fadeUp}
              className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/80 p-6 sm:p-8 shadow-sm flex flex-col items-center text-center"
            >
              <motion.img
                src="/images/creators-wallet-payout.jpg"
                alt="Collabo Wallet to Bank Transfer Illustration"
                loading="lazy"
                animate={{ y: [0, -8, 0] }}
                transition={{ duration: 4.5, repeat: Infinity, ease: 'easeInOut' }}
                className="w-64 sm:w-72 h-64 sm:h-72 object-contain mix-blend-multiply select-none"
              />
              <div className="mt-4 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EAF5F5] text-[#1B6B6B] text-xs font-bold">
                <Building2 className="w-3.5 h-3.5" />
                Direct IMPS / NEFT Bank Payouts (Min ₹100)
              </div>
            </motion.div>

            {/* Right: Real-Time Dashboard & Wallet Breakdown */}
            <div className="lg:col-span-7 space-y-5">
              <motion.div
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, amount: 0.2 }}
                variants={fadeUp}
                className="bg-white rounded-2xl p-6 sm:p-7 border border-slate-200/80 shadow-sm"
              >
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-[#EAF5F5] text-[#1B6B6B] flex items-center justify-center">
                    <BarChart3 className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-extrabold text-[#0C2538]">Real-Time Referral Dashboard</h3>
                </div>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Track every click, conversion, and Level-1 (10%) / Level-2 (3%) reward live — with transparent per-order status from placement through delivery settlement.
                </p>
              </motion.div>

              <motion.div
                initial="hidden"
                whileInView="visible"
                viewport={{ once: true, amount: 0.2 }}
                variants={fadeUp}
                className="bg-white rounded-2xl p-6 sm:p-7 border border-slate-200/80 shadow-sm"
              >
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 rounded-xl bg-[#FFF3EE] text-[#F26B3A] flex items-center justify-center">
                    <Wallet className="w-5 h-5" />
                  </div>
                  <h3 className="text-lg font-extrabold text-[#0C2538]">Collabo Wallet &amp; Bank Withdrawals</h3>
                </div>
                <ul className="space-y-2.5 text-[13.5px] text-slate-700 mt-3">
                  {[
                    'Verified order rewards credit automatically to your Collabo Wallet after delivery & return window',
                    'Withdraw anytime directly to your Indian bank account (Account Number + IFSC, min ₹100)',
                    'Track every withdrawal request and bank reference transparently inside Payout History',
                    'Prefer shopping? Redeem your available wallet balance instantly at Collabo checkout',
                  ].map((pt) => (
                    <li key={pt} className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-[#F26B3A] shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </motion.div>
            </div>
          </div>
        </div>
      </section>

      {/* How to Register & Start Referring — 4 Illustrated Steps */}
      <section id="how-it-works" className="bg-white border-b border-gray-200 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <motion.div
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
            variants={fadeUp}
            className="text-center max-w-2xl mx-auto mb-10"
          >
            <span className="inline-block text-[11px] font-bold uppercase tracking-wider text-[#1B6B6B] bg-[#EAF5F5] px-3 py-1 rounded-full mb-3">
              Simple 4-Step Onboarding
            </span>
            <h2 className="text-2xl sm:text-4xl font-extrabold text-[#0C2538] tracking-tight">
              How to Register &amp; Start Referring
            </h2>
            <p className="text-sm text-slate-600 mt-2">Go from sign-up to sharing your first referral link in under 2 minutes.</p>
          </motion.div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {HOW_IT_WORKS_STEPS.map((s, idx) => (
              <motion.div
                key={s.step}
                initial={{ opacity: 0, y: 24 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ delay: idx * 0.1, duration: 0.45 }}
                whileHover={{ y: -8 }}
                className="relative bg-white rounded-3xl p-5 border border-slate-200/90 shadow-sm hover:shadow-xl transition-all flex flex-col group"
              >
                <div className="relative mb-4">
                  <span className="absolute top-3 left-3 z-10 text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full bg-white/95 text-[#0C2538] shadow-sm border border-slate-200/80">
                    Step {s.step}
                  </span>
                  <StepSvgIllustration type={s.type} />
                </div>
                <h3 className="text-base font-extrabold text-[#0C2538] group-hover:text-[#1B6B6B] transition-colors">{s.title}</h3>
                <p className="text-[13px] text-slate-600 mt-2 leading-relaxed">{s.desc}</p>
              </motion.div>
            ))}
          </div>

          <div className="mt-10 text-center">
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => navigate('/register')}
              className="bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-sm font-bold px-8 py-3.5 rounded-full shadow-md transition-colors inline-flex items-center gap-2"
            >
              Create Your Affiliate Account <ArrowRight className="w-4 h-4" />
            </motion.button>
          </div>
        </div>
      </section>

      {/* Frequently Asked Questions & Programme Terms */}
      <section id="faq" className="bg-white border-b border-gray-200 scroll-mt-16">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-16">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#1B2741]">
              Frequently Asked Questions &amp; Programme Terms
            </h2>
            <p className="text-sm text-slate-500 mt-2">Everything you need to know before you start referring.</p>
          </div>

          <div className="max-w-3xl mx-auto space-y-2.5">
            {FAQS.map((f, i) => {
              const isOpen = openFaq === i;
              return (
                <div
                  key={f.q}
                  className={`rounded-xl border transition-colors overflow-hidden ${isOpen ? 'bg-orange-50/40 border-orange-200' : 'bg-[#F8FAFC] border-gray-200 hover:border-gray-300'
                    }`}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : i)}
                    className="w-full text-left px-5 py-4 flex items-center justify-between gap-4"
                  >
                    <span className="text-[13.5px] font-semibold text-[#1B2741]">{f.q}</span>
                    <motion.span animate={{ rotate: isOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
                      <ChevronDown className={`w-4 h-4 shrink-0 ${isOpen ? 'text-orange-500' : 'text-gray-400'}`} />
                    </motion.span>
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.22 }}
                        className="overflow-hidden"
                      >
                        <div className="px-5 pb-4">
                          <p className="text-[13px] text-gray-600 leading-relaxed">{f.a}</p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          {/* Programme Terms Summary Box */}
          <div className="max-w-3xl mx-auto mt-10 bg-[#F4F7FA] border border-slate-200/90 rounded-2xl p-6 sm:p-7">
            <div className="flex items-center gap-2.5 mb-4">
              <FileText className="w-5 h-5 text-[#1B6B6B]" />
              <h3 className="text-base font-extrabold text-[#0C2538]">Affiliate Programme Terms Summary</h3>
            </div>
            <ul className="space-y-2 text-[12.5px] text-slate-600 leading-relaxed">
              {PROGRAMME_TERMS.map((term, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span className="text-[#1B6B6B] font-bold">•</span>
                  <span>{term}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 pt-4 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Full platform terms apply to all affiliate participants.</span>
              <Link to="/terms" className="font-bold text-[#1B6B6B] hover:text-[#F26B3A] inline-flex items-center gap-1">
                Read Full Terms &amp; Conditions <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Bottom Registration & Enquiry CTA Banner */}
      <section className="bg-[#1B2741] relative overflow-hidden">
        <div aria-hidden="true" className="absolute -left-24 -top-24 w-72 h-72 rounded-full bg-[#1B6B6B]/25 blur-3xl pointer-events-none" />
        <div aria-hidden="true" className="absolute -right-24 -bottom-24 w-72 h-72 rounded-full bg-[#F26B3A]/20 blur-3xl pointer-events-none" />
        <div className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-16 text-center">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white mb-2">
            Ready to Earn 10% Direct + 3% Second-Level Rewards?
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 mb-7 max-w-xl mx-auto">
            Join Collabo free today to access millions of products, real-time tracking, and direct bank withdrawals — or contact our team for affiliate partnership enquiries.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3.5">
            <motion.button
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={() => navigate('/register')}
              className="inline-flex items-center gap-2 bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-sm font-bold px-8 py-3.5 rounded-full shadow-lg transition-colors"
            >
              Register &amp; Start Referring <ArrowRight className="w-4 h-4" />
            </motion.button>
            <a
              href="mailto:info@collabo.co.in?subject=Collabo%20Affiliate%20Programme%20Enquiry"
              className="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 text-white border border-white/20 text-sm font-bold px-7 py-3.5 rounded-full transition-colors"
            >
              <Mail className="w-4 h-4" /> Affiliate Enquiry (info@collabo.co.in)
            </a>
          </div>
        </div>
      </section>

      {/* Clean Footer */}
      <footer className="bg-white border-t border-gray-200">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-gray-500">
            Collabo Inc. All rights reserved. | info@collabo.co.in
          </span>
          <div className="flex items-center gap-5 text-[11px] text-gray-500">
            <Link to="/" className="hover:text-gray-800">Marketplace</Link>
            <Link to="/sell" className="hover:text-gray-800">Sell on Collabo</Link>
            <Link to="/privacy" className="hover:text-gray-800">Privacy Policy</Link>
            <Link to="/terms" className="hover:text-gray-800">Terms &amp; Conditions</Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default CreatorsPage;
