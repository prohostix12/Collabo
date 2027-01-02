import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  ExternalLink,
  FileText,
  Link2,
  Mail,
  MousePointerClick,
  Play,
  Share2,
  ShieldCheck,
  Store,
  UserPlus,
  Wallet,
  Zap,
} from 'lucide-react';
import { COMPANY_ADDRESS_SHORT, COMPANY_NAME } from '../../utils/company';

const MARKETPLACE_CATEGORIES = [
  { name: 'Fashion & Apparel', note: '10% Direct L1', img: '/images/seller-strip-dress.jpg' },
  { name: 'Electronics & Audio', note: '10% Direct L1', img: '/images/seller-strip-headphones.jpg' },
  { name: 'Beauty & Skincare', note: '10% + 3% L2', img: '/images/seller-strip-beauty.jpg' },
  { name: 'Home & Furniture', note: '10% Direct L1', img: '/images/seller-strip-sofa.jpg' },
  { name: 'Kids & Toys', note: '10% + 3% L2', img: '/images/seller-strip-teddy.jpg' },
];

const COMMISSION_TIERS = [
  {
    rate: '10%',
    badge: 'Level-1 · Direct',
    title: 'Direct Referral Reward: 10%',
    desc: 'Earn a flat 10% commission on every eligible order placed directly through your storewide or product referral links.',
    accent: 'text-[#F26B3A]',
    pillBg: 'bg-[#FFE6DC] text-[#F26B3A]',
  },
  {
    rate: '3%',
    badge: 'Level-2 · Network',
    title: 'Second-Level Referral Reward: 3%',
    desc: 'Earn an extra 3% automatically whenever shoppers you referred share Collabo and generate eligible orders.',
    accent: 'text-[#1B6B6B]',
    pillBg: 'bg-[#E6F3F3] text-[#1B6B6B]',
  },
  {
    rate: 'Lifetime',
    badge: 'Programme Terms',
    title: 'Lifetime Earning Potential',
    desc: 'Receive ongoing rewards on eligible future purchases made by referred customers, according to Collabo programme terms.',
    accent: 'text-[#0C2538]',
    pillBg: 'bg-[#FDF3E7] text-[#0C2538]',
  },
];

const INITIAL_CONVERSIONS = [
  { id: 'ORD-849210', product: 'Wireless ANC Earbuds Pro', level: 'L1 · 10%', reward: 249.9, status: 'Credited' },
  { id: 'ORD-849184', product: 'Minimalist Ceramic Cookware Set', level: 'L1 · 10%', reward: 320.0, status: 'Credited' },
  { id: 'ORD-849102', product: 'Korean Glass Skin Serum Combo', level: 'L2 · 3%', reward: 55.5, status: 'Credited' },
  { id: 'ORD-849047', product: 'Ergonomic Laptop Stand', level: 'L1 · 10%', reward: 149.0, status: 'Pending Delivery' },
];

const SIMULATED_SALES_POOL = [
  { product: 'Portable Espresso Maker', level: 'L1 · 10%', reward: 289.0 },
  { product: 'Linen Summer Co-ord Set', level: 'L2 · 3%', reward: 66.0 },
  { product: 'Noise-Cancelling Headphones', level: 'L1 · 10%', reward: 399.0 },
  { product: 'Vitamin C Glow Trio Kit', level: 'L2 · 3%', reward: 49.5 },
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

const HOW_IT_WORKS_STEPS = [
  {
    step: '1',
    icon: UserPlus,
    title: 'Register Free',
    desc: 'Sign up in under 2 minutes with your email and mobile number — zero joining fees or follower minimums.',
  },
  {
    step: '2',
    icon: Link2,
    title: 'Pick Products & Copy Links',
    desc: 'Browse millions of products across verified vendors and copy your unique tracked referral links.',
  },
  {
    step: '3',
    icon: Share2,
    title: 'Share With Your Audience',
    desc: 'Post on Instagram, YouTube, WhatsApp, blogs, or Telegram — every click and conversion is tracked live.',
  },
  {
    step: '4',
    icon: Wallet,
    title: 'Earn & Withdraw to Bank',
    desc: 'Receive 10% direct + 3% second-level rewards in your Collabo Wallet and withdraw via IMPS/NEFT.',
  },
];

const FAQS = [
  {
    q: 'How do the 10% direct and 3% second-level referral rewards work?',
    a: 'You earn a 10% direct (Level-1) reward on eligible orders placed through your referral link. When shoppers you referred share Collabo with others and those second-level referrals place eligible orders, you automatically earn an extra 3% (Level-2) reward.',
  },
  {
    q: 'What does lifetime earning potential on eligible future purchases mean?',
    a: 'Once a new customer is linked to your referral under the programme terms, you can continue earning rewards on their eligible future purchases on Collabo, subject to active programme terms.',
  },
  {
    q: 'Is there any fee or minimum follower requirement to join?',
    a: 'No. Joining the Collabo Affiliate Programme is completely free with zero monthly fees or minimum follower limits.',
  },
  {
    q: 'How do Collabo Wallet and bank withdrawals work?',
    a: 'Pending rewards move to your Available Wallet Balance after order delivery and the return window. You can withdraw directly to your bank account using Account Number + IFSC (minimum ₹100) or redeem at checkout.',
  },
  {
    q: 'What happens if a referred order is cancelled or returned?',
    a: 'If a customer cancels before delivery or completes a return/refund, the pending reward for that order is automatically adjusted.',
  },
];

const PROGRAMME_TERMS = [
  'Direct referrals earn 10% and second-level referrals earn 3% on eligible completed orders, calculated on net eligible product value.',
  'Lifetime attribution applies to eligible future purchases made by referred accounts in accordance with active Collabo Affiliate Programme terms.',
  'Rewards remain Pending until delivery and completion of the return/cancellation window before crediting to your withdrawable Wallet.',
  'Bank withdrawals require valid bank account and IFSC details (minimum withdrawal ₹100) and standard verification.',
  'Self-referrals, fraudulent traffic, or policy violations may result in reward reversal or account suspension.',
];

function useAnimatedNumber(target, duration = 320) {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const startVal = currentRef.current;
    if (startVal === target) return;
    let rafId;
    const startTime = performance.now();

    const tick = (now) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(startVal + (target - startVal) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [target, duration]);

  return display;
}

const HERO_CONVEYOR_CARDS = [
  { id: 'reel-video', type: 'reel' },
  { id: 'share-earn', type: 'share' },
  { id: 'tier-curve', type: 'curve' },
  { id: 'bank-payout', type: 'payout' },
];

const REEL_REVIEW_LINES = [
  '"Best ANC under ₹2.5K!"',
  '"40hr battery · Deep bass"',
  '"Tap Share · Earn 10% L1"',
];

/** Metapic-style right-to-left stepped card conveyor that slots each card into the phone's hero section */
function HeroPhoneConveyor({ prefersReduced }) {
  const [step, setStep] = useState(0);
  const [reelLine, setReelLine] = useState(0);
  const reelVideoRef = useRef(null);
  const isReelCenter = !prefersReduced && step % HERO_CONVEYOR_CARDS.length === 0;

  useEffect(() => {
    if (prefersReduced) return;
    const timer = setInterval(() => {
      setStep((s) => s + 1);
    }, 2800);
    return () => clearInterval(timer);
  }, [prefersReduced]);

  useEffect(() => {
    const video = reelVideoRef.current;
    if (video) {
      if (isReelCenter) {
        video.currentTime = 0;
        const playPromise = video.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch(() => {});
        }
      } else {
        video.pause();
      }
    }

    if (!isReelCenter) {
      setReelLine(0);
      return;
    }
    const t1 = setTimeout(() => setReelLine(1), 900);
    const t2 = setTimeout(() => setReelLine(2), 1800);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [isReelCenter]);

  return (
    <div className="rounded-[26px] bg-gradient-to-br from-[#E6F3F3] via-[#EDF7F7] to-[#FFF1EA] py-6 sm:py-8 px-4 sm:px-6 relative overflow-hidden">
      {/* Centered Sleek iPhone Frame (Narrower & Taller) */}
      <div className="relative mx-auto w-[196px] sm:w-[210px] rounded-[34px] border-[6px] border-[#0C2538] bg-white shadow-2xl overflow-hidden z-10">
        {/* Status Bar + Dynamic Island */}
        <div className="px-4 pt-2 pb-1 flex items-center justify-between text-[8.5px] font-bold text-[#0C2538]">
          <span>9:41</span>
          <span className="w-12 h-3 rounded-full bg-[#0C2538]" />
          <span>5G</span>
        </div>

        {/* App Header */}
        <div className="px-3 py-1 flex items-center justify-between">
          <span className="text-[10.5px] font-extrabold text-[#0C2538]">Creator Reels</span>
          <span className="text-[8.5px] font-bold text-[#F26B3A]">10% Direct</span>
        </div>

        {/* Filter Pills */}
        <div className="px-3 pb-2 flex items-center gap-1">
          <span className="px-2 py-0.5 rounded-full bg-[#0C2538] text-white text-[7.5px] font-bold">Reels</span>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[7.5px] font-semibold">Reviews</span>
          <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[7.5px] font-semibold">Top Picks</span>
        </div>

        {/* Reserved Hero Card Slot inside Phone (active conveyor card lands right here) */}
        <div className="h-[138px] mx-2.5 mb-2 rounded-xl bg-slate-50/70 border border-dashed border-slate-200/80" />

        {/* Bottom 2-Column Mini Product Review Grid */}
        <div className="px-2.5 pb-2 grid grid-cols-2 gap-1.5">
          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200/80 p-1.5">
            <div className="h-16 rounded-md overflow-hidden mb-1">
              <img src="/images/seller-strip-beauty.jpg" alt="Skincare Review" className="w-full h-full object-cover" />
            </div>
            <p className="text-[8px] font-extrabold text-[#0C2538] truncate">Serum Review</p>
            <p className="text-[7.5px] font-bold text-[#1B6B6B]">+₹185 (10%)</p>
          </div>
          <div className="rounded-lg bg-[#F8FAFC] border border-slate-200/80 p-1.5">
            <div className="h-16 rounded-md overflow-hidden mb-1">
              <img src="/images/seller-strip-dress.jpg" alt="Fashion Try-On Reel" className="w-full h-full object-cover" />
            </div>
            <p className="text-[8px] font-extrabold text-[#0C2538] truncate">Try-On Reel</p>
            <p className="text-[7.5px] font-bold text-[#F26B3A]">+₹189 (10%)</p>
          </div>
        </div>

        {/* Bottom Home Indicator Bar */}
        <div className="py-2 flex justify-center bg-white">
          <span className="w-14 h-1 rounded-full bg-slate-300" />
        </div>
      </div>

      {/* Stepped Right-to-Left Conveyor Track Aligned to Phone's Hero Section */}
      <div className="pointer-events-none absolute inset-x-0 top-[104px] sm:top-[112px] h-[132px] z-20 flex items-center justify-center">
        {HERO_CONVEYOR_CARDS.map((card, idx) => {
          const total = HERO_CONVEYOR_CARDS.length;
          let pos = (idx - step) % total;
          if (pos < 0) pos += total;
          if (pos === 3) pos = -1; // -1 (left), 0 (in phone hero), +1 (right), +2 (offscreen right)

          const isWrappingToRight = pos === 2 && step > 0;
          const isCenter = pos === 0;
          const isVisible = pos === -1 || pos === 0 || pos === 1;
          const playActive = isCenter && !prefersReduced;

          return (
            <motion.div
              key={card.id}
              initial={false}
              animate={{
                x: pos * 194,
                y: 0,
                rotate: 0,
                scale: isCenter ? 1 : 0.94,
                opacity: isVisible ? 1 : 0,
              }}
              transition={
                isWrappingToRight || prefersReduced
                  ? { duration: 0 }
                  : { duration: 0.72, ease: [0.22, 1, 0.36, 1] }
              }
              style={{ zIndex: isCenter ? 30 : 20 }}
              className="absolute w-[170px] sm:w-[178px] h-[126px]"
            >
              {card.type === 'reel' && (
                <div className="w-full h-full rounded-xl overflow-hidden relative bg-slate-900 shadow-lg border border-white/80">
                  <video
                    ref={reelVideoRef}
                    src="/videos/creator-product-review.mp4"
                    poster="/images/creators-hero-portrait.jpg"
                    muted
                    loop
                    playsInline
                    preload="auto"
                    aria-label="Influencer Product Review Reel"
                    className="w-full h-full object-cover object-top"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0C2538]/90 via-transparent to-black/20" />
                  <motion.div
                    animate={playActive ? { y: [0, -2, 0] } : { y: 0 }}
                    transition={playActive ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.25 }}
                    className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-full bg-[#F26B3A] text-white text-[7.5px] font-extrabold shadow-sm"
                  >
                    +₹249 · 10% L1
                  </motion.div>
                  <div className="absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded-full bg-black/60 text-white text-[7.5px] font-bold flex items-center gap-1">
                    {playActive ? (
                      <span className="flex items-end gap-[1.5px] h-2" aria-hidden="true">
                        {[0, 1, 2].map((bar) => (
                          <motion.span
                            key={bar}
                            animate={{ height: ['3px', '8px', '4px'] }}
                            transition={{
                              duration: 0.55,
                              repeat: Infinity,
                              delay: bar * 0.14,
                              ease: 'easeInOut',
                            }}
                            className="w-[1.5px] rounded-full bg-emerald-400"
                          />
                        ))}
                      </span>
                    ) : (
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-400 opacity-60" />
                    )}
                    {playActive ? 'Playing' : '0:28 Reel'}
                  </div>
                  <motion.div
                    animate={playActive ? { opacity: 0, scale: 0.65 } : { opacity: 1, scale: 1 }}
                    transition={{ duration: 0.25 }}
                    className="absolute inset-0 flex items-center justify-center pointer-events-none"
                  >
                    <span className="relative w-7 h-7 rounded-full bg-white/95 text-[#0C2538] flex items-center justify-center shadow-md">
                      <Play className="w-3 h-3 fill-current ml-0.5" />
                    </span>
                  </motion.div>
                  <motion.div
                    animate={playActive ? { opacity: 1, y: 0 } : { opacity: 0, y: 6 }}
                    transition={{ duration: 0.28, ease: 'easeOut' }}
                    className="absolute bottom-[27px] left-2 right-2 flex items-center justify-between gap-1 pointer-events-none"
                  >
                    <motion.div
                      key={reelLine}
                      initial={playActive ? { opacity: 0, y: 4 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.25 }}
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-black/75 backdrop-blur-sm text-white shadow-sm max-w-[116px]"
                    >
                      <span className="flex items-center gap-[1.5px] shrink-0" aria-hidden="true">
                        {[0, 1, 2].map((bar) => (
                          <motion.span
                            key={bar}
                            animate={playActive ? { height: ['3px', '7px', '3px'] } : { height: '3px' }}
                            transition={{
                              duration: 0.45,
                              repeat: Infinity,
                              delay: bar * 0.12,
                              ease: 'easeInOut',
                            }}
                            className="w-[1.5px] rounded-full bg-[#F26B3A]"
                          />
                        ))}
                      </span>
                      <span className="text-[6.8px] font-bold truncate">
                        {REEL_REVIEW_LINES[reelLine]}
                      </span>
                    </motion.div>
                    <div className="inline-flex items-center gap-1 px-1 py-0.5 rounded-md bg-white/95 shadow-sm shrink-0">
                      <img
                        src="/images/seller-strip-headphones.jpg"
                        alt=""
                        className="w-3 h-3 rounded object-cover"
                      />
                      <span className="text-[6.8px] font-extrabold text-[#0C2538]">₹2,499</span>
                    </div>
                  </motion.div>
                  <div className="absolute bottom-2 left-2 right-2 flex items-end justify-between gap-1 text-white">
                    <div>
                      <p className="text-[8.5px] font-extrabold leading-tight">ANC Earbuds Review</p>
                      <p className="text-[7px] text-slate-200">4.9★ · 18.4K views</p>
                    </div>
                    <span className="px-1.5 py-0.5 rounded-full bg-white text-[#0C2538] text-[7px] font-extrabold shrink-0">
                      Share
                    </span>
                  </div>
                  <div className="absolute bottom-0 left-0 right-0 h-[2.5px] bg-white/25">
                    <motion.div
                      animate={playActive ? { width: ['0%', '100%'] } : { width: '0%' }}
                      transition={playActive ? { duration: 2.6, ease: 'linear' } : { duration: 0.2 }}
                      className="h-full bg-[#F26B3A]"
                    />
                  </div>
                </div>
              )}

              {card.type === 'share' && (
                <div className="w-full h-full rounded-xl bg-gradient-to-br from-[#E6F2FF] to-[#D6E9FF] border border-white shadow-lg p-3 flex flex-col items-center justify-center text-center">
                  <div className="flex items-center -space-x-2">
                    <motion.span
                      animate={playActive ? { y: [0, -4, 0] } : { y: 0 }}
                      transition={playActive ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut', delay: 0 } : { duration: 0.2 }}
                      className="w-7 h-7 rounded-full bg-[#E6F3F3] text-[#1B6B6B] border-2 border-white flex items-center justify-center shadow-sm"
                    >
                      <Link2 className="w-3 h-3" />
                    </motion.span>
                    <motion.img
                      src="/images/creators-hero-portrait.jpg"
                      alt="Collabo Creator"
                      animate={playActive ? { y: [0, -4, 0], scale: [1, 1.05, 1] } : { y: 0, scale: 1 }}
                      transition={playActive ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut', delay: 0.25 } : { duration: 0.2 }}
                      className="w-8 h-8 rounded-full object-cover object-top border-2 border-white shadow-sm relative z-10"
                    />
                    <motion.span
                      animate={playActive ? { y: [0, -4, 0] } : { y: 0 }}
                      transition={playActive ? { duration: 2.2, repeat: Infinity, ease: 'easeInOut', delay: 0.5 } : { duration: 0.2 }}
                      className="w-7 h-7 rounded-full bg-[#FFE6DC] text-[#F26B3A] border-2 border-white flex items-center justify-center shadow-sm"
                    >
                      <Wallet className="w-3 h-3" />
                    </motion.span>
                  </div>
                  <p className="text-[11px] font-extrabold text-[#0C2538] mt-2">Share Reels &amp; Earn</p>
                  <p className="text-[8.5px] font-semibold text-[#1B6B6B] mt-0.5">10% Direct · 3% Level-2</p>
                </div>
              )}

              {card.type === 'curve' && (
                <div className="w-full h-full rounded-xl bg-gradient-to-br from-[#DDF1F1] to-[#C6E6E6] border border-white shadow-lg p-3 flex flex-col justify-between relative overflow-hidden">
                  <div className="flex items-center justify-between">
                    <span className="px-2 py-0.5 rounded-full bg-[#0C2538] text-white text-[8px] font-extrabold">
                      10% + 3% Tier
                    </span>
                    <motion.span
                      animate={playActive ? { opacity: [0, 1, 1, 0], y: [3, 0, 0, -3] } : { opacity: 0, y: 3 }}
                      transition={playActive ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
                      className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[7.5px] font-extrabold shadow-xs"
                    >
                      +₹249
                    </motion.span>
                  </div>

                  <svg viewBox="0 0 120 34" fill="none" className="w-full h-8" aria-hidden="true">
                    <defs>
                      <linearGradient id="walletAreaGrad" x1="0" y1="0" x2="0" y2="34" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#1B6B6B" stopOpacity="0.28" />
                        <stop offset="100%" stopColor="#1B6B6B" stopOpacity="0" />
                      </linearGradient>
                      <linearGradient id="walletLineGrad" x1="4" y1="25" x2="116" y2="7" gradientUnits="userSpaceOnUse">
                        <stop offset="0%" stopColor="#FFFFFF" />
                        <stop offset="65%" stopColor="#1B6B6B" />
                        <stop offset="100%" stopColor="#F26B3A" />
                      </linearGradient>
                    </defs>
                    <motion.path
                      d="M4 25 C24 23, 36 12, 58 15 C76 18, 92 6, 114 7 L114 34 L4 34 Z"
                      fill="url(#walletAreaGrad)"
                      animate={playActive ? { opacity: [0.35, 0.9, 0.35] } : { opacity: 0.55 }}
                      transition={playActive ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
                    />
                    <motion.path
                      d="M4 25 C24 23, 36 12, 58 15 C76 18, 92 6, 114 7"
                      stroke="url(#walletLineGrad)"
                      strokeWidth="2.5"
                      strokeLinecap="round"
                      initial={{ pathLength: 1 }}
                      animate={playActive ? { pathLength: [0.25, 1, 1] } : { pathLength: 1 }}
                      transition={playActive ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
                    />
                    <motion.circle
                      cx={58}
                      cy={15}
                      r={6}
                      fill="#F26B3A"
                      fillOpacity="0.28"
                      animate={
                        playActive
                          ? { cx: [4, 34, 58, 90, 114], cy: [25, 16, 15, 8, 7], r: [4, 7, 5, 7.5, 5], opacity: [0.6, 0.2, 0.6, 0.2, 0.6] }
                          : { cx: 58, cy: 15, r: 4, opacity: 0 }
                      }
                      transition={playActive ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
                    />
                    <motion.circle
                      cx={58}
                      cy={15}
                      r={3.5}
                      fill="#0C2538"
                      stroke="#FFFFFF"
                      strokeWidth="1.5"
                      animate={
                        playActive
                          ? { cx: [4, 34, 58, 90, 114], cy: [25, 16, 15, 8, 7] }
                          : { cx: 58, cy: 15 }
                      }
                      transition={playActive ? { duration: 2.4, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
                    />
                  </svg>

                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-black text-[#0C2538]">Wallet: ₹34,570</p>
                      <p className="text-[8px] font-semibold text-[#1B6B6B]">Lifetime Repeat Orders</p>
                    </div>
                    <div className="flex items-end gap-0.5 h-4">
                      {[45, 70, 55, 100].map((h, bIdx) => (
                        <motion.span
                          key={bIdx}
                          style={{ height: `${h}%` }}
                          animate={
                            playActive
                              ? { scaleY: [0.55, 1, 0.65, 1] }
                              : { scaleY: 0.85 }
                          }
                          transition={
                            playActive
                              ? { duration: 1.4, repeat: Infinity, ease: 'easeInOut', delay: bIdx * 0.14 }
                              : { duration: 0.2 }
                          }
                          className={`w-1 origin-bottom rounded-t-sm ${bIdx === 3 ? 'bg-[#F26B3A]' : 'bg-[#1B6B6B]/60'}`}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {card.type === 'payout' && (
                <div className="w-full h-full rounded-xl bg-[#FFE6DC] border border-white shadow-lg p-3 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[8.5px] font-extrabold uppercase tracking-wider text-[#F26B3A]">
                      Bank Payout
                    </span>
                    <motion.span
                      animate={playActive ? { scale: [1, 1.12, 1] } : { scale: 1 }}
                      transition={playActive ? { duration: 2, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
                      className="w-6 h-6 rounded-full bg-white text-[#F26B3A] flex items-center justify-center shadow-xs"
                    >
                      <Building2 className="w-3 h-3" />
                    </motion.span>
                  </div>
                  <div className="flex items-center gap-1.5 my-1">
                    <span className="px-1.5 py-0.5 rounded bg-white text-[7.5px] font-bold text-[#0C2538]">Wallet</span>
                    <div className="flex-1 h-1 rounded-full bg-white/70 relative overflow-hidden">
                      <motion.span
                        animate={playActive ? { x: ['-100%', '220%'] } : { x: '45%' }}
                        transition={playActive ? { duration: 1.8, repeat: Infinity, ease: 'easeInOut' } : { duration: 0.2 }}
                        className="absolute inset-y-0 left-0 w-1/2 rounded-full bg-[#F26B3A]"
                      />
                    </div>
                    <span className="px-1.5 py-0.5 rounded bg-[#0C2538] text-[7.5px] font-bold text-white">Bank</span>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-extrabold text-[#0C2538] leading-snug">
                      Direct IMPS / NEFT
                    </p>
                    <p className="text-[8px] font-semibold text-slate-600 mt-0.5">
                      Account + IFSC · Min ₹100
                    </p>
                  </div>
                </div>
              )}
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}

const CreatorsPage = () => {
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();

  const [demoTab, setDemoTab] = useState('overview');
  const [copiedUrl, setCopiedUrl] = useState('');
  const [openFaq, setOpenFaq] = useState(0);

  // Interactive Dashboard Demo State
  const [conversions, setConversions] = useState(INITIAL_CONVERSIONS);
  const [demoStats, setDemoStats] = useState({
    clicks: 1482,
    l1Earned: 28450,
    l2Earned: 6120,
    wallet: 14820,
  });
  const [simIndex, setSimIndex] = useState(0);
  const [simToast, setSimToast] = useState(null);

  // Earnings Calculator State
  const [directOrders, setDirectOrders] = useState(35);
  const [avgOrderValue, setAvgOrderValue] = useState(1500);
  const [l2Orders, setL2Orders] = useState(25);

  const estDirectMonthly = Math.round(directOrders * avgOrderValue * 0.10);
  const estL2Monthly = Math.round(l2Orders * avgOrderValue * 0.03);
  const estTotalMonthly = estDirectMonthly + estL2Monthly;
  const estAnnual = estTotalMonthly * 12;

  const animDirectMonthly = useAnimatedNumber(estDirectMonthly);
  const animL2Monthly = useAnimatedNumber(estL2Monthly);
  const animTotalMonthly = useAnimatedNumber(estTotalMonthly);
  const animAnnual = useAnimatedNumber(estAnnual);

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
    setConversions((prev) => [{ id: newId, ...template, status: 'Credited' }, ...prev.slice(0, 4)]);
    setDemoStats((prev) => ({
      clicks: prev.clicks + 3,
      l1Earned: template.level.startsWith('L1') ? Math.round((prev.l1Earned + template.reward) * 100) / 100 : prev.l1Earned,
      l2Earned: template.level.startsWith('L2') ? Math.round((prev.l2Earned + template.reward) * 100) / 100 : prev.l2Earned,
      wallet: Math.round((prev.wallet + template.reward) * 100) / 100,
    }));
    setSimIndex((i) => i + 1);
    setSimToast(`+₹${template.reward.toFixed(2)} (${template.level}) credited from ${template.product}!`);
    setDemoTab('overview');
    setTimeout(() => setSimToast(null), 3000);
  };

  const scrollToSection = (id) => (e) => {
    e.preventDefault();
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const maxWeeklyVal = Math.max(...WEEKLY_BARS.map((b) => b.l1 + b.l2));

  return (
    <div className="min-h-screen bg-white text-[#0C2538] overflow-x-clip">
      {/* 1. Amazon / Flipkart Style Clean Sticky Partner Header */}
      <header className="sticky top-0 z-50 bg-white border-b border-slate-200/90 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-[68px] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 shrink-0">
            <Link to="/" className="flex items-center">
              <img src="/collabo-logo.png" alt="Collabo" className="h-10 sm:h-12 w-auto object-contain scale-[2.0] origin-left" />
            </Link>
            <span className="hidden sm:inline-block text-[11px] font-bold px-2.5 py-0.5 rounded bg-[#E6F3F3] text-[#1B6B6B] ml-12 sm:ml-16">
              Influencers
            </span>
          </div>

          <nav className="hidden lg:flex items-center gap-6">
            {[
              { id: 'network', label: 'Catalog' },
              { id: 'rewards', label: 'Commission Rates' },
              { id: 'wallet', label: 'Dashboard & Wallet' },
              { id: 'dashboard-demo', label: 'Live Demo' },
              { id: 'how-it-works', label: 'How It Works' },
              { id: 'faq', label: 'FAQ' },
            ].map((nav) => (
              <a
                key={nav.id}
                href={`#${nav.id}`}
                onClick={scrollToSection(nav.id)}
                className="text-xs font-semibold !text-slate-700 hover:!text-[#F26B3A] transition-colors"
              >
                {nav.label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <a
              href="mailto:info@collabo.co.in?subject=Collabo%20Affiliate%20Programme%20Enquiry"
              className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold !text-[#0C2538] hover:!text-[#1B6B6B]"
            >
              <Mail className="w-3.5 h-3.5" /> Enquire
            </a>
            <button
              type="button"
              onClick={() => navigate('/register')}
              className="rounded-lg bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-xs font-bold px-5 py-2.5 shadow-sm transition-colors inline-flex items-center gap-1.5"
            >
              Sign Up Free <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* 2. Metapic-Inspired Split Hero with Complete Influencer Reels & Product Reviews Phone */}
      <section className="bg-white border-b border-slate-200/80 lg:min-h-[calc(100vh-68px)] flex items-center">
        <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          {/* Left Column: Compact Editorial Lockup */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="lg:col-span-6 space-y-3.5 lg:pr-6"
          >
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F4FAFA] border border-[#1B6B6B]/15 text-[#1B6B6B] text-[11px] font-bold">
              <Store className="w-3 h-3 text-[#F26B3A]" />
              Collabo Affiliate &amp; Creator Programme
            </div>

            <h1 className="text-2xl sm:text-4xl lg:text-[40px] font-extrabold tracking-tight leading-[1.12] text-[#0C2538]">
              Already an Affiliate Marketer?{' '}
              <span className="text-[#1B6B6B]">Discover Collabo.</span>
            </h1>

            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-md">
              Tap into <strong className="text-[#0C2538]">millions of products</strong> and a growing vendor network. Earn{' '}
              <strong className="text-[#0C2538]">10% direct</strong> + <strong className="text-[#0C2538]">3% second-level</strong> rewards and lifetime earning potential — with real-time tracking and bank withdrawals.
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => navigate('/register')}
                className="bg-[#0C2538] hover:bg-[#F26B3A] text-white text-xs sm:text-[13px] font-bold px-6 py-2.5 rounded-full shadow-sm transition-colors inline-flex items-center gap-2"
              >
                Register &amp; Start Referring <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <a
                href="#dashboard-demo"
                onClick={scrollToSection('dashboard-demo')}
                className="bg-white hover:bg-slate-50 border border-slate-300 !text-[#0C2538] text-xs sm:text-[13px] font-bold px-5 py-2.5 rounded-full transition-colors inline-flex items-center gap-2"
              >
                <Play className="w-3 h-3 fill-current text-[#1B6B6B]" /> Live Demo
              </a>
            </div>

            <div className="pt-2">
              <a
                href="#network"
                onClick={scrollToSection('network')}
                className="inline-flex items-center gap-1.5 text-[11px] font-semibold !text-slate-500 hover:!text-[#0C2538] transition-colors"
              >
                Scroll to explore <span aria-hidden="true">»</span>
              </a>
            </div>
          </motion.div>

          {/* Right Column: Soft Pastel Container + Centered iPhone + Right-to-Left Card Conveyor */}
          <motion.div
            initial={prefersReduced ? false : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.08 }}
            className="lg:col-span-6 relative px-1 sm:px-3"
          >
            <HeroPhoneConveyor prefersReduced={prefersReduced} />
          </motion.div>
        </div>
      </section>

      {/* 3. Millions of Products & Growing Vendor Network */}
      <section id="network" className="bg-white border-b border-slate-200/80 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-14">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0C2538] tracking-tight">
                Millions of Products &amp; a Growing Vendor Network
              </h2>
              <p className="text-sm text-slate-600 mt-1.5">
                Recommend trending products across verified Indian sellers — with new brands and categories added every week.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/register')}
              className="text-xs font-bold text-[#1B6B6B] hover:text-[#F26B3A] inline-flex items-center gap-1 self-start md:self-auto"
            >
              Browse &amp; Start Promoting <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {MARKETPLACE_CATEGORIES.map((cat) => (
              <div
                key={cat.name}
                className="rounded-xl border border-slate-200/90 bg-white overflow-hidden hover:shadow-md transition-shadow"
              >
                <div className="h-32 bg-slate-100 overflow-hidden">
                  <img src={cat.img} alt={cat.name} loading="lazy" className="w-full h-full object-cover" />
                </div>
                <div className="p-3.5">
                  <p className="text-xs font-extrabold text-[#0C2538]">{cat.name}</p>
                  <p className="text-[11px] font-bold text-[#1B6B6B] mt-0.5">{cat.note}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Commission Structure (10% Direct · 3% Second-Level · Lifetime Potential) + Calculator */}
      <section id="rewards" className="bg-[#F8FAFC] border-b border-slate-200/80 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="text-center max-w-2xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0C2538] tracking-tight">
              Transparent Commission Rates &amp; Lifetime Potential
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              Earn across two referral tiers plus repeat customer purchases under Collabo programme terms.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-10">
            {COMMISSION_TIERS.map((tier) => (
              <div
                key={tier.title}
                className="rounded-xl bg-white border border-slate-200/90 p-6 shadow-sm flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-4">
                    <span className={`text-3xl font-black ${tier.accent}`}>{tier.rate}</span>
                    <span className={`text-[11px] font-bold px-2.5 py-1 rounded-md ${tier.pillBg}`}>{tier.badge}</span>
                  </div>
                  <h3 className="text-base font-extrabold text-[#0C2538]">{tier.title}</h3>
                  <p className="text-sm text-slate-600 mt-2 leading-relaxed">{tier.desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Compact Flipkart-Style Interactive Earnings Estimator */}
          <div className="rounded-xl bg-white border border-slate-200/90 p-6 sm:p-8 shadow-sm grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <h3 className="text-base font-extrabold text-[#0C2538]">Estimate Your Monthly Affiliate Earnings</h3>
              <div>
                <div className="flex justify-between text-xs font-bold text-[#0C2538] mb-1">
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
                <div className="flex justify-between text-xs font-bold text-[#0C2538] mb-1">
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
                <div className="flex justify-between text-xs font-bold text-[#0C2538] mb-1">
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

            <div className="lg:col-span-5 bg-[#F4FAFA] rounded-xl p-6 text-center border border-[#1B6B6B]/15 space-y-3">
              <p className="text-xs font-bold uppercase tracking-wider text-[#1B6B6B]">Projected Monthly Earnings</p>
              <p className="text-4xl font-black text-[#0C2538] tabular-nums">
                ₹{animTotalMonthly.toLocaleString('en-IN')}
              </p>
              <p className="text-xs font-semibold text-slate-600 tabular-nums">
                Annualized: ₹{animAnnual.toLocaleString('en-IN')} / year
              </p>
              <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-200/80 text-xs">
                <div className="bg-white rounded-lg p-2.5 border border-slate-200/70">
                  <p className="text-slate-500 font-semibold">Direct L1 (10%)</p>
                  <p className="font-extrabold text-[#F26B3A] tabular-nums">₹{animDirectMonthly.toLocaleString('en-IN')}</p>
                </div>
                <div className="bg-white rounded-lg p-2.5 border border-slate-200/70">
                  <p className="text-slate-500 font-semibold">Level-2 (3%)</p>
                  <p className="font-extrabold text-[#1B6B6B] tabular-nums">₹{animL2Monthly.toLocaleString('en-IN')}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Real-Time Referral Dashboard + Wallet & Bank Withdrawal Explanation */}
      <section id="wallet" className="bg-white border-b border-slate-200/80 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/90 p-6 sm:p-7">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-lg bg-[#E6F3F3] text-[#1B6B6B] flex items-center justify-center">
                  <BarChart3 className="w-5 h-5" />
                </div>
                <h2 className="text-xl font-extrabold text-[#0C2538]">Real-Time Referral Dashboard</h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed mb-4">
                Get complete visibility into every click, order attribution, and Level-1 (10%) / Level-2 (3%) payout as soon as shoppers buy through your links.
              </p>
              <ul className="space-y-2 text-xs sm:text-[13px] text-slate-700">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#1B6B6B] shrink-0 mt-0.5" />
                  <span>Live click &amp; conversion logs with per-order Pending → Credited status</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[#1B6B6B] shrink-0 mt-0.5" />
                  <span>Track storewide and product-specific campaign performance side by side</span>
                </li>
              </ul>
            </div>

            <div className="rounded-xl bg-[#F8FAFC] border border-slate-200/90 p-6 sm:p-7">
              <div className="flex items-center gap-3 mb-3">
                <div className="w-10 h-10 rounded-lg bg-[#FFE6DC] text-[#F26B3A] flex items-center justify-center">
                  <Wallet className="w-5 h-5" />
                </div>
                <h2 className="text-xl font-extrabold text-[#0C2538]">Wallet &amp; Bank Withdrawal</h2>
              </div>
              <p className="text-sm text-slate-600 leading-relaxed mb-4">
                Once delivered orders clear the return window, rewards move automatically into your Collabo Wallet — ready for direct bank withdrawal.
              </p>
              <ul className="space-y-2 text-xs sm:text-[13px] text-slate-700">
                <li className="flex items-start gap-2">
                  <Building2 className="w-4 h-4 text-[#F26B3A] shrink-0 mt-0.5" />
                  <span>Direct IMPS / NEFT transfer via Bank Account Number + IFSC (minimum ₹100)</span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#F26B3A] shrink-0 mt-0.5" />
                  <span>Full payout reference history or instant Collabo checkout redemption</span>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Genuine Dashboard Demonstration */}
      <section id="dashboard-demo" className="bg-[#F8FAFC] border-b border-slate-200/80 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-6">
            <div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0C2538] tracking-tight">
                Genuine Dashboard Demonstration
              </h2>
              <p className="text-sm text-slate-600 mt-1">
                Explore live metrics, generate demo links, or click <strong className="text-[#0C2538]">Simulate New Referral Sale</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={handleSimulateSale}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#1B6B6B] hover:bg-[#145555] text-white text-xs font-bold shadow-sm transition-colors self-start md:self-auto"
            >
              <Zap className="w-3.5 h-3.5 text-amber-300 fill-amber-300" />
              Simulate New Referral Sale
            </button>
          </div>

          <div className="rounded-xl bg-white border border-slate-200/90 shadow-md overflow-hidden relative">
            <AnimatePresence>
              {simToast && (
                <motion.div
                  initial={{ opacity: 0, y: -12 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -12 }}
                  className="absolute top-14 right-4 z-30 bg-emerald-600 text-white px-4 py-2 rounded-lg shadow-lg text-xs font-bold flex items-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{simToast}</span>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="bg-slate-50 border-b border-slate-200 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <MousePointerClick className="w-4 h-4 text-[#F26B3A]" />
                <span className="text-xs font-mono font-bold text-[#0C2538]">collabo.co.in/affiliate-dashboard</span>
              </div>
              <div className="flex items-center gap-1 bg-white border border-slate-200 p-1 rounded-lg">
                {[
                  { id: 'overview', label: 'Overview' },
                  { id: 'links', label: 'Referral Links' },
                  { id: 'wallet', label: 'Wallet & Payouts' },
                ].map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setDemoTab(t.id)}
                    className={`px-3.5 py-1.5 rounded-md text-xs font-bold transition-colors ${
                      demoTab === t.id ? 'bg-[#0C2538] text-white' : 'text-slate-600 hover:text-[#0C2538]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-5 sm:p-6">
              {demoTab === 'overview' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                    {[
                      { label: 'Total Clicks (30d)', val: demoStats.clicks.toLocaleString('en-IN'), accent: 'text-[#0C2538]' },
                      { label: 'Level-1 Earnings (10%)', val: `₹${demoStats.l1Earned.toLocaleString('en-IN')}`, accent: 'text-[#F26B3A]' },
                      { label: 'Level-2 Earnings (3%)', val: `₹${demoStats.l2Earned.toLocaleString('en-IN')}`, accent: 'text-[#1B6B6B]' },
                      { label: 'Available Wallet', val: `₹${demoStats.wallet.toLocaleString('en-IN')}`, accent: 'text-emerald-600' },
                    ].map((k) => (
                      <div key={k.label} className="bg-[#F8FAFC] rounded-lg p-4 border border-slate-200/70">
                        <p className="text-[11px] font-semibold text-slate-500">{k.label}</p>
                        <p className={`text-xl sm:text-2xl font-extrabold mt-1 ${k.accent}`}>{k.val}</p>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <div className="lg:col-span-4 bg-[#F8FAFC] rounded-lg border border-slate-200/70 p-4 flex flex-col justify-between">
                      <div className="flex items-center justify-between mb-3">
                        <h4 className="text-xs font-extrabold uppercase tracking-wider text-[#0C2538]">7-Day Earnings</h4>
                        <div className="flex items-center gap-2 text-[10px] font-bold">
                          <span className="text-[#F26B3A]">L1</span>
                          <span className="text-[#1B6B6B]">L2</span>
                        </div>
                      </div>
                      <div className="h-36 flex items-end justify-between gap-2 pt-2">
                        {WEEKLY_BARS.map((bar) => {
                          const l1Pct = Math.round((bar.l1 / maxWeeklyVal) * 100);
                          const l2Pct = Math.round((bar.l2 / maxWeeklyVal) * 100);
                          return (
                            <div key={bar.day} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                              <div className="w-full max-w-[22px] flex flex-col justify-end h-full gap-0.5">
                                <div style={{ height: `${l2Pct}%` }} className="w-full rounded-t-sm bg-[#1B6B6B]" />
                                <div style={{ height: `${l1Pct}%` }} className="w-full rounded-b-sm bg-[#F26B3A]" />
                              </div>
                              <span className="text-[10px] font-bold text-slate-400">{bar.day}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="lg:col-span-8 bg-white rounded-lg border border-slate-200/80 overflow-hidden">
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
                            {conversions.map((row) => (
                              <tr key={row.id} className="hover:bg-slate-50/70">
                                <td className="px-4 py-3 font-mono font-semibold text-slate-700">{row.id}</td>
                                <td className="px-4 py-3 font-semibold text-[#0C2538]">{row.product}</td>
                                <td className="px-4 py-3">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                      row.level.startsWith('L1') ? 'bg-[#FFE6DC] text-[#F26B3A]' : 'bg-[#E6F3F3] text-[#1B6B6B]'
                                    }`}
                                  >
                                    {row.level}
                                  </span>
                                </td>
                                <td className="px-4 py-3 font-extrabold text-emerald-600">+₹{row.reward.toFixed(2)}</td>
                                <td className="px-4 py-3">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                      row.status === 'Credited' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                                    }`}
                                  >
                                    {row.status}
                                  </span>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {demoTab === 'links' && (
                <div className="space-y-4">
                  <div className="bg-[#F8FAFC] rounded-lg border border-slate-200/80 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-extrabold text-[#0C2538]">Your Storewide Referral Link</p>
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

                  <div className="overflow-x-auto border border-slate-200/80 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[11px] text-slate-500 uppercase">
                        <tr>
                          <th className="px-4 py-2.5">Campaign / Product</th>
                          <th className="px-4 py-2.5">Clicks</th>
                          <th className="px-4 py-2.5">Orders</th>
                          <th className="px-4 py-2.5">Earned</th>
                          <th className="px-4 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {DEMO_LINKS.map((item) => (
                          <tr key={item.name}>
                            <td className="px-4 py-3 font-bold text-[#0C2538]">{item.name}</td>
                            <td className="px-4 py-3 text-slate-700">{item.clicks}</td>
                            <td className="px-4 py-3 text-slate-700">{item.orders}</td>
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
              )}

              {demoTab === 'wallet' && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-5 bg-[#F8FAFC] rounded-lg border border-slate-200/80 p-5 space-y-3">
                    <p className="text-xs font-bold text-slate-500">Available Wallet Balance</p>
                    <p className="text-3xl font-extrabold text-[#0C2538]">₹{demoStats.wallet.toLocaleString('en-IN')}</p>
                    <div className="text-xs space-y-1.5 pt-2 border-t border-slate-200/70">
                      <div className="flex justify-between">
                        <span className="text-slate-500">Pending Settlement</span>
                        <span className="font-bold text-amber-600">₹2,140.00</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Bank Account</span>
                        <span className="font-bold text-[#0C2538]">HDFC •••• 4821</span>
                      </div>
                    </div>
                  </div>
                  <div className="lg:col-span-7 border border-slate-200/80 rounded-lg divide-y divide-slate-100">
                    {DEMO_PAYOUTS.map((p) => (
                      <div key={p.id} className="px-4 py-3.5 flex items-center justify-between text-xs">
                        <div>
                          <p className="font-bold text-[#0C2538]">{p.bank}</p>
                          <p className="text-[11px] text-slate-400">{p.id} · {p.date}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-extrabold text-[#0C2538]">₹{p.amount.toLocaleString('en-IN')}</p>
                          <span className="text-[10px] font-bold text-emerald-700">{p.status}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 7. How It Works — Amazon / Flipkart Connected 4-Step Flow */}
      <section id="how-it-works" className="bg-white border-b border-slate-200/80 scroll-mt-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="text-center max-w-xl mx-auto mb-10">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0C2538] tracking-tight">
              How to Register &amp; Start Referring
            </h2>
            <p className="text-sm text-slate-600 mt-2">
              Your path to earning 10% direct + 3% second-level rewards in four simple steps.
            </p>
          </div>

          <div className="relative grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {/* Subtle connecting rail on desktop */}
            <div aria-hidden="true" className="hidden lg:block absolute top-11 left-[12%] right-[12%] h-[2px] bg-slate-200 z-0" />
            {HOW_IT_WORKS_STEPS.map((s) => {
              const Icon = s.icon;
              return (
                <div
                  key={s.step}
                  className="relative z-10 rounded-xl bg-white border border-slate-200/90 p-6 shadow-sm flex flex-col"
                >
                  <div className="flex items-center justify-between mb-4">
                    <div className="w-10 h-10 rounded-lg bg-[#E6F3F3] text-[#1B6B6B] flex items-center justify-center font-bold">
                      <Icon className="w-5 h-5" />
                    </div>
                    <span className="w-7 h-7 rounded-full bg-[#0C2538] text-white text-xs font-extrabold flex items-center justify-center">
                      {s.step}
                    </span>
                  </div>
                  <h3 className="text-base font-extrabold text-[#0C2538]">{s.title}</h3>
                  <p className="text-[13px] text-slate-600 mt-2 leading-relaxed">{s.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 8. Frequently Asked Questions & Programme Terms */}
      <section id="faq" className="bg-[#F8FAFC] scroll-mt-16">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
          <div className="text-center mb-8">
            <h2 className="text-2xl sm:text-3xl font-extrabold text-[#0C2538]">
              Frequently Asked Questions &amp; Programme Terms
            </h2>
            <p className="text-sm text-slate-500 mt-2">Everything you need to know before joining.</p>
          </div>

          <div className="space-y-2.5">
            {FAQS.map((f, i) => {
              const isOpen = openFaq === i;
              return (
                <div
                  key={f.q}
                  className={`rounded-xl border transition-colors overflow-hidden ${
                    isOpen ? 'bg-white border-[#F26B3A]/45 shadow-sm' : 'bg-white border-slate-200'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : i)}
                    className="w-full text-left px-5 py-4 flex items-center justify-between gap-4"
                  >
                    <span className="text-[13.5px] font-semibold text-[#0C2538]">{f.q}</span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180 text-[#F26B3A]' : 'text-slate-400'
                      }`}
                    />
                  </button>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }}
                        className="overflow-hidden"
                      >
                        <div className="px-5 pb-4">
                          <p className="text-[13px] text-slate-600 leading-relaxed">{f.a}</p>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>

          <div className="mt-8 bg-white border border-slate-200/90 rounded-xl p-6">
            <div className="flex items-center gap-2 mb-3">
              <FileText className="w-4 h-4 text-[#1B6B6B]" />
              <h3 className="text-sm font-extrabold text-[#0C2538]">Affiliate Programme Terms Summary</h3>
            </div>
            <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
              {PROGRAMME_TERMS.map((term, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="text-[#1B6B6B] font-bold">•</span>
                  <span>{term}</span>
                </li>
              ))}
            </ul>
            <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-500">Full platform terms apply to all affiliate participants.</span>
              <Link to="/terms" className="font-bold !text-[#1B6B6B] hover:!text-[#F26B3A] inline-flex items-center gap-1">
                Read Full Terms &amp; Conditions <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 9. Amazon / Flipkart Bookend Final CTA Banner */}
      <section className="bg-[#0C2538] text-white">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-14 text-center">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight mb-3">
            Ready to Monetize Your Audience with Collabo?
          </h2>
          <p className="text-sm text-slate-300 max-w-xl mx-auto mb-7 leading-relaxed">
            Register free today to promote millions of products and withdraw directly to your bank account — or reach out for affiliate enquiries.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-3.5">
            <button
              type="button"
              onClick={() => navigate('/register')}
              className="inline-flex items-center gap-2 bg-[#F26B3A] hover:bg-[#E05A2B] text-white text-sm font-bold px-7 py-3 rounded-lg shadow-md transition-colors"
            >
              Register &amp; Start Referring <ArrowRight className="w-4 h-4" />
            </button>
            <a
              href="mailto:info@collabo.co.in?subject=Collabo%20Affiliate%20Programme%20Enquiry"
              className="inline-flex items-center gap-2 bg-white/10 hover:bg-white/20 !text-white border border-white/25 text-sm font-bold px-6 py-3 rounded-lg transition-colors"
            >
              <Mail className="w-4 h-4" /> Affiliate Enquiry (info@collabo.co.in)
            </a>
          </div>
        </div>
      </section>

      {/* Clean E-Commerce Footer */}
      <footer className="bg-white border-t border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] text-gray-500 leading-relaxed">
            &copy; {new Date().getFullYear()} {COMPANY_NAME}. All rights reserved. | info@collabo.co.in
            <br />{COMPANY_ADDRESS_SHORT}
          </span>
          <div className="flex items-center gap-5 text-[11px]">
            <Link to="/" className="!text-gray-500 hover:!text-gray-800">Marketplace</Link>
            <Link to="/sell" className="!text-gray-500 hover:!text-gray-800">Sell on Collabo</Link>
            <Link to="/privacy" className="!text-gray-500 hover:!text-gray-800">Privacy Policy</Link>
            <Link to="/terms" className="!text-gray-500 hover:!text-gray-800">Terms &amp; Conditions</Link>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default CreatorsPage;
