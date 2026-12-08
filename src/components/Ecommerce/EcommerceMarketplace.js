import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Bell, BellRing, Search, ShoppingBag, Heart, User, Star, ArrowRight, ShieldCheck,
  ChevronRight, Plus, Minus, Trash2, CheckCircle2, Package,
  MapPin, CreditCard, Sparkles, Filter, LayoutDashboard, ShoppingCart,
  Percent, Tag, Eye, Info, Clock, BarChart3, RefreshCw, X,
  Check, Copy, LogOut, Lock, LogIn, Award, TrendingUp, Users, Settings, PlusCircle,
  Edit, EyeOff, Phone, Zap, Store, Sun, Moon,
  LayoutGrid, Cpu, Smartphone, Shirt, ShoppingBasket, Home as HomeIcon,
  Armchair, Dumbbell, BookOpen, Gamepad2, Plug, Film, Download,
  Mail, Shield, Calendar, Headphones, HeartPulse, Bath, Truck, Share2, Menu, ChevronLeft,
  Baby, Flower2, Gift, Gem, Hammer, Wallet, ExternalLink, Upload, ChevronDown, ChevronUp, Monitor
} from 'lucide-react';
import api from '../../services/api';
import { useAuth } from '../../contexts/AuthContext';
import { toast } from 'react-hot-toast';
import Footer from '../Layout/Footer';
import ChangePasswordModal from '../Layout/ChangePasswordModal';
import ChangeUsernameModal from '../Layout/ChangeUsernameModal';
import DatePicker, { yearsAgoStr } from '../Ads/DatePicker';
import DeleteAccountModal from '../Layout/DeleteAccountModal';
import DeviceManagementModal from '../Layout/DeviceManagementModal';
import VendorManagement from '../Dashboard/VendorManagement';
import WeeklyBestDealsSection from './WeeklyBestDealsSection';
import DiscoverySections from './DiscoverySections';
import SponsoredProducts from '../Ads/SponsoredProducts';
import { getRoundedCategoryIcon } from './CategoryIcons';

const CATEGORIES = [
  { name: 'All', icon: '🌟' },
  { name: 'Electronics', icon: '💻' },
  { name: 'Mobiles', icon: '📱' },
  { name: 'Fashion', icon: '👗' },
  { name: 'Grocery', icon: '🍏' },
  { name: 'Home & Kitchen', icon: '🍳' },
  { name: 'Beauty', icon: '💄' },
  { name: 'Furniture', icon: '🪑' },
  { name: 'Sports', icon: '⚽' },
  { name: 'Books', icon: '📚' },
  { name: 'Toys', icon: '🧸' },
  { name: 'Appliances', icon: '🔌' },
  { name: 'Kids', icon: '🧒' }
];

const BRANDS = [];

// Keyword → emoji guesses for auto-suggesting a new category's icon as the admin types its name.
// Longer/more specific keywords are listed first so "home improvement" doesn't match "home" first.
const CATEGORY_ICON_KEYWORDS = [
  ['home improvement', '🛠️'], ['home & kitchen', '🍳'], ['home decor', '🖼️'],
  ['kitchen', '🍳'], ['furniture', '🪑'], ['home', '🏠'],
  ['mobile', '📱'], ['phone', '📱'], ['electronics', '💻'], ['computer', '💻'], ['laptop', '💻'],
  ['camera', '📷'], ['audio', '🎧'], ['headphone', '🎧'], ['speaker', '🔊'], ['gaming', '🎮'], ['game', '🎮'],
  ['fashion', '👗'], ['clothing', '👕'], ['apparel', '👕'], ['shoe', '👟'], ['footwear', '👟'], ['bag', '👜'],
  ['jewellery', '💍'], ['jewelry', '💍'], ['watch', '⌚'],
  ['grocery', '🍏'], ['food', '🍎'], ['snack', '🍿'], ['beverage', '🥤'],
  ['beauty', '💄'], ['cosmetic', '💄'], ['personal care', '🧴'], ['skincare', '🧴'], ['hair', '💇'],
  ['health', '💊'], ['medicine', '💊'], ['pharma', '💊'], ['wellness', '🧘'], ['fitness', '🏋️'], ['sport', '⚽'],
  ['baby', '🍼'], ['kid', '🧒'], ['toy', '🧸'],
  ['book', '📚'], ['stationery', '✏️'], ['office', '🗂️'],
  ['appliance', '🔌'], ['hardware', '🔧'], ['tool', '🔧'], ['cleaning', '🧹'],
  ['pet', '🐾'], ['garden', '🌱'], ['plant', '🪴'], ['automotive', '🚗'], ['car', '🚗'], ['bike', '🏍️'],
  ['gift', '🎁'], ['korean', '🇰🇷'], ['accessor', '🎒'], ['luggage', '🧳'], ['travel', '🧳'],
  ['art', '🎨'], ['craft', '✂️'], ['music', '🎵'], ['festival', '🎉'],
];
const guessCategoryIcon = (name) => {
  const n = (name || '').trim().toLowerCase();
  if (!n) return '📦';
  const match = CATEGORY_ICON_KEYWORDS.find(([kw]) => n.includes(kw));
  return match ? match[1] : '📦';
};

// Admin Orders filter chips: which statuses each chip shows. `action` chips are the ones that need someone to do something.
const ORDER_FILTERS = [
  { key: 'all', label: 'All', statuses: null },
  { key: 'returns', label: 'Return requests', statuses: ['return_requested'], action: true, tone: 'red' },
  { key: 'new', label: 'To ship', statuses: ['pending', 'processing'], action: true, tone: 'orange' },
  { key: 'shipped', label: 'Shipped', statuses: ['shipped'] },
  { key: 'delivered', label: 'Delivered', statuses: ['delivered'] },
  { key: 'cancelled', label: 'Cancelled', statuses: ['cancelled'] },
  { key: 'closed', label: 'Returned / Refunded', statuses: ['returned', 'refunded', 'return_rejected'] },
];
const orderMatchesFilter = (ord, key) => {
  const f = ORDER_FILTERS.find(x => x.key === key);
  return !f || !f.statuses || f.statuses.includes(ord.status);
};

// "75% off" style text shown next to the struck-through price, like Amazon / Flipkart / Nykaa.
const discountPercentOf = (price, discounted) => {
  const p = Number(price), d = Number(discounted);
  if (!(p > 0) || !(d > 0) || d >= p) return 0;
  return Math.max(1, Math.round(((p - d) / p) * 100));
};
const DiscountBadge = ({ price, discounted, className = '' }) => {
  const pct = discountPercentOf(price, discounted);
  return pct ? <span className={`font-black text-orange-500 ${className}`}>{pct}% off</span> : null;
};

// The price actually being charged for a cart line: the variant's own price
// when one was selected, otherwise the product's discount price (unchanged
// legacy behaviour for non-variant products).
const cartItemUnitPrice = (item) => item.variant ? Number(item.variant.price) : item.product.discountPrice;

// De-duplicated {name, hex, image} per color value across a product's variants
// (image falls back to the product's own photo if that variant has none),
// used for the compact swatch row on listing cards. Returns [] for legacy
// non-variant products or variant products with no color-like attribute.
const getColorSwatches = (product) => {
  if (!product?.variants || product.variants.length === 0) return [];
  const colorKey = product.variants
    .flatMap(v => Object.keys(v.attributes || {}))
    .find(k => k.toLowerCase() === 'color');
  if (!colorKey) return [];
  const seen = new Map();
  product.variants.forEach(v => {
    const name = (v.attributes || {})[colorKey];
    if (name && !seen.has(name)) {
      seen.set(name, { name, hex: v.hex_code || '#CCCCCC', image: v.display_image || product.image });
    }
  });
  return Array.from(seen.values());
};

// Shared cart-item -> frontend-shape mapper, used everywhere the cart is
// fetched/updated so the selected variant (if any) travels with it consistently.
const formatCartItem = (item) => ({
  id: item.id,
  quantity: item.quantity,
  variant: item.variant_details || null,
  product: {
    ...item.product_details,
    discountPrice: Number(item.product_details.discount_price),
    discountPercent: item.product_details.discount_percent,
    reviewsCount: item.product_details.reviews_count,
    price: Number(item.product_details.price),
  },
});

const CAT_ICON_MAP = {
  'All':           { Icon: LayoutGrid,     color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Electronics':   { Icon: Cpu,            color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Mobiles':       { Icon: Smartphone,     color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Fashion':       { Icon: Shirt,          color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Grocery':       { Icon: ShoppingBasket, color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Home & Kitchen':{ Icon: HomeIcon,       color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Beauty':        { Icon: Sparkles,       color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Furniture':     { Icon: Armchair,       color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Sports':        { Icon: Dumbbell,       color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Books':         { Icon: BookOpen,       color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Toys':          { Icon: Gamepad2,       color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Appliances':    { Icon: Plug,           color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Mobile & Accessories': { Icon: Headphones, color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Health & Personal Care': { Icon: HeartPulse, color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Beauty & Personal Care': { Icon: Bath, color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Kids':              { Icon: Baby,           color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Korean Products':   { Icon: Flower2,        color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Jewellery':         { Icon: Gem,            color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Home Improvement':  { Icon: Hammer,         color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Toys & Games':      { Icon: Gamepad2,       color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Industrial & Scientific': { Icon: Settings, color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
  'Fashion & Apparel': { Icon: Shirt,          color: 'text-slate-900 dark:text-white', bg: 'bg-slate-100 dark:bg-slate-700' },
};
const getCatIcon = (name) => ({
  Icon: getRoundedCategoryIcon(name),
  color: 'text-[#1B2741] dark:text-white',
  bg: 'bg-slate-100 dark:bg-slate-700',
});

// Compact-isometric 3D category icon art (navy/orange duotone), used on the home
// page category strip in place of the plain line icons where we have matching art.
const CATEGORY_ICON_ART = {
  'Home & Kitchen': '/images/categories/home_kitchen.png',
  'Fashion & Apparel': '/images/categories/fashion_apparel.png',
  'Electronics': '/images/categories/electronics.png',
  'Mobile & Accessories': '/images/categories/mobile_accessories.png',
  'Health & Personal Care': '/images/categories/health_personal_care.png',
  'Beauty & Personal Care': '/images/categories/beauty_personal_care.png',
  'Kids': '/images/categories/kids.png',
  'Korean Products': '/images/categories/korean_products.png',
  'Jewellery': '/images/categories/jewellery.png',
  'Furniture': '/images/categories/furniture.png',
  'Home Improvement': '/images/categories/home_improvement.png',
  'Industrial & Scientific': '/images/categories/industrial_scientific.png',
  'Toys & Games': '/images/categories/toys_games.png',
};

// Renders product photos without cropping/zooming (object-contain instead of
// object-cover) so tall marketing-style photos aren't chopped. Parent supplies
// the sized, colored tile (e.g. aspect-square bg-slate-50); this just fills it.
// Single <img>, no blur filter -- cheap to paint even across large grids.
const ProductImage = ({ src, alt = '', imgClassName = '' }) => (
  src ? (
    <img loading="lazy" src={src} alt={alt} className={`w-full h-full object-contain ${imgClassName}`} />
  ) : (
    <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-300 dark:from-slate-700 dark:to-slate-800" />
  )
);

const PROMO_CARDS_DEFAULT = [
  { badge: 'MEGA SALE', title: 'Up to 60% Off', subtitle: 'Home & Kitchen essentials', cta: 'Shop Now', category: 'Home & Kitchen', bg: 'from-amber-500 to-orange-600' },
  { badge: 'NEW ARRIVALS', title: 'Kids Collection', subtitle: 'Toys & educational picks', cta: 'Explore', category: 'Kids', bg: 'from-violet-600 to-purple-700' },
  { badge: 'BEST SELLERS', title: 'Tech Gadgets', subtitle: 'Premium electronics', cta: 'View Deals', category: 'Electronics', bg: 'from-sky-500 to-blue-600' },
  { badge: 'TRENDING', title: 'Beauty Picks', subtitle: 'Skincare must-haves', cta: 'Shop Beauty', category: 'Beauty & Personal Care', bg: 'from-rose-500 to-pink-600' },
];

// Navbar wallet icon that draws attention to itself every 7 seconds: the lid
// opens, the icon turns teal, the balance pops out above it and drops back
// inside, then everything returns to the resting state.
const WALLET_ANIM_CSS = `
@keyframes wlt-color {
  0%, 100% { color: currentColor; filter: none; }
  10%, 86% { color: #0d9488; filter: drop-shadow(0 0 5px rgba(20,184,166,0.55)); }
}
@keyframes wlt-lid {
  0%, 100% { transform: rotate(0deg); }
  12%, 80% { transform: rotate(-32deg); }
}
@keyframes wlt-chip {
  0%, 12% { transform: translate(-50%, 10px) scale(0.3); opacity: 0; }
  26% { transform: translate(-50%, -16px) scale(1.06); opacity: 1; }
  34%, 66% { transform: translate(-50%, -13px) scale(1); opacity: 1; }
  80%, 100% { transform: translate(-50%, 8px) scale(0.3); opacity: 0; }
}
@keyframes wlt-ring {
  0%, 100% { box-shadow: 0 0 0 0 rgba(20,184,166,0); background-color: transparent; }
  14%, 60% { box-shadow: 0 0 0 3px rgba(20,184,166,0.22); background-color: rgba(204,251,241,0.55); }
}
.wlt-play .wlt-svg { animation: wlt-color 3s ease-in-out 1; }
.wlt-play .wlt-lid { animation: wlt-lid 3s cubic-bezier(.4,0,.2,1) 1; }
.wlt-play .wlt-chip { animation: wlt-chip 3s cubic-bezier(.34,1.4,.64,1) 1; }
.wlt-play { animation: wlt-ring 3s ease-in-out 1; }
.wlt-lid { transform-box: fill-box; transform-origin: 0% 100%; }
@media (prefers-reduced-motion: reduce) {
  .wlt-play, .wlt-play .wlt-svg, .wlt-play .wlt-lid, .wlt-play .wlt-chip { animation: none !important; }
}
`;

const AnimatedWalletIcon = ({ balance }) => {
  const [play, setPlay] = useState(false);
  useEffect(() => {
    let stop;
    const run = () => {
      setPlay(true);
      stop = setTimeout(() => setPlay(false), 3100);
    };
    const first = setTimeout(run, 1500);
    const every = setInterval(run, 7000);
    return () => { clearTimeout(first); clearInterval(every); clearTimeout(stop); };
  }, []);
  const amount = `₹${Number(balance || 0).toLocaleString('en-IN')}`;
  return (
    <span className={`relative inline-flex items-center justify-center w-6 h-6 rounded-lg ${play ? 'wlt-play' : ''}`}>
      <style>{WALLET_ANIM_CSS}</style>
      <svg className="wlt-svg w-[18px] h-[18px]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="9" width="18" height="11" rx="2.5" />
        <path className="wlt-lid" d="M3 9V7.2a2.2 2.2 0 0 1 2.2-2.2H17" />
        <circle cx="16.5" cy="14.5" r="1.2" fill="currentColor" stroke="none" />
      </svg>
      <span
        className="wlt-chip pointer-events-none absolute left-1/2 top-0 z-50 px-1.5 py-px rounded-full text-[9px] leading-[14px] font-black text-white bg-gradient-to-r from-teal-500 to-emerald-500 shadow-lg whitespace-nowrap"
        style={{ opacity: 0, transform: 'translate(-50%, 10px) scale(0.3)' }}
      >
        {amount}
      </span>
    </span>
  );
};

// Shrinks a picked image to a small PNG data URI (keeps transparency) so
// category pictures stay light even though they are stored with the settings.
const resizeImageToDataUri = (file, max = 200) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onerror = reject;
  reader.onload = () => {
    const img = new Image();
    img.onerror = reject;
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/png'));
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
});

const ShopByCategoryAdCarousel = ({ setFilterCategory, setCurrentView, categoryProducts, allProductsList, setSelectedProduct, promoCards }) => {
  const [adIndex, setAdIndex] = useState(0);
  const ads = promoCards && promoCards.length > 0 ? promoCards : PROMO_CARDS_DEFAULT;

  useEffect(() => {
    const timer = setInterval(() => setAdIndex(prev => (prev + 1) % ads.length), 2000);
    return () => clearInterval(timer);
  }, [ads.length]);

  const ad = ads[adIndex];
  const catProducts = (allProductsList || []).filter(p => p.category === ad.category).slice(0, 4);
  const adImages = (categoryProducts[ad.category] || []).slice(0, 4);

  return (
    <div className="relative rounded-2xl overflow-hidden shadow-md hover:shadow-lg transition-shadow h-full">
      {ads.map((a, i) => (
        <div key={i} className={`absolute inset-0 bg-gradient-to-b ${a.bg} transition-opacity duration-700 ${i === adIndex ? 'opacity-100' : 'opacity-0'}`} />
      ))}
      <div className="relative z-10 h-full flex flex-col justify-between p-4">
        <div>
          <span className="inline-block bg-white/25 backdrop-blur-sm text-white text-[8px] font-black tracking-widest uppercase px-2 py-0.5 rounded-full mb-1.5">{ad.badge}</span>
          <h3 className="text-base font-black text-white leading-snug">{ad.title}</h3>
          <p className="text-[10px] text-white/75 font-medium">{ad.subtitle}</p>
        </div>
        <div className="grid grid-cols-2 gap-3 my-3 flex-1">
          {adImages.map((img, i) => {
            const product = catProducts[i];
            return (
              <div
                key={i}
                onClick={() => { if (product) { setSelectedProduct(product); setCurrentView('details'); } else { setFilterCategory(ad.category); setCurrentView('listing'); } }}
                className="bg-white rounded-lg p-1 flex items-center justify-center shadow-xl hover:shadow-2xl transition-shadow hover:scale-105 transform duration-200 cursor-pointer border-2 border-white/80"
              >
                <img loading="lazy" src={img} alt="" className="w-full h-[110px] object-cover rounded-md" />
              </div>
            );
          })}
        </div>
        <span
          onClick={() => { setFilterCategory(ad.category); setCurrentView('listing'); }}
          className="self-start text-[10px] font-black text-white bg-white/20 px-3 py-1.5 rounded-lg backdrop-blur-sm cursor-pointer hover:bg-white/30 transition-colors"
        >{ad.cta} →</span>
      </div>
    </div>
  );
};

const CollaboAdBanner = ({ handleInviteFriendsClick }) => {
  return (
    <div className="w-full relative group overflow-hidden rounded-[32px] my-12 shadow-md h-[320px] md:h-[350px]">
      {/* ── Background Gradients ── */}
      <div className="absolute inset-0 bg-gradient-to-br from-orange-600 via-orange-500 to-rose-500" />
      
      {/* ── Glowing Mesh Orbs ── */}
      <div className="absolute -top-24 -left-20 w-80 h-80 bg-yellow-400/25 rounded-full blur-3xl animate-pulse" />
      <div className="absolute -bottom-24 right-1/4 w-96 h-96 bg-red-500/20 rounded-full blur-3xl" />
      
      {/* ── Grid Pattern Overlay ── */}
      <div className="absolute inset-0 bg-[linear-gradient(to_right,#ffffff05_1px,transparent_1px),linear-gradient(to_bottom,#ffffff05_1px,transparent_1px)] bg-[size:24px_24px]" />

      <div className="absolute inset-0 flex flex-col md:flex-row w-full h-full p-8 md:p-12 z-10">
        <div className="flex-1 flex flex-col items-start justify-center text-white px-0 md:pl-8 space-y-4">
          <h2 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tighter uppercase drop-shadow-md leading-none">
            Refer & Earn<br/>
            <span className="text-yellow-200">Forever</span>
          </h2>
          <p className="text-xs sm:text-sm md:text-base font-bold text-orange-50/90 max-w-xl leading-relaxed">
            Invite your friends to shop and earn up to <span className="text-white font-extrabold">10% commission</span> on every order they place — plus <span className="text-white font-extrabold">3% more</span> every time they refer someone else too! Your friends also get instant discounts on sign up.
          </p>
          <button
            onClick={handleInviteFriendsClick}
            className="bg-white text-orange-600 hover:bg-orange-50 font-black text-xs sm:text-sm px-8 py-4 rounded-2xl transition-all shadow-xl hover:shadow-2xl hover:-translate-y-0.5 uppercase tracking-widest mt-2 flex items-center gap-2">
            <Gift className="w-4 h-4 text-orange-600 animate-bounce" /> Invite Friends Now
          </button>
        </div>
        <div className="flex-1 hidden md:flex items-center justify-end pr-4 md:pr-8 relative">
          <video
            src="/videos/Referral_Voiceover.mp4"
            loop
            controls
            playsInline
            className="w-[320px] md:w-[480px] aspect-video object-cover rounded-2xl shadow-2xl border-4 border-white/20"
          />
        </div>
      </div>
    </div>
  );
};

const CollabEarnBanner = ({ handleInviteFriendsClick }) => {
  return (
    <div className="w-full relative overflow-hidden rounded-[28px] my-8" style={{minHeight:'335px',boxShadow:'0 24px 70px rgba(0,90,120,0.45)'}}>

      {/* ── BG: peacock blue gradient ── */}
      <div className="absolute inset-0" style={{background:'linear-gradient(115deg,#002136 0%,#004e6e 28%,#007a9a 55%,#00a4b4 78%,#00c8c0 100%)'}} />

      {/* glow orbs */}
      <div className="absolute" style={{top:'-100px',right:'30%',width:'420px',height:'420px',borderRadius:'50%',background:'rgba(0,200,192,0.15)',filter:'blur(80px)'}} />
      <div className="absolute" style={{bottom:'-80px',left:'-80px',width:'380px',height:'380px',borderRadius:'50%',background:'rgba(0,60,100,0.4)',filter:'blur(70px)'}} />

      {/* dot pattern */}
      <div className="absolute inset-0" style={{opacity:0.04,backgroundImage:'radial-gradient(circle,#fff 1px,transparent 1px)',backgroundSize:'24px 24px'}} />

      {/* image fade-in mask on the right */}
      <div className="absolute inset-y-0 right-0 w-2/5 hidden lg:block" style={{background:'linear-gradient(to right,transparent 0%,rgba(0,40,70,0.15) 100%)'}} />

      {/* ── MODEL IMAGE ── positioned right side, bottom-anchored */}
      <img loading="lazy"
        src="/affiliate-girl.jpg"
        alt="Collabo Partner"
        className="absolute bottom-0 right-0 hidden lg:block object-cover select-none pointer-events-none"
        style={{height:'105%',width:'340px',objectPosition:'center top',maskImage:'linear-gradient(to left,rgba(0,0,0,0.92) 45%,transparent 100%)',WebkitMaskImage:'linear-gradient(to left,rgba(0,0,0,0.92) 45%,transparent 100%)'}}
      />

      {/* ── MAIN CONTENT ── */}
      <div className="relative z-10 flex flex-col lg:flex-row items-stretch" style={{minHeight:'335px'}}>

        {/* LEFT: ad copy */}
        <div className="flex-1 flex flex-col justify-center pl-8 pr-8 pt-7 pb-7 gap-3.5 lg:max-w-[62%]">

          {/* Logo + urgency badge */}
          <div className="flex items-center gap-3 flex-wrap">
            <img loading="lazy" src="/collabo-logo.png" alt="Collabo" className="h-9 object-contain drop-shadow" style={{filter:'brightness(0) invert(1)'}} />
            
          </div>

          {/* Headline */}
          <style>{`
            @keyframes shareMoreMove {
              0%, 100% { transform: translateX(0); }
              50% { transform: translateX(12px); }
            }
            .share-more-animate {
              display: inline-block;
              animation: shareMoreMove 3s ease-in-out infinite;
            }
          `}</style>
          <div className="space-y-3">
            <h2 className="font-black leading-[0.95] tracking-tighter unstoppable-text" style={{fontSize:'clamp(2.5rem,4.8vw,3.9rem)',color:'rgba(255,255,255,0.72)'}}>
              Shop Smart<br/>
              <span className="share-more-animate" style={{WebkitTextStroke:'1.5px rgba(255,255,255,0.35)',color:'transparent'}}>Share More</span><br/>
              Earn Forever
            </h2>
          </div>

          {/* Social proof */}
          <div className="flex items-center gap-3">
            <div className="flex -space-x-2">
              {['bg-pink-400','bg-yellow-400','bg-blue-400','bg-green-400'].map((c,i) => (
                <div key={i} className={`w-8 h-8 rounded-full border-2 border-white/30 ${c} flex items-center justify-center text-[11px] font-black text-white`}>{['R','S','A','P'][i]}</div>
              ))}
            </div>
            <p className="text-[14px] font-semibold" style={{color:'rgba(255,255,255,0.75)'}}>
              <span className="text-white font-black">2,400+ creators</span> already earning with Collabo
            </p>
          </div>

          {/* CTA */}
          <div className="flex items-center">
            <button
              onClick={handleInviteFriendsClick}
              className="px-6 py-3 rounded-xl font-black text-xs uppercase tracking-widest transition-all duration-300 hover:scale-[1.05] active:scale-[0.98] hover:shadow-2xl hover:shadow-orange-500/20 flex items-center gap-2 text-white"
              style={{
                background: 'linear-gradient(135deg, #ff6b35 0%, #f7931e 100%)',
                boxShadow: '0 8px 30px rgba(247, 147, 30, 0.45)'
              }}
            >
              <Gift className="w-4 h-4 text-white animate-bounce" /> Invite Friends
            </button>
          </div>

        </div>

        {/* RIGHT: floating glassmorphic stats — absolutely positioned to the left of the girl image */}
        <div className="hidden lg:flex flex-col justify-center gap-2.5" style={{position:'absolute',right:'310px',top:'60%',transform:'translateY(-50%)',width:'180px',zIndex:20}}>
          <div className="rounded-2xl p-4 space-y-3"
            style={{background:'rgba(255,255,255,0.1)',backdropFilter:'blur(28px)',WebkitBackdropFilter:'blur(28px)',border:'1px solid rgba(255,255,255,0.22)',boxShadow:'0 12px 40px rgba(0,0,0,0.25),inset 0 1px 0 rgba(255,255,255,0.2)'}}>
            {[['₹50K+','Paid Last Month'],['10%','Max Commission'],['3%','Re-Referral Bonus']].map(([val,lbl]) => (
              <div key={lbl} className="text-center py-2.5 rounded-xl" style={{background:'rgba(255,255,255,0.07)',border:'1px solid rgba(255,255,255,0.1)'}}>
                <div className="text-base font-black text-white">{val}</div>
                <div className="text-[10px] font-bold uppercase tracking-wider mt-0.5" style={{color:'rgba(255,255,255,0.55)'}}>{lbl}</div>
              </div>
            ))}
          </div>
        </div>

      </div>
    </div>
  );
};

const KoreKartSection = ({ allProducts, setSelectedProduct, setCurrentView, setFilterCategory }) => {
  const [adIndex, setAdIndex] = useState(0);
  const koreanProducts = allProducts.filter(p => p.category === 'Korean Products');

  useEffect(() => {
    if (koreanProducts.length <= 4) return;
    const timer = setInterval(() => {
      setAdIndex(prev => (prev + 1) % Math.ceil(koreanProducts.length / 4));
    }, 4000); // Rotate groups of 4 products every 4 seconds
    return () => clearInterval(timer);
  }, [koreanProducts.length]);

  if (koreanProducts.length === 0) return null;

  // Get current group of 4 products for the left side preview
  const groupStart = adIndex * 4;
  const adProducts = koreanProducts.slice(groupStart, groupStart + 4);
  const favorites = koreanProducts.slice(0, 8); // Top 8 favorites on the right grid

  return (
    <div className="flex flex-col lg:flex-row gap-4 mt-12">
      
      {/* Left: Accent changing card (w-[400px]) */}
      <div className="w-full lg:w-[400px] flex-shrink-0">
        <div className="relative rounded-[32px] overflow-hidden shadow-md hover:shadow-lg transition-shadow h-full p-6 flex flex-col justify-between bg-gradient-to-br from-violet-500 via-purple-400 to-pink-400">
          <div className="absolute -top-10 -left-10 w-40 h-40 bg-purple-300/30 rounded-full blur-2xl animate-pulse" />
          <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-pink-300/30 rounded-full blur-2xl animate-pulse" />
          
          <div className="relative z-10">
            <span className="inline-block bg-white/20 backdrop-blur-sm text-white text-[9px] font-black tracking-widest uppercase px-2.5 py-1 rounded-full mb-3 animate-bounce">🌸 KoreKart Special</span>
            <h3 className="text-xl sm:text-2xl font-black text-white leading-tight mb-1">Trending K-Beauty & Finds</h3>
            <p className="text-[11px] text-white/80 font-medium">Handpicked pastel treats, kawaii aesthetics & viral skincare! ✨</p>
          </div>

          <div className="grid grid-cols-2 gap-3 my-4 flex-1 relative z-10">
            {adProducts.map((product) => (
              <div
                key={product.id}
                onClick={() => { setSelectedProduct(product); setCurrentView('details'); }}
                className="bg-white rounded-2xl p-2 flex items-center justify-center shadow-lg hover:shadow-xl transition-all hover:scale-105 transform duration-350 cursor-pointer border border-white/60 aspect-square animate-in fade-in slide-in-from-bottom-2"
              >
                <img loading="lazy" src={product.image} alt={product.name} className="max-h-full max-w-full object-contain rounded-lg p-1" />
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Right: Products Grid (flex-1) */}
      <div className="flex-1 min-w-0 space-y-5 lg:pl-4">
        <div>
          <span className="text-[10px] font-black tracking-widest text-purple-600 uppercase">Browse Collections</span>
          <h2 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">Korean Favorites</h2>
        </div>
        
        <div style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }} className="overflow-x-auto scrollbar-hide pb-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {favorites.map((product) => (
              <button
                key={product.id}
                onClick={() => { setSelectedProduct(product); setCurrentView('details'); }}
                className="flex flex-col items-center group cursor-pointer"
              >
                <div className="w-[120px] h-[120px] sm:w-[135px] sm:h-[135px] rounded-2xl overflow-hidden bg-white dark:bg-slate-800 shadow-sm group-hover:shadow-lg transition-all group-hover:-translate-y-1 border border-slate-200 dark:border-slate-700 p-2.5 flex items-center justify-center">
                  <img loading="lazy" src={product.image} alt={product.name} className="max-h-full max-w-full object-contain group-hover:scale-110 transition-transform duration-300" />
                </div>
                <span className="mt-2 text-xs font-bold text-slate-700 dark:text-slate-300 group-hover:text-purple-600 transition-colors text-center leading-tight line-clamp-1 w-28">{product.name}</span>
                <span className="text-xs font-black text-purple-600 mt-0.5">₹{product.discount_price || product.price}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

    </div>
  );
};

const JewellerySpotlightBanner = ({ allProducts, setSelectedProduct, setCurrentView, setFilterCategory }) => {
  const jewelleryProducts = allProducts.filter(p => p.category === 'Jewellery');
  const [startIndex, setStartIndex] = useState(0);

  useEffect(() => {
    if (jewelleryProducts.length < 2) return;
    const interval = setInterval(() => {
      setStartIndex(prev => (prev + 1) % jewelleryProducts.length);
    }, 3500);
    return () => clearInterval(interval);
  }, [jewelleryProducts.length]);

  if (jewelleryProducts.length === 0) return null;

  // Always show 8 cards (2 rows of 4)
  const spotlightProducts = Array.from({ length: 8 }, (_, i) => 
    jewelleryProducts[(startIndex + i) % jewelleryProducts.length]
  );

  const bgImage = spotlightProducts[0]?.image || jewelleryProducts[0]?.image;

  return (
    <div className="w-screen relative left-1/2 right-1/2 -ml-[50vw] -mr-[50vw] rounded-none overflow-hidden shadow-lg mt-12 mb-0 bg-gradient-to-br from-slate-950 via-slate-900 to-amber-900/60 py-12 sm:py-16 lg:py-20 px-4 sm:px-8 lg:px-12 flex items-center min-h-[500px] lg:min-h-[560px]">
      {bgImage && (
        <img loading="lazy" key={bgImage} src={bgImage} alt="" className="absolute inset-0 w-full h-full object-cover opacity-20 blur-[1px] transition-opacity duration-1000" />
      )}
      <div className="absolute -top-10 -left-10 w-40 h-40 bg-amber-400/20 rounded-full blur-2xl pointer-events-none" />
      <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-amber-600/10 rounded-full blur-2xl pointer-events-none" />

      <div className="max-w-7xl mx-auto w-full relative z-10 flex flex-col lg:flex-row items-center gap-8 sm:gap-10">
        {/* Left side - Text content */}
        <div className="lg:w-[35%] w-full flex flex-col justify-center">
          <h3 className="text-3xl sm:text-4xl lg:text-5xl font-black text-white leading-tight mb-3">
            Timeless Pieces,<br/>
            <span className="text-amber-300">Everyday Elegance</span>
          </h3>
          <p className="text-white/80 text-sm sm:text-base lg:text-lg mb-6">Earrings, jhumkas & more — handpicked designs to complete every look.</p>
          <button
            onClick={() => { setFilterCategory('Jewellery'); setCurrentView('listing'); }}
            className="bg-amber-400 text-slate-950 font-black text-xs sm:text-sm px-7 py-3.5 rounded-xl hover:bg-amber-300 transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5 uppercase tracking-wider flex items-center gap-2 w-fit">
            <Gem className="w-4.5 h-4.5" /> Shop Jewellery →
          </button>
        </div>

        {/* Right side - Product grid (8 products in 2 rows of 4) */}
        <div className="lg:w-[65%] w-full">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-3.5">
            {spotlightProducts.map((product, idx) => (
              <button
                key={`${product.id}-${idx}`}
                onClick={() => { setSelectedProduct(product); setCurrentView('details'); }}
                className="bg-white/95 dark:bg-slate-800/95 backdrop-blur-md rounded-xl p-3 flex flex-col items-center text-center group hover:shadow-xl transition-all duration-500 hover:-translate-y-1 cursor-pointer border border-white/20 dark:border-slate-700/50"
              >
                <div className="w-full aspect-square rounded-lg overflow-hidden bg-amber-50/50 dark:bg-slate-700/50 mb-2">
                  <img loading="lazy" src={product.image} alt={product.name} className="w-full h-full object-contain group-hover:scale-110 transition-transform duration-300 p-1" />
                </div>
                <p className="text-[11px] sm:text-xs font-bold text-slate-800 dark:text-white line-clamp-2 leading-tight mb-1">{product.name}</p>
                <div className="flex items-center gap-1.5 mt-auto">
                  <span className="text-sm font-black text-amber-600 dark:text-amber-400">₹{product.discount_price || product.price}</span>
                  {product.discount_price && <span className="text-[10px] text-slate-400 line-through">₹{product.price}</span>}
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

// Isolated so its 1-second tick only re-renders this small display, not the
// entire (huge) EcommerceMarketplace tree.
const DealsCountdownTimer = ({ anchorIso, timerHours }) => {
  const [timeLeft, setTimeLeft] = useState(0);

  useEffect(() => {
    if (!anchorIso) return;
    const anchor = new Date(anchorIso).getTime();
    const cycleMs = (timerHours || 4) * 3600 * 1000;

    const tick = () => {
      const now = Date.now();
      const cyclesPassed = Math.floor((now - anchor) / cycleMs);
      const cycleEnd = anchor + (cyclesPassed + 1) * cycleMs;
      setTimeLeft(Math.max(0, Math.round((cycleEnd - now) / 1000)));
    };

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [anchorIso, timerHours]);

  const h = Math.floor(timeLeft / 3600).toString().padStart(2, '0');
  const m = Math.floor((timeLeft % 3600) / 60).toString().padStart(2, '0');
  const s = (timeLeft % 60).toString().padStart(2, '0');

  return (
    <div className="flex items-center gap-1 font-mono text-sm font-black text-orange-500 bg-[#FFFBF5] dark:bg-slate-800 px-3 py-1 rounded-xl border border-orange-200/40">
      <span>{h}</span>:<span>{m}</span>:<span>{s}</span>
    </div>
  );
};

export default function EcommerceMarketplace({ inlineMode = false, onBackToSelect = null }) {
  const navigate = useNavigate();
  const location = useLocation();

  // Capture referral URL params immediately at render time (before any history effects strip the query string)
  const [initialRefCode] = useState(() => new URLSearchParams(window.location.search).get('ref') || '');
  const [initialPidParam] = useState(() => new URLSearchParams(window.location.search).get('pid') || '');
  // Signup/recruitment affiliate code from an "Invite Friends" link (?affiliate=CODE).
  // Persisted to localStorage so it survives browsing around before the visitor actually
  // registers (mirrors how referral_map persists for product referral links).
  const [signupAffiliateCode] = useState(() => {
    const fromUrl = new URLSearchParams(window.location.search).get('affiliate');
    if (fromUrl) {
      localStorage.setItem('signup_affiliate_code', fromUrl);
      return fromUrl;
    }
    return localStorage.getItem('signup_affiliate_code') || '';
  });

  // Navigation State
  const [currentView, setCurrentView] = useState(inlineMode ? 'dashboard' : 'home'); // home | listing | details | cart | checkout | success | wishlist | profile | tracking | dashboard | auth

  // App Core State
  const { user, login, logout, register, updateUser } = useAuth();
  const isLoggedIn = !!user;

  const [cart, setCart] = useState([]);
  const [isCategorySticky, setIsCategorySticky] = useState(false);
  // Shrinks the mobile Categories-page top strip once it's pinned under scroll,
  // Flipkart-app style — icons/text get smaller, not just stuck in place.
  const [isCatPageStripCompact, setIsCatPageStripCompact] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      const y = window.scrollY;
      setIsCategorySticky(prev => prev ? y > 150 : y > 300);
      setIsCatPageStripCompact(prev => prev ? y > 20 : y > 60);
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  const tickerExtraMessages = [
    'Login and earn upto 10% made by your friend.',
    'Refer, Re-Refer & Earn — Manage all in one place.',
    'Referral and redeem — earn more, spend smart.',
  ];
  // Per-product "Refer & Earn" link generation (any logged-in user, any product)
  const [referModalData, setReferModalData] = useState(null);
  const [referLoading, setReferLoading] = useState(false);
  const handleReferProduct = async (product) => {
    if (!isLoggedIn) { setCurrentView('auth'); return; }
    setReferLoading(true);
    try {
      // If this user themselves arrived at this product via someone else's referral link,
      // pass that code along so the backend can record them as this new link's upline.
      const refMap = JSON.parse(localStorage.getItem('referral_map') || '{}');
      const incomingCode = refMap[String(product.id)] || localStorage.getItem('referral_code') || '';
      const res = await api.post('/ecommerce/referral-links/generate/', { product: product.id, referral_code: incomingCode });
      setReferModalData(res.data);
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to generate referral link');
    } finally {
      setReferLoading(false);
    }
  };
  const [showInviteModal, setShowInviteModal] = useState(false);
  const handleInviteFriendsClick = () => {
    if (!isLoggedIn) { setCurrentView('auth'); return; }
    setShowInviteModal(true);
  };
  const [walletData, setWalletData] = useState(null);
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [walletPayouts, setWalletPayouts] = useState([]);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [showWithdrawForm, setShowWithdrawForm] = useState(false);
  const [withdrawAccountName, setWithdrawAccountName] = useState('');
  const [withdrawAccountNumber, setWithdrawAccountNumber] = useState('');
  const [withdrawIfsc, setWithdrawIfsc] = useState('');
  const [editBankDetails, setEditBankDetails] = useState(false);
  const fetchWalletData = () => {
    if (!isLoggedIn) return;
    api.get('/ecommerce/wallet/').then(res => setWalletData(res.data)).catch(() => {});
    api.get('/ecommerce/wallet/payouts/').then(res => setWalletPayouts(res.data.results || res.data || [])).catch(() => {});
  };
  useEffect(() => {
    if (isLoggedIn) {
      fetchWalletData();
    }
  }, [currentView, isLoggedIn]);
  const handleWithdraw = async () => {
    const amount = parseFloat(withdrawAmount);
    if (!amount || amount <= 0) {
      showToast('Enter a valid amount');
      return;
    }
    const hasSavedBank = !!walletData?.bank_details;
    const needsBankFields = !hasSavedBank || editBankDetails;
    if (needsBankFields && (!withdrawAccountName.trim() || !withdrawAccountNumber.trim() || !withdrawIfsc.trim())) {
      showToast('Bank account holder name, account number, and IFSC code are required');
      return;
    }
    setWithdrawing(true);
    try {
      await api.post('/ecommerce/wallet/withdraw/', {
        amount,
        account_holder_name: needsBankFields ? withdrawAccountName.trim() : '',
        account_number: needsBankFields ? withdrawAccountNumber.trim() : '',
        ifsc_code: needsBankFields ? withdrawIfsc.trim() : '',
      });
      showToast('Withdrawal requested! Admin will process it shortly.');
      setWithdrawAmount('');
      setWithdrawAccountName('');
      setWithdrawAccountNumber('');
      setWithdrawIfsc('');
      setEditBankDetails(false);
      setShowWithdrawForm(false);
      fetchWalletData();
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to request withdrawal');
    } finally {
      setWithdrawing(false);
    }
  };
  const [tickerMsgIndex, setTickerMsgIndex] = useState(0);
  useEffect(() => {
    const total = 1 + tickerExtraMessages.length; // admin coupon slot + the extra messages
    const id = setInterval(() => {
      setTickerMsgIndex(prev => (prev + 1) % total);
    }, 3000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (isLoggedIn) {
      const flag = localStorage.getItem('collabo_new_user') === '1';
      setIsNewUser(flag);
      if (flag) localStorage.removeItem('collabo_new_user');
    } else {
      setIsNewUser(false);
    }
  }, [isLoggedIn]);

  const [wishlist, setWishlist] = useState(() => {
    try { return JSON.parse(localStorage.getItem('collabo_wishlist') || '[]'); } catch { return []; }
  });
  useEffect(() => {
    localStorage.setItem('collabo_wishlist', JSON.stringify(wishlist));
  }, [wishlist]);
  useEffect(() => {
    if (user) {
      api.get('/ecommerce/wishlist/ids/').then(res => {
        if (Array.isArray(res.data) && res.data.length > 0) setWishlist(res.data);
      }).catch(() => {});
    }
  }, [user]);
  const [productsList, setProductsList] = useState([]);
  const [sellerProducts, setSellerProducts] = useState([]);
  const [selectedCatalogIds, setSelectedCatalogIds] = useState([]);
  const [bulkEditOpen, setBulkEditOpen] = useState(false);
  const [bulkPriceDelta, setBulkPriceDelta] = useState('');
  const [bulkStockDelta, setBulkStockDelta] = useState('');
  const [bulkSubmitting, setBulkSubmitting] = useState(false);
  const [addresses, setAddresses] = useState([]);
  const [showAddressForm, setShowAddressForm] = useState(false);
  const [editingAddressId, setEditingAddressId] = useState(null);
  const [addressFormData, setAddressFormData] = useState({
    name: '', phone: '', street_address: '', city: '', district: '', state: '', postal_code: '', is_default: false
  });
  const [customerOrders, setCustomerOrders] = useState([]);
  const [sellerOrders, setSellerOrders] = useState([]);
  const [trackedOrder, setTrackedOrder] = useState(null);
  // The full step-by-step courier path is collapsed by default on the order details page —
  // only the current status shows until the shopper asks to see the whole journey.
  const [showFullTracking, setShowFullTracking] = useState(false);
  useEffect(() => { setShowFullTracking(false); }, [trackedOrder?.id]);
  const [createdOrderId, setCreatedOrderId] = useState('');
  const [createdOrderDelivery, setCreatedOrderDelivery] = useState('');
  const [placingOrder, setPlacingOrder] = useState(false);
  const [activeProfileModal, setActiveProfileModal] = useState(null); // 'username' | 'password' | 'delete' | null
  const [cancelModal, setCancelModal] = useState(null); // order object or null
  const [cancelReason, setCancelReason] = useState('');
  const [cancelComment, setCancelComment] = useState('');
  const [cancelFiles, setCancelFiles] = useState([]);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const CANCEL_REASONS = [
    'Changed my mind',
    'Ordered by mistake / Duplicate order',
    'Found a better price elsewhere',
    'Delivery is taking too long',
    'Wrong item selected',
    'Wrong delivery address entered',
    'Item no longer needed',
    'Payment issue / Want to repay',
    'Other',
  ];
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState(null);
  // Variant selection on the product detail page: a dict of {attributeName: value}
  // the shopper has picked so far (e.g. {size: 'M', color: 'Black'}).
  const [selectedAttrs, setSelectedAttrs] = useState({});
  // Initialize directly from localStorage so the save effect never fires with []
  const [selectedCartItems, setSelectedCartItems] = useState(() => {
    try { return JSON.parse(localStorage.getItem('cart_selected_items') || '[]'); } catch { return []; }
  });

  // Save selections to localStorage on every change
  useEffect(() => {
    localStorage.setItem('cart_selected_items', JSON.stringify(selectedCartItems));
  }, [selectedCartItems]);

  const cartInitializedRef = useRef(false);
  const cartFetchedOnceRef = useRef(false);
  useEffect(() => {
    const cartIds = cart.map(i => i.id);
    if (!cartInitializedRef.current) {
      // Wait for the real initial fetchCart() API call to resolve — not just for
      // cartIds to be non-empty, since an empty cart is a valid initial state too
      // (e.g. a first-time "Buy Now" adds the very first item right after this
      // resolves, and that item must be treated as newly-added, not as part of
      // session restore).
      if (!cartFetchedOnceRef.current) return;
      cartInitializedRef.current = true;
      // Filter restored selection to only IDs still in cart (removes stale IDs from old sessions)
      setSelectedCartItems(prev => prev.filter(id => cartIds.includes(id)));
      return;
    }
    // After init: keep existing selections, remove deleted items, auto-select newly added items
    setSelectedCartItems(prev => {
      const valid = prev.filter(id => cartIds.includes(id));
      const newlyAdded = cartIds.filter(id => !prev.includes(id));
      return [...valid, ...newlyAdded];
    });
  }, [cart]);
  const [pincodeInput, setPincodeInput] = useState('');
  const [pincodeResult, setPincodeResult] = useState(null);

  const handleCheckPincode = async () => {
    if (pincodeInput.length !== 6 || isNaN(Number(pincodeInput))) {
      setPincodeResult('invalid');
      return;
    }
    
    if (!pincodeInput.startsWith('67') && !pincodeInput.startsWith('68') && !pincodeInput.startsWith('69')) {
      setPincodeResult('error');
      return;
    }

    setPincodeResult('checking');
    try {
      const response = await fetch(`https://api.postalpincode.in/pincode/${pincodeInput}`);
      const data = await response.json();
      if (data && data[0] && data[0].Status === 'Success') {
        setPincodeResult('success');
      } else {
        setPincodeResult('error');
      }
    } catch (error) {
      setPincodeResult('error');
    }
  };

  const [recentlyViewed, setRecentlyViewed] = useState(() => {
    try {
      const saved = localStorage.getItem('recently_viewed');
      return saved ? JSON.parse(saved) : [];
    } catch { return []; }
  });

  // Track recently viewed products & persist product ID in hash
  useEffect(() => {
    if (selectedProduct) {
      setRecentlyViewed(prev => {
        const filtered = prev.filter(p => p.id !== selectedProduct.id);
        const updated = [selectedProduct, ...filtered].slice(0, 10);
        localStorage.setItem('recently_viewed', JSON.stringify(updated));
        return updated;
      });
      if (currentView === 'details' && !inlineMode && window.location.hash.startsWith('#details')) {
        window.history.replaceState({ view: 'details', pid: selectedProduct.id }, '', `#details:${selectedProduct.id}`);
      }
    }
  }, [selectedProduct, currentView, inlineMode]);

  const [pendingSelectProductId, setPendingSelectProductId] = useState(null);
  const [activeReferral, setActiveReferral] = useState(null); // { product_id, referral_code, discount_percent, custom_price }

  const autoApplyCouponCode = (code) => {
    if (!isLoggedIn) {
      toast.error('Please login to apply coupon');
      setPostAuthView('home');
      setCurrentView('auth');
      return;
    }
    setCouponCode(code);
    const coupons = storeSettings.coupon_codes || [];
    const found = coupons.find(c => c.code?.toUpperCase() === code.toUpperCase());
    if (found) {
      setCouponApplied(true);
      setCouponDiscount((found.discount_percent || 0) / 100);
    }
    navigator.clipboard.writeText(code).catch(() => {});
    toast.success(`Coupon ${code} applied!`);
  };
  const openStorefront = (seller) => { setCurrentView('home'); };

  const openMediaUpload = async (product) => {
    setMediaUploadProduct(product);
    setMediaUploadFiles([]);
    setMediaUploadType('image');
    setMediaUploadTitle('');
    try {
      const res = await api.get(`/ecommerce/products/${product.id}/influencer-media/`);
      setProductMediaList(res.data || []);
    } catch { setProductMediaList([]); }
  };

  const handleMediaUpload = async () => {
    if (!mediaUploadFiles.length || !mediaUploadProduct) return;
    setMediaUploading(true);
    try {
      for (const file of mediaUploadFiles) {
        const fd = new FormData();
        fd.append('file', file);
        fd.append('media_type', file.type.startsWith('video') ? 'video' : 'image');
        fd.append('title', mediaUploadTitle || file.name);
        await api.post(`/ecommerce/products/${mediaUploadProduct.id}/influencer-media/upload/`, fd, {
          headers: { 'Content-Type': 'multipart/form-data' }
        });
      }
      showToast('Media uploaded successfully!', 'success');
      const res = await api.get(`/ecommerce/products/${mediaUploadProduct.id}/influencer-media/`);
      setProductMediaList(res.data || []);
      setMediaUploadFiles([]);
      setMediaUploadTitle('');
    } catch (err) {
      showToast(err.response?.data?.error || 'Upload failed', 'error');
    } finally { setMediaUploading(false); }
  };

  const deleteMedia = async (mediaId) => {
    try {
      await api.delete(`/ecommerce/influencer-media/${mediaId}/delete/`);
      setProductMediaList(prev => prev.filter(m => m.id !== mediaId));
      showToast('Media deleted');
    } catch { showToast('Failed to delete', 'error'); }
  };
  const [searchQuery, setSearchQuery] = useState('');
  const [searchSuggestions, setSearchSuggestions] = useState([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [searchFocused, setSearchFocused] = useState(false);
  const searchContainerRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
        setSearchFocused(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);
  const [darkMode, setDarkMode] = useState(false);

  // Filters State
  const [trendingPhoneBrand, setTrendingPhoneBrand] = useState('All');
  const [filterCategory, setFilterCategory] = useState('All');
  const [filterBrand, setFilterBrand] = useState('All');
  const [filterMinPrice, setFilterMinPrice] = useState(0);
  const [filterPrice, setFilterPrice] = useState(100000);
  const [filterRating, setFilterRating] = useState(0);
  const [filterDiscount, setFilterDiscount] = useState(0);
  const [filterInStock, setFilterInStock] = useState(false);
  const [filterFreeDelivery, setFilterFreeDelivery] = useState(false);
  const [sortBy, setSortBy] = useState('trending');
  const [showMobileFilter, setShowMobileFilter] = useState(false);

  // Checkout & Interactive Timeline States
  const [selectedAddress, setSelectedAddress] = useState(0);
  const [showAddressPicker, setShowAddressPicker] = useState(false);
  const addressAutoPicked = useRef(false);
  const [selectedPayment, setSelectedPayment] = useState('upi');
  const [codOption, setCodOption] = useState('partial_cod'); // 'partial_cod' (₹100 online, no ₹50 fee) | 'full_cod' (+₹50 fee)
  const [couponCode, setCouponCode] = useState('');
  const [couponApplied, setCouponApplied] = useState(false);
  const [couponDiscount, setCouponDiscount] = useState(0);
  const [redeemPoints, setRedeemPoints] = useState(false);
  const [redeemWallet, setRedeemWallet] = useState(false);
  const [showRewardModal, setShowRewardModal] = useState(false);
  const [isNewUser, setIsNewUser] = useState(false);
  const [supportTickets, setSupportTickets] = useState([]);
  const [supportSubject, setSupportSubject] = useState('');
  const [supportCategory, setSupportCategory] = useState('technical');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportPriority, setSupportPriority] = useState('medium');
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const [confirmModal, setConfirmModal] = useState(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [catalogVendorFilter, setCatalogVendorFilter] = useState('');
  const [catalogStatusFilter, setCatalogStatusFilter] = useState('all');
  const [showAddProductForm, setShowAddProductForm] = useState(false);

  const fetchSupportTickets = async () => {
    if (!user) return;
    try {
      const res = await api.get('/support/tickets/');
      setSupportTickets(Array.isArray(res.data) ? res.data : (res.data.results || []));
    } catch (err) { console.error('Error fetching tickets:', err); }
  };

  const submitSupportTicket = async () => {
    if (!supportSubject.trim() || !supportMessage.trim()) { toast.error('Subject and message are required'); return; }
    setSupportSubmitting(true);
    try {
      await api.post('/support/tickets/', { subject: supportSubject, category: supportCategory, message: supportMessage, priority: supportPriority });
      toast.success('Support ticket submitted!');
      setSupportSubject(''); setSupportMessage(''); setSupportCategory('technical'); setSupportPriority('medium');
      fetchSupportTickets();
    } catch (err) {
      const data = err.response?.data;
      const msg = data?.subject?.[0] || data?.message?.[0] || data?.detail || data?.error || 'Failed to submit ticket';
      toast.error(msg);
    }
    finally { setSupportSubmitting(false); }
  };

  // Image gallery details view state
  const [activeDetailImage, setActiveDetailImage] = useState('');
  // Listing-card color-swatch preview: {[productId]: imageUrl} — purely a hover/
  // click preview, doesn't touch the actual selected variant (that only happens
  // on the PDP), so Add to Cart from the card still adds the base product.
  const [cardImageOverride, setCardImageOverride] = useState({});
  const [lightboxImage, setLightboxImage] = useState(null);

  // Auth state
  const [authMode, setAuthMode] = useState('login'); // login | signup | otp | forgot | reset
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [resetLink, setResetLink] = useState({ uid: '', token: '' });
  const [resetPw, setResetPw] = useState('');
  const [resetPw2, setResetPw2] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const [verifyLink, setVerifyLink] = useState({ uid: '', token: '' });
  const [verifyStatus, setVerifyStatus] = useState('pending'); // pending | success | error
  const [verifyMessage, setVerifyMessage] = useState('');
  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const t = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  useEffect(() => {
    if (!(authMode === 'verify' && verifyLink.uid && verifyLink.token)) return;
    let cancelled = false;
    api.post('/auth/verify-email/', { uid: verifyLink.uid, token: verifyLink.token })
      .then(res => {
        if (cancelled) return;
        setVerifyStatus('success');
        setVerifyMessage(res.data?.message || 'Your email has been verified.');
      })
      .catch(err => {
        if (cancelled) return;
        setVerifyStatus('error');
        setVerifyMessage(err.response?.data?.error || 'This verification link is invalid or has expired.');
      })
      .finally(() => { setVerifyLink({ uid: '', token: '' }); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authMode, verifyLink.uid, verifyLink.token]);
  const [resetDone, setResetDone] = useState(false);
  const [loginUnverifiedEmail, setLoginUnverifiedEmail] = useState('');
  const [resendVerifyBusy, setResendVerifyBusy] = useState(false);
  const [postAuthView, setPostAuthView] = useState('home'); // view to return to after successful auth
  const [authEmail, setAuthEmail] = useState('');
  const [authUsername, setAuthUsername] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authPasswordConfirm, setAuthPasswordConfirm] = useState('');
  const [showAuthPassword, setShowAuthPassword] = useState(false);
  const [authPhone, setAuthPhone] = useState('');
  const [authDob, setAuthDob] = useState('');
  // My Profile -> Date of Birth inline editor (null = not editing)
  const [profileDob, setProfileDob] = useState(null);
  const [profileDobSaving, setProfileDobSaving] = useState(false);
  const [authAgreedToTerms, setAuthAgreedToTerms] = useState(false);
  const [authMarketingConsent, setAuthMarketingConsent] = useState(false);

  // Dashboard state — restore the last-viewed admin tab so a page reload doesn't
  // dump the admin back on the overview tab.
  const [adminView, setAdminView] = useState(() => {
    try { return localStorage.getItem('admin_view_tab') || 'overview'; } catch { return 'overview'; }
  }); // overview | products | orders | categories | brands | store-settings | affiliates | tickets | broadcast
  useEffect(() => {
    try { localStorage.setItem('admin_view_tab', adminView); } catch { /* ignore */ }
  }, [adminView]);
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [broadcastTarget, setBroadcastTarget] = useState('all'); // 'all' | 'buyers' | 'sellers'
  const [broadcastSending, setBroadcastSending] = useState(false);
  const [broadcastResult, setBroadcastResult] = useState(null);
  const [emailSubject, setEmailSubject] = useState('');
  const [emailMessage, setEmailMessage] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [emailResult, setEmailResult] = useState(null);
  const [subscriberCount, setSubscriberCount] = useState(null);
  const [subscriberList, setSubscriberList] = useState([]);
  const [subscriberListLoading, setSubscriberListLoading] = useState(false);
  const [adminWallets, setAdminWallets] = useState(null);
  const [expandedWalletLinkId, setExpandedWalletLinkId] = useState(null);
  const [adminWalletPayouts, setAdminWalletPayouts] = useState([]);
  const [processingPayoutId, setProcessingPayoutId] = useState(null);

  // --- History API for Back Button Support ---
  const prevViewRef = useRef(currentView);

  useEffect(() => {
    if (inlineMode) return;

    if (prevViewRef.current !== currentView) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      const hashVal = currentView === 'details' && selectedProduct ? `details:${selectedProduct.id}` : currentView;
      if (window.history.state?.view !== currentView) {
        const newUrl = currentView === 'home' ? window.location.pathname : `#${hashVal}`;
        window.history.pushState({ view: currentView, pid: selectedProduct?.id || null }, '', newUrl);
      }
      prevViewRef.current = currentView;
    }
  }, [currentView, inlineMode, selectedProduct]);

  useEffect(() => {
    if (inlineMode) return;

    const rawHash = window.location.hash.replace('#', '');
    const [hashView, hashPid] = rawHash.includes(':') ? rawHash.split(':') : [rawHash, null];
    const validViews = ['home', 'listing', 'details', 'cart', 'checkout', 'success', 'wishlist', 'profile', 'tracking', 'orders', 'dashboard', 'auth', 'support'];

    if (hashView === 'reset-password' && hashPid && hashPid.includes('.')) {
      const dot = hashPid.indexOf('.');
      setResetLink({ uid: hashPid.slice(0, dot), token: hashPid.slice(dot + 1) });
      setAuthMode('reset');
      setCurrentView('auth');
      // Drop the one-time token from the address bar and history straight away
      window.history.replaceState({ view: 'home' }, '', window.location.pathname + window.location.search);
      window.history.pushState({ view: 'auth' }, '', '#auth');
    } else if (hashView === 'verify-email' && hashPid && hashPid.includes('.')) {
      const dot = hashPid.indexOf('.');
      setVerifyLink({ uid: hashPid.slice(0, dot), token: hashPid.slice(dot + 1) });
      setAuthMode('verify');
      setCurrentView('auth');
      window.history.replaceState({ view: 'home' }, '', window.location.pathname + window.location.search);
      window.history.pushState({ view: 'auth' }, '', '#auth');
    } else if (hashView && hashView !== 'home' && validViews.includes(hashView)) {
      setCurrentView(hashView);
      if (hashView === 'details' && hashPid) {
        setPendingSelectProductId(hashPid);
      }
      // Always insert a clean home entry first so browser back → marketplace home, not out of the SPA
      window.history.replaceState({ view: 'home' }, '', window.location.pathname + window.location.search);
      window.history.pushState({ view: hashView, pid: hashPid || null }, '', `#${rawHash}`);
    } else if (window.history.state?.view && window.history.state.view !== 'home') {
      setCurrentView(window.history.state.view);
      if (window.history.state.view === 'details' && window.history.state.pid) {
        setPendingSelectProductId(window.history.state.pid);
      }
    } else {
      // Preserve query string so referral params (?ref=&pid=) are still readable by the referral effect.
      // When arriving with ?pid= from an external link (e.g. a seller's store page), mark this entry as
      // 'details' up front so the later currentView change doesn't push a second entry — otherwise one
      // browser-back from the product lands on this SPA's home view instead of the page that linked here.
      const baseState = initialPidParam ? { view: 'details', pid: initialPidParam } : { view: 'home' };
      window.history.replaceState(baseState, '', window.location.pathname + window.location.search);
    }

    const handlePopState = (event) => {
      const currentHash = window.location.hash.replace('#', '');

      if (event.state && event.state.view) {
        setCurrentView(event.state.view);
        if (event.state.view === 'details' && event.state.pid) {
          setPendingSelectProductId(event.state.pid);
        }
      } else {
        const fb = currentHash;
        const [fbView, fbPid] = fb.includes(':') ? fb.split(':') : [fb, null];
        if (fbView && validViews.includes(fbView)) {
          setCurrentView(fbView);
          if (fbView === 'details' && fbPid) setPendingSelectProductId(fbPid);
        } else {
          setCurrentView('home');
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [inlineMode]);
  // -------------------------------------------

  // Store Settings state (all admin-editable storefront content)
  const [storeSettings, setStoreSettings] = useState({
    ticker_text: 'Limited Offer: Get 20% off all tech products using coupon code COLLABO20',
    ticker_coupon_highlight: 'COLLABO20',
    hero_badge_text: 'Curated Digital Marketplace',
    hero_headline: 'Architectural Utility & Style',
    hero_subheadline: 'Premium goods and tech gear handpicked by leading designers. Balanced aesthetics for your workspace, fashion, and lifestyle.',
    hero_cta_primary: 'Browse Catalog',
    hero_cta_secondary: 'Product Spotlight',
    category_images: {},
    deals_product_ids: [],
    trending_product_ids: [],
    trending_phones_title: 'Trending Phones',
    trending_phones_subtitle: 'MOBILES',
    trending_phones_product_ids: [],
    coupon_codes: [
      { code: 'COLLABO20', discount_percent: 20, description: '20% off on all tech products' },
      { code: 'FIRSTBUY', discount_percent: 10, description: '10% off for first-time buyers' },
    ],
    product_ads: [
      { id: 1, image: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff', name: 'Nike Running Shoes', discountPrice: 2590, price: 6999, discountText: '63% OFF', linkId: '1' }
    ],
    testimonials: [
      { name: 'Kunal Verma', title: 'Verified Buyer', rating: 5, text: 'Absolutely flawless delivery! The Aero X1 Pro smartphone is an absolute beast. Battery lasts two full days of heavy usage.' },
      { name: 'Megha Sen', title: 'Verified Buyer', rating: 5, text: 'The organic matcha powder ceremony grade is incredibly rich. Exactly like the high-grade matcha I drank in Kyoto.' },
      { name: 'Advait Rao', title: 'Verified Buyer', rating: 4, text: 'Elysian office chair provides amazing back support. Setup was easy. Soft mesh is extremely breathable during summer.' },
      { name: 'Priya Sharma', title: 'Verified Buyer', rating: 5, text: 'Ordered the NovaPro ANC Wireless and the noise cancellation is absolutely incredible. Best headphones I have ever owned!' },
      { name: 'Rohan Mehta', title: 'Verified Buyer', rating: 5, text: 'The StealthPro keyboard is a game changer. Tactile feedback is perfect and the RGB lighting looks stunning on my desk setup.' },
    ],
    footer_tagline: 'Designed for visual excellence and premium utility. Inspired by modern SaaS platforms.',
    copyright_text: '© 2026 Collabo Marketplace Inc. All rights reserved.',
    hero_card_carousel_enabled: false,
    hero_card_slides: [],
    hero_sidecars: [],
    trusted_partners: [],
    trusted_partners_title: 'Allied Global Brands',
    promo_cards: [],
    shipping_charge: 99,
    free_shipping_threshold: 1500,
  });

  // Store settings edit state
  const [editSettings, setEditSettings] = useState(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [heroCardSlide, setHeroCardSlide] = useState(0);
  const carouselRef = React.useRef(null);
  useEffect(() => {
    if (currentView !== 'home') return;
    const interval = setInterval(() => {
      if (carouselRef.current) {
        const { scrollLeft, scrollWidth, clientWidth } = carouselRef.current;
        if (scrollLeft + clientWidth >= scrollWidth - 10) {
          carouselRef.current.scrollTo({ left: 0, behavior: 'smooth' });
        } else {
          carouselRef.current.scrollBy({ left: clientWidth, behavior: 'smooth' });
        }
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [currentView, storeSettings.coupon_codes]);
  // Testimonials carousel active slide
  const [testimonialSlide, setTestimonialSlide] = useState(0);
  // Product Ads carousel active slide
  const [activeAdIndex, setActiveAdIndex] = useState(0);
  useEffect(() => {
    if (currentView === 'details' && storeSettings.product_ads && storeSettings.product_ads.length > 0) {
      const interval = setInterval(() => {
        setActiveAdIndex((prev) => (prev + 1) % storeSettings.product_ads.length);
      }, 4000);
      return () => clearInterval(interval);
    }
  }, [currentView, storeSettings.product_ads]);
  
  const [activeSidecarIndex, setActiveSidecarIndex] = useState(0);
  useEffect(() => {
    if (currentView === 'home') {
      const interval = setInterval(() => {
        setActiveSidecarIndex(prev => prev + 1);
      }, 2000);
      return () => clearInterval(interval);
    }
  }, [currentView]);

  // Categories and Brands dynamic list states
  const [categoriesLoaded, setCategoriesLoaded] = useState(false);
  const [categoriesList, setCategoriesList] = useState([]);
  const [brandsList, setBrandsList] = useState([]);
  const [dynamicCategories, setDynamicCategories] = useState([{ name: 'All', icon: '🌟' }]);
  const [dynamicBrands, setDynamicBrands] = useState(BRANDS);

  // New Category & Brand creation states
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('📦');
  const [newCatImage, setNewCatImage] = useState('');
  const newCatIconEditedRef = useRef(false);
  const [showBulkUpload, setShowBulkUpload] = useState(false);
  const [expandedOrders, setExpandedOrders] = useState({});
  const [orderFilter, setOrderFilter] = useState('all');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderDateRange, setOrderDateRange] = useState('all');
  const [orderPayment, setOrderPayment] = useState('all');
  const [orderSort, setOrderSort] = useState('priority');
  const [orderPage, setOrderPage] = useState(1);
  // "My Orders" (customer-facing order history) filters — kept separate from the admin Orders
  // tab's orderFilter/orderSearch/etc above, which is a different screen entirely.
  const [myOrderFilter, setMyOrderFilter] = useState('all');
  const [myOrderSearch, setMyOrderSearch] = useState('');
  const [myOrdersTab, setMyOrdersTab] = useState('orders'); // 'orders' | 'buy-again'
  const [bulkFile, setBulkFile] = useState(null);
  const [bulkStock, setBulkStock] = useState('10');
  const [bulkPreview, setBulkPreview] = useState(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkFilter, setBulkFilter] = useState('all');

  const closeBulkUpload = () => { setShowBulkUpload(false); setBulkFile(null); setBulkPreview(null); setBulkBusy(false); setBulkFilter('all'); };

  const sendBulkCsv = async (dryRun) => {
    if (!bulkFile) { showToast('Choose a CSV file first', 'error'); return; }
    setBulkBusy(true);
    try {
      const form = new FormData();
      form.append('file', bulkFile);
      form.append('default_stock', bulkStock === '' ? '' : String(Math.max(0, parseInt(bulkStock, 10) || 0)));
      if (dryRun) form.append('dry_run', 'true');
      const res = await api.post('/ecommerce/products/import-csv/', form, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 });
      if (dryRun) {
        setBulkFilter('all');
        setBulkPreview(res.data);
      } else {
        showToast(res.data.message || 'Products imported');
        fetchSellerProducts();
        fetchProducts();
        fetchCategoriesAndBrands();
        closeBulkUpload();
      }
    } catch (err) {
      const d = err.response?.data;
      if (!dryRun && d?.items) setBulkPreview(d);
      showToast(d?.error || 'Could not read that file. Please check it and try again.', 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  // The Inventories template (Shopify layout, headings only). Sellers have a different one in their dashboard.
  const downloadBulkTemplate = async () => {
    try {
      const res = await api.get('/ecommerce/products/import-template/', { params: { template: 'inventory' }, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'collabo-inventory-template.csv';
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast('Could not download the template. Please try again.', 'error');
    }
  };
  const [newBrandName, setNewBrandName] = useState('');

  // Add Product states
  const [newProdName, setNewProdName] = useState('');
  const [newProdPrice, setNewProdPrice] = useState('');
  const [newProdCategory, setNewProdCategory] = useState('Electronics');
  const [newProdBrand, setNewProdBrand] = useState('');
  const [newProdDiscountPrice, setNewProdDiscountPrice] = useState('');
  const [newProdRating, setNewProdRating] = useState('4.5');
  const [newProdReviewsCount, setNewProdReviewsCount] = useState('10');
  const [newProdImage, setNewProdImage] = useState('');
  const [newProdDescription, setNewProdDescription] = useState('');
  const [newProdStock, setNewProdStock] = useState('10');
  const [newProdShippingCharge, setNewProdShippingCharge] = useState('49');
  const [newProdDelivery, setNewProdDelivery] = useState('Free delivery by Tomorrow');
  const [newProdVendor, setNewProdVendor] = useState('');
  const [newProdReturnPolicy, setNewProdReturnPolicy] = useState('');
  const [newProdCommissionRate, setNewProdCommissionRate] = useState('10');
  const [newProdLinkDiscount, setNewProdLinkDiscount] = useState('0');

  // Influencer Media Upload states
  const [mediaUploadProduct, setMediaUploadProduct] = useState(null);
  const [mediaUploadFiles, setMediaUploadFiles] = useState([]);
  const [mediaUploadType, setMediaUploadType] = useState('image');
  const [mediaUploadTitle, setMediaUploadTitle] = useState('');
  const [mediaUploading, setMediaUploading] = useState(false);
  const [productMediaList, setProductMediaList] = useState([]);

  // Edit Product states
  const [editingProduct, setEditingProduct] = useState(null);
  const [editProdName, setEditProdName] = useState('');
  const [editProdPrice, setEditProdPrice] = useState('');
  const [editProdCategory, setEditProdCategory] = useState('Electronics');
  const [editProdBrand, setEditProdBrand] = useState('');
  const [editProdDiscountPrice, setEditProdDiscountPrice] = useState('');
  const [editProdRating, setEditProdRating] = useState('4.5');
  const [editProdReviewsCount, setEditProdReviewsCount] = useState('10');
  const [editProdImage, setEditProdImage] = useState('');
  const [newProdImages, setNewProdImages] = useState([]);
  const [editProdImages, setEditProdImages] = useState([]);
  const [editProdDescription, setEditProdDescription] = useState('');
  const [editProdStock, setEditProdStock] = useState('10');
  const [editProdShippingCharge, setEditProdShippingCharge] = useState('49');
  const [editProdDelivery, setEditProdDelivery] = useState('Free delivery by Tomorrow');
  const [editProdVendor, setEditProdVendor] = useState('');
  const [editProdReturnPolicy, setEditProdReturnPolicy] = useState('');
  const [vendorsList, setVendorsList] = useState([]);
  const [editProdCommissionRate, setEditProdCommissionRate] = useState('10');
  const [editProdLinkDiscount, setEditProdLinkDiscount] = useState('0');

  // Extended features for Flipkart-style Product Details
  const [newProdSellerInfo, setNewProdSellerInfo] = useState('');
  const [editProdSellerInfo, setEditProdSellerInfo] = useState('');
  const [newProdHighlights, setNewProdHighlights] = useState('');
  const [editProdHighlights, setEditProdHighlights] = useState('');
  const [newProdOffers, setNewProdOffers] = useState('');
  const [editProdOffers, setEditProdOffers] = useState('');
  const [newProdSpecifications, setNewProdSpecifications] = useState('');
  const [editProdSpecifications, setEditProdSpecifications] = useState('');
  const [newProdAttributes, setNewProdAttributes] = useState('');
  const [editProdAttributes, setEditProdAttributes] = useState('');
  const [newProdQaSection, setNewProdQaSection] = useState('');
  const [editProdQaSection, setEditProdQaSection] = useState('');
  const [newProdColors, setNewProdColors] = useState('');
  const [editProdColors, setEditProdColors] = useState('');
  const [colorVariantNameDraft, setColorVariantNameDraft] = useState('');

  // Product reviews in details view
  const [productReviews, setProductReviews] = useState([]);
  const [priceComparison, setPriceComparison] = useState(null);
  const [priceComparisonLoading, setPriceComparisonLoading] = useState(false);
  const [customerReviews, setCustomerReviews] = useState([]);
  const [newCustomerReviewRating, setNewCustomerReviewRating] = useState(5);
  const [newCustomerReviewComment, setNewCustomerReviewComment] = useState('');
  const [newCustomerReviewImage, setNewCustomerReviewImage] = useState('');
  const [reviewImagePreview, setReviewImagePreview] = useState('');

  const [toastMessage, setToastMessage] = useState('');
  const [toastType, setToastType] = useState('success');
  const showToast = (msg, type = 'success') => {
    setToastMessage(msg);
    setToastType(type);
    setTimeout(() => setToastMessage(''), 3000);
  };

  // Fetch Store Settings
  const fetchStoreSettings = async () => {
    try {
      const res = await api.get('/ecommerce/store-settings/');
      setStoreSettings(res.data);
      setEditSettings(res.data);
    } catch (err) {
      console.error('Error fetching store settings:', err);
    }
  };

  // Fetch Categories and Brands from backend
  
  const handleVendorChange = (e, isEdit) => {
    const vendorId = e.target.value;
    if (isEdit) {
      setEditProdVendor(vendorId);
    } else {
      setNewProdVendor(vendorId);
    }
    
    if (vendorId) {
      const selectedVendor = vendorsList.find(v => String(v.id) === String(vendorId));
      if (selectedVendor) {
        if (isEdit) {
          setEditProdDelivery(selectedVendor.delivery_time);
          setEditProdShippingCharge(selectedVendor.delivery_charge);
          setEditProdReturnPolicy(selectedVendor.return_policy);
        } else {
          setNewProdDelivery(selectedVendor.delivery_time);
          setNewProdShippingCharge(selectedVendor.delivery_charge);
          setNewProdReturnPolicy(selectedVendor.return_policy);
        }
      }
    }
  };

  // Save (or clear) a category's picture in the store settings, which both the
  // website and the mobile app already read as `category_images`.
  const saveCategoryImage = async (name, dataUri) => {
    const fresh = (await api.get('/ecommerce/store-settings/')).data;
    const images = { ...(fresh.category_images || {}) };
    if (dataUri) images[name] = dataUri; else delete images[name];
    const res = await api.post('/ecommerce/store-settings/', { ...fresh, category_images: images });
    setStoreSettings(res.data);
    setEditSettings(res.data);
  };

  const pickCategoryImage = async (file) => {
    if (!file) return null;
    if (!file.type.startsWith('image/')) { showToast('Please choose an image file', 'error'); return null; }
    if (file.size > 5 * 1024 * 1024) { showToast('Image must be under 5 MB', 'error'); return null; }
    try {
      return await resizeImageToDataUri(file);
    } catch (e) {
      showToast('Could not read that image', 'error');
      return null;
    }
  };

  const fetchCategoriesAndBrands = async () => {
    try {
      try {
        const vendorResponse = await api.get('/ecommerce/vendors/');
        setVendorsList(Array.isArray(vendorResponse.data) ? vendorResponse.data : (vendorResponse.data.results || []));
      } catch (err) {
        console.error('Error fetching vendors', err);
      }
      const catResponse = await api.get('/ecommerce/categories/?page_size=1000');
      const catData = Array.isArray(catResponse.data) ? catResponse.data : (catResponse.data.results || []);
      setCategoriesList(catData);
      setDynamicCategories([{ name: 'All', icon: '🌟' }, ...catData]);
      setCategoriesLoaded(true);
      
      const brandResponse = await api.get('/ecommerce/brands/?page_size=1000');
      const brandData = Array.isArray(brandResponse.data) ? brandResponse.data : (brandResponse.data.results || []);
      setBrandsList(brandData);
      setDynamicBrands(brandData.map(b => b.name));
    } catch (err) {
      console.error("Error fetching categories and brands:", err);
    }
  };

  // Load details image helper
  useEffect(() => {
    if (selectedProduct) {
      setActiveDetailImage(selectedProduct.image);
      // Clear referral state if the newly selected product doesn't match the active referral
      if (activeReferral && String(activeReferral.product_id) !== String(selectedProduct.id)) {
        setActiveReferral(null);
      }
    }
    // Reset variant selection for the new product, then auto-pick the first
    // in-stock combination so a price/SKU/stock is shown immediately.
    const variants = selectedProduct?.variants || [];
    if (variants.length > 0) {
      const firstAvailable = variants.find(v => v.is_in_stock) || variants[0];
      setSelectedAttrs(firstAvailable.attributes || {});
    } else {
      setSelectedAttrs({});
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct]);

  // Attribute groups (e.g. {size: ['S','M','L'], color: ['Black','White']}) derived
  // from every variant this product has, and the single variant (if any) that
  // matches every attribute currently selected.
  const variantAttributeGroups = React.useMemo(() => {
    const variants = selectedProduct?.variants || [];
    const groups = {};
    variants.forEach(v => {
      Object.entries(v.attributes || {}).forEach(([k, val]) => {
        if (!groups[k]) groups[k] = [];
        if (!groups[k].includes(val)) groups[k].push(val);
      });
    });
    return groups;
  }, [selectedProduct]);

  // Which attribute (if any) is the "color" one, so it can render as real HEX
  // swatches instead of generic text pills — and a value->hex lookup built from
  // whichever variant carries that hex (same color name should share one hex
  // across variants, e.g. across sizes, but we don't enforce that server-side).
  const colorAttrKey = Object.keys(variantAttributeGroups).find(k => k.toLowerCase() === 'color');
  const colorHexMap = React.useMemo(() => {
    if (!colorAttrKey) return {};
    const map = {};
    (selectedProduct?.variants || []).forEach(v => {
      const val = (v.attributes || {})[colorAttrKey];
      if (val && v.hex_code && !map[val]) map[val] = v.hex_code;
    });
    return map;
  }, [selectedProduct, colorAttrKey]);

  const selectedVariant = React.useMemo(() => {
    const variants = selectedProduct?.variants || [];
    if (variants.length === 0) return null;
    const attrKeys = Object.keys(variantAttributeGroups);
    return variants.find(v => attrKeys.every(k => (v.attributes || {})[k] === selectedAttrs[k])) || null;
  }, [selectedProduct, selectedAttrs, variantAttributeGroups]);

  // Switch the main image whenever the resolved variant changes (e.g. customer
  // picks a different color) — jumps straight to that variant's own cover shot.
  useEffect(() => {
    if (selectedVariant?.display_image) {
      setActiveDetailImage(selectedVariant.display_image);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedVariant?.id]);

  // "Notify me when back in stock": only for a real item that's out of stock
  // (the whole product, or the exact variant the shopper picked).
  const pdpUnavailable = !!selectedProduct && (selectedProduct.has_variants
    ? (!!selectedVariant && !selectedVariant.is_in_stock)
    : Number(selectedProduct.stock || 0) <= 0);
  const [notifyMe, setNotifyMe] = useState({ subscribed: false, loading: false });
  useEffect(() => {
    if (!pdpUnavailable || !isLoggedIn || !selectedProduct) { setNotifyMe({ subscribed: false, loading: false }); return undefined; }
    let alive = true;
    api.get(`/ecommerce/products/${selectedProduct.id}/notify-me/`, { params: { variant: selectedVariant?.id || undefined } })
      .then(r => { if (alive) setNotifyMe({ subscribed: !!r.data.subscribed, loading: false }); })
      .catch(() => { if (alive) setNotifyMe({ subscribed: false, loading: false }); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProduct?.id, selectedVariant?.id, pdpUnavailable, isLoggedIn]);

  const toggleNotifyMe = async () => {
    if (!isLoggedIn) { showToast("Please log in so we can tell you when it's back"); setCurrentView('auth'); return; }
    if (!selectedProduct || notifyMe.loading) return;
    const url = `/ecommerce/products/${selectedProduct.id}/notify-me/`;
    const variant = selectedVariant?.id || undefined;
    setNotifyMe(n => ({ ...n, loading: true }));
    try {
      if (notifyMe.subscribed) {
        await api.delete(url, { params: { variant } });
        setNotifyMe({ subscribed: false, loading: false });
        showToast("You won't be notified for this item");
      } else {
        const { data } = await api.post(url, { variant });
        setNotifyMe({ subscribed: true, loading: false });
        const via = [data.email && 'email', data.whatsapp && 'WhatsApp'].filter(Boolean).join(' and ');
        showToast(via ? `We'll notify you by ${via} when it's back in stock` : "We'll notify you when it's back in stock");
      }
    } catch (err) {
      setNotifyMe(n => ({ ...n, loading: false }));
      showToast(err.response?.data?.error || 'Something went wrong. Please try again.', 'error');
    }
  };

  // Gallery shown on the PDP: the resolved variant's own cover + gallery images
  // when one is selected (and has any), else the product's own image list —
  // keeps legacy non-variant products (and variants with no gallery yet)
  // working exactly as before.
  const displayImages = React.useMemo(() => {
    if (selectedVariant) {
      const imgs = [selectedVariant.display_image, ...(selectedVariant.gallery_images || []).map(g => g.image)].filter(Boolean);
      if (imgs.length > 0) return Array.from(new Set(imgs));
    }
    return selectedProduct?.images || [];
  }, [selectedVariant, selectedProduct]);

  // Sync / fetch products
  const [allProducts, setAllProducts] = useState([]);

  const fetchProducts = async () => {
    try {
      const params = { page_size: 1000 };
      if (searchQuery) params.search = searchQuery;

      const response = await api.get('/ecommerce/products/', { params });
      const results = response.data.results || response.data;

      const formatted = results.map(p => ({
        ...p,
        discountPrice: Number(p.discount_price),
        discountPercent: p.discount_percent,
        reviewsCount: p.reviews_count,
        purchaseCount: p.purchase_count || 0,
        price: Number(p.price)
      }));
      setAllProducts(formatted);
    } catch (err) {
      console.error("Error fetching products:", err);
    }
  };

  useEffect(() => {
    let filtered = allProducts;
    if (filterCategory && filterCategory !== 'All') {
      filtered = filtered.filter(p => p.category === filterCategory);
    }
    if (filterBrand && filterBrand !== 'All') {
      filtered = filtered.filter(p => p.brand === filterBrand);
    }
    if (filterMinPrice > 0) {
      filtered = filtered.filter(p => p.discountPrice >= filterMinPrice);
    }
    if (filterPrice) {
      filtered = filtered.filter(p => p.discountPrice <= filterPrice);
    }
    if (filterRating) {
      filtered = filtered.filter(p => p.rating >= filterRating);
    }
    if (filterInStock) {
      filtered = filtered.filter(p => p.stock > 0);
    }
    setProductsList(filtered);

    const urlPid = new URLSearchParams(window.location.search).get('pid');
    const targetId = pendingSelectProductId || (!selectedProduct && urlPid ? urlPid : null);
    if (targetId) {
      const found = filtered.find(p => p.id === targetId || String(p.id) === String(targetId) || Number(p.id) === Number(targetId));
      if (found) {
        setSelectedProduct(found);
        setCurrentView('details');
        if (pendingSelectProductId) setPendingSelectProductId(null);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allProducts, filterCategory, filterBrand, filterMinPrice, filterPrice, filterRating, filterInStock]);

  // Sync / fetch seller's products (admins see all products; sellers see only their own)
  const fetchSellerProducts = async () => {
    if (!user) return;
    try {
      const isAdmin = user.is_staff || user.user_type === 'admin';
      const url = isAdmin
        ? '/ecommerce/products/?page_size=1000'
        : `/ecommerce/products/?seller=${user.id}&page_size=1000`;
      const response = await api.get(url);
      const results = response.data.results || response.data;
      const formatted = results.map(p => ({
        ...p,
        discountPrice: Number(p.discount_price),
        discountPercent: p.discount_percent,
        reviewsCount: p.reviews_count,
        purchaseCount: p.purchase_count || 0,
        price: Number(p.price)
      }));
      setSellerProducts(formatted);
    } catch (err) {
      console.error("Error fetching seller products:", err);
    }
  };

  const handleEditProduct = (p) => {
    setShowAddProductForm(true);
    setEditingProduct(p);
    setEditProdName(p.name);
    setEditProdCategory(p.category);
    setEditProdBrand(p.brand);
    setEditProdPrice(p.price);
    setEditProdDiscountPrice(p.discount_price || p.price);
    setEditProdRating(p.rating || '4.5');
    setEditProdReviewsCount(p.reviewsCount || '10');
    setEditProdImage(p.image);
    setEditProdImages(Array.isArray(p.images) ? [...p.images] : []);
    setEditProdDescription(p.description || '');
    setEditProdStock(p.stock || '10');
    setEditProdShippingCharge(p.product_shipping_charge || '49');
    setEditProdDelivery(p.delivery || 'Free delivery by Tomorrow');
    setEditProdCommissionRate(p.commission_rate || '10');
    setEditProdLinkDiscount(p.link_discount_percent ?? '0');
    setEditProdSellerInfo(p.seller_info || '');
    setEditProdHighlights(Array.isArray(p.highlights) ? p.highlights.join('\n') : (p.highlights || ''));
    setEditProdOffers(Array.isArray(p.offers) ? p.offers.join('\n') : (p.offers || ''));
    setEditProdSpecifications(typeof p.specifications === 'string' ? p.specifications : JSON.stringify(p.specifications || {}));
    setEditProdAttributes(Object.entries(p.attributes || {}).map(([k, v]) => `${k}: ${v}`).join('\n'));
    setEditProdQaSection(typeof p.qa_section === 'string' ? p.qa_section : JSON.stringify(p.qa_section || []));
    setEditProdColors(Array.isArray(p.colors) ? p.colors.map(c => `${c.name}|${c.image}`).join('\n') : '');
                                setEditProdVendor(p.vendor || '');
                                setEditProdReturnPolicy(p.return_policy || '');
  };

  // Sync / fetch cart
  const fetchCart = async () => {
    if (!user) return;
    try {
      const response = await api.get('/ecommerce/cart/');
      const items = response.data.items || [];
      const formatted = items.map(formatCartItem);
      setCart(formatted);
    } catch (err) {
      console.error("Error fetching cart:", err);
    } finally {
      cartFetchedOnceRef.current = true;
    }
  };

  // Sync / fetch addresses
  const fetchAddresses = async () => {
    if (!user) return;
    try {
      const response = await api.get('/ecommerce/addresses/');
      // Safely extract array — handles both plain array and paginated {results:[]} responses
      const addrList = Array.isArray(response.data)
        ? response.data
        : (response.data.results || []);

      setAddresses(addrList);
    } catch (err) {
      console.error("Error fetching addresses:", err);
      setAddresses([]); // ensure it stays an array on error
    }
  };

  const handleSaveAddress = async (e) => {
    e.preventDefault();
    try {
      if (editingAddressId) {
        await api.put(`/ecommerce/addresses/${editingAddressId}/`, addressFormData);
      } else {
        await api.post('/ecommerce/addresses/', addressFormData);
      }
      setShowAddressForm(false);
      setEditingAddressId(null);
      setAddressFormData({ name: '', phone: '', street_address: '', city: '', district: '', state: '', postal_code: '', is_default: false });
      fetchAddresses();
    } catch (err) {
      console.error("Error saving address:", err);
      showToast("Failed to save address. Please try again.", 'error');
    }
  };

  const handleDeleteAddress = async (id, e) => {
    e.stopPropagation();
    if (!window.confirm("Are you sure you want to delete this address?")) return;
    try {
      await api.delete(`/ecommerce/addresses/${id}/`);
      fetchAddresses();
    } catch (err) {
      console.error("Error deleting address:", err);
    }
  };

  const handleEditAddress = (addr, e) => {
    e.stopPropagation();
    setAddressFormData({
      name: addr.name,
      phone: addr.phone,
      street_address: addr.street_address,
      city: addr.city,
      district: addr.district || '',
      state: addr.state,
      postal_code: addr.postal_code,
      is_default: addr.is_default
    });
    setEditingAddressId(addr.id);
    setShowAddressForm(true);
  };

  // Sync / fetch customer orders
  const fetchCustomerOrders = async () => {
    if (!user) return;
    try {
      // role=customer: always this account's own purchases, even if the account is also
      // staff/admin — otherwise an admin buying something would see every order on the
      // platform here instead of just their own. page_size is raised from the API's
      // default of 10 so a customer with a long order history sees all of it, not just
      // the most recent page.
      const response = await api.get('/ecommerce/orders/', { params: { role: 'customer', page_size: 200 } });
      setCustomerOrders(response.data.results || response.data);
    } catch (err) {
      console.error("Error fetching orders:", err);
    }
  };

  // Sync / fetch seller orders
  const fetchSellerOrders = async () => {
    if (!user) return;
    try {
      const response = await api.get('/ecommerce/orders/?role=seller');
      setSellerOrders(response.data.results || response.data);
    } catch (err) {
      console.error("Error fetching seller orders:", err);
    }
  };

  const fetchAdminWallets = async () => {
    if (!user || (!user.is_staff && user.user_type !== 'admin')) return;
    try {
      const response = await api.get('/ecommerce/admin/wallets/');
      setAdminWallets(response.data);
    } catch (err) {
      console.error("Error fetching admin wallets:", err);
    }
  };

  // Poll admin wallets if the user is on the wallets tab
  useEffect(() => {
    let interval;
    if (adminView === 'wallets' && user && (user.is_staff || user.user_type === 'admin')) {
      fetchAdminWallets();
      interval = setInterval(() => {
        fetchAdminWallets();
      }, 5000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [adminView, user]);

  const fetchAdminWalletPayouts = async () => {
    if (!user || (!user.is_staff && user.user_type !== 'admin')) return;
    try {
      const response = await api.get('/ecommerce/admin/wallet-payouts/');
      setAdminWalletPayouts(response.data.results || response.data || []);
    } catch (err) {
      console.error("Error fetching admin wallet payouts:", err);
    }
  };

  useEffect(() => {
    let interval;
    if (adminView === 'wallets' && user && (user.is_staff || user.user_type === 'admin')) {
      fetchAdminWalletPayouts();
      interval = setInterval(() => {
        fetchAdminWalletPayouts();
      }, 5000);
    }
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [adminView, user]);

  const processWalletPayout = async (payoutId, action) => {
    setProcessingPayoutId(payoutId);
    try {
      const bank_reference = action === 'complete' ? (window.prompt('Bank reference / transaction ID (optional):') || '') : '';
      await api.post(`/ecommerce/admin/wallet-payouts/${payoutId}/process/`, { action, bank_reference });
      showToast(`Payout ${action === 'complete' ? 'completed' : 'rejected'}`);
      fetchAdminWalletPayouts();
      fetchAdminWallets();
    } catch (err) {
      showToast(err.response?.data?.error || 'Failed to process payout');
    } finally {
      setProcessingPayoutId(null);
    }
  };

  // Capture referral code from URL query parameter
  useEffect(() => {
    const ref = initialRefCode;
    const pid = initialPidParam;

    if (ref) {
      // -- Real Click Tracking --------------------------------------
      const trackKey = `tracked_click_${ref}`;
      const lastTracked = localStorage.getItem(trackKey);
      const now = Date.now();
      const cooldown = 5000; // 5 seconds cooldown for testing instead of 24h
      if (!lastTracked || now - parseInt(lastTracked, 10) > cooldown) {
        // Set it optimistically to prevent React StrictMode from double-firing
        localStorage.setItem(trackKey, String(now));
        api.post('/ecommerce/track-click/', { referral_code: ref })
          .then(res => {
            console.log('Referral click tracked:', ref);
          })
          .catch(err => {
            console.error('Failed to track referral click:', err);
            // Revert on failure
            localStorage.removeItem(trackKey);
          });
      }
      // -------------------------------------------------------------

      // Resolve the referral code to verify which product it applies to
      api.get(`/ecommerce/resolve-referral/?ref=${ref}`)
        .then(response => {
          const data = response.data;
          const resolvedProductId = data.product_id;
          const resolvedProductName = data.product_name;

          // Save in the referral_map in localStorage
          const refMap = JSON.parse(localStorage.getItem('referral_map') || '{}');
          refMap[resolvedProductId] = ref;
          localStorage.setItem('referral_map', JSON.stringify(refMap));
          
          const discountMap = JSON.parse(localStorage.getItem('referral_discount_map') || '{}');
          discountMap[resolvedProductId] = (data.discount_percent !== undefined && data.discount_percent !== null) ? data.discount_percent : 10;
          localStorage.setItem('referral_discount_map', JSON.stringify(discountMap));

          // Store influencer custom price if set
          const customPriceMap = JSON.parse(localStorage.getItem('referral_price_map') || '{}');
          if (data.custom_price !== null && data.custom_price !== undefined) {
            customPriceMap[resolvedProductId] = data.custom_price;
          } else {
            delete customPriceMap[resolvedProductId];
          }
          localStorage.setItem('referral_price_map', JSON.stringify(customPriceMap));

          // Legacy support (still set global referral code)
          localStorage.setItem('referral_code', ref);

          // Store active referral in React state for immediate reliable re-render
          setActiveReferral({
            product_id: resolvedProductId,
            referral_code: ref,
            discount_percent: (data.discount_percent != null && data.discount_percent > 0) ? data.discount_percent : 0,
            custom_price: (data.custom_price != null) ? Number(data.custom_price) : null,
            influencer: data.influencer || '',
          });

          const hasOffer = data.custom_price != null || (data.discount_percent != null && data.discount_percent > 0);
          showToast(
            data.custom_price != null
              ? `✨ Special price ₹${Number(data.custom_price).toLocaleString()} applied for ${resolvedProductName}!`
              : hasOffer
                ? `✨ ${data.discount_percent}% off applied for ${resolvedProductName}!`
                : `✨ Affiliate link active for ${resolvedProductName}. Your purchase supports the creator!`
          );

          // Clean referral params and insert home entry so browser back → marketplace home
          window.history.replaceState({ view: 'home' }, '', window.location.pathname);
          window.history.pushState({ view: 'details', pid: resolvedProductId }, '', `#details:${resolvedProductId}`);

          // Navigate to the product details page
          setPendingSelectProductId(resolvedProductId);
          setCurrentView('details');
        })
        .catch(err => {
          console.error('Failed to resolve referral code:', err);
          // Fallback if resolve fails but we had a pid in the URL
          if (pid) {
            window.history.replaceState({ view: 'home' }, '', window.location.pathname);
            window.history.pushState({ view: 'details', pid }, '', `#details:${pid}`);
            setPendingSelectProductId(pid);
            setCurrentView('details');
          }
        });
    } else if (pid) {
      setPendingSelectProductId(pid);
      setCurrentView('details');
    }
  }, []);

  // Footer/nav links use `?view=listing` etc. to jump straight to a view — since
  // this route doesn't remount on a search-param-only change, watch location.search
  // directly so the link also works when already sitting on this page.
  useEffect(() => {
    const view = new URLSearchParams(location.search).get('view');
    if (view) {
      setCurrentView(view);
    }
    const search = new URLSearchParams(location.search).get('search');
    if (search) {
      executeSearch(search);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.search]);

  // Fetch reviews for the selected product
  const fetchProductReviews = async (productId) => {
    try {
      const response = await api.get(`/ecommerce/reviews/?product=${productId}`);
      const data = Array.isArray(response.data) ? response.data : (response.data.results || []);
      setProductReviews(data);
    } catch (err) {
      console.error("Error fetching product reviews:", err);
      setProductReviews([]);
    }
    try {
      const response = await api.get(`/ecommerce/customer-reviews/?product=${productId}`);
      const data = Array.isArray(response.data) ? response.data : (response.data.results || []);
      setCustomerReviews(data);
    } catch (err) {
      console.error("Error fetching customer reviews:", err);
      setCustomerReviews([]);
    }
  };

  // The backend recalculates a product's rating/reviews_count from real
  // reviews whenever one is created, edited, or deleted — pull the fresh
  // numbers in so the details page doesn't keep showing stale ones until reload.
  const refreshSelectedProductRating = async (productId) => {
    try {
      const res = await api.get(`/ecommerce/products/${productId}/`);
      setSelectedProduct(prev => (prev && prev.id === productId) ? { ...prev, rating: res.data.rating, reviewsCount: res.data.reviews_count } : prev);
    } catch { /* non-critical — next full reload will pick it up */ }
  };

  const submitCustomerReview = async (e) => {
    e.preventDefault();
    if (!newCustomerReviewComment.trim()) return;
    try {
      await api.post('/ecommerce/customer-reviews/', {
        product: selectedProduct.id,
        rating: newCustomerReviewRating,
        comment: newCustomerReviewComment,
        image: newCustomerReviewImage || ''
      });
      setNewCustomerReviewComment('');
      setNewCustomerReviewRating(5);
      setNewCustomerReviewImage('');
      setReviewImagePreview('');
      showToast('Review submitted successfully!');
      fetchProductReviews(selectedProduct.id);
      refreshSelectedProductRating(selectedProduct.id);
    } catch (err) {
      console.error("Error submitting review:", err);
      const msg = err.response?.data?.detail || err.response?.data?.error || err.response?.data?.[0] || "Failed to submit review.";
      showToast(msg);
    }
  };

  // Fetch competitor price comparison (Amazon / Flipkart) for the selected product
  const fetchPriceComparison = async (productId) => {
    setPriceComparisonLoading(true);
    try {
      const response = await api.get(`/pricing/compare/${productId}/`);
      setPriceComparison(response.data);
    } catch (err) {
      console.error("Error fetching price comparison:", err);
      setPriceComparison(null);
    } finally {
      setPriceComparisonLoading(false);
    }
  };

  useEffect(() => {
    if (selectedProduct && currentView === 'details') {
      fetchProductReviews(selectedProduct.id);
      fetchPriceComparison(selectedProduct.id);
    }
  }, [selectedProduct, currentView]);

  useEffect(() => {
    if (pendingSelectProductId && productsList.length > 0) {
      const found = productsList.find(p => p.id === pendingSelectProductId || String(p.id) === String(pendingSelectProductId));
      if (found) {
        setSelectedProduct(found);
        setCurrentView('details');
        setPendingSelectProductId(null);
      }
    }
  }, [pendingSelectProductId, productsList]);

  // Initial loads — categories and settings once, products on search change
  useEffect(() => {
    fetchCategoriesAndBrands();
    fetchStoreSettings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetchProducts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery]);

  // Auto-advance hero card carousel
  useEffect(() => {
    const slides = storeSettings.hero_card_slides || [];
    if (!storeSettings.hero_card_carousel_enabled || slides.length < 2) return;
    const timer = setInterval(() => {
      setHeroCardSlide(prev => (prev + 1) % slides.length);
    }, 3500);
    return () => clearInterval(timer);
  }, [storeSettings.hero_card_carousel_enabled, storeSettings.hero_card_slides]);

  // Auto-advance testimonials carousel every 5 seconds
  useEffect(() => {
    const reviews = storeSettings.testimonials || [];
    if (reviews.length < 2) return;
    const timer = setInterval(() => {
      setTestimonialSlide(prev => (prev + 1) % reviews.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [storeSettings.testimonials]);

  useEffect(() => {
    if (!addresses.length) {
      addressAutoPicked.current = false;
      return;
    }
    if (!addressAutoPicked.current) {
      addressAutoPicked.current = true;
      const defaultIdx = addresses.findIndex(a => a.is_default);
      if (defaultIdx > 0) setSelectedAddress(defaultIdx);
    } else if (selectedAddress >= addresses.length) {
      setSelectedAddress(0);
    }
  }, [addresses]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (user) {
      fetchCart();
      fetchAddresses();
      fetchCustomerOrders();
      fetchSellerProducts();
      fetchSellerOrders();
      fetchSupportTickets();
    } else {
      setCart([]);
      setAddresses([]);
      setCustomerOrders([]);
      setSellerProducts([]);
      setSellerOrders([]);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // Handle Search suggestions
  const handleSearchChange = (e) => {
    const value = e.target.value;
    setSearchQuery(value);
    if (value.trim()) {
      const filtered = productsList.filter(p =>
        (p.name || '').toLowerCase().includes(value.toLowerCase()) ||
        (p.category || '').toLowerCase().includes(value.toLowerCase())
      ).map(p => p.name).slice(0, 5);
      setSearchSuggestions(filtered);
      setShowSuggestions(true);
    } else {
      setSearchSuggestions([]);
      setShowSuggestions(false);
    }
  };

  const executeSearch = (query) => {
    setSearchQuery(query);
    setShowSuggestions(false);
    setCurrentView('listing');
  };

  // Converse-style parabolic "Fly to Cart" animation
  const [cartBounce, setCartBounce] = useState(false);
  const lastClickOriginRef = useRef(null);

  useEffect(() => {
    const onPointerDown = (e) => {
      const card = e.target?.closest?.('article, [class*="rounded-"]');
      const cardImg = card?.querySelector?.('img');
      if (cardImg) {
        const r = cardImg.getBoundingClientRect();
        if (r.width >= 40 && r.height >= 40 && r.width <= 420) {
          lastClickOriginRef.current = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
          return;
        }
      }
      lastClickOriginRef.current = { x: e.clientX, y: e.clientY };
    };
    window.addEventListener('pointerdown', onPointerDown, { passive: true, capture: true });
    return () => window.removeEventListener('pointerdown', onPointerDown, { capture: true });
  }, []);

  const triggerFlyToCart = (imageUrl) => {
    try {
      const targets = Array.from(document.querySelectorAll('[data-cart-target]'));
      const cartEl = targets.find((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (!cartEl) return;

      const targetRect = cartEl.getBoundingClientRect();
      const endX = targetRect.left + targetRect.width / 2;
      const endY = targetRect.top + targetRect.height / 2;

      const origin = lastClickOriginRef.current || { x: window.innerWidth / 2, y: window.innerHeight * 0.55 };
      const startX = origin.x;
      const startY = origin.y;

      const size = 56;
      const flyer = document.createElement('div');
      flyer.style.position = 'fixed';
      flyer.style.left = `${startX - size / 2}px`;
      flyer.style.top = `${startY - size / 2}px`;
      flyer.style.width = `${size}px`;
      flyer.style.height = `${size}px`;
      flyer.style.borderRadius = '14px';
      flyer.style.overflow = 'hidden';
      flyer.style.zIndex = '99999';
      flyer.style.pointerEvents = 'none';
      flyer.style.background = '#FFFFFF';
      flyer.style.border = '2px solid #F26B3A';
      flyer.style.boxShadow = '0 12px 28px -6px rgba(12, 37, 56, 0.32), 0 0 0 4px rgba(242, 107, 58, 0.16)';
      flyer.style.willChange = 'transform, opacity';

      if (imageUrl) {
        const img = document.createElement('img');
        img.src = imageUrl;
        img.alt = '';
        img.style.width = '100%';
        img.style.height = '100%';
        img.style.objectFit = 'cover';
        flyer.appendChild(img);
      } else {
        flyer.style.background = '#F26B3A';
      }

      document.body.appendChild(flyer);

      // Smooth quadratic Bezier parabolic arc that jumps upward and swoops into the cart icon
      const dx = endX - startX;
      const dy = endY - startY;
      const arcLift = Math.min(180, Math.max(85, Math.abs(dx) * 0.28 + 70));
      const ctrlX = dx * 0.45;
      const ctrlY = Math.min(0, dy) - arcLift;

      const steps = 14;
      const keyframes = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const inv = 1 - t;
        const x = 2 * inv * t * ctrlX + t * t * dx;
        const y = 2 * inv * t * ctrlY + t * t * dy;
        const scale = t < 0.25 ? 1 + t * 0.6 : Math.max(0.2, 1.15 - (t - 0.25) * 1.28);
        const rotate = t * (dx >= 0 ? 18 : -18);
        const opacity = t > 0.85 ? Math.max(0, 1 - (t - 0.85) / 0.15) : 1;
        keyframes.push({
          transform: `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) scale(${scale.toFixed(3)}) rotate(${rotate.toFixed(1)}deg)`,
          opacity,
          offset: t,
        });
      }

      const anim = flyer.animate(keyframes, {
        duration: 680,
        easing: 'cubic-bezier(0.22, 0.61, 0.36, 1)',
        fill: 'forwards',
      });

      anim.onfinish = () => {
        flyer.remove();
        setCartBounce(true);
        setTimeout(() => setCartBounce(false), 420);
      };
    } catch {
      // Visual enhancement only
    }
  };

  // Add to Cart helper
  const addToCart = async (product, variant = null) => {
    if (!isLoggedIn) {
      setPostAuthView('details'); // after login, return to this product's details
      setCurrentView('auth');
      return false;
    }
    if (product.has_variants && !variant) {
      showToast('Please select an option (size/colour) before adding to cart', 'error');
      return false;
    }
    if (variant && !variant.is_in_stock) {
      showToast('That option is out of stock', 'error');
      return false;
    }
    if (!product.has_variants && Number(product.stock || 0) <= 0) {
      showToast('This product is currently out of stock', 'error');
      return false;
    }
    // Launch the fly-to-cart animation immediately (0ms lag) while the API call runs in parallel
    triggerFlyToCart(variant?.display_image || variant?.image || product?.image || product?.images?.[0]);
    try {
      const response = await api.post('/ecommerce/cart/add/', {
        product: product.id,
        variant: variant ? variant.id : undefined,
        quantity: 1
      });
      const items = response.data.items || [];
      const formatted = items.map(formatCartItem);
      setCart(formatted);
      showToast(`${product.name} added to cart successfully!`);
      return true;
    } catch (err) {
      console.error("Error adding to cart:", err);
      showToast(err.response?.data?.error || "Failed to add item to cart");
      return false;
    }
  };

  const toggleWishlist = (product) => {
    if (!isLoggedIn) { setPostAuthView('home'); setCurrentView('auth'); return; }
    setWishlist(prev =>
      prev.includes(product.id) ? prev.filter(id => id !== product.id) : [...prev, product.id]
    );
    api.post('/ecommerce/wishlist/', { product: product.id }).catch(() => {});
  };

  // Cart summary calculations
  const cartSubtotal = cart.reduce((sum, item) => {
    if (!selectedCartItems.includes(item.id)) return sum;
    const refMap = JSON.parse(localStorage.getItem('referral_map') || '{}');
    const customPriceMap = JSON.parse(localStorage.getItem('referral_price_map') || '{}');
    const hasRef = !!refMap[item.product.id] || !!refMap[String(item.product.id)];
    const customPrice = hasRef ? (customPriceMap[item.product.id] ?? customPriceMap[String(item.product.id)] ?? null) : null;
    const price = (customPrice !== null && customPrice !== undefined) ? Number(customPrice) : cartItemUnitPrice(item);
    return sum + (price * item.quantity);
  }, 0);
  
  // Calculate referral discount per product based on referral_map
  const referralDiscountAmount = cart.reduce((sum, item) => {
    if (!selectedCartItems.includes(item.id)) return sum;
    const refMap = JSON.parse(localStorage.getItem('referral_map') || '{}');
    const customPriceMap = JSON.parse(localStorage.getItem('referral_price_map') || '{}');
    const discountMap = JSON.parse(localStorage.getItem('referral_discount_map') || '{}');
    const hasRef = !!refMap[item.product.id] || !!refMap[String(item.product.id)];
    if (!hasRef) return sum;
    const customPrice = customPriceMap[item.product.id] ?? customPriceMap[String(item.product.id)] ?? null;
    if (customPrice !== null && customPrice !== undefined) {
      // custom price already applied to cartSubtotal, no referral percentage discount
      return sum;
    }
    const pct = discountMap[item.product.id] !== undefined ? discountMap[item.product.id] : (discountMap[String(item.product.id)] !== undefined ? discountMap[String(item.product.id)] : 10);
    return sum + Math.round(cartItemUnitPrice(item) * (pct / 100)) * item.quantity;
  }, 0);

  const cartDiscount = (couponApplied ? Math.round(cartSubtotal * couponDiscount) : 0) + referralDiscountAmount;
  const freeShippingThreshold = storeSettings.free_shipping_threshold ?? 500;
  const cartProductShipping = cartSubtotal === 0 || cartSubtotal >= freeShippingThreshold ? 0 : cart.filter(item => selectedCartItems.includes(item.id)).reduce((sum, item) => {
    const charge = Number(item.product?.product_shipping_charge || 0);
    return sum + (charge > 0 ? charge : (storeSettings.shipping_charge ?? 49));
  }, 0);
  const cartDelivery = cartProductShipping;
  const cartTotal = cartSubtotal - cartDiscount + cartDelivery;

  // Seller stats calculations
  const sellerRevenue = sellerOrders.reduce((sum, ord) => {
    const orderRevenue = (ord.items || []).reduce((itemSum, item) => {
      const isAdmin = user?.is_staff || user?.user_type === 'admin';
      if (isAdmin || item.product_details?.seller === user?.id) {
        return itemSum + (Number(item.price) * item.quantity);
      }
      return itemSum;
    }, 0);
    return sum + orderRevenue;
  }, 0);

  const lowStockCount = sellerProducts.filter(p => p.stock < 5).length;
  const sellerCustomerCount = new Set(
    sellerOrders
      .filter(ord => (ord.items || []).some(i => (user?.is_staff || user?.user_type === 'admin') || i.product_details?.seller === user?.id))
      .map(ord => ord.user || ord.user_username)
      .filter(Boolean)
  ).size;

  // Status badge shown in the product table — derived purely from existing fields
  // (status/is_active/stock), no backend changes needed.
  const productDisplayStatus = (p) => {
    if (p.status === 'pending') return { label: 'Draft', cls: 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300' };
    if (p.status === 'rejected') return { label: 'Rejected', cls: 'bg-rose-50 text-rose-600 dark:bg-rose-900/20 dark:text-rose-400' };
    if (p.is_active === false) return { label: 'Inactive', cls: 'bg-rose-50 text-rose-600 dark:bg-rose-900/20 dark:text-rose-400' };
    if (Number(p.stock) === 0) return { label: 'Out of Stock', cls: 'bg-amber-50 text-amber-600 dark:bg-amber-900/20 dark:text-amber-400' };
    return { label: 'Published', cls: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400' };
  };

  const exportCatalogCsv = (rows) => {
    const header = ['ID', 'Name', 'Category', 'Price', 'Sell Price', 'Stock', 'Status'];
    const lines = rows.map(p => [
      p.id, `"${(p.name || '').replace(/"/g, '""')}"`, p.category, p.price, p.discountPrice, p.stock, productDisplayStatus(p).label,
    ].join(','));
    const csv = [header.join(','), ...lines].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'catalog-export.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  // Dynamic monthly chart calculations (last 6 months)
  const getMonthlyRevenueData = () => {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const currentMonthIndex = new Date().getMonth();
    
    // Get last 6 months
    const last6Months = [];
    for (let i = 5; i >= 0; i--) {
      const idx = (currentMonthIndex - i + 12) % 12;
      last6Months.push({ month: months[idx], index: idx, value: 0 });
    }

    // Accumulate order revenues
    sellerOrders.forEach(ord => {
      const orderDate = new Date(ord.created_at);
      const orderMonth = orderDate.getMonth();
      const match = last6Months.find(m => m.index === orderMonth);
      if (match) {
        const orderRevenue = (ord.items || []).reduce((itemSum, item) => {
          const isAdmin = user?.is_staff || user?.user_type === 'admin';
          if (isAdmin || item.product_details?.seller === user?.id) {
            return itemSum + (Number(item.price) * item.quantity);
          }
          return itemSum;
        }, 0);
        match.value += orderRevenue;
      }
    });

    // Find max value to scale graph height (with default to avoid division by zero)
    const maxVal = Math.max(...last6Months.map(m => m.value), 1000);
    return last6Months.map(m => ({
      month: m.month,
      // scale value to percentage (max 90% height to leave spacing)
      val: Math.max(10, Math.round((m.value / maxVal) * 90)),
      revenue: m.value
    }));
  };

  const monthlyRevenueData = getMonthlyRevenueData();

  // Filter products logic
  const filteredProducts = productsList
    .filter(p => filterDiscount === 0 || (p.discountPercent || 0) >= filterDiscount)
    .filter(p => !filterFreeDelivery || (p.delivery || '').toLowerCase().includes('free'))
    .sort((a, b) => {
      if (sortBy === 'low-high') return a.discountPrice - b.discountPrice;
      if (sortBy === 'high-low') return b.discountPrice - a.discountPrice;
      if (sortBy === 'rating') return b.rating - a.rating;
      return b.rating - a.rating;
    });

  const updateCartItemQuantity = async (itemId, newQuantity) => {
    try {
      const response = await api.patch(`/ecommerce/cart/items/${itemId}/`, {
        quantity: newQuantity
      });
      const items = response.data.items || [];
      setCart(items.map(formatCartItem));
    } catch (err) {
      console.error("Error updating cart quantity:", err);
    }
  };

  const removeFromCart = async (itemId) => {
    try {
      const response = await api.delete(`/ecommerce/cart/items/${itemId}/`);
      const items = response.data.items || [];
      setCart(items.map(formatCartItem));
    } catch (err) {
      console.error("Error removing from cart:", err);
    }
  };

  const applyCoupon = () => {
    const code = couponCode.toUpperCase();
    const coupons = storeSettings.coupon_codes || [];
    const found = coupons.find(c => c.code.toUpperCase() === code);
    if (found) {
      setCouponDiscount(found.discount_percent / 100);
      setCouponApplied(true);
    } else {
      showToast('Invalid Promo Code', 'error');
    }
  };

  const removeCoupon = () => {
    setCouponApplied(false);
    setCouponCode('');
    setCouponDiscount(0);
  };

  const updateOrderStatus = async (orderId, newStatus, trackingNumber, shippingProvider, reason) => {
    try {
      const payload = { status: newStatus };
      if (reason) payload.reason = reason;
      if (trackingNumber) payload.tracking_number = trackingNumber;
      if (shippingProvider) payload.shipping_provider = shippingProvider;
      await api.patch(`/ecommerce/orders/${orderId}/status/`, payload);
      fetchSellerOrders();
      fetchCustomerOrders();
      toast.success(`Order status updated to ${newStatus.replace(/_/g, ' ').toUpperCase()}`);
    } catch (err) {
      console.error("Error updating order status:", err);
      toast.error(err.response?.data?.error || "Failed to update order status");
    }
  };

  const rejectReturn = (orderId) => {
    const reason = window.prompt('Why is this return being rejected? The customer will see this reason.');
    if (reason === null) return;
    if (!reason.trim()) { toast.error('A reason is required to reject a return'); return; }
    updateOrderStatus(orderId, 'return_rejected', '', '', reason.trim());
  };

  const handleCancelOrder = async () => {
    if (!cancelModal || !cancelReason) {
      toast.error('Please select a reason for cancellation');
      return;
    }
    if (cancelReason === 'Other' && !cancelComment.trim()) {
      toast.error('Please describe your reason');
      return;
    }
    setCancellingOrder(true);
    try {
      const finalReason = cancelReason === 'Other' ? cancelComment.trim() : cancelReason;
      const finalComment = cancelReason === 'Other' ? cancelComment.trim() : (cancelComment.trim() || cancelReason);
      const formData = new FormData();
      formData.append('reason', finalReason);
      formData.append('comment', finalComment);
      cancelFiles.forEach(f => formData.append('attachments', f));
      await api.post(`/ecommerce/orders/${cancelModal.id}/cancel/`, formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      toast.success('Order cancelled successfully');
      setCancelModal(null);
      setCancelReason('');
      setCancelComment('');
      setCancelFiles([]);
      fetchCustomerOrders();
      if (trackedOrder?.id === cancelModal.id) {
        setTrackedOrder(prev => ({ ...prev, status: 'cancelled' }));
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to cancel order');
    } finally {
      setCancellingOrder(false);
    }
  };

  const isAdminUser = !!(user && (user.is_staff || user.is_superuser || user.user_type === 'admin'));

  // Opens an advertised product from the full catalog (never the filtered list).
  // Opens the product behind a sponsored card. The click has already been
  // recorded (and possibly billed), so the shopper must always land on the
  // product: if it isn't in the loaded list (e.g. a search narrowed it, or the
  // list is still loading) fetch it directly instead of silently doing nothing.
  const openAdProduct = async (productId) => {
    const show = (prod) => {
      setSelectedProduct(prod);
      setActiveDetailImage(prod.image);
      setCurrentView('details');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    const loaded = allProducts.find(p => String(p.id) === String(productId));
    if (loaded) { show(loaded); return; }
    try {
      const { data: p } = await api.get(`/ecommerce/products/${productId}/`);
      show({
        ...p,
        discountPrice: Number(p.discount_price),
        discountPercent: p.discount_percent,
        reviewsCount: p.reviews_count,
        purchaseCount: p.purchase_count || 0,
        price: Number(p.price),
      });
    } catch {
      showToast('This product is no longer available.');
    }
  };

  // Admin-configurable "New Arrivals" / "Best Sellers" homepage strip — a single
  // node built once so it can be dropped at whichever anchor point the admin
  // chose (discovery_section_position), instead of a single hardcoded spot.
  const discoverySectionNode = (
    <DiscoverySections
      productsList={allProducts}
      addToCart={addToCart}
      toggleWishlist={toggleWishlist}
      wishlist={wishlist}
      setSelectedProduct={setSelectedProduct}
      setCurrentView={setCurrentView}
      showNewArrivals={storeSettings.show_new_arrivals_section ?? true}
      showBestSellers={storeSettings.show_best_sellers_section ?? true}
      layoutMode={storeSettings.discovery_layout_mode || 'tabs'}
      newArrivalsTitle={storeSettings.new_arrivals_title || 'New Arrivals'}
      newArrivalsSubtitle={storeSettings.new_arrivals_subtitle || 'Freshly listed products, newest first'}
      bestSellersTitle={storeSettings.best_sellers_title || 'Best Sellers'}
      bestSellersSubtitle={storeSettings.best_sellers_subtitle || 'Ranked by units actually sold'}
    />
  );
  const discoverySectionPosition = storeSettings.discovery_section_position || 'middle';

  // Friendly name for the welcome banner: never show a raw email address.
  const welcomeName = (() => {
    if (!user) return '?';
    if (user.first_name) return user.first_name;
    if (user.is_staff || user.is_superuser || user.user_type === 'admin') return 'Admin';
    const u = user.username || '';
    if (u && !u.includes('@')) return u;
    return (user.email || u || '?').split('@')[0];
  })();

  return (
    <div className={`min-h-screen transition-colors duration-300 pb-20 md:pb-0 ${darkMode ? 'bg-slate-950 text-white' : 'bg-white text-slate-900'}`}>
      
      {!inlineMode && (
        <>
          {/* Fixed Top Header Wrapper */}
          <div className="w-full sticky top-0 z-50">
            {/* Sticky Glassmorphic Navbar */}
            <nav className="w-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-xl border-b border-slate-200/50 dark:border-slate-800/50 py-1.5 px-3 sm:px-8 shadow-sm transition-all">
              <div className="flex items-center justify-between gap-2 sm:gap-4">

                {/* Logo (drawn ~2x via scale, so reserve its visual width to keep the search bar off it) */}
                <div className="flex items-center shrink-0 w-[104px] sm:w-[165px]">
                  <button
                    onClick={() => setCurrentView('home')}
                    className="flex items-center group transition-all hover:opacity-90"
                  >
                    <img loading="lazy" src="/collabo-logo.png" alt="Collabo" className="h-8 sm:h-12 object-contain scale-[2.0] sm:scale-[2.2] origin-left transform" />
                  </button>
                </div>

                {/* Smart Search Bar */}
                <div ref={searchContainerRef} className="relative flex-1 min-w-0 max-w-md hidden md:block">
                  <div className="relative">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={handleSearchChange}
                      onFocus={() => setSearchFocused(true)}
                      onKeyDown={(e) => e.key === 'Enter' && executeSearch(searchQuery)}
                      placeholder="Search catalog..."
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full py-2 pl-10 pr-4 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 transition-all dark:text-white"
                    />
                    <Search className="absolute left-3.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
                  </div>
                  {/* Search suggestions */}
                  {showSuggestions && searchSuggestions.length > 0 && (
                    <div className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-2 z-50">
                      {searchSuggestions.map((s, idx) => (
                        <button
                          key={idx}
                          onClick={() => { executeSearch(s); setSearchFocused(false); }}
                          className="w-full text-left px-4 py-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-xs font-bold transition-colors"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  )}
                  {/* Category dropdown on focus (Amazon-style) */}
                  {searchFocused && !searchQuery && categoriesLoaded && (
                    <div className="absolute top-full left-0 right-0 mt-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl z-50 overflow-hidden">
                      <div className="px-4 py-2.5 border-b border-slate-100 dark:border-slate-700">
                        <span className="text-[10px] font-black tracking-widest text-slate-400 uppercase">Browse Categories</span>
                      </div>
                      <div className="py-1">
                        {dynamicCategories.filter(c => c.name !== 'All').map((cat, idx) => {
                          const { Icon } = getCatIcon(cat.name);
                          return (
                            <button
                              key={idx}
                              onClick={() => { setFilterCategory(cat.name); setCurrentView('listing'); setSearchFocused(false); }}
                              className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-orange-50 dark:hover:bg-slate-700 transition-colors group"
                            >
                              <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-700 flex items-center justify-center group-hover:bg-orange-100 dark:group-hover:bg-orange-900/30 transition-colors">
                                <Icon className="w-5 h-5 text-[#1B2741] dark:text-slate-200" />
                              </div>
                              <span className="text-sm font-semibold text-slate-700 dark:text-slate-300 group-hover:text-orange-600 transition-colors">{cat.name}</span>
                              <ChevronRight className="w-3.5 h-3.5 text-slate-300 ml-auto group-hover:text-orange-400" />
                            </button>
                          );
                        })}
                      </div>
                      <div className="px-4 py-2.5 border-t border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/50">
                        <button
                          onClick={() => { setFilterCategory('All'); setCurrentView('listing'); setSearchFocused(false); }}
                          className="text-xs font-bold text-orange-500 hover:text-orange-600 transition-colors"
                        >
                          View All Products →
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center space-x-1.5 sm:space-x-3">

                  <button onClick={() => setCurrentView('orders')} className="hidden md:block p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 relative font-bold text-xs transition-colors">Orders</button>
                  <a href="/sell" target="_blank" rel="noopener noreferrer" className="hidden md:block p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 relative font-bold text-xs transition-colors">Sell</a>

                  <button onClick={() => setCurrentView('wishlist')} className="hidden sm:block p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 relative">
                    <Heart className="w-4 h-4" />
                    {wishlist.length > 0 && <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-orange-500 text-[10px] font-black text-white rounded-full flex items-center justify-center">{wishlist.length}</span>}
                  </button>

                  {isLoggedIn && (
                    <button
                      onClick={() => { fetchWalletData(); setShowWalletModal(true); }}
                      title="Referral Wallet"
                      aria-label="Referral Wallet"
                      className="hidden sm:flex items-center gap-1 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 relative"
                    >
                      <AnimatedWalletIcon balance={walletData?.balance} />
                      {walletData?.balance > 0 && (
                        <span className="text-[10px] font-black text-orange-500">₹{Number(walletData.balance).toLocaleString('en-IN')}</span>
                      )}
                    </button>
                  )}

                  <button
                    data-cart-target="desktop"
                    onClick={() => setCurrentView('cart')}
                    className={`hidden md:block p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 relative transition-transform duration-300 ${cartBounce ? 'scale-125 text-[#F26B3A] bg-orange-50 dark:bg-orange-950/40' : ''}`}
                  >
                    <ShoppingCart className="w-4 h-4" />
                    {cart.length > 0 && (
                      <span className={`absolute -top-0.5 -right-0.5 w-4 h-4 bg-orange-500 text-[10px] font-black text-white rounded-full flex items-center justify-center transition-transform duration-300 ${cartBounce ? 'scale-125 ring-4 ring-orange-400/40' : ''}`}>
                        {cart.reduce((s, i) => s + i.quantity, 0)}
                      </span>
                    )}
                  </button>

                  {(user?.is_staff || user?.user_type === 'admin') && (
                    <button onClick={() => navigate('/admin-dashboard')} className="hidden sm:flex p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300 items-center gap-1">
                      <LayoutDashboard className="w-4 h-4 text-orange-500" />
                      <span className="hidden lg:inline text-xs font-bold uppercase tracking-wider">Admin</span>
                    </button>
                  )}

                  <button onClick={() => isLoggedIn ? setCurrentView('profile') : setCurrentView('auth')} className="hidden sm:block bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 py-1.5 px-3 rounded-xl text-[11px] font-extrabold transition-all border border-slate-200/20">
                    {isLoggedIn ? "My Account" : "Login"}
                  </button>



                  <button onClick={() => setMobileMenuOpen(!mobileMenuOpen)} className="sm:hidden p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-300">
                    {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
                  </button>
                </div>
              </div>

              {/* Mobile Search */}
              <div className="md:hidden mt-2">
                <div className="relative">
                  <input type="text" value={searchQuery} onChange={handleSearchChange} onKeyDown={(e) => e.key === 'Enter' && executeSearch(searchQuery)} placeholder="Search catalog..." className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full py-2 pl-10 pr-4 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 transition-all dark:text-white" />
                  <Search className="absolute left-3.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
                </div>
                {showSuggestions && searchSuggestions.length > 0 && (
                  <div className="absolute left-3 right-3 mt-2 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-2 z-50">
                    {searchSuggestions.map((s, idx) => (<button key={idx} onClick={() => executeSearch(s)} className="w-full text-left px-4 py-2 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl text-xs font-bold transition-colors">{s}</button>))}
                  </div>
                )}
              </div>

              {/* Mobile Dropdown Menu */}
              {mobileMenuOpen && (
                <div className="sm:hidden mt-2 border-t border-slate-100 dark:border-slate-800 pt-3 pb-1 space-y-1">
                  <button onClick={() => { setCurrentView('orders'); setMobileMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-3"><Package className="w-4 h-4 text-slate-400" />Orders</button>
                  <a href="/sell" target="_blank" rel="noopener noreferrer" className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-3"><Store className="w-4 h-4 text-slate-400" />Sell</a>
                  <button onClick={() => { setCurrentView('wishlist'); setMobileMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-3"><Heart className="w-4 h-4 text-slate-400" />Wishlist {wishlist.length > 0 && `(${wishlist.length})`}</button>
                  {isLoggedIn && (
                    <button onClick={() => { fetchWalletData(); setShowWalletModal(true); setMobileMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-3"><Wallet className="w-4 h-4 text-slate-400" />Referral Wallet{walletData?.balance > 0 && ` (₹${Number(walletData.balance).toLocaleString('en-IN')})`}</button>
                  )}
                  <button onClick={() => { isLoggedIn ? setCurrentView('profile') : setCurrentView('auth'); setMobileMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-3"><User className="w-4 h-4 text-slate-400" />{isLoggedIn ? 'My Account' : 'Login'}</button>
                  {(user?.is_staff || user?.user_type === 'admin') && (
                    <button onClick={() => { navigate('/admin-dashboard'); setMobileMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 text-sm font-bold text-slate-700 dark:text-slate-200 flex items-center gap-3"><LayoutDashboard className="w-4 h-4 text-orange-500" />Admin Dashboard</button>
                  )}

                </div>
              )}
            </nav>

          {/* Ticker bar */}
          <div className={`w-full bg-slate-950 transition-all duration-300 overflow-hidden ${isCategorySticky ? 'lg:max-h-40 max-h-0' : 'max-h-40'}`}>
            {isLoggedIn && user && (
              <div className={`bg-gradient-to-r from-orange-50 to-amber-50 dark:from-slate-800 dark:to-slate-800 border border-orange-100 dark:border-slate-700 rounded-none px-5 flex items-center justify-between transition-all duration-300 overflow-hidden ${isCategorySticky ? 'max-h-0 py-0 border-0' : 'max-h-20 py-1.5'}`}>
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-full bg-orange-500 flex items-center justify-center text-white font-black text-xs flex-shrink-0">
                    {welcomeName[0].toUpperCase()}
                  </div>
                  <div>
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      {isNewUser ? 'Welcome, ' : 'Welcome back, '}
                      <span className="text-orange-500">{welcomeName}</span>! 👋
                    </span>
                    <span className="hidden sm:inline text-[10px] text-slate-400 dark:text-slate-500 ml-2 font-medium">
                      {user.user_type === 'admin' ? '· Admin' : user.user_type === 'influencer' ? '· Influencer' : '· Happy shopping'}
                    </span>
                    {user.reward_points >= 0 && (
                      <button onClick={() => setShowRewardModal(true)} className="hidden sm:inline-flex items-center gap-1 ml-3 bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 text-[10px] font-black px-2 py-0.5 rounded-full hover:bg-amber-200 dark:hover:bg-amber-800/40 transition-colors cursor-pointer">
                        <Award className="w-3 h-3" /> {user.reward_points} Points
                      </button>
                    )}
                  </div>
                </div>
                {(() => {
                  const list = Array.isArray(addresses) ? addresses : [];
                  const a = list[selectedAddress] || list.find(x => x.is_default) || list[0];
                  return (
                    <button
                      onClick={() => setShowAddressPicker(true)}
                      title={a ? 'Change delivery address' : 'Add a delivery address'}
                      className="flex items-center gap-1.5 min-w-0 max-w-[48%] sm:max-w-sm text-left rounded-lg px-2 py-1 hover:bg-orange-100/70 dark:hover:bg-slate-700 transition-colors"
                    >
                      <MapPin className="w-4 h-4 text-orange-500 flex-shrink-0" />
                      <span className="min-w-0 leading-tight">
                        <span className="block text-[9px] font-semibold text-slate-400 dark:text-slate-500">{a ? 'Deliver to' : 'Delivery address'}</span>
                        <span className="block text-[11px] font-extrabold text-slate-700 dark:text-slate-200 truncate">
                          {a ? `${(a.name || '').split(' ')[0]} \u2013 ${a.city} ${a.postal_code}` : 'Add address'}
                        </span>
                      </span>
                    </button>
                  );
                })()}
              </div>
            )}
            <div className="text-white py-1.5 px-4 flex items-center justify-between text-xs sm:text-[13px] font-bold overflow-hidden shadow-inner max-w-7xl mx-auto w-full">
              <div key={tickerMsgIndex} className="flex items-center gap-2 min-w-0" style={{ animation: 'tickerFade 0.5s ease' }}>
                <Tag className="w-3.5 h-3.5 text-orange-500 flex-shrink-0" />
                {tickerMsgIndex === 0 ? (
                  <span className="truncate flex items-center gap-2">
                    <span>
                      {storeSettings.ticker_text?.replace(storeSettings.ticker_coupon_highlight, '')}
                      {storeSettings.ticker_coupon_highlight && (
                        <span className="bg-orange-500 text-white px-2 py-0.5 rounded-md font-black ml-1">{storeSettings.ticker_coupon_highlight}</span>
                      )}
                    </span>
                    {storeSettings.ticker_coupon_highlight && (
                      <button
                        onClick={() => autoApplyCouponCode(storeSettings.ticker_coupon_highlight)}
                        className="p-1 hover:bg-white/10 rounded-md transition-colors flex-shrink-0" title="Copy & Apply"
                      >
                        <Copy className="w-3 h-3 text-white/70 hover:text-white" />
                      </button>
                    )}
                  </span>
                ) : (
                  <span className="truncate flex items-center gap-2">
                    <span className="truncate">{tickerExtraMessages[tickerMsgIndex - 1]}</span>
                    <button
                      onClick={handleInviteFriendsClick}
                      className="hidden sm:inline-flex items-center gap-1 bg-orange-500 hover:bg-orange-600 text-white px-2 py-0.5 rounded-md font-black text-[10px] uppercase tracking-wide flex-shrink-0 transition-colors"
                    >
                      <Gift className="w-3 h-3" /> Invite Friends
                    </button>
                  </span>
                )}
              </div>
            </div>
          </div>
          <style>{`
            @keyframes tickerFade {
              0% { opacity: 0; transform: translateY(6px); }
              100% { opacity: 1; transform: translateY(0); }
            }
          `}</style>

          {/* Sticky Category Bar - text only, appears below navbar after scroll */}
          {currentView === 'home' && isCategorySticky && categoriesLoaded && (
            <div className="w-full bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <div style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }} className="flex items-center justify-between sm:justify-evenly overflow-x-auto overflow-y-hidden scrollbar-hide px-4 sm:px-6 w-full max-w-7xl mx-auto">
                {dynamicCategories.map((cat, idx) => (
                  <button
                    key={idx}
                    onClick={() => { setFilterCategory(cat.name); setCurrentView('listing'); }}
                    className="flex-shrink-0 px-1 sm:px-2.5 py-1 group"
                  >
                    <span className="text-[9px] sm:text-[11px] font-semibold text-slate-600 dark:text-slate-400 whitespace-nowrap group-hover:text-orange-500 border-b-2 border-transparent group-hover:border-orange-500 pb-0.5 transition-colors">{cat.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          </div>
        </>
      )}

      {/* Main Container */}
      <main className="max-w-7xl mx-auto px-4 space-y-4 py-2">

        {/* VIEW: HOME */}
        {currentView === 'home' && (
          <div className="space-y-8">

            {discoverySectionPosition === 'top' && discoverySectionNode}

            {/* Flipkart Style Hero Section */}
            <div className="space-y-1.5 pt-0">
              {/* Category Grid — "Rounded Line" duotone style: navy rounded outline + integrated orange accents */}
              <div className="w-full bg-transparent">
                <div style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }} className="flex items-start justify-between gap-3 md:gap-1.5 overflow-x-auto overflow-y-hidden scrollbar-hide px-1 md:px-0 py-0.5 w-full snap-x">
                  {!categoriesLoaded ? (
                    Array.from({ length: 10 }).map((_, i) => (
                      <div key={i} className="flex flex-col items-center gap-1 animate-pulse flex-shrink-0 md:flex-1">
                        <div className="w-7 h-7 rounded-xl bg-slate-200 dark:bg-slate-700" />
                        <div className="w-10 h-2 rounded bg-slate-200 dark:bg-slate-700" />
                      </div>
                    ))
                  ) : (
                    dynamicCategories.filter(c => c.name !== 'All').map((cat, idx) => {
                      const { Icon } = getCatIcon(cat.name);
                      return (
                        <button
                          key={idx}
                          onClick={() => { setFilterCategory(cat.name); setCurrentView('listing'); }}
                          className="flex flex-col items-center group flex-shrink-0 md:flex-1 md:min-w-0 snap-center w-[64px] md:w-auto"
                        >
                          <div className="w-8 h-8 sm:w-9 sm:h-9 flex items-center justify-center transition-transform duration-200 group-hover:scale-110">
                            {(cat.image || storeSettings.category_images?.[cat.name]) ? (
                              <img loading="lazy" src={cat.image || storeSettings.category_images[cat.name]} alt={cat.name} className="w-full h-full object-contain" />
                            ) : (
                              <Icon className="w-7 h-7 sm:w-8 sm:h-8 text-[#1B2741] dark:text-slate-100" />
                            )}
                          </div>
                          <span className="text-[9px] sm:text-[10px] font-semibold text-[#1B2741] dark:text-slate-200 group-hover:text-orange-600 transition-colors text-center leading-[1.15] mt-0.5 max-w-[68px] md:max-w-[92px]">{cat.name}</span>
                        </button>
                      )
                    })
                  )}
                </div>
              </div>

              {/* Promo Banners Layout */}
              <div className="flex flex-col lg:flex-row gap-4 items-stretch">
                {/* 70% width Main Carousel */}
                <div className="w-full lg:w-[70%] h-[180px] sm:h-[240px] relative overflow-hidden bg-slate-100 flex-shrink-0 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-[0_4px_12px_rgba(0,0,0,0.05)]">
                <div ref={carouselRef} style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }} className="flex overflow-x-auto snap-x snap-mandatory scrollbar-hide h-full">
                  {storeSettings.coupon_codes && storeSettings.coupon_codes.length > 0 ? (
                    storeSettings.coupon_codes.map((coupon, i) => {
                      // Determine image: Custom image > Product image > fallback
                      let imageUrl = coupon.image || "";
                      let linkedProduct = null;
                      if (!coupon.image && coupon.product_id) {
                          linkedProduct = allProducts.find(p => String(p.id) === String(coupon.product_id));
                          if (linkedProduct && linkedProduct.image) imageUrl = linkedProduct.image;
                      }
                      
                      let finalImageUrl = imageUrl;
                      let isFallbackImage = false;
                      if (!finalImageUrl) {
                          isFallbackImage = true;
                          finalImageUrl = i % 2 === 0 ? '/ecommerce_products_collage.png' : '/wow_person_offer.png';
                      }

                      return (
                      <div key={i} className="flex-none w-full h-full snap-center relative group overflow-hidden">
                        {/* Background Gradient */}
                        <div className={`absolute inset-0 bg-gradient-to-r ${i % 2 === 0 ? 'from-orange-500 to-pink-500' : 'from-blue-600 to-indigo-600'}`} />
                        
                        {/* Split Layout: Left Text, Right Image */}
                        <div className="relative flex flex-row h-full w-full">
                          <div className="flex-1 flex flex-col items-start justify-center h-full text-white pl-4 sm:pl-16 space-y-1.5 sm:space-y-2 z-10">
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:px-3 sm:py-1 bg-white/20 backdrop-blur-sm rounded-full border border-white/30 text-[8px] sm:text-[9px] font-bold uppercase tracking-wider mb-1">
                              <Zap className="w-3 h-3 text-yellow-300" fill="currentColor" />
                              Mega Savings Festival
                            </div>
                            <h2 className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight uppercase drop-shadow-md leading-none">{coupon.discount_percent}% OFF</h2>
                            <h3 className="text-xs sm:text-lg font-extrabold text-white/95 drop-shadow-sm leading-tight max-w-[150px] sm:max-w-xs">
                              Premium Collection
                            </h3>
                            <button 
                              onClick={() => {
                                autoApplyCouponCode(coupon.code);
                                if (linkedProduct) {
                                  setSelectedProduct(linkedProduct);
                                  setCurrentView('details');
                                }
                              }} 
                              className="sm:hidden mt-2 bg-white text-slate-900 px-4 py-1.5 rounded-full font-black text-[10px] uppercase tracking-widest shadow-xl"
                            >
                              {linkedProduct ? 'Shop Now' : 'Apply Now'}
                            </button>
                          </div>
                          
                          {/* Center: Frosted CTA Block (Visible on sm+) */}
                          <div className="hidden sm:flex flex-col items-center justify-center z-10 space-y-3 px-4">
                            <p className="text-[11px] lg:text-xs text-white/90 max-w-xs text-center font-medium drop-shadow-sm leading-relaxed">
                              Upgrade your lifestyle with our top-tier catalog. Discover exclusive deals today!
                            </p>
                            <div className="flex items-center gap-4 bg-white/10 backdrop-blur-md p-2.5 rounded-2xl border border-white/20 shadow-xl">
                              <div className="flex flex-col items-start pl-2">
                                <span className="text-[9px] font-bold text-white/80 uppercase tracking-widest">Use Code</span>
                                <span className="text-sm font-black text-white tracking-widest mt-0.5">{coupon.code}</span>
                              </div>
                              <button 
                                onClick={() => {
                                  autoApplyCouponCode(coupon.code);
                                  if (linkedProduct) {
                                    setSelectedProduct(linkedProduct);
                                    setCurrentView('details');
                                  }
                                }} 
                                className="bg-white text-slate-900 px-6 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest shadow-lg hover:scale-105 transition-transform"
                              >
                                {linkedProduct ? 'Shop Now' : 'Apply Now'}
                              </button>
                            </div>
                          </div>
                          
                          {/* Right side image */}
                          <div className="flex items-center justify-end pr-3 sm:pr-16 relative w-32 sm:w-auto sm:flex-1 h-full z-0">
                             {finalImageUrl && (
                               <img loading="lazy" 
                                 src={finalImageUrl} 
                                 alt="Promo" 
                                 className="max-h-[95%] sm:h-[120%] sm:absolute sm:right-8 sm:top-1/2 sm:-translate-y-1/2 object-contain drop-shadow-2xl hover:scale-105 transition-transform duration-700" 
                               />
                             )}
                          </div>
                        </div>
                      </div>
                    )})
                  ) : (
                    <div className="flex-none w-full h-full snap-center relative group overflow-hidden">
                      <div className="absolute inset-0 bg-gradient-to-r from-orange-500 to-rose-500" />
                        <div className="relative flex flex-row h-full w-full">
                          <div className="flex-1 flex flex-col items-start justify-center h-full text-white pl-4 sm:pl-16 space-y-1.5 sm:space-y-2 z-10">
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:px-3 sm:py-1 bg-white/20 backdrop-blur-sm rounded-full border border-white/30 text-[8px] sm:text-[9px] font-bold uppercase tracking-wider mb-1">
                              <Sparkles className="w-3 h-3 text-yellow-300" fill="currentColor" />
                              Welcome Offer
                            </div>
                            <h2 className="text-xl sm:text-4xl lg:text-5xl font-black tracking-tight uppercase drop-shadow-sm leading-tight max-w-[150px] sm:max-w-xl">{storeSettings.hero_headline}</h2>
                            <h3 className="text-[10px] sm:text-sm font-extrabold text-white/90 drop-shadow-sm leading-tight">Join today for benefits</h3>
                            <button className="sm:hidden mt-2 bg-white text-slate-900 px-4 py-1.5 rounded-full font-black text-[10px] uppercase tracking-widest shadow-xl">Explore</button>
                          </div>
                          
                          <div className="hidden sm:flex flex-col items-center justify-center z-10 space-y-3 px-4">
                            <p className="text-[11px] lg:text-xs text-white/90 max-w-xs text-center font-medium drop-shadow-sm leading-relaxed">{storeSettings.hero_subheadline}</p>
                            <button className="bg-white/10 backdrop-blur-md text-white border border-white/20 px-8 py-3 rounded-xl font-black text-xs uppercase tracking-widest shadow-xl hover:scale-105 transition-transform hover:bg-white hover:text-slate-900">Explore Catalog</button>
                          </div>

                          <div className="flex items-center justify-end pr-3 sm:pr-16 relative w-32 sm:w-auto sm:flex-1 h-full z-0">
                             <img loading="lazy" src="/ecommerce_products_collage.png" alt="Tech" className="max-h-[95%] sm:h-[130%] sm:absolute sm:right-8 sm:top-1/2 sm:-translate-y-1/2 object-contain drop-shadow-2xl hover:scale-105 transition-transform duration-700" />
                          </div>
                        </div>
                    </div>
                  )}

                  {/* Refer & Earn slide */}
                  <div className="flex-none w-full h-full snap-center relative group overflow-hidden">
                    <div className="absolute inset-0 bg-gradient-to-r from-violet-600 to-fuchsia-600" />
                    <div className="relative flex flex-row h-full w-full">
                      <div className="flex-1 flex flex-col items-start justify-center h-full text-white pl-4 sm:pl-16 space-y-1.5 sm:space-y-2 z-10">
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 sm:px-3 sm:py-1 bg-white/20 backdrop-blur-sm rounded-full border border-white/30 text-[8px] sm:text-[9px] font-bold uppercase tracking-wider mb-1">
                          <Gift className="w-3 h-3 text-yellow-300" />
                          Refer & Earn
                        </div>
                        <h2 className="text-2xl sm:text-4xl lg:text-5xl font-black tracking-tight uppercase drop-shadow-sm leading-none">Earn Upto 10%</h2>
                        <h3 key={tickerMsgIndex} className="text-[10px] sm:text-sm font-extrabold text-white/95 drop-shadow-sm leading-tight max-w-[150px] sm:max-w-xs truncate w-full" style={{ animation: 'tickerFade 0.5s ease' }}>
                          {tickerExtraMessages[tickerMsgIndex % tickerExtraMessages.length]}
                        </h3>
                        <button
                          onClick={handleInviteFriendsClick}
                          className="sm:hidden mt-2 bg-white text-slate-900 px-4 py-1.5 rounded-full font-black text-[10px] uppercase tracking-widest shadow-xl hover:scale-105 transition-transform"
                        >
                          Invite Friends
                        </button>
                      </div>

                      {/* Center: Frosted CTA Block (Visible on sm+) */}
                      <div className="hidden sm:flex flex-col items-center justify-center z-10 space-y-3 px-4">
                        <p className="text-[11px] lg:text-xs text-white/90 max-w-xs text-center font-medium drop-shadow-sm leading-relaxed line-clamp-3">
                          Share your referral link, wallet & redeem rewards every time a friend shops — plus 3% more every time they refer someone else too!
                        </p>
                        <button
                          onClick={handleInviteFriendsClick}
                          className="bg-white text-slate-900 px-6 py-2.5 rounded-xl font-black text-xs uppercase tracking-widest shadow-lg hover:scale-105 transition-transform"
                        >
                          Invite Friends
                        </button>
                      </div>

                      {/* Right side image */}
                      <div className="flex items-center justify-end pr-3 sm:pr-16 relative w-32 sm:w-auto sm:flex-1 h-full z-0">
                        <img loading="lazy"
                          src="/images/refer-earn-girl.svg"
                          alt="Refer and Earn"
                          className="max-h-[95%] sm:h-[130%] sm:absolute sm:right-8 sm:top-1/2 sm:-translate-y-1/2 object-contain drop-shadow-2xl hover:scale-105 transition-transform duration-700"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* 30% width Sidecar Banners Carousel */}
              <div className="hidden lg:flex w-[30%] flex-col flex-shrink-0 relative overflow-hidden">
                 {(() => {
                   let sidecars = storeSettings.hero_sidecars || [];
                   if (sidecars.length === 0) {
                     sidecars = [
                       { title: 'Deal of the Day', subtitle: 'Extra 50% Off Top Brands', product_id: allProducts[3]?.id || allProducts[0]?.id },
                       { title: 'New Arrivals', subtitle: 'Extra 50% Off Top Brands', product_id: allProducts[4]?.id || allProducts[1]?.id }
                     ];
                   }

                   const scIndex = activeSidecarIndex % sidecars.length;
                   const sc = sidecars[scIndex];

                   let linkedProduct = null;
                   if (sc.product_id) {
                     linkedProduct = allProducts.find(p => String(p.id) === String(sc.product_id));
                   }
                   const title = sc.title || (linkedProduct ? linkedProduct.name.substring(0, 20) + '...' : "Offer");
                   const subtitle = sc.subtitle || (linkedProduct ? linkedProduct.category : "Shop Now");
                   return (
                     <div key="sidecar-carousel" onClick={() => { if (linkedProduct) { setSelectedProduct(linkedProduct); setCurrentView('details'); } }} className={`flex-1 w-full h-full bg-[#fdfbf6] dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl flex flex-row relative shadow-[0_4px_12px_rgba(0,0,0,0.05)] overflow-hidden group transition-opacity duration-300 ${linkedProduct ? 'cursor-pointer' : ''}`}>
                        {/* Ad Banner Content */}
                        <div className="w-[55%] p-4 sm:p-6 flex flex-col justify-center z-10">
                          <h3 className="text-xl sm:text-2xl font-black mb-1 leading-tight text-slate-900 dark:text-white line-clamp-2">{title}</h3>
                          <p className="text-xs sm:text-sm font-semibold text-slate-600 dark:text-slate-400 mb-3 sm:mb-4 line-clamp-2">{subtitle}</p>
                        </div>

                        {/* Ad Banner Image & Shapes */}
                        <div className="w-[45%] relative z-0 flex items-center justify-center p-2 sm:p-4">
                          <div className="absolute -right-4 -bottom-4 w-32 h-32 bg-orange-400 dark:bg-orange-500 rounded-full blur-2xl opacity-20 pointer-events-none" />
                          <div className="absolute right-0 bottom-0 w-full h-full overflow-hidden pointer-events-none">
                            <div className="absolute -right-10 -bottom-10 w-40 h-40 bg-orange-500 rounded-full opacity-10" />
                          </div>

                          {linkedProduct && linkedProduct.image ? (
                             <img loading="lazy" src={linkedProduct.image} className="w-full h-full max-w-[110px] sm:max-w-[160px] object-contain drop-shadow-xl group-hover:scale-105 transition-transform duration-500 relative z-10" />
                          ) : (
                             <div className="text-orange-300 dark:text-orange-900/50 group-hover:scale-105 transition-transform relative z-10">
                               <Zap className="w-16 h-16 sm:w-24 sm:h-24" fill="currentColor" />
                             </div>
                          )}
                        </div>

                        {/* AD Badge */}
                        <div className="absolute bottom-2 right-2 bg-slate-200/80 dark:bg-slate-800/80 px-1.5 py-0.5 rounded text-[8px] sm:text-[9px] font-bold text-slate-500 dark:text-slate-400 z-20 backdrop-blur-sm shadow-sm">
                          AD
                        </div>
                     </div>
                   );
                 })()}
              </div>
            </div>

              {/* 3 Smaller Offer Products Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-4">
                {(() => {
                  let slides = storeSettings.hero_card_slides && storeSettings.hero_card_slides.length > 0 
                    ? storeSettings.hero_card_slides 
                    : [];

                  if (slides.length === 0 && allProducts.length > 0) {
                    slides = allProducts.slice(0, 3).map(p => ({
                      title: p.name.length > 20 ? p.name.substring(0, 20) + '...' : p.name,
                      subtitle: p.category,
                      image: p.image,
                      product_id: p.id
                    }));
                  }
                  
                  if (slides.length === 0) return null;
                      
                  return slides.slice(0, 3).map((offer, idx) => {
                    const colors = ['text-blue-600', 'text-rose-600', 'text-orange-600'];
                    const colorClass = offer.color || colors[idx % 3];
                    
                    let linkedProduct = null;
                    if (offer.product_id) {
                      linkedProduct = allProducts.find(p => String(p.id) === String(offer.product_id));
                    }

                    const imgSrc = offer.image || (linkedProduct ? linkedProduct.image : "");
                    const title = offer.title || (linkedProduct ? linkedProduct.name.substring(0, 20) + '...' : "Offer");
                    const subtitle = offer.subtitle || (linkedProduct ? linkedProduct.category : "Shop Now");

                    return (
                      <div 
                        key={idx} 
                        onClick={() => {
                          if (linkedProduct) {
                            setSelectedProduct(linkedProduct);
                            setCurrentView('details');
                          }
                        }}
                        className="relative rounded-[24px] overflow-hidden shadow-md hover:shadow-2xl transition-all duration-500 cursor-pointer group aspect-[4/3] w-full"
                      >
                        {/* Background Image */}
                        <div className="absolute inset-0 bg-slate-100 dark:bg-slate-800">
                          {imgSrc ? (
                            <img loading="lazy"
                              src={imgSrc}
                              alt={title}
                              onError={(e) => { e.currentTarget.style.display = 'none'; }}
                              className="w-full h-full object-cover object-center group-hover:scale-110 transition-transform duration-700 ease-out"
                            />
                          ) : (
                            <div className="w-full h-full bg-gradient-to-br from-slate-200 to-slate-300 dark:from-slate-700 dark:to-slate-800" />
                          )}
                        </div>
                        
                        {/* Gradient Overlay */}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/30 to-black/5 opacity-80 group-hover:opacity-90 transition-opacity duration-300" />
                        
                        {/* Content Overlay */}
                        <div className="absolute inset-0 p-6 flex flex-col justify-end text-white z-10 transform translate-y-2 group-hover:translate-y-0 transition-transform duration-500">
                          <p className={`text-[10px] font-black uppercase tracking-widest mb-1.5 ${colorClass.replace('-600', '-400')}`}>
                            {subtitle}
                          </p>
                          <h3 className="font-extrabold text-xl sm:text-2xl leading-tight tracking-tight mb-3">
                            {title}
                          </h3>
                          <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-widest border-b-2 border-white/30 hover:border-white pb-0.5 w-max transition-colors">
                            <span>Shop Now</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </div>
                        </div>
                        
                        {/* AD Badge */}
                        <div className="absolute top-3 right-3 bg-white/20 backdrop-blur-md px-1.5 py-0.5 rounded text-[9px] font-bold text-white z-20 border border-white/30 shadow-sm">
                          AD
                        </div>
                      </div>
                    );
                  });
                })()}      
              </div>


            </div>

            {/* Flash Sale / Deals Section */}
            {(storeSettings.show_deals_section ?? true) && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-850 p-6 sm:p-8 rounded-[40px] shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-2 bg-orange-500 text-white px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-wider">
                    <Clock className="w-3.5 h-3.5" />
                    <span>Hourly Discount Offers</span>
                  </div>
                  <h2 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">Deals of the Day</h2>
                </div>
                {/* Custom Countdown Timer */}
                <div className="flex items-center gap-2 text-xs font-bold text-slate-500">
                  <span>EXPIRING IN</span>
                  <DealsCountdownTimer anchorIso={storeSettings.deals_cycle_anchor} timerHours={storeSettings.deals_timer_hours} />
                </div>
              </div>

              {/* Product grid for deals */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-5 gap-3 sm:gap-4">
                {(() => {
                  let selectedDeals = storeSettings.deals_product_ids && storeSettings.deals_product_ids.length > 0
                    ? allProducts.filter(p => storeSettings.deals_product_ids.includes(p.id))
                    : [];
                  if (selectedDeals.length < 5) {
                    const remaining = allProducts.filter(p => !selectedDeals.some(s => s.id === p.id));
                    selectedDeals = [...selectedDeals, ...remaining.slice(0, 5 - selectedDeals.length)];
                  }
                  return selectedDeals.slice(0, 10);
                })().map((prod) => (

                  <div 
                    key={prod.id} 
                    className="bg-white dark:bg-slate-900/90 rounded-2xl border border-slate-200/70 dark:border-slate-800 p-3 relative group hover:shadow-lg hover:border-orange-400 dark:hover:border-orange-500/60 transition-all flex flex-col justify-between"
                  >
                    {/* Discount Tag */}
                    {discountPercentOf(prod.price, prod.discountPrice) > 0 && (
                      <div className="absolute top-2.5 left-2.5 bg-orange-500 text-white text-[9px] font-black px-2 py-0.5 rounded-full z-10 shadow-sm">
                        -{discountPercentOf(prod.price, prod.discountPrice)}% OFF
                      </div>
                    )}
                    {/* Wishlist Icon */}
                    <button 
                      onClick={() => toggleWishlist(prod)}
                      className="absolute top-2.5 right-2.5 p-1.5 bg-white/90 dark:bg-slate-800/90 backdrop-blur-md rounded-lg shadow-sm text-slate-400 hover:text-orange-500 transition-colors z-10 border border-slate-100 dark:border-slate-700"
                    >
                      <Heart className={`w-3.5 h-3.5 ${wishlist.includes(prod.id) ? 'fill-orange-500 text-orange-500' : ''}`} />
                    </button>

                    {/* Image */}
                    <div 
                      onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                      className="w-full h-36 sm:h-44 rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800/70 cursor-pointer mb-2.5 p-2 flex items-center justify-center border border-slate-100 dark:border-slate-800"
                    >
                      <img loading="lazy" src={prod.image} alt={prod.name} className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300" />
                    </div>

                    {/* Info */}
                    <div className="space-y-1.5 flex-1 flex flex-col justify-between">
                      <div>
                        <span className="hidden sm:block text-[9px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest truncate mb-0.5">{prod.brand}</span>
                        <h3 
                          onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                          className="font-bold text-xs sm:text-sm tracking-tight line-clamp-2 cursor-pointer hover:text-orange-500 transition-colors dark:text-white leading-tight"
                        >
                          {prod.name}
                        </h3>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        {/* Stars */}
                        <div className="flex items-center gap-1">
                          <Star className="w-3 h-3 fill-orange-500 text-orange-500" />
                          <span className="text-xs font-black dark:text-slate-200">{prod.rating}</span>
                          {prod.purchaseCount > 0 && <span className="text-[10px] font-medium text-slate-400">({prod.purchaseCount} bought)</span>}
                        </div>

                        {/* Pricing */}
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-sm sm:text-base font-black dark:text-white">₹{prod.discountPrice.toLocaleString()}</span>
                          <span className="text-[10px] sm:text-xs text-slate-400 line-through">₹{prod.price.toLocaleString()}</span>
                          <DiscountBadge price={prod.price} discounted={prod.discountPrice} className="text-[10px] sm:text-xs" />
                        </div>

                        {/* Stock scale */}
                        {(() => {
                          const stock = prod.stock || 0;
                          if (stock === 0) {
                            return (
                              <div className="space-y-0.5">
                                <div className="flex justify-between text-[8px] font-black text-slate-400">
                                  <span>Sold: 100%</span>
                                  <span className="text-red-500 font-bold">Out of stock</span>
                                </div>
                                <div className="w-full h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                  <div className="h-full bg-red-500" style={{ width: '100%' }} />
                                </div>
                              </div>
                            );
                          }
                          const seed = (prod.id || 1) % 7;
                          const multipliers = [1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9];
                          const mult = multipliers[seed];
                          const initialStock = Math.round(stock * mult) + ((prod.id || 1) % 15) + 5;
                          const sold = initialStock - stock;
                          const percent = Math.min(95, Math.max(10, Math.round((sold / initialStock) * 100)));
                          return (
                            <div className="space-y-0.5">
                              <div className="flex justify-between text-[8px] font-black text-slate-400">
                                <span>Sold: {percent}%</span>
                                <span className="text-orange-500">{stock} left</span>
                              </div>
                              <div className="w-full h-1 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                <div className="h-full bg-orange-500" style={{ width: `${percent}%` }} />
                              </div>
                            </div>
                          );
                        })()}

                        {/* Action */}
                        <button 
                          onClick={() => addToCart(prod)}
                          className="w-full bg-slate-950 hover:bg-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-extrabold text-[10px] uppercase tracking-wider py-2 rounded-lg transition-colors mt-1"
                        >
                          Add to Cart
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            )}

              {/* Micro-Section: Trust Badges / Bank Offers */}
              <div className="w-full grid grid-cols-1 sm:grid-cols-3 gap-4 mb-2">
                 <div
                    onClick={handleInviteFriendsClick}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') handleInviteFriendsClick(); }}
                    className="relative overflow-hidden flex items-center gap-4 bg-[#fdfbf6] dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-[0_4px_12px_rgba(0,0,0,0.05)] hover:shadow-md transition-shadow group cursor-pointer"
                  >
                    <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-orange-400 dark:bg-orange-500 rounded-full blur-2xl opacity-20 pointer-events-none transition-opacity group-hover:opacity-30" />
                    <div className="text-3xl sm:text-4xl flex-shrink-0 drop-shadow-sm z-10 relative group-hover:scale-110 transition-transform">🎁</div>
                    <div className="z-10 relative flex flex-col justify-center">
                      <div className="flex items-center gap-1 mb-1">
                        <img loading="lazy" src="/collabo-logo.png" alt="Collabo" className="h-7 sm:h-8 object-contain scale-[1.8] origin-left" />
                      </div>
                      <p className="text-sm font-black text-slate-900 dark:text-white leading-tight mb-0.5">Refer & Earn</p>
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 line-clamp-1">Invite Friends, Get Rewards</p>
                    </div>
                 </div>
                 <div className="relative overflow-hidden hidden sm:flex items-center gap-4 bg-[#fdfbf6] dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-[0_4px_12px_rgba(0,0,0,0.05)] hover:shadow-md transition-shadow group">
                    <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-blue-400 dark:bg-blue-500 rounded-full blur-2xl opacity-20 pointer-events-none transition-opacity group-hover:opacity-30" />
                    <div className="text-3xl sm:text-4xl flex-shrink-0 drop-shadow-sm z-10 relative group-hover:scale-110 transition-transform">🚚</div>
                    <div className="z-10 relative flex flex-col justify-center">
                      <div className="flex items-center gap-1 mb-1">
                        <img loading="lazy" src="/collabo-logo.png" alt="Collabo" className="h-7 sm:h-8 object-contain scale-[1.8] origin-left" />
                      </div>
                      <p className="text-sm font-black text-slate-900 dark:text-white leading-tight mb-0.5">Free Fast Delivery</p>
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 line-clamp-1">On all orders over ₹499</p>
                    </div>
                 </div>
                 <div className="relative overflow-hidden hidden sm:flex items-center gap-4 bg-[#fdfbf6] dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 shadow-[0_4px_12px_rgba(0,0,0,0.05)] hover:shadow-md transition-shadow group">
                    <div className="absolute -right-4 -bottom-4 w-24 h-24 bg-emerald-400 dark:bg-emerald-500 rounded-full blur-2xl opacity-20 pointer-events-none transition-opacity group-hover:opacity-30" />
                    <div className="text-3xl sm:text-4xl flex-shrink-0 drop-shadow-sm z-10 relative group-hover:scale-110 transition-transform">🛡️</div>
                    <div className="z-10 relative flex flex-col justify-center">
                      <div className="flex items-center gap-1 mb-1">
                        <img loading="lazy" src="/collabo-logo.png" alt="Collabo" className="h-7 sm:h-8 object-contain scale-[1.8] origin-left" />
                      </div>
                      <p className="text-sm font-black text-slate-900 dark:text-white leading-tight mb-0.5">Secure Payments</p>
                      <p className="text-xs font-semibold text-slate-600 dark:text-slate-400 line-clamp-1">Quick Withdrawals, Zero Hassle</p>
                    </div>
                 </div>
              </div>

            {/* Trending Section */}
            <div className="space-y-6">
              <div>
                <span className="text-[10px] font-black tracking-widest text-orange-500 uppercase">Popular Picks</span>
                <h2 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">Trending Products</h2>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 sm:gap-6">
                {(() => {
                  let trending = storeSettings.trending_product_ids && storeSettings.trending_product_ids.length > 0
                    ? allProducts.filter(p => storeSettings.trending_product_ids.includes(p.id)).slice(0, 4)
                    : allProducts.slice(4, 8);
                  // Always show at least 4 — backfill from the general catalog if the
                  // curated/sliced list came up short (e.g. a picked product was removed).
                  if (trending.length < 4) {
                    const usedIds = new Set(trending.map(p => p.id));
                    const fillers = allProducts.filter(p => !usedIds.has(p.id)).slice(0, 4 - trending.length);
                    trending = [...trending, ...fillers];
                  }
                  return trending;
                })().map((prod) => (

                  <div 
                    key={prod.id} 
                    className="bg-white dark:bg-slate-900 rounded-[28px] border border-slate-200/50 dark:border-slate-800/50 p-4 relative group hover:shadow-xl transition-all"
                  >
                    <button 
                      onClick={() => toggleWishlist(prod)}
                      className="absolute top-3 right-3 p-2 bg-white/90 dark:bg-slate-850/90 backdrop-blur-md rounded-xl shadow-sm text-slate-400 hover:text-orange-500 transition-colors z-10"
                    >
                      <Heart className={`w-3.5 h-3.5 ${wishlist.includes(prod.id) ? 'fill-orange-500 text-orange-500' : ''}`} />
                    </button>

                    {/* Image */}
                    <div 
                      onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                      className="w-full aspect-square rounded-2xl overflow-hidden bg-slate-50 dark:bg-slate-800 cursor-pointer mb-4"
                    >
                      <ProductImage src={prod.image} alt={prod.name} imgClassName="group-hover:scale-105 transition-transform duration-500" />
                    </div>

                    {/* Info */}
                    <div className="space-y-1.5 sm:space-y-2">
                      <span className="hidden sm:block text-[9px] sm:text-xs font-bold text-slate-400 dark:text-slate-500 uppercase tracking-widest truncate">{prod.brand}</span>
                      <h3 
                        onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                        className="font-bold text-xs sm:text-base tracking-tight line-clamp-2 sm:line-clamp-1 cursor-pointer hover:text-orange-500 transition-colors dark:text-white"
                      >
                        {prod.name}
                      </h3>

                      {/* Stars */}
                      <div className="flex items-center gap-1">
                        <Star className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-orange-500 text-orange-500" />
                        <span className="text-xs sm:text-sm font-black dark:text-slate-200">{prod.rating}</span>
                        {prod.purchaseCount > 0 && <span className="hidden sm:inline text-[10px] sm:text-xs font-medium text-slate-400">({prod.purchaseCount} bought)</span>}
                      </div>

                      {/* Pricing */}
                      <div className="flex items-baseline gap-1 sm:gap-2">
                        <span className="text-sm sm:text-base font-black dark:text-white">₹{prod.discountPrice.toLocaleString()}</span>
                        <span className="text-[10px] sm:text-xs text-slate-400 line-through">₹{prod.price.toLocaleString()}</span>
                        <DiscountBadge price={prod.price} discounted={prod.discountPrice} className="text-[10px] sm:text-xs" />
                      </div>

                      <button 
                        onClick={() => addToCart(prod)}
                        className="hidden sm:block w-full bg-slate-950 hover:bg-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-extrabold text-[10px] sm:text-xs uppercase tracking-wider py-2 sm:py-3 rounded-lg sm:rounded-xl transition-colors mt-1"
                      >
                        Add to Cart
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Trending Phones */}
            {(() => {
              const allMobiles = allProducts.filter(p =>
                (p.category || '').toLowerCase() === 'mobiles'
              );
              const pinnedIds = storeSettings.trending_phones_product_ids || [];
              const phoneProducts = pinnedIds.length > 0
                ? pinnedIds.map(id => allProducts.find(p => p.id === id || String(p.id) === String(id))).filter(Boolean)
                : allMobiles;
              if (phoneProducts.length === 0) return null;

              const phoneBrands = ['All', ...Array.from(new Set(phoneProducts.map(p => p.brand).filter(Boolean)))];
              const KNOWN_BRANDS = ['Apple', 'Samsung', 'OnePlus', 'Xiaomi', 'Realme', 'Vivo', 'Oppo', 'Nothing', 'Google'];
              const orderedBrands = [
                'All',
                ...KNOWN_BRANDS.filter(b => phoneBrands.includes(b)),
                ...phoneBrands.filter(b => b !== 'All' && !KNOWN_BRANDS.includes(b)),
              ];

              const displayed = (trendingPhoneBrand === 'All'
                ? phoneProducts
                : phoneProducts.filter(p => p.brand === trendingPhoneBrand)
              ).slice(0, 6);

              return (
                <div className="space-y-6">
                  {/* Header */}
                  <div className="flex items-end justify-between">
                    <div>
                      <span className="text-[10px] font-black tracking-widest text-orange-500 uppercase">{storeSettings.trending_phones_subtitle || 'MOBILES'}</span>
                      <h2 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">{storeSettings.trending_phones_title || 'Trending Phones'}</h2>
                    </div>
                    <button
                      onClick={() => { setFilterCategory('Mobiles'); setCurrentView('listing'); }}
                      className="flex items-center gap-1.5 text-xs font-black text-orange-500 hover:text-orange-600 transition-colors"
                    >
                      Shop All <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Brand chips */}
                  <div className="flex items-center gap-2 flex-wrap">
                    {orderedBrands.map(brand => (
                      <button
                        key={brand}
                        onClick={() => setTrendingPhoneBrand(brand)}
                        className={`px-4 py-1.5 rounded-full text-xs font-bold border transition-all ${
                          trendingPhoneBrand === brand
                            ? 'bg-slate-950 text-white border-slate-950 dark:bg-orange-500 dark:border-orange-500'
                            : 'bg-white dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700 hover:border-slate-400 dark:hover:border-slate-500'
                        }`}
                      >
                        {brand}
                      </button>
                    ))}
                  </div>

                  {/* Phone cards */}
                  {displayed.length > 0 ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                      {displayed.map(prod => (
                        <div
                          key={prod.id}
                          onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                          className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl p-3 cursor-pointer hover:shadow-lg hover:-translate-y-0.5 transition-all group"
                        >
                          {/* Discount badge */}
                          {prod.discountPercent > 0 && (
                            <div className="flex justify-end mb-1">
                              <span className="text-[9px] font-black bg-orange-500 text-white px-1.5 py-0.5 rounded-full">
                                -{prod.discountPercent}%
                              </span>
                            </div>
                          )}
                          {!prod.discountPercent && <div className="h-4 mb-1" />}

                          {/* Image */}
                          <div className="aspect-square rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800 mb-3">
                            <ProductImage src={prod.image} alt={prod.name} imgClassName="group-hover:scale-105 transition-transform duration-500" />
                          </div>

                          {/* Info */}
                          <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wide truncate">{prod.brand}</p>
                          <p className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2 leading-tight mt-0.5 mb-1.5">
                            {prod.name}
                          </p>
                          <div className="flex items-center gap-1 mb-1.5">
                            <Star className="w-3 h-3 fill-orange-500 text-orange-500" />
                            <span className="text-[10px] font-black dark:text-slate-200">{prod.rating}</span>
                            {prod.purchaseCount > 0 && <span className="text-[9px] text-slate-400">({prod.purchaseCount} bought)</span>}
                          </div>
                          <p className="text-sm font-black text-slate-900 dark:text-white">
                            ₹{prod.discountPrice.toLocaleString()}
                          </p>
                          {prod.price !== prod.discountPrice && (
                            <p className="text-xs text-slate-400 line-through">₹{prod.price.toLocaleString()} <DiscountBadge price={prod.price} discounted={prod.discountPrice} /></p>
                          )}
                          <button
                            onClick={(e) => { e.stopPropagation(); addToCart(prod); }}
                            className="w-full mt-2 bg-slate-950 hover:bg-orange-500 dark:bg-slate-800 dark:hover:bg-orange-500 text-white font-extrabold text-[9px] uppercase tracking-wider py-1.5 rounded-lg transition-colors"
                          >
                            Add to Cart
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="text-center py-10 text-slate-400 text-sm font-semibold">
                      No {trendingPhoneBrand} phones available right now.
                    </div>
                  )}
                </div>
              );
            })()}



            {/* Kids Category Highlight Banner */}
            {(() => {
              const kidsProducts = allProducts.filter(p => p.category === 'Kids').slice(0, 4);
              if (kidsProducts.length === 0) return null;
              return (
                <div className="w-full rounded-2xl overflow-hidden bg-gradient-to-r from-pink-500 via-pink-400 to-rose-400 shadow-lg">
                  <div className="flex flex-col lg:flex-row">
                    {/* Left side - Text content */}
                    <div className="lg:w-[35%] p-6 sm:p-8 lg:p-10 flex flex-col justify-center relative overflow-hidden">
                      <div className="absolute -top-10 -left-10 w-40 h-40 bg-pink-300/30 rounded-full blur-2xl" />
                      <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-rose-300/30 rounded-full blur-2xl" />
                      <div className="relative z-10">
                        <span className="inline-block bg-white/20 backdrop-blur-sm text-white text-[10px] font-black tracking-widest uppercase px-3 py-1 rounded-full mb-3">Kids Special</span>
                        <h3 className="text-2xl sm:text-3xl lg:text-4xl font-black text-white leading-tight mb-2">Best Toys<br/>for Your<br/>Little Ones</h3>
                        <p className="text-white/80 text-sm sm:text-base mb-5">Fun, safe & educational picks your little ones will love</p>
                        <button
                          onClick={() => { setFilterCategory('Kids'); setCurrentView('listing'); }}
                          className="bg-white text-pink-600 font-black text-xs sm:text-sm px-6 py-3 rounded-xl hover:bg-pink-50 transition-all shadow-lg hover:shadow-xl hover:-translate-y-0.5 uppercase tracking-wider">
                          Explore Kids Store →
                        </button>
                      </div>
                    </div>
                    {/* Right side - Product grid */}
                    <div className="lg:w-[65%] p-4 sm:p-6">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        {kidsProducts.map((product) => (
                          <button
                            key={product.id}
                            onClick={() => { setSelectedProduct(product); setCurrentView('details'); }}
                            className="bg-white rounded-xl p-3 flex flex-col items-center text-center group hover:shadow-lg transition-all hover:-translate-y-1 cursor-pointer"
                          >
                            <div className="w-full aspect-square rounded-lg overflow-hidden bg-pink-50 mb-2">
                              <img loading="lazy" src={product.image} alt={product.name} className="w-full h-full object-contain group-hover:scale-110 transition-transform duration-300 p-1" />
                            </div>
                            <p className="text-[11px] sm:text-xs font-bold text-slate-800 line-clamp-2 leading-tight mb-1">{product.name}</p>
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-black text-pink-600">₹{product.discount_price || product.price}</span>
                              {product.discount_price && <span className="text-[10px] text-slate-400 line-through">₹{product.price}</span>}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* KoreKart Category Highlight Banner */}
            <KoreKartSection
              allProducts={allProducts}
              setSelectedProduct={setSelectedProduct}
              setCurrentView={setCurrentView}
              setFilterCategory={setFilterCategory}
            />

            <div>
              <JewellerySpotlightBanner
                allProducts={allProducts}
                setSelectedProduct={setSelectedProduct}
                setCurrentView={setCurrentView}
                setFilterCategory={setFilterCategory}
              />

              {/* Weekly Best Deals Section */}
              {(storeSettings.show_weekly_deals_section ?? true) && (
                <WeeklyBestDealsSection
                  productsList={allProducts}
                  addToCart={addToCart}
                  toggleWishlist={toggleWishlist}
                  wishlist={wishlist}
                  setSelectedProduct={setSelectedProduct}
                  setCurrentView={setCurrentView}
                  setFilterCategory={setFilterCategory}
                  storeSettings={storeSettings}
                />
              )}

              {discoverySectionPosition === 'middle' && discoverySectionNode}
              <SponsoredProducts placement="home" limit={6} onOpen={openAdProduct} />
            </div>

            {/* Shop By Category Grid + Side Ad */}
            {(() => {
              const categoryImages = {};
              allProducts.forEach(p => {
                if (!categoryImages[p.category]) categoryImages[p.category] = [];
                if (p.image) categoryImages[p.category].push(p.image);
              });
              const registeredCats = dynamicCategories.filter(c => c.name !== 'All' && categoryImages[c.name] && categoryImages[c.name].length > 0);
              if (registeredCats.length === 0) return null;
              return (
                <div className="flex flex-col lg:flex-row gap-4">
                  {/* Left: Category Grid */}
                  <div className="flex-1 min-w-0 space-y-5">
                    <div>
                      <span className="text-[10px] font-black tracking-widest text-orange-500 uppercase">Browse Collections</span>
                      <h2 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">Shop By Category</h2>
                    </div>
                    <div style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }} className="overflow-x-auto scrollbar-hide">
                      <div className="grid grid-rows-2 grid-flow-col auto-cols-[140px] sm:auto-cols-[160px] gap-4 pb-2">
                        {registeredCats.map((cat) => {
                          const imgs = categoryImages[cat.name] || [];
                          const coverImg = imgs[0];
                          return (
                            <button
                              key={cat.name}
                              onClick={() => { setFilterCategory(cat.name); setCurrentView('listing'); }}
                              className="flex flex-col items-center group cursor-pointer"
                            >
                              <div className="w-[120px] h-[120px] sm:w-[135px] sm:h-[135px] rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 shadow-sm group-hover:shadow-lg transition-all group-hover:-translate-y-1 border border-slate-200 dark:border-slate-700">
                                <img loading="lazy" src={coverImg} alt={cat.name} className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300" />
                              </div>
                              <span className="mt-2 text-xs sm:text-sm font-bold text-slate-700 dark:text-slate-300 group-hover:text-orange-600 transition-colors text-center leading-tight">{cat.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  {/* Right: Ad Carousel (desktop only) */}
                  <div className="hidden lg:block w-[400px] flex-shrink-0 self-stretch mt-14">
                    <ShopByCategoryAdCarousel setFilterCategory={setFilterCategory} setCurrentView={setCurrentView} categoryProducts={categoryImages} allProductsList={allProducts} setSelectedProduct={setSelectedProduct} promoCards={storeSettings.promo_cards} />
                  </div>
                </div>
              );
            })()}



            {discoverySectionPosition === 'bottom' && discoverySectionNode}

            <CollaboAdBanner handleInviteFriendsClick={handleInviteFriendsClick} />

            {/* Customer Feedbacks */}
            <div className="space-y-6">
              <div>
                <span className="text-[10px] font-black tracking-widest text-orange-500 uppercase">Testimonials</span>
                <h2 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">Customer Reviews</h2>
              </div>

              {(() => {
                const reviews = storeSettings.testimonials || [];
                if (reviews.length === 0) return null;
                // Always show 3 cards; compute which 3 are visible
                const total = reviews.length;
                const visible = [0, 1, 2].map(offset => reviews[(testimonialSlide + offset) % total]);
                return (
                  <div className="relative overflow-hidden">
                    {/* Cards row — slides left on each tick */}
                    <div
                      key={testimonialSlide}
                      className="grid grid-cols-1 md:grid-cols-3 gap-6"
                      style={{ animation: 'testimonial-slide-in 0.55s cubic-bezier(0.4,0,0.2,1)' }}
                    >
                      {visible.map((rev, idx) => (
                        <div key={`${testimonialSlide}-${idx}`} className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[28px] relative hover:shadow-xl transition-all">
                          <div className="flex items-center gap-1.5 mb-3.5">
                            {[...Array(Number(rev.rating) || 5)].map((_, i) => (
                              <Star key={i} className="w-3.5 h-3.5 fill-orange-500 text-orange-500" />
                            ))}
                          </div>
                          <p className="text-slate-500 dark:text-slate-400 text-xs font-semibold leading-relaxed mb-4">"{rev.text}"</p>
                          <div className="flex items-center gap-3">
                            <div className="w-9 h-9 rounded-xl bg-orange-500/10 flex items-center justify-center font-black text-xs text-orange-500">
                              {rev.name?.[0]}
                            </div>
                            <div>
                              <h4 className="font-extrabold text-xs dark:text-white">{rev.name}</h4>
                              <span className="text-[9px] text-emerald-500 font-bold flex items-center gap-1">
                                <ShieldCheck className="w-3 h-3" />
                                <span>{rev.title}</span>
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Dot indicators */}
                    <div className="flex items-center justify-center gap-1.5 mt-5">
                      {reviews.map((_, i) => (
                        <button
                          key={i}
                          onClick={() => setTestimonialSlide(i)}
                          className={`rounded-full transition-all duration-300 ${
                            i === testimonialSlide
                              ? 'w-5 h-1.5 bg-orange-500'
                              : 'w-1.5 h-1.5 bg-slate-300 dark:bg-slate-600 hover:bg-orange-300'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>

            <CollabEarnBanner
              handleInviteFriendsClick={handleInviteFriendsClick}
            />

            <Footer />

          </div>
        )}

        {/* VIEW: CATEGORIES (Mobile Flipkart-style layout) */}
        {currentView === 'categories' && (
          <div className="flex flex-col min-h-[calc(100vh-140px)] -mx-4 sm:-mx-6 -mt-4 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800">
            {/* Top Category Strip (Flipkart-style) — shrinks once pinned by scroll */}
            <div className="sticky top-0 z-20 shrink-0 bg-white dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 shadow-sm">
              <div className={`flex overflow-x-auto hide-scrollbar transition-all duration-200 ${isCatPageStripCompact ? 'gap-2 px-3 py-1.5' : 'gap-3 px-3 py-2.5'}`}>
                {['All', ...categoriesList.map(c => c.name)].filter(cat => cat === 'All' || allProducts.some(p => (p.category || '').toLowerCase() === (cat || '').toLowerCase())).map((cat, idx) => {
                  const { Icon } = getCatIcon(cat);
                  return (
                    <button
                      key={idx}
                      onClick={() => setFilterCategory(cat)}
                      className={`flex flex-col items-center shrink-0 transition-all duration-200 ${isCatPageStripCompact ? 'gap-0.5 w-10' : 'gap-1 w-14'}`}
                    >
                      <div className={`rounded-full flex items-center justify-center transition-all duration-200 ${isCatPageStripCompact ? 'w-7 h-7' : 'w-11 h-11'} ${filterCategory === cat ? 'bg-orange-500 text-white' : 'bg-slate-100 dark:bg-slate-800 text-[#1B2741] dark:text-slate-200'}`}>
                        <Icon
                          className={`transition-all duration-200 ${isCatPageStripCompact ? 'w-4 h-4' : 'w-6 h-6'}`}
                          accentColor={filterCategory === cat ? '#FFF3E0' : '#F97316'}
                        />
                      </div>
                      <span className={`text-center font-bold leading-tight line-clamp-2 transition-all duration-200 ${isCatPageStripCompact ? 'text-[6px]' : 'text-[8px]'} ${filterCategory === cat ? 'text-orange-600 dark:text-orange-400' : 'text-slate-500 dark:text-slate-400'}`}>
                        {cat}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Product Grid */}
            <div className="flex-1 overflow-y-auto hide-scrollbar pb-24">
              <div className="grid grid-cols-2 gap-2 sm:gap-3 p-3">
                 {productsList.filter(p => filterCategory === 'All' || p.category === filterCategory).map(prod => (
                    <div 
                      key={prod.id} 
                      onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                      className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/50 dark:border-slate-800/50 overflow-hidden cursor-pointer flex flex-col hover:shadow-md transition-shadow"
                    >
                      {/* Taller Image */}
                      <div className="w-full aspect-[4/5] bg-slate-50 dark:bg-slate-800 relative">
                        <ProductImage src={prod.image} alt={prod.name} imgClassName="hover:scale-105 transition-transform duration-500" />
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleWishlist(prod); }}
                          className="absolute top-1.5 right-1.5 p-1.5 bg-white/90 dark:bg-slate-800/90 backdrop-blur-sm rounded-full text-slate-400 shadow-sm"
                        >
                          <Heart className={`w-3 h-3 ${wishlist.includes(prod.id) ? 'fill-orange-500 text-orange-500' : ''}`} />
                        </button>
                      </div>
                      
                      {/* Compact Details */}
                      <div className="p-2 space-y-1">
                        <h3 className="font-bold text-[10px] tracking-tight line-clamp-2 dark:text-white leading-snug">
                          {prod.name}
                        </h3>
                        <div className="flex items-center gap-1">
                          <Star className="w-2.5 h-2.5 fill-orange-500 text-orange-500" />
                          <span className="text-[9px] font-black dark:text-slate-200">{prod.rating}</span>
                        </div>
                        <div className="flex items-baseline gap-1 pt-0.5">
                          <span className="text-[11px] font-black dark:text-white">₹{prod.discountPrice.toLocaleString()}</span>
                          {prod.price > prod.discountPrice && (
                            <><span className="text-[8px] text-slate-400 line-through">₹{prod.price.toLocaleString()}</span><DiscountBadge price={prod.price} discounted={prod.discountPrice} className="text-[8px]" /></>
                          )}
                        </div>
                      </div>
                    </div>
                 ))}
              </div>
            </div>
          </div>
        )}

        {/* VIEW: PRODUCT LISTING */}
        {currentView === 'listing' && (
          <div className="flex flex-col lg:flex-row gap-8">
            
            {/* Sidebar Filters */}
            <div className={`w-full lg:w-64 shrink-0 ${showMobileFilter ? 'block' : 'hidden lg:block'}`}>
              <div className="lg:sticky lg:top-16 space-y-6 lg:max-h-[calc(100vh-80px)] lg:overflow-y-auto lg:scrollbar-hide" style={{ scrollbarWidth: 'none' }}>
              <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[32px] space-y-6 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                  <h3 className="font-black text-xs uppercase tracking-wider flex items-center gap-1.5 dark:text-white">
                    <Filter className="w-4 h-4 text-orange-500" />
                    <span>Filters</span>
                  </h3>
                  <div className="flex items-center gap-4">
                    <button
                      onClick={() => {
                        setFilterCategory('All');
                        setFilterBrand('All');
                        setFilterMinPrice(0);
                        setFilterPrice(100000);
                        setFilterRating(0);
                        setFilterDiscount(0);
                        setFilterInStock(false);
                        setFilterFreeDelivery(false);
                      }}
                      className="text-[9px] font-black text-orange-500 uppercase tracking-widest hover:underline"
                    >
                      Reset
                    </button>
                    <button 
                      onClick={() => setShowMobileFilter(false)}
                      className="lg:hidden text-slate-400 hover:text-slate-600 dark:hover:text-slate-300"
                    >
                      <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
                    </button>
                  </div>
                </div>

                {/* Category */}
                <div className="space-y-2">
                  <h4 className="font-black text-[10px] text-slate-400 uppercase tracking-widest">Category</h4>
                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                    {dynamicCategories.map((cat, idx) => (
                      <button
                        key={idx}
                        onClick={() => setFilterCategory(cat.name)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${filterCategory === cat.name ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400 font-extrabold' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'}`}
                      >
                        <span>{cat.name}</span>
                        {filterCategory === cat.name && <Check className="w-3.5 h-3.5 text-orange-500" />}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Brand */}
                {dynamicBrands.length >= 3 && (
                  <div className="space-y-2">
                    <h4 className="font-black text-[10px] text-slate-400 uppercase tracking-widest">Brand</h4>
                    <select
                      value={filterBrand}
                      onChange={(e) => setFilterBrand(e.target.value)}
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                    >
                      <option value="All">All Brands</option>
                      {dynamicBrands.map((b, idx) => (
                        <option key={idx} value={b}>{b}</option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Price Range */}
                <div className="space-y-3">
                  <h4 className="font-black text-[10px] text-slate-400 uppercase tracking-widest">Price Range</h4>
                  <div className="flex items-center gap-2">
                    <div className="flex-1">
                      <p className="text-[9px] text-slate-400 font-bold mb-1">Min (₹)</p>
                      <input
                        type="number"
                        min="0"
                        max={filterPrice - 1}
                        value={filterMinPrice}
                        onChange={(e) => setFilterMinPrice(e.target.value === '' ? '' : Number(e.target.value))}
                        placeholder="0"
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-1.5 px-2.5 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                      />
                    </div>
                    <span className="text-slate-300 text-xs mt-4">—</span>
                    <div className="flex-1">
                      <p className="text-[9px] text-slate-400 font-bold mb-1">Max (₹)</p>
                      <input
                        type="number"
                        min={filterMinPrice + 1}
                        max="100000"
                        value={filterPrice}
                        onChange={(e) => setFilterPrice(Number(e.target.value))}
                        placeholder="100000"
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-1.5 px-2.5 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                      />
                    </div>
                  </div>
                  <input
                    type="range"
                    min="500"
                    max="100000"
                    step="500"
                    value={filterPrice}
                    onChange={(e) => setFilterPrice(Number(e.target.value))}
                    className="w-full accent-orange-500"
                  />
                  <div className="flex justify-between text-[9px] text-slate-400 font-black">
                    <span>₹500</span>
                    <span className="text-orange-500">₹{filterPrice.toLocaleString()}</span>
                  </div>
                </div>

                {/* Discount */}
                <div className="space-y-2">
                  <h4 className="font-black text-[10px] text-slate-400 uppercase tracking-widest">Discount</h4>
                  <div className="space-y-1">
                    {[
                      { label: 'Any Discount', value: 0 },
                      { label: '10% or more', value: 10 },
                      { label: '20% or more', value: 20 },
                      { label: '30% or more', value: 30 },
                      { label: '50% or more', value: 50 },
                    ].map(({ label, value }) => (
                      <button
                        key={value}
                        onClick={() => setFilterDiscount(value)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${filterDiscount === value ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'}`}
                      >
                        <span>{label}</span>
                        {filterDiscount === value && <Check className="w-3.5 h-3.5 text-orange-500" />}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Customer Rating */}
                <div className="space-y-2">
                  <h4 className="font-black text-[10px] text-slate-400 uppercase tracking-widest">Customer Rating</h4>
                  <div className="space-y-1">
                    {[4, 3, 2, 1].map((num) => (
                      <button
                        key={num}
                        onClick={() => setFilterRating(filterRating === num ? 0 : num)}
                        className={`w-full text-left px-2.5 py-1.5 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${filterRating === num ? 'bg-orange-500/10 text-orange-600 dark:text-orange-400' : 'hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'}`}
                      >
                        <span className="flex items-center gap-1">
                          {'★'.repeat(num)}{'☆'.repeat(5 - num)}
                          <span className="ml-1">&amp; above</span>
                        </span>
                        {filterRating === num && <Check className="w-3.5 h-3.5 text-orange-500" />}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Availability */}
                <div className="space-y-2">
                  <h4 className="font-black text-[10px] text-slate-400 uppercase tracking-widest">Availability</h4>
                  <label className="flex items-center gap-2.5 cursor-pointer group">
                    <div
                      onClick={() => setFilterInStock(!filterInStock)}
                      className={`w-9 h-5 rounded-full relative transition-colors ${filterInStock ? 'bg-orange-500' : 'bg-slate-200 dark:bg-slate-700'}`}
                    >
                      <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${filterInStock ? 'left-4' : 'left-0.5'}`} />
                    </div>
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">In Stock Only</span>
                  </label>
                </div>

                {/* Delivery */}
                <div className="space-y-2">
                  <h4 className="font-black text-[10px] text-slate-400 uppercase tracking-widest">Delivery</h4>
                  <label className="flex items-center gap-2.5 cursor-pointer group">
                    <div
                      onClick={() => setFilterFreeDelivery(!filterFreeDelivery)}
                      className={`w-9 h-5 rounded-full relative transition-colors ${filterFreeDelivery ? 'bg-orange-500' : 'bg-slate-200 dark:bg-slate-700'}`}
                    >
                      <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-all ${filterFreeDelivery ? 'left-4' : 'left-0.5'}`} />
                    </div>
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300">Free Delivery</span>
                  </label>
                </div>

              </div>
              </div>
            </div>

            {/* Product Listing Grid Area */}
            <div className="flex-1 space-y-6">
              
              {/* Toolbar */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-[24px] flex flex-col shadow-sm overflow-hidden mb-2">
                <div className="flex items-center justify-between p-3.5 sm:px-6 sm:py-3.5 border-b border-slate-100 dark:border-slate-800">
                  <button
                    onClick={() => window.history.back()}
                    className="flex items-center gap-1.5 text-xs font-bold text-slate-500 hover:text-orange-500 transition-colors shrink-0"
                  >
                    <ChevronRight className="w-3.5 h-3.5 rotate-180" />Back
                  </button>
                  {isAdminUser && (
                    <span className="text-[10px] sm:text-xs font-bold text-slate-500">
                      <span className="text-slate-950 dark:text-white font-extrabold">{filteredProducts.length}</span> Products
                    </span>
                  )}
                </div>
                
                {/* Mobile Filter & Sort row */}
                <div className="flex sm:hidden bg-slate-50 dark:bg-slate-800/50">
                  <button 
                    onClick={() => setShowMobileFilter(!showMobileFilter)}
                    className="flex-1 flex items-center justify-center gap-2 py-3 border-r border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 transition-colors active:bg-slate-200 dark:active:bg-slate-700"
                  >
                    <Filter className="w-4 h-4 text-orange-500" />
                    Filters
                  </button>
                  <div className="flex-1 flex items-center justify-center gap-2 py-3">
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="bg-transparent text-xs font-bold text-slate-700 dark:text-slate-200 focus:outline-none text-center"
                    >
                      <option value="trending">Trending</option>
                      <option value="low-high">Price: Low-High</option>
                      <option value="high-low">Price: High-Low</option>
                      <option value="rating">Highest Rated</option>
                    </select>
                  </div>
                </div>

                {/* Desktop Sort Row */}
                <div className="hidden sm:flex items-center justify-end gap-3 px-6 py-3 bg-slate-50 dark:bg-slate-800/50">
                  <span className="text-xs font-bold text-slate-400">Sort By:</span>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value)}
                    className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-1.5 px-3.5 text-xs font-bold focus:outline-none dark:text-white"
                  >
                    <option value="trending">Trending (Default)</option>
                    <option value="low-high">Price: Low to High</option>
                    <option value="high-low">Price: High to Low</option>
                    <option value="rating">Highest Rated</option>
                  </select>
                </div>
              </div>

              <SponsoredProducts placement="listing" limit={4} category={filterCategory && filterCategory !== 'All' ? filterCategory : ''} onOpen={openAdProduct} />

              {/* Grid of Product Cards */}
              {filteredProducts.length > 0 ? (
                <div className="grid grid-cols-3 sm:grid-cols-3 lg:grid-cols-3 gap-2 sm:gap-6">
                  {filteredProducts.map((prod) => (
                    <div 
                      key={prod.id} 
                      className="bg-white dark:bg-slate-900 rounded-[28px] border border-slate-200/50 dark:border-slate-800/50 p-4 relative group hover:shadow-xl hover:border-slate-300 dark:hover:border-slate-700 transition-all"
                    >
                      {prod.discountPercent > 15 && (
                        <div className="absolute top-3 left-3 bg-orange-500 text-white text-[9px] font-black px-2.5 py-1 rounded-full z-10">
                          -{prod.discountPercent}% OFF
                        </div>
                      )}
                      
                      <button 
                        onClick={() => toggleWishlist(prod)}
                        className="absolute top-3 right-3 p-2 bg-white/90 dark:bg-slate-850/90 backdrop-blur-md rounded-xl shadow-sm text-slate-400 hover:text-orange-500 transition-colors z-10"
                      >
                        <Heart className={`w-3.5 h-3.5 ${wishlist.includes(prod.id) ? 'fill-orange-500 text-orange-500' : ''}`} />
                      </button>

                      {/* Image */}
                      <div
                        onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                        className="w-full aspect-square rounded-2xl overflow-hidden bg-slate-50 dark:bg-slate-800 cursor-pointer mb-4"
                      >
                        <ProductImage src={cardImageOverride[prod.id] || prod.image} alt={prod.name} imgClassName="group-hover:scale-105 transition-transform duration-500" />
                      </div>

                      {/* Details */}
                      <div className="space-y-1.5 sm:space-y-2">
                        <div className="hidden sm:flex justify-between items-center text-[9px] sm:text-xs font-bold text-slate-400 uppercase tracking-widest">
                          <span className="truncate pr-1">{prod.brand}</span>
                          <span className="truncate pl-1 text-right">{prod.category}</span>
                        </div>
                        
                        <h3 
                          onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                          className="font-bold text-xs sm:text-base tracking-tight line-clamp-2 sm:line-clamp-1 cursor-pointer hover:text-orange-500 transition-colors dark:text-white"
                        >
                          {prod.name}
                        </h3>

                        {/* Rating */}
                        <div className="flex items-center gap-1">
                          <Star className="w-3 h-3 sm:w-3.5 sm:h-3.5 fill-orange-500 text-orange-500" />
                          <span className="text-xs sm:text-sm font-black dark:text-slate-200">{prod.rating}</span>
                          {prod.purchaseCount > 0 && <span className="hidden sm:inline text-[10px] sm:text-xs font-medium text-slate-400">({prod.purchaseCount} bought)</span>}
                        </div>

                        {/* Color swatches (max 4 + remaining-count), compact — click swaps the card image only */}
                        {(() => {
                          const swatches = getColorSwatches(prod);
                          if (swatches.length === 0) return null;
                          const shown = swatches.slice(0, 4);
                          const remaining = swatches.length - shown.length;
                          return (
                            <div className="flex items-center gap-1" onClick={e => e.stopPropagation()}>
                              {shown.map(sw => (
                                <button
                                  key={sw.name}
                                  type="button"
                                  title={sw.name}
                                  onClick={() => setCardImageOverride(prev => ({ ...prev, [prod.id]: sw.image }))}
                                  className={`w-4 h-4 rounded-full border shrink-0 transition-all ${cardImageOverride[prod.id] === sw.image ? 'border-orange-500 scale-110' : 'border-slate-200 dark:border-slate-700'}`}
                                  style={{ backgroundColor: sw.hex }}
                                />
                              ))}
                              {remaining > 0 && <span className="text-[9px] text-slate-400 font-bold">+{remaining}</span>}
                            </div>
                          );
                        })()}

                        {/* Pricing */}
                        <div className="flex items-baseline gap-1 sm:gap-2 pt-0.5 sm:pt-1">
                          <span className="text-sm sm:text-base font-black dark:text-white">₹{prod.discountPrice.toLocaleString()}</span>
                          {prod.price > prod.discountPrice && (
                            <><span className="text-[10px] sm:text-xs text-slate-400 line-through">₹{prod.price.toLocaleString()}</span><DiscountBadge price={prod.price} discounted={prod.discountPrice} className="text-[10px] sm:text-xs" /></>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="hidden sm:flex flex-col xl:flex-row gap-1.5 sm:gap-2 pt-1.5 sm:pt-2">
                          <button 
                            onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                            className="flex-1 bg-slate-100 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-extrabold text-[10px] sm:text-xs uppercase tracking-wider py-2 sm:py-3 rounded-lg sm:rounded-xl transition-colors"
                          >
                            Details
                          </button>
                          <button 
                            onClick={() => addToCart(prod)}
                            className="flex-1 bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-[10px] sm:text-xs uppercase tracking-wider py-2 sm:py-3 rounded-lg sm:rounded-xl transition-colors"
                          >
                            Add Cart
                          </button>
                        </div>

                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-12 rounded-[32px] text-center max-w-sm mx-auto space-y-4 shadow-sm">
                  <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto text-slate-400">
                    <Filter className="w-6 h-6" />
                  </div>
                  <h3 className="font-extrabold text-base dark:text-white">No products match</h3>
                  <p className="text-slate-500 text-xs font-medium leading-relaxed">
                    Adjust price sliding levels, minimum rating, or category selection to locate items.
                  </p>
                  <button 
                    onClick={() => {
                      setFilterCategory('All');
                      setFilterBrand('All');
                      setFilterPrice(100000);
                      setFilterRating(0);
                    }}
                    className="bg-slate-950 text-white dark:bg-slate-800 hover:bg-slate-900 font-bold text-xs py-2.5 px-5 rounded-xl transition-colors"
                  >
                    Reset Filters
                  </button>
                </div>
              )}

            </div>

          </div>
        )}

        {/* VIEW: PRODUCT DETAILS PAGE */}
        {currentView === 'details' && !selectedProduct && (
          pendingSelectProductId ? (
            <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-3">
              <div className="w-10 h-10 border-4 border-orange-200 border-t-orange-500 rounded-full animate-spin" />
              <p className="text-sm text-slate-400 font-semibold">Loading product...</p>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center min-h-[50vh] space-y-4">
              <Package className="w-16 h-16 text-slate-300 dark:text-slate-700" />
              <h2 className="text-xl font-bold text-slate-800 dark:text-slate-200">Product Not Found</h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">Please select a product from the catalog.</p>
              <button onClick={() => setCurrentView('listing')} className="bg-[#ff9f00] hover:bg-[#ff9f00]/90 text-white px-6 py-2.5 rounded-xl font-bold transition-colors">
                Go to Catalog
              </button>
            </div>
          )
        )}

        {currentView === 'details' && selectedProduct && (
          <div className="space-y-8">
            {/* Breadcrumb */}
            <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400">
              <button onClick={() => setCurrentView('home')} className="hover:text-orange-500">Home</button>
              <ChevronRight className="w-3 h-3" />
              <button onClick={() => { setFilterCategory(selectedProduct.category); setCurrentView('listing'); }} className="hover:text-orange-500">{selectedProduct.category}</button>
              <ChevronRight className="w-3 h-3" />
              <span className="truncate max-w-xs dark:text-slate-200">{selectedProduct.name}</span>
            </div>

            {/* Main grid: left=gallery, right=product info + reviews */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:items-start">

              {/* LEFT -- Gallery + sub-images */}
              <div className="lg:col-span-6 lg:sticky lg:top-20 self-start">
                <div className="flex gap-4">
                  {displayImages && displayImages.length > 1 && (
                    <div className="flex flex-col gap-3 overflow-y-auto max-h-[500px] hide-scrollbar w-16 shrink-0">
                      {displayImages.map((img, idx) => (
                        <button key={idx} onClick={() => setActiveDetailImage(img)}
                          className={`shrink-0 w-16 h-16 bg-white dark:bg-slate-900 border rounded-2xl p-1 overflow-hidden transition-all ${activeDetailImage === img ? 'border-orange-500 scale-105 shadow-sm' : 'border-slate-200 dark:border-slate-800'}`}>
                          <img loading="lazy" src={img} className="w-full h-full object-cover rounded-xl" alt="thumb" />
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="flex-1 relative bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-[32px] overflow-hidden aspect-[5/4] flex items-center justify-center p-6 shadow-sm">
                    <div className="absolute top-4 right-4 flex flex-col gap-2 z-10">
                      <button onClick={() => toggleWishlist(selectedProduct)} className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shadow-sm hover:shadow-md transition-all" title="Add to Wishlist">
                        <Heart className={`w-4 h-4 ${wishlist.includes(selectedProduct.id) ? 'fill-rose-500 text-rose-500' : 'text-slate-400'}`} />
                      </button>
                      <button onClick={() => { if (navigator.share) { navigator.share({ title: selectedProduct.name, text: `Check out ${selectedProduct.name} on Collabo!`, url: window.location.href }); } else { navigator.clipboard.writeText(window.location.href); showToast('Link copied!'); } }} className="w-9 h-9 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center shadow-sm hover:shadow-md transition-all" title="Share">
                        <Share2 className="w-4 h-4 text-slate-400" />
                      </button>
                    </div>
                    <button onClick={() => handleReferProduct(selectedProduct)} disabled={referLoading} className="absolute bottom-4 right-4 z-10 flex items-center gap-1.5 bg-violet-600 hover:bg-violet-700 disabled:opacity-50 text-white text-xs font-black px-4 py-2 rounded-full shadow-sm hover:shadow-md transition-all" title="Refer & Earn">
                      <Gift className="w-3.5 h-3.5" /> Refer
                    </button>
                    <img loading="lazy" src={activeDetailImage} alt={selectedProduct.name} className="max-h-full object-cover rounded-2xl" />
                  </div>
                </div>
                {displayImages && displayImages.length > 1 && (
                  <div className="grid grid-cols-2 gap-4 pt-4">
                    {displayImages.filter(img => img !== activeDetailImage).map((img, idx) => (
                      <div
                        key={idx}
                        onClick={() => setLightboxImage(img)}
                        className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl overflow-hidden aspect-square flex items-center justify-center p-4 cursor-pointer hover:border-orange-400 hover:shadow-md transition-all group"
                      >
                        <img loading="lazy" src={img} alt={`${selectedProduct.name} ${idx + 1}`} className="max-h-full max-w-full object-contain group-hover:scale-105 transition-transform duration-300" />
                      </div>
                    ))}
                  </div>
                )}
              </div>
              {/* RIGHT -- Product Info + Reviews */}
              <div className="lg:col-span-6 space-y-5">
              
                {/* Product Ad Carousel */}
                {storeSettings.product_ads && storeSettings.product_ads.length > 0 && (
                  <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 rounded-2xl p-3 relative overflow-hidden shadow-sm hover:shadow-md transition-shadow cursor-pointer flex items-center gap-3 group animate-fadeIn"
                       onClick={() => {
                         const ad = storeSettings.product_ads[activeAdIndex];
                         if (ad) {
                           const linkedProd = productsList.find(p => p.id === parseInt(ad.linkId) || p.id === ad.linkId);
                           if (linkedProd) {
                             setSelectedProduct(linkedProd);
                           } else {
                             window.open('#', '_blank');
                           }
                         }
                       }}>
                    <div className="absolute top-1.5 right-1.5 bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400 text-[8px] font-black px-1 rounded uppercase tracking-widest z-10">AD</div>
                    
                    <div className="w-16 h-16 bg-white dark:bg-slate-900 rounded-xl overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700 shadow-sm relative">
                      {storeSettings.product_ads.map((ad, idx) => (
                        <img loading="lazy" 
                          key={ad.id} 
                          src={ad.image} 
                          alt="Ad" 
                          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${idx === activeAdIndex ? 'opacity-100' : 'opacity-0'}`} 
                        />
                      ))}
                    </div>
                    <div className="flex-1 space-y-0.5 min-w-0 pr-4 relative h-12">
                      {storeSettings.product_ads.map((ad, idx) => (
                        <div key={ad.id} className={`absolute inset-0 transition-opacity duration-500 flex flex-col justify-center ${idx === activeAdIndex ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'}`}>
                          <h4 className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">{ad.name}</h4>
                          <div className="flex items-center gap-1.5">
                            <span className="text-emerald-600 font-black text-xs">₹{Number(ad.discountPrice || 0).toLocaleString()}</span>
                            {ad.price > ad.discountPrice && (
                              <span className="text-slate-400 line-through text-[9px]">₹{Number(ad.price || 0).toLocaleString()}</span>
                            )}
                            {ad.discountText && (
                              <span className="text-[8px] font-black text-orange-500 bg-orange-50 dark:bg-orange-950/20 px-1 py-0.5 rounded">{ad.discountText}</span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Product Info Card */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[28px] shadow-sm space-y-4">
                  <div className="space-y-2">
                    <h1 className="text-xl sm:text-2xl font-black tracking-tight leading-tight dark:text-white">{selectedProduct.name}</h1>
                    {selectedProduct.seller_store_slug && (
                      <button
                        onClick={() => navigate(`/store/${selectedProduct.seller_store_slug}`)}
                        className="text-sm text-orange-600 hover:text-orange-700 hover:underline inline-block"
                      >
                        Visit the {selectedProduct.seller_store_name || selectedProduct.seller_username} Store
                      </button>
                    )}
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex items-center gap-1 bg-green-600 text-white px-1.5 py-0.5 rounded text-[11px] font-bold">
                        <span>{selectedProduct.rating}</span>
                        <Star className="w-2.5 h-2.5 fill-white text-white" />
                      </div>
                      <span className="text-xs text-slate-400 font-medium">{selectedProduct.reviewsCount} ratings</span>
                      <span className="text-emerald-600 text-[10px] font-bold flex items-center gap-0.5">
                        <ShieldCheck className="w-3.5 h-3.5" />{(selectedProduct.has_variants ? selectedVariant?.is_in_stock : selectedProduct.stock > 0) ? 'In Stock' : 'Out of Stock'}
                      </span>
                    </div>
                  </div>

                  {Array.isArray(selectedProduct.colors) && selectedProduct.colors.length > 0 && (
                    <div className="space-y-2">
                      <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        Color: <span className="text-slate-900 dark:text-white">
                          {(selectedProduct.colors.find(c => c.image === activeDetailImage) || selectedProduct.colors[0]).name}
                        </span>
                      </p>
                      <div className="flex flex-wrap gap-2.5">
                        {selectedProduct.colors.map((c, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setActiveDetailImage(c.image)}
                            title={c.name}
                            className={`w-14 h-14 shrink-0 bg-white dark:bg-slate-900 border-2 rounded-xl p-1 overflow-hidden transition-all ${activeDetailImage === c.image ? 'border-orange-500 scale-105 shadow-sm' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-600'}`}
                          >
                            <img loading="lazy" src={c.image} alt={c.name} className="w-full h-full object-cover rounded-lg" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedProduct.has_variants && (
                    <div className="space-y-3">
                      {Object.entries(variantAttributeGroups).map(([attrName, values]) => {
                        const isColorAttr = attrName === colorAttrKey;
                        return (
                        <div key={attrName} className="space-y-1.5">
                          <p className="text-xs font-bold text-slate-500 dark:text-slate-400 capitalize">
                            {attrName}{selectedAttrs[attrName] ? <span className="text-slate-900 dark:text-white">: {selectedAttrs[attrName]}</span> : null}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {values.map(val => {
                              const isChosen = selectedAttrs[attrName] === val;
                              // Would picking this value (with everything else held constant) resolve to a real, in-stock variant?
                              const wouldMatch = (selectedProduct.variants || []).some(v =>
                                (v.attributes || {})[attrName] === val &&
                                Object.entries(selectedAttrs).every(([k, sv]) => k === attrName || (v.attributes || {})[k] === sv)
                              );
                              const wouldBeInStock = (selectedProduct.variants || []).some(v =>
                                (v.attributes || {})[attrName] === val && v.is_in_stock &&
                                Object.entries(selectedAttrs).every(([k, sv]) => k === attrName || (v.attributes || {})[k] === sv)
                              );

                              if (isColorAttr) {
                                const hex = colorHexMap[val] || '#CCCCCC';
                                return (
                                  <button
                                    key={val}
                                    type="button"
                                    title={val}
                                    disabled={!wouldMatch}
                                    onClick={() => setSelectedAttrs(prev => ({ ...prev, [attrName]: val }))}
                                    className={`relative w-9 h-9 rounded-full border-2 shrink-0 transition-all ${
                                      isChosen ? 'border-orange-500 scale-110 shadow-sm' : wouldMatch ? 'border-slate-200 dark:border-slate-700 hover:scale-105' : 'border-slate-100 dark:border-slate-800 cursor-not-allowed'
                                    } ${!wouldMatch ? 'opacity-30' : wouldMatch && !wouldBeInStock ? 'opacity-50' : ''}`}
                                    style={{ backgroundColor: hex }}
                                  >
                                    {!wouldMatch && (
                                      <span className="absolute inset-0 flex items-center justify-center">
                                        <span className="w-full h-[1.5px] bg-slate-400 rotate-45" />
                                      </span>
                                    )}
                                  </button>
                                );
                              }

                              return (
                                <button
                                  key={val}
                                  type="button"
                                  disabled={!wouldMatch}
                                  onClick={() => setSelectedAttrs(prev => ({ ...prev, [attrName]: val }))}
                                  className={`px-3.5 py-1.5 rounded-lg text-xs font-bold border transition-all ${
                                    isChosen ? 'border-orange-500 bg-orange-50 dark:bg-orange-900/20 text-orange-700 dark:text-orange-400'
                                    : wouldMatch ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-600'
                                    : 'border-slate-100 dark:border-slate-800 text-slate-300 dark:text-slate-700 cursor-not-allowed line-through'
                                  } ${wouldMatch && !wouldBeInStock ? 'opacity-50' : ''}`}
                                >
                                  {val}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        );
                      })}

                      {selectedVariant ? (
                        <div className="flex items-center gap-2 text-[11px]">
                          <span className="text-slate-400">SKU: <span className="font-semibold text-slate-600 dark:text-slate-300">{selectedVariant.sku}</span></span>
                          {selectedVariant.is_in_stock ? (
                            selectedVariant.is_low_stock ? (
                              <span className="text-amber-600 font-bold">Only {selectedVariant.stock} left</span>
                            ) : (
                              <span className="text-emerald-600 font-bold">In Stock</span>
                            )
                          ) : (
                            <span className="text-red-500 font-bold">Out of Stock</span>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-amber-600 font-semibold">This combination isn't available — try a different option.</p>
                      )}
                    </div>
                  )}

                  <hr className="border-slate-100 dark:border-slate-800" />

                  {/* Pricing */}
                  {(() => {
                    // Prefer React state (set when referral link resolves); fall back to localStorage for page-refresh persistence
                    const pid = selectedProduct.id;
                    const stateMatch = activeReferral && (String(activeReferral.product_id) === String(pid));
                    let isReferred = stateMatch;
                    let customPrice = stateMatch ? activeReferral.custom_price : null;
                    let refDiscountPct = stateMatch ? activeReferral.discount_percent : 0;

                    if (!isReferred) {
                      // fallback: check localStorage (persists across page refreshes)
                      const refMap = JSON.parse(localStorage.getItem('referral_map') || '{}');
                      const discountMap = JSON.parse(localStorage.getItem('referral_discount_map') || '{}');
                      const customPriceMap = JSON.parse(localStorage.getItem('referral_price_map') || '{}');
                      isReferred = !!refMap[pid] || !!refMap[String(pid)];
                      if (isReferred) {
                        customPrice = customPriceMap[pid] ?? customPriceMap[String(pid)] ?? null;
                        const storedPct = discountMap[pid] !== undefined ? discountMap[pid] : discountMap[String(pid)];
                        refDiscountPct = storedPct !== undefined ? storedPct : 0;
                      }
                    }

                    // Custom price set by influencer
                    if (isReferred && customPrice !== null) return (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 text-xs text-purple-600 bg-purple-50 dark:bg-purple-950/20 p-2 rounded-xl"><Sparkles className="w-3.5 h-3.5" /><span className="font-bold">Special Influencer Price!</span></div>
                        <div className="flex items-baseline gap-2">
                          <span className="text-2xl font-black dark:text-white">₹{Number(customPrice).toLocaleString()}</span>
                          <span className="text-slate-400 line-through text-sm">₹{selectedProduct.discountPrice.toLocaleString()}</span>
                          <span className="text-xs font-bold text-emerald-600">Exclusive Deal</span>
                        </div>
                      </div>
                    );

                    // Percentage discount via referral link
                    if (isReferred && refDiscountPct > 0) {
                      const refDiscountPrice = Math.round(selectedProduct.discountPrice * (1 - refDiscountPct / 100));
                      return (
                        <div className="space-y-1">
                          <div className="flex items-center gap-1.5 text-xs text-orange-600 bg-orange-50 dark:bg-orange-950/20 p-2 rounded-xl"><Sparkles className="w-3.5 h-3.5" /><span className="font-bold">{refDiscountPct}% Referral Discount!</span></div>
                          <div className="flex items-baseline gap-2">
                            <span className="text-2xl font-black dark:text-white">₹{refDiscountPrice.toLocaleString()}</span>
                            <span className="text-slate-400 line-through text-sm">₹{selectedProduct.discountPrice.toLocaleString()}</span>
                            <span className="text-xs font-bold text-emerald-600">Extra {refDiscountPct}% OFF</span>
                          </div>
                        </div>
                      );
                    }

                    // Referral link active but no special price — show affiliate badge + normal price
                    if (isReferred) return (
                      <div className="space-y-1">
                        <div className="flex items-center gap-1.5 text-xs text-teal-600 bg-teal-50 dark:bg-teal-950/20 p-2 rounded-xl"><Sparkles className="w-3.5 h-3.5" /><span className="font-bold">Affiliate Link Active — your purchase supports the creator!</span></div>
                        <div className="flex items-baseline gap-2">
                          <span className="text-2xl font-black dark:text-white">₹{selectedProduct.discountPrice.toLocaleString()}</span>
                          {selectedProduct.price > selectedProduct.discountPrice && (<><span className="text-slate-400 line-through text-sm">₹{selectedProduct.price.toLocaleString()}</span><span className="text-xs font-black text-orange-500 bg-orange-50 dark:bg-orange-950/20 px-2 py-0.5 rounded">-{selectedProduct.discountPercent}% OFF</span></>)}
                        </div>
                      </div>
                    );

                    // Normal price (no referral) — the selected variant's own price
                    // takes over once the product has variants (e.g. Black/M may cost
                    // more or less than Black/L), otherwise the product's own price.
                    if (selectedProduct.has_variants) {
                      return (
                        <div className="flex items-baseline gap-2">
                          <span className="text-2xl font-black dark:text-white">
                            {selectedVariant ? `₹${Number(selectedVariant.price).toLocaleString()}` : `From ₹${selectedProduct.discountPrice.toLocaleString()}`}
                          </span>
                          {selectedVariant && selectedVariant.regular_price && Number(selectedVariant.regular_price) > Number(selectedVariant.price) && (
                            <>
                              <span className="text-slate-400 line-through text-sm">₹{Number(selectedVariant.regular_price).toLocaleString()}</span>
                              <span className="text-xs font-black text-orange-500 bg-orange-50 dark:bg-orange-950/20 px-2 py-0.5 rounded">-{selectedVariant.discount_percent}% OFF</span>
                            </>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div className="flex items-baseline gap-2">
                        <span className="text-2xl font-black dark:text-white">₹{selectedProduct.discountPrice.toLocaleString()}</span>
                        {selectedProduct.price > selectedProduct.discountPrice && (<><span className="text-slate-400 line-through text-sm">₹{selectedProduct.price.toLocaleString()}</span><span className="text-xs font-black text-orange-500 bg-orange-50 dark:bg-orange-950/20 px-2 py-0.5 rounded">-{selectedProduct.discountPercent}% OFF</span></>)}
                      </div>
                    );
                  })()}

                  {(() => {
                    let offersList = [];
                    if (Array.isArray(selectedProduct.offers)) {
                      offersList = selectedProduct.offers;
                    } else if (typeof selectedProduct.offers === 'string') {
                      try {
                        offersList = JSON.parse(selectedProduct.offers.replace(/'/g, '"'));
                      } catch {
                        // ignore
                      }
                    }
                    if (!offersList || offersList.length === 0) return null;
                    return (
                      <div className="space-y-2 py-1">
                        <h4 className="font-black text-[11px] text-green-600 uppercase tracking-widest flex items-center gap-1"><Tag className="w-3 h-3" /> Available Offers</h4>
                        {offersList.map((offer, i) => (
                          <div key={i} className="flex items-start gap-2 text-[13px] font-semibold text-slate-600 dark:text-slate-300 leading-snug"><span className="text-green-500 font-bold">▶</span> {offer}</div>
                        ))}
                      </div>
                    );
                  })()}

                  {(priceComparisonLoading || (priceComparison?.competitors?.length > 0)) && (
                    <div className="space-y-2 py-1">
                      <h4 className="font-black text-[11px] text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1">
                        <BarChart3 className="w-3 h-3" /> Compare Prices
                      </h4>
                      {priceComparisonLoading ? (
                        <div className="text-xs text-slate-400 font-medium">Checking competitor prices…</div>
                      ) : (
                        <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden divide-y divide-slate-200 dark:divide-slate-700 text-sm">
                          <div className="flex items-center justify-between gap-3 p-3 bg-orange-50/50 dark:bg-orange-950/10">
                            <div className="flex items-center gap-2">
                              <span className="w-6 h-6 rounded-full bg-orange-500 text-white text-[10px] font-black flex items-center justify-center shrink-0">C</span>
                              <span className="font-bold dark:text-white">Collabo</span>
                            </div>
                            <span className="font-black dark:text-white">₹{Number(priceComparison.collabo_price).toLocaleString()}</span>
                          </div>
                          {priceComparison.competitors.map((c) => {
                            const hasPrice = c.last_price !== null && c.last_price !== undefined;
                            const isCheaper = hasPrice && Number(c.last_price) < Number(priceComparison.collabo_price);
                            return (
                              <div key={c.platform} className="flex items-center justify-between gap-3 p-3">
                                <div className="flex items-center gap-2 min-w-0">
                                  <span className={`w-6 h-6 rounded-full text-white text-[10px] font-black flex items-center justify-center shrink-0 ${c.platform === 'amazon' ? 'bg-[#FF9900]' : 'bg-[#2874F0]'}`}>
                                    {c.platform === 'amazon' ? 'A' : 'F'}
                                  </span>
                                  <div className="min-w-0">
                                    <p className="font-bold dark:text-white truncate">{c.platform_label}</p>
                                    <p className="text-[10px] text-slate-400 flex items-center gap-1">
                                      <Clock className="w-2.5 h-2.5" />
                                      {c.last_checked_at ? `Checked ${new Date(c.last_checked_at).toLocaleString()}` : 'Not checked yet'}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex flex-col items-end gap-0.5 shrink-0">
                                  {hasPrice ? (
                                    <span className={`font-black ${isCheaper ? 'text-emerald-600' : 'dark:text-white'}`}>₹{Number(c.last_price).toLocaleString()}</span>
                                  ) : (
                                    <span className="text-xs text-slate-400 font-semibold">Price unavailable</span>
                                  )}
                                  <span className={`text-[10px] font-bold ${c.last_in_stock === false ? 'text-red-500' : c.last_in_stock ? 'text-emerald-600' : 'text-slate-400'}`}>
                                    {c.last_in_stock === false ? 'Out of stock' : c.last_in_stock ? 'In stock' : 'Availability unknown'}
                                  </span>
                                  <a href={c.product_url} target="_blank" rel="noopener noreferrer" className="text-[10px] text-blue-600 font-bold hover:underline flex items-center gap-0.5">
                                    View <ExternalLink className="w-2.5 h-2.5" />
                                  </a>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="space-y-4 pt-2">
                    <h4 className="font-extrabold text-[15px] text-slate-800 dark:text-slate-200">Delivery details</h4>
                    <div className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden text-sm">
                      <div className="flex gap-3 p-3 border-b border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/20">
                        <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        <div className="flex-1 flex justify-between items-center flex-wrap gap-2">
                          {pincodeResult === 'success' ? (
                            <span className="font-semibold dark:text-white">Delivery to {pincodeInput}</span>
                          ) : pincodeResult === 'checking' ? (
                            <span className="font-semibold text-blue-600">Checking...</span>
                          ) : pincodeResult === 'error' ? (
                            <span className="font-semibold text-red-500">Not deliverable to {pincodeInput}</span>
                          ) : pincodeResult === 'invalid' ? (
                            <span className="font-semibold text-red-500">Invalid pincode</span>
                          ) : (
                            <span className="font-semibold dark:text-white">Location not set</span>
                          )}
                          <div className="flex gap-2">
                            <input type="text" maxLength="6" placeholder="Pincode" value={pincodeInput} onChange={(e) => { setPincodeInput(e.target.value); setPincodeResult(null); }} className="w-24 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded px-2 py-1 text-xs outline-none focus:border-blue-500" />
                            <button onClick={handleCheckPincode} className="text-blue-600 font-bold text-xs hover:underline">Check</button>
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-3 p-3 border-b border-slate-200 dark:border-slate-700">
                        <Package className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="font-bold dark:text-white">{selectedProduct.delivery}</span>
                          {Number(selectedProduct.product_shipping_charge) > 0 ? (
                            <p className="text-[10px] text-slate-500 mt-0.5">Shipping: <span className="font-bold text-slate-700 dark:text-slate-300">₹{selectedProduct.product_shipping_charge}</span> · <span className="text-emerald-600 font-bold">Free above ₹{storeSettings.free_shipping_threshold ?? 500}</span></p>
                          ) : (
                            <p className="text-[10px] text-emerald-600 font-bold mt-0.5">Free Shipping</p>
                          )}
                        </div>
                      </div>
                      <div className="flex gap-3 p-3 text-xs text-slate-500 dark:text-slate-400">
                        <Store className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                        <div>
                          <p>Fulfilled by <span className="text-blue-600 font-semibold cursor-pointer">Collabo Verified Seller</span></p>
                          <p className="mt-0.5">4.0 ★ • Trusted Seller • <span className="text-blue-600 font-semibold cursor-pointer">See other sellers</span></p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {selectedProduct.highlights && selectedProduct.highlights.length > 0 && (
                    <div className="bg-gradient-to-br from-slate-50 to-white dark:from-slate-800/60 dark:to-slate-900/60 border border-slate-200/80 dark:border-slate-700/60 rounded-2xl p-4 space-y-3">
                      <div className="flex items-center gap-2">
                        <div className="w-6 h-6 rounded-lg bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center">
                          <Zap className="w-3.5 h-3.5 text-orange-500" />
                        </div>
                        <h3 className="text-sm font-black text-slate-800 dark:text-white tracking-tight">Product Highlights</h3>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2">
                        {selectedProduct.highlights.map((hl, i) => (
                          <div key={i} className="flex items-start gap-2 group">
                            <div className="mt-0.5 w-4 h-4 rounded-full bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center flex-shrink-0 group-hover:bg-emerald-200 dark:group-hover:bg-emerald-800/40 transition-colors">
                              <Check className="w-2.5 h-2.5 text-emerald-600 dark:text-emerald-400" />
                            </div>
                            <span className="text-[13px] font-semibold text-slate-600 dark:text-slate-300 leading-snug">{hl}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedProduct.seller_info && (
                    <div className="flex items-center gap-3 p-3 border border-slate-200 dark:border-slate-700 rounded-xl bg-slate-50/50 dark:bg-slate-800/20">
                      <div className="w-8 h-8 rounded-full bg-white dark:bg-slate-800 flex items-center justify-center shrink-0 border border-slate-200 dark:border-slate-700 shadow-sm"><ShieldCheck className="w-4 h-4 text-blue-500" /></div>
                      <p className="text-[12px] font-semibold text-slate-600 dark:text-slate-300 leading-snug flex-1">This product comes with a standard warranty of 6 months. {selectedProduct.seller_info}</p>
                    </div>
                  )}

                  <div className="flex items-center justify-around py-4">
                    <div className="flex flex-col items-center gap-1.5 text-center">
                      <div className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center bg-white dark:bg-slate-800 shadow-sm"><RefreshCw className="w-5 h-5 text-blue-500" /></div>
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">10-Day<br/>Return</span>
                    </div>
                    <div className="flex flex-col items-center gap-1.5 text-center">
                      <div className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center bg-white dark:bg-slate-800 shadow-sm"><CreditCard className="w-5 h-5 text-emerald-500" /></div>
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Cash on<br/>Delivery</span>
                    </div>
                    <div className="flex flex-col items-center gap-1.5 text-center">
                      <div className="w-10 h-10 rounded-full border border-slate-200 dark:border-slate-700 flex items-center justify-center bg-white dark:bg-slate-800 shadow-sm"><ShieldCheck className="w-5 h-5 text-blue-500" /></div>
                      <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Collabo<br/>Assured</span>
                    </div>
                  </div>

                  {selectedProduct.description && <p className="text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed font-semibold">{selectedProduct.description}</p>}

                  {(() => {
                    let specs = [];
                    if (Array.isArray(selectedProduct.specifications)) {
                      specs = selectedProduct.specifications;
                    } else if (typeof selectedProduct.specifications === 'string') {
                      try {
                        const parsed = JSON.parse(selectedProduct.specifications);
                        if (Array.isArray(parsed)) specs = parsed;
                        else specs = Object.entries(parsed).map(([name, value]) => ({name, value}));
                      } catch {
                        specs = selectedProduct.specifications.split('\n').filter(s => s.includes(':')).map(s => {
                          const [name, ...val] = s.split(':');
                          return {name: name.trim(), value: val.join(':').trim()};
                        });
                      }
                    }
                    if (!specs || specs.length === 0) return null;
                    return (
                      <div className="space-y-2">
                        <h4 className="font-black text-sm text-slate-400 uppercase tracking-widest">Specifications</h4>
                        <div className="grid grid-cols-2 gap-4 text-base">
                          {specs.map((spec, idx) => (
                            <div key={idx} className="flex flex-col gap-1 border-b border-slate-100 dark:border-slate-800 pb-2">
                              <span className="text-slate-400 font-bold">{spec.name || spec.key}</span>
                              <span className="font-extrabold text-lg text-slate-800 dark:text-slate-200">{spec.value}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {(() => {
                    let qaList = [];
                    if (Array.isArray(selectedProduct.qa_section)) {
                      qaList = selectedProduct.qa_section;
                    } else if (typeof selectedProduct.qa_section === 'string') {
                      try { qaList = JSON.parse(selectedProduct.qa_section); } catch {}
                    }
                    if (!qaList || qaList.length === 0) return null;
                    return (
                      <div className="space-y-2 mt-4">
                        <h4 className="font-black text-[11px] text-slate-400 uppercase tracking-widest">Questions & Answers</h4>
                        <div className="space-y-3">
                          {qaList.map((qa, idx) => (
                            <div key={idx} className="bg-slate-50 dark:bg-slate-800 rounded-xl p-3 border border-slate-100 dark:border-slate-700/50">
                              <p className="text-[13px] font-extrabold text-slate-800 dark:text-white pb-1.5 border-b border-slate-200 dark:border-slate-700 mb-1.5 flex gap-1"><span className="text-blue-500">Q:</span> <span>{qa.q}</span></p>
                              <p className="text-[13px] font-semibold text-slate-600 dark:text-slate-300 flex gap-1"><span className="text-slate-400">A:</span> <span>{qa.a}</span></p>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })()}

                  {/* Add to Cart / Buy Now Action Bar */}
                  <div className="fixed bottom-0 left-0 right-0 md:sticky md:bottom-0 z-[60] bg-white dark:bg-slate-900 p-3 md:p-4 border-t border-slate-200/50 dark:border-slate-800/50 md:-mx-6 md:-mb-6 md:rounded-b-[28px] shadow-[0_-10px_40px_-15px_rgba(0,0,0,0.1)] dark:shadow-[0_-10px_40px_-15px_rgba(0,0,0,0.5)]">
                    {pdpUnavailable ? (
                    <div className="flex items-center gap-2 md:gap-3">
                      <div className="flex-1 min-w-0">
                        <p className="text-sm md:text-[15px] font-black text-rose-600 dark:text-rose-400">Currently unavailable</p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-semibold truncate">
                          {notifyMe.subscribed ? "You're on the list — we'll message you when it's back." : 'Get an email & WhatsApp alert when it’s back in stock.'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={toggleNotifyMe}
                        disabled={notifyMe.loading}
                        className={`shrink-0 font-black text-xs md:text-[13px] uppercase tracking-widest px-5 md:px-7 py-3.5 md:py-4 rounded-xl shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-60 ${
                          notifyMe.subscribed
                            ? 'bg-emerald-50 dark:bg-emerald-900/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100'
                            : 'bg-[#F26B3A] hover:bg-[#E05A2B] text-white'}`}
                      >
                        {notifyMe.subscribed ? <><BellRing className="w-4 h-4" /> Notified</> : <><Bell className="w-4 h-4" /> Notify Me</>}
                      </button>
                      <button onClick={() => toggleWishlist(selectedProduct)}
                        className="hidden md:flex p-4 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 transition-colors items-center justify-center">
                        <Heart className={`w-5 h-5 ${wishlist.includes(selectedProduct.id) ? 'fill-rose-500 text-rose-500' : ''}`} />
                      </button>
                    </div>
                    ) : (
                    <div className="flex gap-2 md:gap-3">
                      <button
                        disabled={selectedProduct.has_variants ? (!selectedVariant || !selectedVariant.is_in_stock) : Number(selectedProduct.stock || 0) <= 0}
                        onClick={async () => { const ok = await addToCart(selectedProduct, selectedVariant); if (ok) setTimeout(() => setCurrentView('cart'), 720); }}
                        className="flex-1 bg-white hover:bg-slate-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-white border border-slate-200 dark:border-slate-700 font-black text-xs md:text-[13px] uppercase tracking-widest py-3.5 md:py-4 rounded-xl shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                        <ShoppingCart className="w-4 h-4" /> Add to Cart
                      </button>
                      <button
                        disabled={selectedProduct.has_variants && (!selectedVariant || !selectedVariant.is_in_stock)}
                        onClick={async () => { const ok = await addToCart(selectedProduct, selectedVariant); if (ok) setCurrentView('checkout'); }}
                        className="flex-1 bg-[#ff9f00] hover:bg-[#ff9f00]/90 text-white font-black text-xs md:text-[13px] uppercase tracking-widest py-3.5 md:py-4 rounded-xl shadow-md transition-all flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
                        <Zap className="w-4 h-4" /> Buy Now
                      </button>
                      <button onClick={() => toggleWishlist(selectedProduct)}
                        className="hidden md:flex p-4 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-500 transition-colors items-center justify-center">
                        <Heart className={`w-5 h-5 ${wishlist.includes(selectedProduct.id) ? 'fill-rose-500 text-rose-500' : ''}`} />
                      </button>
                    </div>
                    )}
                  </div>
                </div>

              {/* Reviews — Flipkart-style Ratings & Reviews */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-[28px] shadow-sm overflow-hidden">
                  {/* Header */}
                  <div className="flex items-center justify-between px-6 pt-6 pb-4">
                    <h3 className="text-base font-black text-slate-900 dark:text-white tracking-tight">Ratings & Reviews</h3>
                    {isLoggedIn && user?.user_type !== 'influencer' && !customerReviews.some(r => r.username === user.username) && customerOrders.some(o => o.items?.some(it => it.product_details?.id === selectedProduct?.id || it.product === selectedProduct?.id)) && (
                      <button onClick={() => document.getElementById('write-review-section')?.scrollIntoView({ behavior: 'smooth' })} className="text-xs font-bold text-white bg-slate-800 dark:bg-slate-700 hover:bg-slate-700 dark:hover:bg-slate-600 px-4 py-2 rounded-lg transition-colors">Rate Product</button>
                    )}
                  </div>

                  {/* Rating summary row */}
                  <div className="flex items-start gap-6 px-6 pb-5 border-b border-slate-100 dark:border-slate-800">
                    <div className="text-center shrink-0 min-w-[80px]">
                      <div className="flex items-center justify-center gap-1.5">
                        <span className="text-[40px] font-black leading-none text-slate-900 dark:text-white">{selectedProduct.rating}</span>
                        <Star className="w-6 h-6 fill-green-600 text-green-600" />
                      </div>
                      <p className="text-[11px] text-slate-400 font-semibold mt-1">{selectedProduct.reviewsCount} Ratings &</p>
                      <p className="text-[11px] text-slate-400 font-semibold">{customerReviews.length} Reviews</p>
                    </div>
                    <div className="flex-1 space-y-2 pt-1">
                      {[5,4,3,2,1].map(star => {
                        const count = customerReviews.filter(r => Math.round(r.rating) === star).length;
                        const pct = customerReviews.length ? Math.round(count / customerReviews.length * 100) : 0;
                        return (
                          <div key={star} className="flex items-center gap-2.5">
                            <span className="text-[11px] text-slate-600 dark:text-slate-400 font-bold w-5 text-right">{star}<span className="text-[9px]">★</span></span>
                            <div className="flex-1 h-[6px] bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                              <div className={`h-full rounded-full transition-all duration-500 ${star >= 4 ? 'bg-green-500' : star === 3 ? 'bg-yellow-400' : 'bg-red-400'}`} style={{ width: pct + '%' }} />
                            </div>
                            <span className="text-[10px] text-slate-400 w-8 font-semibold">{count}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Customer Reviews List */}
                  <div className="px-6 py-4">
                    {customerReviews.length === 0 ? (
                      <p className="text-sm text-slate-400 font-semibold py-6 text-center">No reviews yet. Be the first!</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {customerReviews.map((rev) => (
                          <div key={rev.id} className="py-4 first:pt-0 last:pb-0 space-y-2.5">
                            <div className="flex items-center gap-3">
                              <div className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold text-white ${rev.rating >= 4 ? 'bg-green-600' : rev.rating === 3 ? 'bg-yellow-500' : 'bg-red-500'}`}>
                                {rev.rating}<Star className="w-2.5 h-2.5 fill-white text-white" />
                              </div>
                              <p className="text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed flex-1">{rev.comment}</p>
                              {(user?.is_staff || user?.user_type === 'admin') && (
                                <div className="flex items-center gap-1 flex-shrink-0">
                                  <button
                                    onClick={async () => {
                                      const newComment = prompt('Edit review comment:', rev.comment);
                                      if (newComment !== null && newComment.trim()) {
                                        const newRating = prompt('Edit rating (1-5):', rev.rating);
                                        try {
                                          await api.patch(`/ecommerce/customer-reviews/${rev.id}/`, { comment: newComment.trim(), rating: Number(newRating) || rev.rating });
                                          const res = await api.get(`/ecommerce/customer-reviews/?product=${selectedProduct.id}`);
                                          setCustomerReviews(res.data.results || res.data);
                                          refreshSelectedProductRating(selectedProduct.id);
                                          toast.success('Review updated');
                                        } catch (err) { toast.error('Failed to update review'); }
                                      }
                                    }}
                                    className="p-1 text-slate-400 hover:text-blue-500 transition-colors" title="Edit review"
                                  ><Edit className="w-3.5 h-3.5" /></button>
                                  <button
                                    onClick={async () => {
                                      if (window.confirm(`Delete review by ${rev.username}?`)) {
                                        try {
                                          await api.delete(`/ecommerce/customer-reviews/${rev.id}/`);
                                          const res = await api.get(`/ecommerce/customer-reviews/?product=${selectedProduct.id}`);
                                          setCustomerReviews(res.data.results || res.data);
                                          refreshSelectedProductRating(selectedProduct.id);
                                          toast.success('Review deleted');
                                        } catch (err) { toast.error('Failed to delete review'); }
                                      }
                                    }}
                                    className="p-1 text-slate-400 hover:text-red-500 transition-colors" title="Delete review"
                                  ><Trash2 className="w-3.5 h-3.5" /></button>
                                </div>
                              )}
                            </div>
                            {rev.image && (
                              <div className="pl-9">
                                <img loading="lazy" src={rev.image} alt="Review" className="h-20 w-20 rounded-lg object-cover border border-slate-200 dark:border-slate-700 cursor-pointer hover:opacity-80 transition-opacity" onClick={() => setLightboxImage(rev.image)} />
                              </div>
                            )}
                            <div className="flex items-center gap-2 pl-9">
                              <div className="w-5 h-5 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-[9px] font-black text-slate-500 dark:text-slate-400">{(rev.username || '?')[0].toUpperCase()}</div>
                              <span className="text-[11px] text-slate-400 font-semibold">{rev.username}</span>
                              <span className="text-[10px] text-slate-300 dark:text-slate-600">•</span>
                              <span className="text-[11px] text-slate-400">{new Date(rev.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                              <span className="text-[9px] text-emerald-600 font-bold flex items-center gap-0.5"><CheckCircle2 className="w-3 h-3" />Verified</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Write review */}
                  <div id="write-review-section" className="px-6 pb-6">
                    {isLoggedIn && user?.user_type !== 'influencer' ? (() => {
                      const alreadyReviewed = customerReviews.some(r => r.username === user.username);
                      const hasPurchased = customerOrders.some(o => o.items?.some(it => it.product_details?.id === selectedProduct?.id || it.product === selectedProduct?.id));
                      if (alreadyReviewed) return <div className="flex items-center gap-2 text-xs text-emerald-600 font-bold bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 rounded-xl"><CheckCircle2 className="w-4 h-4" />You have already reviewed this product. Thank you!</div>;
                      if (!hasPurchased) return <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 dark:bg-slate-800 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700"><Lock className="w-3.5 h-3.5" />Purchase this product to leave a review.</div>;
                      return (
                        <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-4">
                          <h4 className="text-sm font-black text-slate-800 dark:text-white">Rate this product</h4>
                          <form onSubmit={submitCustomerReview} className="space-y-4">
                            <div className="flex items-center gap-1">
                              {[1,2,3,4,5].map(num => <button key={num} type="button" onClick={() => setNewCustomerReviewRating(num)} className="hover:scale-110 transition-transform p-0.5"><Star className={`w-7 h-7 ${num <= newCustomerReviewRating ? 'fill-yellow-400 text-yellow-400' : 'text-slate-200 dark:text-slate-700'}`} /></button>)}
                              <span className="ml-2 text-xs text-slate-400 font-semibold">{['', 'Very Bad', 'Bad', 'Good', 'Very Good', 'Excellent'][newCustomerReviewRating]}</span>
                            </div>
                            <div>
                              <label className="text-xs font-bold text-slate-500 dark:text-slate-400 mb-1.5 block">Review Description</label>
                              <textarea value={newCustomerReviewComment} onChange={e => setNewCustomerReviewComment(e.target.value)} placeholder="Description" className="w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-3 text-sm focus:outline-none focus:border-orange-400 dark:text-white resize-none h-24" />
                            </div>
                            <div className="flex items-center gap-3">
                              <label className="cursor-pointer flex items-center gap-2 bg-white dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 hover:border-orange-400 text-slate-500 hover:text-orange-500 rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors">
                                <ShoppingBag className="w-4 h-4" />{reviewImagePreview ? 'Change Photo' : 'Add Photo'}
                                <input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files[0]; if (!f) return; if (f.size > 5*1024*1024) { showToast('Max 5MB'); return; } const r = new FileReader(); r.onloadend = () => { setNewCustomerReviewImage(r.result); setReviewImagePreview(r.result); }; r.readAsDataURL(f); }} />
                              </label>
                              {reviewImagePreview && <div className="relative"><img loading="lazy" src={reviewImagePreview} className="w-14 h-14 rounded-lg object-cover border border-slate-200" alt="preview" /><button type="button" onClick={() => { setNewCustomerReviewImage(''); setReviewImagePreview(''); }} className="absolute -top-1.5 -right-1.5 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center shadow-sm"><X className="w-3 h-3" /></button></div>}
                            </div>
                            <button type="submit" disabled={!newCustomerReviewComment.trim()} className="bg-[#ff9f00] hover:bg-[#ff9f00]/90 text-white font-bold text-sm uppercase tracking-wide px-8 py-3 rounded-xl shadow-sm transition-all disabled:opacity-50 flex items-center justify-center gap-2"><Star className="w-4 h-4" />Submit Review</button>
                          </form>
                        </div>
                      );
                    })() : !isLoggedIn ? (
                      <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 dark:bg-slate-800 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-700">
                        <Lock className="w-3.5 h-3.5" /><button onClick={() => setCurrentView('auth')} className="text-orange-500 hover:underline font-bold">Login</button>&nbsp;to write a review.
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>


            <SponsoredProducts placement="pdp" limit={4} category={selectedProduct.category} excludeIds={[selectedProduct.id]} onOpen={openAdProduct} />

            {/* Similar Items */}
            {(() => {
              let similar = productsList.filter(p => p.id !== selectedProduct.id && p.category === selectedProduct.category).slice(0, 6);
              if (!similar.length) {
                similar = productsList.filter(p => p.id !== selectedProduct.id).slice(0, 6);
              }
              if (!similar.length) return null;
              return (
                <div className="space-y-4 pt-4">
                  <h2 className="text-lg font-black tracking-tight dark:text-white">Similar Items</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                    {similar.map(prod => (
                      <div key={prod.id} onClick={() => { setSelectedProduct(prod); setActiveDetailImage(prod.image); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                        className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-[20px] p-3 flex flex-col h-full cursor-pointer hover:shadow-lg hover:border-orange-300 dark:hover:border-orange-700 transition-all group">
                        <div className="aspect-square rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800 mb-2.5 flex items-center justify-center">
                          <img loading="lazy" src={prod.image} alt={prod.name} className="max-h-full object-contain group-hover:scale-105 transition-transform duration-300" />
                        </div>
                        <p className="text-sm font-bold text-slate-800 dark:text-white line-clamp-2 leading-snug mb-1">{prod.name}</p>
                        <span className="text-[10px] bg-green-600 text-white px-1 py-0.5 rounded font-bold">{prod.rating}★</span>
                        <p className="text-xs font-black text-slate-900 dark:text-white mt-1">₹{prod.discountPrice.toLocaleString()}</p>
                        {prod.discountPercent > 0 && <p className="text-[10px] font-bold text-green-600">{prod.discountPercent}% off</p>}
                        <div className="flex-1" />
                        <button 
                          onClick={(e) => { e.stopPropagation(); addToCart(prod); }} 
                          className="mt-3 w-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 py-2 rounded-xl text-xs font-black hover:bg-orange-500 transition-colors">
                          Add to Cart
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Recently Viewed Items */}
            {(() => {
              const recent = recentlyViewed.filter(p => p.id !== selectedProduct.id).slice(0, 6);
              if (!recent.length) return null;
              return (
                <div className="space-y-4 pt-8">
                  <h2 className="text-lg font-black tracking-tight dark:text-white">Recently Viewed</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                    {recent.map(prod => (
                      <div key={prod.id} onClick={() => { setSelectedProduct(prod); setActiveDetailImage(prod.image); window.scrollTo({ top: 0, behavior: 'smooth' }); }}
                        className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-[20px] p-3 flex flex-col h-full cursor-pointer hover:shadow-lg hover:border-orange-300 dark:hover:border-orange-700 transition-all group">
                        <div className="aspect-square rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800 mb-2.5 flex items-center justify-center">
                          <img loading="lazy" src={prod.image} alt={prod.name} className="max-h-full object-contain group-hover:scale-105 transition-transform duration-300" />
                        </div>
                        <p className="text-sm font-bold text-slate-800 dark:text-white line-clamp-2 leading-snug mb-1">{prod.name}</p>
                        <span className="text-[10px] bg-green-600 text-white px-1 py-0.5 rounded font-bold">{prod.rating}★</span>
                        <p className="text-xs font-black text-slate-900 dark:text-white mt-1">₹{prod.discountPrice.toLocaleString()}</p>
                        {prod.discountPercent > 0 && <p className="text-[10px] font-bold text-green-600">{prod.discountPercent}% off</p>}
                        <div className="flex-1" />
                        <button 
                          onClick={(e) => { e.stopPropagation(); addToCart(prod); }} 
                          className="mt-3 w-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 py-2 rounded-xl text-xs font-black hover:bg-orange-500 transition-colors">
                          Add to Cart
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}


        {/* VIEW: SHOPPING CART */}
        {currentView === 'cart' && (
          <div className="space-y-8">
            <div className="flex items-center gap-3">
              <button onClick={() => window.history.back()} className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                <ChevronLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              </button>
              <h1 className="text-2xl font-black tracking-tight dark:text-white">Shopping Cart</h1>
            </div>

            {cart.length > 0 ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
                
                {/* Cart Items (Left) */}
                <div className="lg:col-span-8 space-y-4">
                  {cart.map((item, idx) => {
                    const refMap = JSON.parse(localStorage.getItem('referral_map') || '{}');
                    const discountMap = JSON.parse(localStorage.getItem('referral_discount_map') || '{}');
                    const customPriceMap = JSON.parse(localStorage.getItem('referral_price_map') || '{}');
                    const hasRef = !!refMap[item.product.id] || !!refMap[String(item.product.id)];
                    const customPrice = hasRef ? (customPriceMap[item.product.id] ?? customPriceMap[String(item.product.id)] ?? null) : null;
                    const baseUnitPrice = (customPrice !== null && customPrice !== undefined) ? Number(customPrice) : cartItemUnitPrice(item);

                    const refDiscountPct = hasRef ? (discountMap[item.product.id] !== undefined ? discountMap[item.product.id] : (discountMap[String(item.product.id)] !== undefined ? discountMap[String(item.product.id)] : 10)) : 0;
                    const refDiscountUnit = (hasRef && customPrice === null) ? Math.round(cartItemUnitPrice(item) * (refDiscountPct / 100)) : 0;
                    const couponDiscountUnit = couponApplied ? Math.round(baseUnitPrice * couponDiscount) : 0;
                    const finalUnitPrice = baseUnitPrice - refDiscountUnit - couponDiscountUnit;
                    const unitStoreDiscount = item.variant ? 0 : (item.product.price - item.product.discountPrice);
                    const hasDiscounts = unitStoreDiscount > 0 || hasRef || couponApplied;
                    const totalSavings = ((item.product.price - finalUnitPrice) * item.quantity);

                    return (
                      <div 
                        key={idx} 
                        className={`bg-white dark:bg-slate-900 border ${selectedCartItems.includes(item.id) ? 'border-orange-500' : 'border-slate-200/50 dark:border-slate-800/50'} p-5 rounded-[24px] flex flex-col sm:flex-row sm:items-start justify-between gap-4 shadow-sm transition-colors`}
                      >
                        <div className="flex items-start gap-4 flex-1">
                          <div className="flex h-16 items-center shrink-0">
                            <input 
                              type="checkbox" 
                              checked={selectedCartItems.includes(item.id)}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setSelectedCartItems(prev => [...prev, item.id]);
                                } else {
                                  setSelectedCartItems(prev => prev.filter(id => id !== item.id));
                                }
                              }}
                              className="w-5 h-5 accent-orange-500 rounded border-slate-300 dark:border-slate-700 cursor-pointer"
                            />
                          </div>
                          <div className="w-16 h-16 bg-slate-50 dark:bg-slate-800 rounded-xl overflow-hidden shrink-0 flex items-center justify-center border border-slate-100 dark:border-slate-800">
                            <img loading="lazy" src={item.variant?.display_image || item.product.image} className="max-h-full object-cover" alt={item.product.name} />
                          </div>
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <span className="text-[9px] font-black text-orange-500 uppercase tracking-widest">{item.product.brand}</span>
                            <h3 className="font-extrabold text-xs line-clamp-1 dark:text-white">{item.product.name}</h3>
                            {item.variant && (
                              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                {Object.entries(item.variant.attributes || {}).map(([k, v]) => `${k}: ${v}`).join(' | ')}
                                <span className="text-slate-300 dark:text-slate-600"> · SKU {item.variant.sku}</span>
                              </p>
                            )}

                            <div className="flex items-baseline gap-2 flex-wrap">
                              <span className="text-base font-black dark:text-white">₹{finalUnitPrice.toLocaleString()}</span>
                              {hasDiscounts && (
                                <>
                                  <span className="text-xs text-slate-400 line-through">₹{item.product.price.toLocaleString()}</span>
                                  <span className="text-[9px] font-bold text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/30 px-1.5 py-0.5 rounded-md">
                                    Save ₹{totalSavings.toLocaleString()}
                                  </span>
                                </>
                              )}
                            </div>

                            {/* Detailed Price Breakdown */}
                            {hasDiscounts && (
                              <div className="mt-2.5 p-3 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-100 dark:border-slate-800/40 space-y-1.5 text-[10px] max-w-sm">
                                <div className="flex justify-between text-slate-500 dark:text-slate-400">
                                  <span>Base Price:</span>
                                  <span className="font-semibold text-slate-700 dark:text-slate-300">₹{item.product.price.toLocaleString()} each</span>
                                </div>
                                {unitStoreDiscount > 0 && (
                                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                                    <span>Store Discount:</span>
                                    <span className="text-emerald-500 font-bold">-₹{unitStoreDiscount.toLocaleString()}</span>
                                  </div>
                                )}
                                {hasRef && (
                                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                                    <span>Referral Discount ({refDiscountPct}%):</span>
                                    <span className="text-emerald-500 font-bold">-₹{refDiscountUnit.toLocaleString()}</span>
                                  </div>
                                )}
                                {couponApplied && (
                                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                                    <span>Coupon Discount ({couponDiscount * 100}%):</span>
                                    <span className="text-emerald-500 font-bold">-₹{couponDiscountUnit.toLocaleString()}</span>
                                  </div>
                                )}
                                {item.quantity > 1 && (
                                  <div className="pt-1.5 border-t border-slate-200/50 dark:border-slate-800 flex justify-between font-bold text-slate-800 dark:text-slate-200">
                                    <span>Subtotal ({item.quantity} items):</span>
                                    <span>₹{(finalUnitPrice * item.quantity).toLocaleString()}</span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Quantity and Actions */}
                        <div className="flex items-center gap-4 self-end sm:self-start shrink-0">
                          <div className="flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2 py-0.5">
                            <button 
                              onClick={() => {
                                if (item.quantity > 1) {
                                  updateCartItemQuantity(item.id, item.quantity - 1);
                                }
                              }}
                              className="p-1 text-slate-500 hover:text-orange-550"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-6 text-center text-xs font-bold dark:text-white">{item.quantity}</span>
                            <button 
                              onClick={() => {
                                updateCartItemQuantity(item.id, item.quantity + 1);
                              }}
                              className="p-1 text-slate-500 hover:text-orange-555"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>

                          <button 
                            onClick={() => {
                              removeFromCart(item.id);
                            }}
                            className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-xl border border-rose-100 dark:border-rose-900/30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                      </div>
                    );
                  })}
                </div>

                {/* Summary (Right) */}
                <div className="lg:col-span-4 space-y-6">
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[32px] space-y-6 shadow-sm">
                    <h3 className="font-extrabold text-sm dark:text-white">Order Summary</h3>

                    {/* Coupon */}
                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Apply Coupon</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value)}
                          placeholder="Code: COLLABO20"
                          className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold uppercase focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                        <button 
                          onClick={applyCoupon}
                          className="bg-slate-950 text-white dark:bg-slate-800 hover:bg-slate-900 text-xs font-black px-4 rounded-xl transition-colors"
                        >
                          Apply
                        </button>
                      </div>
                      {couponApplied && (
                        <p className="text-[10px] font-bold text-emerald-500 flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Coupon discount verified!</span>
                        </p>
                      )}
                    </div>

                    <div className="space-y-3.5 text-xs font-semibold text-slate-500">
                      <div className="flex justify-between">
                        <span>Items Subtotal</span>
                        <span className="text-slate-800 dark:text-white font-bold">₹{cartSubtotal.toLocaleString()}</span>
                      </div>
                      {couponApplied && (
                        <div className="flex justify-between text-emerald-500 bg-emerald-50 dark:bg-emerald-950/20 p-2 rounded-xl">
                          <span>Coupon Discount ({couponDiscount * 100}%)</span>
                          <span>-₹{Math.round(cartSubtotal * couponDiscount).toLocaleString()}</span>
                        </div>
                      )}
                      {referralDiscountAmount > 0 && (
                        <div className="flex justify-between text-emerald-500 bg-emerald-50 dark:bg-emerald-950/20 p-2 rounded-xl">
                          <span>Referral Discount</span>
                          <span>-₹{referralDiscountAmount.toLocaleString()}</span>
                        </div>
                      )}
                      <div className="flex justify-between">
                        <span>Standard Shipping</span>
                        <span className="text-slate-800 dark:text-white font-bold">{cartDelivery === 0 ? "FREE" : `₹${cartDelivery}`}</span>
                      </div>
                      <hr className="border-slate-100 dark:border-slate-800" />
                      <div className="flex justify-between font-black text-sm text-slate-900 dark:text-white">
                        <span>Total Payable</span>
                        <span>₹{cartTotal.toLocaleString()}</span>
                      </div>
                    </div>

                    <button 
                      onClick={() => {
                        if (selectedCartItems.length === 0) {
                          showToast('Please select at least one item to proceed.', 'error');
                          return;
                        }
                        setCurrentView('checkout')
                      }}
                      className="w-full bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs py-3.5 rounded-2xl shadow-md transition-colors text-center block"
                    >
                      Proceed to Checkout
                    </button>

                  </div>
                </div>

              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-12 rounded-[32px] text-center max-w-sm mx-auto space-y-4 shadow-sm">
                <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto text-slate-400">
                  <ShoppingCart className="w-6 h-6" />
                </div>
                <h3 className="font-extrabold text-base dark:text-white">Shopping Cart Empty</h3>
                <p className="text-slate-500 text-xs font-medium leading-relaxed">
                  Browse category grids and select high-fidelity products.
                </p>
                <button 
                  onClick={() => { setFilterCategory('All'); setCurrentView('listing'); }}
                  className="bg-slate-950 text-white dark:bg-slate-800 hover:bg-slate-900 font-bold text-xs py-2.5 px-6 rounded-xl transition-colors"
                >
                  Start Shopping
                </button>
              </div>
            )}

            {/* Items Related to Your Cart */}
            {(() => {
              const cartProductIds = cart.map(item => item.product.id);
              const cartCategories = [...new Set(cart.map(item => item.product.category))];
              const related = allProducts
                .filter(p => !cartProductIds.includes(p.id) && cartCategories.includes(p.category))
                .slice(0, 6);
              if (!related.length) return null;
              return (
                <div className="space-y-4 pt-4">
                  <h2 className="text-lg font-black tracking-tight dark:text-white">Items Related to Your Cart</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                    {related.map(prod => (
                      <div key={prod.id} onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                        className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-[20px] p-3 cursor-pointer hover:shadow-lg hover:border-orange-300 dark:hover:border-orange-700 transition-all group">
                        <div className="aspect-square rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800 mb-2.5 flex items-center justify-center">
                          <img loading="lazy" src={prod.image} alt={prod.name} className="max-h-full object-contain group-hover:scale-105 transition-transform duration-300" />
                        </div>
                        <p className="text-sm font-bold text-slate-800 dark:text-white line-clamp-2 leading-snug mb-1">{prod.name}</p>
                        <span className="text-[10px] bg-green-600 text-white px-1 py-0.5 rounded font-bold">{prod.rating}★</span>
                        <p className="text-xs font-black text-slate-900 dark:text-white mt-1">₹{prod.discountPrice.toLocaleString()}</p>
                        {prod.discountPercent > 0 && <p className="text-[10px] font-bold text-green-600">{prod.discountPercent}% off</p>}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            {/* Recently Viewed */}
            {(() => {
              const cartProductIds = cart.map(item => item.product.id);
              const recent = recentlyViewed.filter(p => !cartProductIds.includes(p.id)).slice(0, 6);
              if (!recent.length) return null;
              return (
                <div className="space-y-4 pt-4">
                  <h2 className="text-lg font-black tracking-tight dark:text-white">Recently Viewed</h2>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
                    {recent.map(prod => (
                      <div key={prod.id} onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                        className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-[20px] p-3 cursor-pointer hover:shadow-lg hover:border-orange-300 dark:hover:border-orange-700 transition-all group">
                        <div className="aspect-square rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800 mb-2.5 flex items-center justify-center">
                          <img loading="lazy" src={prod.image} alt={prod.name} className="max-h-full object-contain group-hover:scale-105 transition-transform duration-300" />
                        </div>
                        <p className="text-sm font-bold text-slate-800 dark:text-white line-clamp-2 leading-snug mb-1">{prod.name}</p>
                        <span className="text-[10px] bg-green-600 text-white px-1 py-0.5 rounded font-bold">{prod.rating}★</span>
                        <p className="text-xs font-black text-slate-900 dark:text-white mt-1">₹{prod.discountPrice.toLocaleString()}</p>
                        {prod.discountPercent > 0 && <p className="text-[10px] font-bold text-green-600">{prod.discountPercent}% off</p>}
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
          </div>
        )}

        {/* VIEW: CHECKOUT */}
        {currentView === 'checkout' && (
          <div className="space-y-8">
            <div className="flex items-center gap-3">
              <button onClick={() => window.history.back()} className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                <ChevronLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              </button>
              <h1 className="text-2xl font-semibold tracking-tight dark:text-white">Secure Checkout</h1>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              
              {/* Form details (Left) */}
              <div className="lg:col-span-8 space-y-6">
                
                {/* Delivery address */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[28px] space-y-4 shadow-sm">
                  <div className="flex items-center justify-between">
                    <h3 className="font-black text-xs uppercase tracking-wider dark:text-white flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-orange-500" />
                      <span>Delivery Address</span>
                    </h3>
                    {!showAddressForm && (
                      <button onClick={() => setShowAddressForm(true)} className="flex items-center gap-1 text-orange-500 hover:text-orange-600 font-bold text-[10px]">
                        <Plus className="w-3 h-3" /> Add New
                      </button>
                    )}
                  </div>
                  
                  {showAddressForm ? (
                    <form onSubmit={handleSaveAddress} className="space-y-3 bg-slate-50 dark:bg-slate-800 p-4 rounded-2xl border border-slate-200 dark:border-slate-700">
                      <div className="grid grid-cols-2 gap-3">
                        <input required type="text" placeholder="Full Name" value={addressFormData.name} onChange={e => setAddressFormData({...addressFormData, name: e.target.value})} className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 outline-none" />
                        <input required type="text" placeholder="Phone Number" value={addressFormData.phone} onChange={e => setAddressFormData({...addressFormData, phone: e.target.value})} className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 outline-none" />
                      </div>
                      <input required type="text" placeholder="Street Address" value={addressFormData.street_address} onChange={e => setAddressFormData({...addressFormData, street_address: e.target.value})} className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 outline-none" />
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <input required type="text" placeholder="City" value={addressFormData.city} onChange={e => setAddressFormData({...addressFormData, city: e.target.value})} className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 outline-none" />
                        <input type="text" placeholder="District" value={addressFormData.district || ''} onChange={e => setAddressFormData({...addressFormData, district: e.target.value})} className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 outline-none" />
                        <input required type="text" placeholder="State" value={addressFormData.state} onChange={e => setAddressFormData({...addressFormData, state: e.target.value})} className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 outline-none" />
                        <input required type="text" placeholder="PIN Code" value={addressFormData.postal_code} onChange={e => setAddressFormData({...addressFormData, postal_code: e.target.value})} className="w-full text-xs font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 outline-none" />
                      </div>
                      <div className="flex items-center gap-2 pt-2">
                        <button type="submit" className="bg-orange-500 hover:bg-orange-600 text-white font-bold text-xs px-4 py-2 rounded-xl transition-colors">
                          {editingAddressId ? 'Update Address' : 'Save Address'}
                        </button>
                        <button type="button" onClick={() => { setShowAddressForm(false); setEditingAddressId(null); setAddressFormData({name:'', phone:'', street_address:'', city:'', district:'', state:'', postal_code:'', is_default: false}); }} className="bg-slate-200 hover:bg-slate-300 text-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-white font-bold text-xs px-4 py-2 rounded-xl transition-colors">
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {(Array.isArray(addresses) ? addresses : []).map((addr, idx) => (
                        <div 
                          key={addr.id || idx}
                          onClick={() => setSelectedAddress(idx)}
                          className={`p-4 rounded-2xl border cursor-pointer transition-all ${selectedAddress === idx ? 'border-orange-500 bg-orange-500/5' : 'border-slate-200 dark:border-slate-800'}`}
                        >
                          <div className="flex justify-between items-center mb-2">
                            <span className="text-[9px] font-black uppercase tracking-wider text-slate-400">{addr.is_default ? 'Default' : 'Shipping'}</span>
                            <div className="flex items-center gap-3">
                              <button onClick={(e) => handleEditAddress(addr, e)} className="text-slate-400 hover:text-orange-500 transition-colors"><Edit className="w-3.5 h-3.5" /></button>
                              <button onClick={(e) => handleDeleteAddress(addr.id, e)} className="text-slate-400 hover:text-red-500 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
                              {selectedAddress === idx && <CheckCircle2 className="w-4 h-4 text-orange-500 ml-1" />}
                            </div>
                          </div>
                          <h4 className="font-extrabold text-xs dark:text-white mb-1">{addr.name}</h4>
                          <p className="text-[10px] text-slate-500 font-semibold leading-relaxed mb-2">
                            {addr.street_address}, {addr.city}{addr.district ? `, ${addr.district}` : ''}, {addr.state} - {addr.postal_code}
                          </p>
                          <span className="text-[9px] text-slate-400 font-bold">{addr.phone}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Payment Selection */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[28px] space-y-4 shadow-sm">
                  <h3 className="font-black text-xs uppercase tracking-wider dark:text-white flex items-center gap-2">
                    <CreditCard className="w-4 h-4 text-orange-500" />
                    <span>Payment Method</span>
                  </h3>
                  
                  {(() => {
                    const amtAfterPts = redeemPoints ? Math.max(0, cartTotal - Math.min(user?.reward_points || 0, cartTotal)) : cartTotal;
                    const basePayable = redeemWallet ? Math.max(0, amtAfterPts - Math.min(walletData?.balance || 0, amtAfterPts)) : amtAfterPts;
                    const codAllowed = basePayable >= 100;
                    const canUsePartialCod = basePayable > 100;
                    const effectivePayment = selectedPayment === 'cod' && !codAllowed ? 'upi' : selectedPayment;
                    const effectiveCodOption = canUsePartialCod ? codOption : 'full_cod';
                    const remainingOnDelivery = Math.max(0, basePayable - 100);
                    const fullCodTotal = basePayable + 50;

                    return (
                  <div className="space-y-3">
                    {[
                      { id: 'upi', label: 'UPI (Paytm / GooglePay / PhonePe)', desc: 'Instant UPI link verification · No extra fee', disabled: false },
                      { id: 'card', label: 'Credit or Debit Card', desc: 'Secure encryption · No extra fee', disabled: false },
                      {
                        id: 'cod',
                        label: 'Cash on Delivery (COD)',
                        desc: codAllowed
                          ? '+₹50 COD fee (or pay ₹100 online now to waive ₹50)'
                          : 'Unavailable for orders below ₹100 — please pay online',
                        disabled: !codAllowed,
                      }
                    ].map((pm) => (
                      <div 
                        key={pm.id}
                        onClick={() => { if (!pm.disabled) setSelectedPayment(pm.id); }}
                        className={`p-4 rounded-2xl border transition-all flex items-center justify-between ${
                          pm.disabled
                            ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/40 opacity-55 cursor-not-allowed'
                            : effectivePayment === pm.id
                              ? 'border-orange-500 bg-orange-500/5 cursor-pointer'
                              : 'border-slate-200 dark:border-slate-800 cursor-pointer'
                        }`}
                      >
                        <div className="space-y-1">
                          <h4 className="font-extrabold text-xs dark:text-white">{pm.label}</h4>
                          <p className="text-[10px] text-slate-500 font-semibold">{pm.desc}</p>
                        </div>
                        <div className={`w-4 h-4 rounded-full border flex items-center justify-center ${!pm.disabled && effectivePayment === pm.id ? 'border-orange-500 bg-orange-500' : 'border-slate-350'}`}>
                          {!pm.disabled && effectivePayment === pm.id && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                        </div>
                      </div>
                    ))}

                    {effectivePayment === 'cod' && codAllowed && (
                        <div className="mt-2 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-orange-200/70 dark:border-orange-900/40 space-y-2.5">
                          <p className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                            Choose COD Payment Option
                          </p>

                          {canUsePartialCod ? (
                            <div
                              onClick={() => setCodOption('partial_cod')}
                              className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start justify-between gap-3 ${effectiveCodOption === 'partial_cod' ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'}`}
                            >
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-extrabold text-xs text-slate-900 dark:text-white">
                                    Pay ₹100 Online Now + ₹{remainingOnDelivery.toLocaleString()} on Delivery
                                  </span>
                                  <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500 text-white">
                                    Save ₹50 · No COD Fee
                                  </span>
                                </div>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                                  Pay ₹100 advance via UPI/Card now and pay the remaining ₹{remainingOnDelivery.toLocaleString()} in cash at your door. The ₹50 COD fee is waived!
                                </p>
                              </div>
                              <div className={`mt-0.5 w-4 h-4 shrink-0 rounded-full border flex items-center justify-center ${effectiveCodOption === 'partial_cod' ? 'border-emerald-500 bg-emerald-500' : 'border-slate-300'}`}>
                                {effectiveCodOption === 'partial_cod' && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                              </div>
                            </div>
                          ) : (
                            <p className="text-[10px] text-slate-500 font-semibold">
                              Partial COD (₹100 online advance to waive ₹50 fee) is available on orders above ₹100.
                            </p>
                          )}

                          <div
                            onClick={() => setCodOption('full_cod')}
                            className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-start justify-between gap-3 ${effectiveCodOption === 'full_cod' ? 'border-orange-500 bg-orange-500/10' : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'}`}
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="font-extrabold text-xs text-slate-900 dark:text-white">
                                  Full Cash on Delivery
                                </span>
                                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                  +₹50 COD Fee
                                </span>
                              </div>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                                Pay full ₹{fullCodTotal.toLocaleString()} in cash at delivery (includes ₹50 COD handling fee).
                              </p>
                            </div>
                            <div className={`mt-0.5 w-4 h-4 shrink-0 rounded-full border flex items-center justify-center ${effectiveCodOption === 'full_cod' ? 'border-orange-500 bg-orange-500' : 'border-slate-300'}`}>
                              {effectiveCodOption === 'full_cod' && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                            </div>
                          </div>
                        </div>
                    )}
                  </div>
                    );
                  })()}
                </div>

              </div>

              {/* Right Panel Summary */}
              <div className="lg:col-span-4 space-y-6">
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[32px] space-y-5 shadow-sm">
                  <h3 className="font-extrabold text-sm dark:text-white">Review Summary</h3>

                  {/* Items list — only selected items */}
                  <div className="space-y-2 max-h-40 overflow-y-auto">
                    {cart.filter(item => selectedCartItems.includes(item.id)).map((item, i) => (
                      <div key={i} className="flex items-center gap-2.5 text-xs">
                        <div className="w-9 h-9 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-hidden shrink-0 flex items-center justify-center">
                          <img loading="lazy" src={item.product?.image || item.image} alt="" className="max-h-full object-contain" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="font-bold text-slate-800 dark:text-white truncate text-[11px]">{item.product?.name || item.name}</p>
                          <p className="text-[9px] text-slate-400">Qty: {item.quantity}</p>
                        </div>
                        <span className="font-bold text-slate-700 dark:text-slate-300 shrink-0">₹{((item.product?.discount_price || item.product?.price || item.price) * item.quantity).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>

                  <hr className="border-slate-100 dark:border-slate-800" />

                  <div className="space-y-2.5 text-xs font-semibold text-slate-500">
                    <div className="flex justify-between">
                      <span>Subtotal ({cart.filter(i => selectedCartItems.includes(i.id)).reduce((s, i) => s + i.quantity, 0)} items)</span>
                      <span>₹{cartSubtotal.toLocaleString()}</span>
                    </div>
                    {couponApplied ? (
                      <div className="flex justify-between items-center text-emerald-500">
                        <span className="flex items-center gap-1">
                          <Tag className="w-3 h-3" />
                          Coupon ({couponCode})
                        </span>
                        <span className="flex items-center gap-2">
                          -₹{Math.round(cartSubtotal * couponDiscount).toLocaleString()}
                          <button
                            onClick={removeCoupon}
                            className="text-slate-400 hover:text-rose-500 underline text-[10px] font-bold"
                          >
                            Remove
                          </button>
                        </span>
                      </div>
                    ) : (
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={couponCode}
                          onChange={(e) => setCouponCode(e.target.value)}
                          placeholder="Have a coupon code?"
                          className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-1.5 px-3 text-[10px] font-bold uppercase focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                        <button
                          onClick={applyCoupon}
                          className="bg-slate-950 text-white dark:bg-slate-800 hover:bg-slate-900 text-[10px] font-black px-3 rounded-xl transition-colors"
                        >
                          Apply
                        </button>
                      </div>
                    )}
                    {referralDiscountAmount > 0 && (
                      <div className="flex justify-between text-emerald-500 font-bold">
                        <span>Referral Discount</span>
                        <span>-₹{referralDiscountAmount.toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex justify-between">
                      <span>Standard Shipping</span>
                      <span className={cartDelivery === 0 ? 'text-emerald-500 font-bold' : ''}>{cartDelivery === 0 ? "FREE" : `₹${cartDelivery}`}</span>
                    </div>
                    {/* Reward Points Redemption */}
                    {user?.reward_points >= 100 && (
                      <div className="flex items-center justify-between py-1">
                        <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 text-xs font-semibold">
                          <Award className="w-3.5 h-3.5 text-slate-400" /> {user.reward_points} Reward Points
                          <button onClick={() => setShowRewardModal(true)} className="text-[9px] text-slate-400 hover:text-slate-600 hover:underline ml-1">
                            <Info className="w-3 h-3" />
                          </button>
                        </span>
                        <button
                          onClick={() => setRedeemPoints(!redeemPoints)}
                          className={`text-[10px] font-bold px-2.5 py-1 rounded-lg transition-colors ${redeemPoints ? 'bg-slate-800 dark:bg-white text-white dark:text-slate-800' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'}`}
                        >
                          {redeemPoints ? 'Applied ✓' : 'Redeem'}
                        </button>
                      </div>
                    )}
                    {redeemPoints && user?.reward_points >= 100 && (
                      <div className="flex justify-between text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
                        <span>Reward Points Discount</span>
                        <span>-₹{Math.min(user.reward_points, Math.round(cartTotal)).toLocaleString()}</span>
                      </div>
                    )}
                    {user && user.reward_points < 100 && user.reward_points > 0 && (
                      <div className="flex items-center justify-between py-1">
                        <span className="flex items-center gap-1.5 text-slate-500 text-[10px] font-semibold">
                          <Award className="w-3 h-3 text-slate-400" /> {user.reward_points} points
                        </span>
                        <button onClick={() => setShowRewardModal(true)} className="text-[9px] text-slate-400 font-bold hover:underline flex items-center gap-1">
                          <Info className="w-3 h-3" /> How to earn more?
                        </button>
                      </div>
                    )}
                    {/* Referral Wallet Redemption — applied after reward points, on whatever remains */}
                    {walletData?.balance > 0 && (() => {
                      const amountAfterPoints = redeemPoints ? Math.max(0, cartTotal - Math.min(user?.reward_points || 0, cartTotal)) : cartTotal;
                      const walletRedeemable = Math.min(walletData.balance, amountAfterPoints);
                      return (
                        <>
                          <div className="flex items-center justify-between py-1">
                            <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 text-xs font-semibold">
                              <Gift className="w-3.5 h-3.5 text-violet-500" /> ₹{walletData.balance.toLocaleString()} Referral Wallet
                              <button onClick={() => setShowWalletModal(true)} className="text-[9px] text-slate-400 hover:text-slate-600 hover:underline ml-1">
                                <Info className="w-3 h-3" />
                              </button>
                            </span>
                            <button
                              onClick={() => setRedeemWallet(!redeemWallet)}
                              className={`text-[10px] font-bold px-2.5 py-1 rounded-lg transition-colors ${redeemWallet ? 'bg-violet-600 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'}`}
                            >
                              {redeemWallet ? 'Applied ✓' : 'Redeem'}
                            </button>
                          </div>
                          {redeemWallet && (
                            <div className="flex justify-between text-emerald-600 dark:text-emerald-400 text-xs font-semibold">
                              <span>Referral Wallet Discount</span>
                              <span>-₹{walletRedeemable.toLocaleString()}</span>
                            </div>
                          )}
                        </>
                      );
                    })()}
                    {selectedPayment === 'cod' && (() => {
                      const amtAfterPts = redeemPoints ? Math.max(0, cartTotal - Math.min(user?.reward_points || 0, cartTotal)) : cartTotal;
                      const basePayable = redeemWallet ? Math.max(0, amtAfterPts - Math.min(walletData?.balance || 0, amtAfterPts)) : amtAfterPts;
                      if (basePayable < 100) return null;
                      const isPartialCod = codOption === 'partial_cod' && basePayable > 100;
                      return (
                        <div className="flex justify-between">
                          <span>COD Handling Fee</span>
                          {isPartialCod ? (
                            <span className="text-emerald-500 font-bold">FREE (₹50 saved)</span>
                          ) : (
                            <span className="text-amber-600 font-bold">+₹50</span>
                          )}
                        </div>
                      );
                    })()}
                    <hr className="border-slate-100 dark:border-slate-800" />
                    {(() => {
                      const amountAfterPoints = redeemPoints ? Math.max(0, cartTotal - Math.min(user?.reward_points || 0, cartTotal)) : cartTotal;
                      const amountAfterWallet = redeemWallet ? Math.max(0, amountAfterPoints - Math.min(walletData?.balance || 0, amountAfterPoints)) : amountAfterPoints;
                      const codAllowed = amountAfterWallet >= 100;
                      const isPartialCod = selectedPayment === 'cod' && codAllowed && codOption === 'partial_cod' && amountAfterWallet > 100;
                      const codFeeAmount = selectedPayment === 'cod' && codAllowed && !isPartialCod ? 50 : 0;
                      const grandTotal = amountAfterWallet + codFeeAmount;
                      return (
                        <>
                          <div className="flex justify-between font-black text-sm text-slate-950 dark:text-white">
                            <span>Grand Total</span>
                            <span>₹{grandTotal.toLocaleString()}</span>
                          </div>
                          {isPartialCod && (
                            <div className="mt-2 p-3 rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 space-y-1 text-[11px]">
                              <div className="flex justify-between font-bold text-emerald-700 dark:text-emerald-300">
                                <span>Pay Online Now (Advance)</span>
                                <span>₹100</span>
                              </div>
                              <div className="flex justify-between font-bold text-slate-700 dark:text-slate-200">
                                <span>Pay on Delivery (COD)</span>
                                <span>₹{(grandTotal - 100).toLocaleString()}</span>
                              </div>
                            </div>
                          )}
                        </>
                      );
                    })()}
                    {cartDiscount > 0 && (
                      <p className="text-[10px] text-emerald-500 font-bold text-right">You save ₹{cartDiscount.toLocaleString()} on this order!</p>
                    )}
                    <p className="text-[8px] text-slate-300 dark:text-slate-600 text-center pt-1">
                      By placing this order you agree to our <a href="/return-policy" className="underline hover:text-slate-400">Return Policy</a>
                    </p>
                  </div>

                  {addresses.length === 0 && (
                    <p className="text-[10px] text-red-500 font-bold text-center">Please add a delivery address to place your order.</p>
                  )}
                  <button
                    disabled={placingOrder || addresses.length === 0}
                    onClick={async () => {
                      if (placingOrder) return;
                      const selectedAddrObj = addresses[selectedAddress];
                      if (!selectedAddrObj) {
                        toast.error("Please select a shipping address");
                        return;
                      }
                      setPlacingOrder(true);

                      const refMap = JSON.parse(localStorage.getItem('referral_map') || '{}');
                      const refCode = localStorage.getItem('referral_code') || '';

                      const amountAfterPoints = redeemPoints ? Math.max(0, cartTotal - Math.min(user?.reward_points || 0, cartTotal)) : cartTotal;
                      const baseFinalAmount = redeemWallet ? Math.max(0, amountAfterPoints - Math.min(walletData?.balance || 0, amountAfterPoints)) : amountAfterPoints;
                      const codAllowed = baseFinalAmount >= 100;
                      const isPartialCod = selectedPayment === 'cod' && codAllowed && codOption === 'partial_cod' && baseFinalAmount > 100;

                      if (selectedPayment === 'cod' && codAllowed && !isPartialCod) {
                        // Full Cash on Delivery direct placement (+₹50 COD fee calculated on backend)
                        setTimeout(async () => {
                          try {
                            const response = await api.post('/ecommerce/orders/', {
                              address: selectedAddrObj.id,
                              coupon_code: couponApplied ? couponCode : '',
                              payment_method: 'cod',
                              referral_code: refCode,
                              referral_map: refMap,
                              selected_items: selectedCartItems,
                              redeem_points: redeemPoints,
                              redeem_wallet: redeemWallet
                            });
                            localStorage.removeItem('referral_discount_map');
                            setCreatedOrderId(response.data.order_id);
                            setCreatedOrderDelivery(response.data.expected_delivery_date || '');
                            setCart(prevCart => prevCart.filter(item => !selectedCartItems.includes(item.id)));
                            setSelectedCartItems([]);
                            fetchCustomerOrders();
                            setCurrentView('success');
                            toast.success('Order placed successfully!');
                          } catch (err) {
                            console.error("Error placing order:", err);
                            toast.error(err.response?.data?.error || "Error placing order");
                          } finally {
                            setPlacingOrder(false);
                          }
                        }, 50);
                      } else {
                        // Razorpay Payment (Card / UPI / Partial COD ₹100 Advance)
                        try {
                          if (!window.Razorpay) {
                            await new Promise((resolve) => {
                              const script = document.createElement('script');
                              script.src = 'https://checkout.razorpay.com/v1/checkout.js';
                              script.onload = () => resolve(true);
                              script.onerror = () => resolve(false);
                              document.body.appendChild(script);
                            });
                          }
                          const razorpayChargeAmount = isPartialCod ? 100 : baseFinalAmount;
                          const orderRes = await api.post('/ecommerce/razorpay/create-order/', {
                            amount: razorpayChargeAmount
                          });

                          // Never simulate a payment: if the server could not create a real
                          // Razorpay order, or the checkout SDK failed to load, stop here.
                          if (orderRes.data.is_mock || typeof window.Razorpay === 'undefined') {
                            toast.error(
                              typeof window.Razorpay === 'undefined'
                                ? 'Could not load the payment gateway. Check your connection and try again.'
                                : 'Online payment is temporarily unavailable. Please choose Full Cash on Delivery.'
                            );
                            setPlacingOrder(false);
                          } else {
                            const options = {
                              key: orderRes.data.key_id,
                              amount: orderRes.data.amount,
                              currency: orderRes.data.currency,
                              name: 'Collabo',
                              description: isPartialCod ? 'Partial COD Advance Payment (₹100)' : 'Secure Order Payment',
                              image: '/collabo-logo.png',
                              order_id: orderRes.data.rzp_order_id,
                              handler: async function (responseRzp) {
                                try {
                                  const verifyRes = await api.post('/ecommerce/razorpay/verify-payment/', {
                                    razorpay_order_id: responseRzp.razorpay_order_id,
                                    razorpay_payment_id: responseRzp.razorpay_payment_id,
                                    razorpay_signature: responseRzp.razorpay_signature,
                                    payment_method: isPartialCod ? 'partial_cod' : 'razorpay',
                                    address: selectedAddrObj.id,
                                    coupon_code: couponApplied ? couponCode : '',
                                    referral_code: refCode,
                                    referral_map: refMap,
                                    selected_items: selectedCartItems,
                                    redeem_points: redeemPoints,
                                    redeem_wallet: redeemWallet
                                  });
                                  localStorage.removeItem('referral_discount_map');
                                  setCreatedOrderId(verifyRes.data.order_id);
                                  setCreatedOrderDelivery(verifyRes.data.expected_delivery_date || '');
                                  setCart(prevCart => prevCart.filter(item => !selectedCartItems.includes(item.id)));
                                  setSelectedCartItems([]);
                                  fetchCustomerOrders();
                                  setCurrentView('success');
                                  toast.success(isPartialCod ? '₹100 advance paid! Order placed (COD fee waived).' : 'Payment successful!');
                                } catch (err) {
                                  console.error("Payment verification failed:", err);
                                  toast.error(err.response?.data?.error || "Payment verification failed");
                                } finally {
                                  setPlacingOrder(false);
                                }
                              },
                              prefill: {
                                name: user?.first_name ? `${user.first_name} ${user.last_name}` : user?.username,
                                email: user?.email,
                                contact: selectedAddrObj.phone
                              },
                              theme: {
                                color: '#8915A0'
                              },
                              modal: {
                                ondismiss: function () {
                                  setPlacingOrder(false);
                                  toast.error('Payment cancelled');
                                }
                              }
                            };
                            const rzp = new window.Razorpay(options);
                            rzp.on('payment.failed', function (failure) {
                              setPlacingOrder(false);
                              toast.error(failure?.error?.description || 'Payment failed. Please try again.');
                            });
                            rzp.open();
                          }
                        } catch (err) {
                          console.error("Error initiating Razorpay checkout:", err);
                          toast.error(err.response?.data?.error || "Failed to initiate payment");
                          setPlacingOrder(false);
                        }
                      }
                    }}
                    className="w-full bg-slate-950 hover:bg-slate-900 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-950 font-black text-xs uppercase tracking-wider py-4 rounded-2xl shadow-lg transition-colors text-center disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  >
                    {placingOrder ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        Processing...
                      </>
                    ) : (() => {
                      const amtAfterPts = redeemPoints ? Math.max(0, cartTotal - Math.min(user?.reward_points || 0, cartTotal)) : cartTotal;
                      const basePayable = redeemWallet ? Math.max(0, amtAfterPts - Math.min(walletData?.balance || 0, amtAfterPts)) : amtAfterPts;
                      if (selectedPayment === 'cod' && basePayable >= 100 && codOption === 'partial_cod' && basePayable > 100) {
                        return 'Pay ₹100 Now & Place Order';
                      }
                      if (selectedPayment === 'cod' && basePayable >= 100) {
                        return `Place COD Order (₹${(basePayable + 50).toLocaleString()})`;
                      }
                      return 'Place Secure Order';
                    })()}
                  </button>
                </div>
              </div>

            </div>
          </div>
        )}

        {/* VIEW: ORDER SUCCESS */}
        {currentView === 'success' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-8 sm:p-12 rounded-[40px] text-center max-w-md mx-auto space-y-6 shadow-2xl">
            <div className="w-16 h-16 bg-emerald-500/10 rounded-full flex items-center justify-center mx-auto text-emerald-500">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            
            <div className="space-y-2">
              <h1 className="text-2xl font-black tracking-tight dark:text-white">Order Placed Successfully!</h1>
              <p className="text-slate-500 text-xs font-semibold">Your premium items are being prepared for dispatch.</p>
            </div>

            <div className="bg-slate-50 dark:bg-slate-800 p-4 rounded-2xl space-y-2 text-xs font-bold border border-slate-100 dark:border-slate-700">
              <div className="flex justify-between">
                <span className="text-slate-400">Order ID:</span>
              <span className="text-slate-800 dark:text-slate-200">{createdOrderId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Delivery:</span>
                <span className="text-slate-850 dark:text-slate-250">
                  {(() => {
                    const expectedDelivery = createdOrderDelivery
                      ? new Date(createdOrderDelivery)
                      : new Date(Date.now() + 5 * 24 * 60 * 60 * 1000);
                    return expectedDelivery.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
                  })()}
                </span>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 justify-center pt-2">
              <button
                onClick={() => {
                  const found = customerOrders.find(o => o.order_id === createdOrderId);
                  if (found) {
                    setTrackedOrder(found);
                    setCurrentView('tracking');
                  } else {
                    setCurrentView('profile');
                  }
                }}
                className="bg-orange-500 hover:bg-orange-660 text-white font-extrabold text-xs py-3 px-6 rounded-xl shadow-md transition-colors"
              >
                Track Shipping
              </button>
              <button 
                onClick={() => setCurrentView('home')}
                className="bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white font-bold text-xs py-3 px-6 rounded-xl transition-colors"
              >
                Continue Shopping
              </button>
            </div>
          </div>
        )}

        {/* VIEW: ORDERS */}
        {currentView === 'orders' && (() => {
          const MY_ORDER_FILTERS = [
            { key: 'all', label: 'All', statuses: null },
            { key: 'active', label: 'Processing', statuses: ['pending', 'processing'] },
            { key: 'shipped', label: 'Shipped', statuses: ['shipped'] },
            { key: 'delivered', label: 'Delivered', statuses: ['delivered'] },
            { key: 'cancelled', label: 'Cancelled', statuses: ['cancelled'] },
            { key: 'returns', label: 'Returns / Refunds', statuses: ['return_requested', 'returned', 'refunded', 'return_rejected'] },
          ];
          const matches = (o, key) => {
            const f = MY_ORDER_FILTERS.find(x => x.key === key);
            return !f || !f.statuses || f.statuses.includes(o.status);
          };
          const q = myOrderSearch.trim().toLowerCase();
          const visibleOrders = customerOrders
            .filter(o => matches(o, myOrderFilter))
            .filter(o => !q || o.order_id?.toLowerCase().includes(q) || (o.items || []).some(it => it.product_details?.name?.toLowerCase().includes(q)));
          const statusMeta = (st) => {
            const map = {
              pending: ['bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300', 'bg-amber-500'],
              processing: ['bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-300', 'bg-amber-500'],
              shipped: ['bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300', 'bg-blue-500'],
              delivered: ['bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300', 'bg-emerald-500'],
              cancelled: ['bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300', 'bg-rose-500'],
              return_requested: ['bg-red-600 text-white', 'bg-white'],
              returned: ['bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', 'bg-slate-500'],
              refunded: ['bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', 'bg-slate-500'],
              return_rejected: ['bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', 'bg-slate-500'],
            };
            const [cls] = map[st] || ['bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', 'bg-slate-500'];
            const label = { pending: 'Processing', return_requested: 'Return requested', returned: 'Return approved', return_rejected: 'Return rejected' }[st] || String(st).replace(/_/g, ' ');
            return (
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded capitalize whitespace-nowrap ${cls}`}>
                {label}
              </span>
            );
          };
          const canTrack = (st) => ['pending', 'processing', 'shipped', 'delivered'].includes(st);

          // "Buy Again": every distinct product this customer has ever ordered, newest order first
          // (customerOrders already comes back newest-first, so the first time a product id is
          // seen is its most recent purchase — that's the copy of price/image we keep).
          const boughtProducts = [];
          const seenProductIds = new Set();
          customerOrders.forEach((o) => {
            (o.items || []).forEach((it) => {
              const pd = it.product_details;
              if (pd?.id != null && !seenProductIds.has(pd.id)) {
                seenProductIds.add(pd.id);
                boughtProducts.push(pd);
              }
            });
          });

          return (
          <div className="space-y-4 animate-fade-in-up pb-12 pt-3 sm:pt-4 max-w-4xl mx-auto">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button onClick={() => window.history.back()} className="flex shrink-0 items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                  <ChevronLeft className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                </button>
                <div className="min-w-0">
                  <h2 className="text-xl font-semibold text-slate-900 dark:text-white">Your Orders</h2>
                  <p className="text-xs text-slate-500 mt-0.5">{customerOrders.length} order{customerOrders.length === 1 ? '' : 's'}</p>
                </div>
              </div>
              <button
                onClick={() => setCurrentView('home')}
                className="shrink-0 text-xs font-semibold text-orange-600 hover:underline"
              >
                Continue Shopping
              </button>
            </div>

            {customerOrders.length > 0 && (
              <div className="flex gap-8 border-b border-slate-200 dark:border-slate-800">
                {[{ key: 'orders', label: 'Orders' }, { key: 'buy-again', label: 'Buy Again' }].map((t) => (
                  <button
                    key={t.key}
                    onClick={() => setMyOrdersTab(t.key)}
                    className={`pb-2 text-xs font-semibold border-b-2 -mb-px transition-colors ${myOrdersTab === t.key ? 'border-orange-500 text-orange-600' : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'}`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            )}

            {myOrdersTab === 'buy-again' ? (
              boughtProducts.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-center py-14">
                  <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                  <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">Nothing to reorder yet</h3>
                  <p className="text-xs text-slate-500 mt-1">Products you've bought will show up here.</p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {boughtProducts.map((pd) => {
                    const price = Number(pd.price);
                    const discountPrice = Number(pd.discount_price ?? pd.price);
                    const catalogMatch = productsList.find((p) => p.id === pd.id);
                    return (
                      <div key={pd.id} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                        <div
                          onClick={() => { if (catalogMatch) { setSelectedProduct(catalogMatch); setCurrentView('details'); } }}
                          className={`aspect-square bg-slate-50 dark:bg-slate-800 ${catalogMatch ? 'cursor-pointer' : ''}`}
                        >
                          {pd.image ? (
                            <img loading="lazy" src={pd.image} alt={pd.name} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center"><ShoppingBag className="w-8 h-8 text-slate-300" /></div>
                          )}
                        </div>
                        <div className="p-3 space-y-1.5">
                          <p className="text-xs font-medium text-slate-800 dark:text-white line-clamp-2 min-h-[2rem]">{pd.name}</p>
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-sm font-bold text-slate-900 dark:text-white">₹{discountPrice.toLocaleString()}</span>
                            {price > discountPrice && <span className="text-[11px] text-slate-400 line-through">₹{price.toLocaleString()}</span>}
                          </div>
                          <button
                            onClick={() => addToCart(pd)}
                            disabled={Number(pd.stock) <= 0}
                            className="w-full bg-slate-950 hover:bg-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-semibold text-xs py-2 rounded-lg transition-colors"
                          >
                            {Number(pd.stock) <= 0 ? 'Out of stock' : 'Add to Cart'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : (
            <>
            {customerOrders.length > 0 && (
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative sm:w-56 shrink-0">
                  <select
                    value={myOrderFilter}
                    onChange={(e) => setMyOrderFilter(e.target.value)}
                    className="w-full appearance-none bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg py-1.5 pl-3 pr-8 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-400/50"
                  >
                    {MY_ORDER_FILTERS.map(f => (
                      <option key={f.key} value={f.key}>{f.label} ({customerOrders.filter(o => matches(o, f.key)).length})</option>
                    ))}
                  </select>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                </div>
                <div className="relative flex-1 max-w-sm">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={myOrderSearch}
                    onChange={(e) => setMyOrderSearch(e.target.value)}
                    placeholder="Search order ID or product..."
                    className="w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg py-1.5 pl-8 pr-3 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-400/50"
                  />
                </div>
              </div>
            )}

            {customerOrders.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-center py-14">
                <ShoppingBag className="w-10 h-10 text-slate-300 mx-auto mb-3" />
                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-300">No orders yet</h3>
                <p className="text-xs text-slate-500 mt-1">When you buy items, they will appear here.</p>
              </div>
            ) : visibleOrders.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 text-center py-14 space-y-1.5">
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">No orders match this filter</p>
                <button onClick={() => { setMyOrderFilter('all'); setMyOrderSearch(''); }} className="text-xs font-semibold text-orange-600 hover:underline">Clear filters</button>
              </div>
            ) : (
              <div className="space-y-3">
                {visibleOrders.map((ord, idx) => {
                  const orderDate = new Date(ord.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                  const reason = ord.status === 'cancelled' ? ord.cancel_reason : ['return_requested', 'returned', 'refunded', 'return_rejected'].includes(ord.status) ? ord.return_reason : null;

                  return (
                    <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      {/* Order Header */}
                      <div className="bg-slate-50 dark:bg-slate-800/50 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-y-2 gap-x-6">
                        <div className="flex flex-wrap items-center gap-x-6 gap-y-1.5">
                          <div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">Order placed</p>
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{orderDate}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">Total</p>
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">₹{Number(ord.final_amount).toLocaleString()}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-500 dark:text-slate-400">Order ID</p>
                            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">{ord.order_id}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {statusMeta(ord.status)}
                          {canTrack(ord.status) && (
                            <button
                              onClick={() => { setTrackedOrder(ord); setCurrentView('tracking'); }}
                              className="text-xs font-semibold text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600 px-3 py-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap"
                            >
                              Track Order
                            </button>
                          )}
                        </div>
                      </div>

                      {reason && (
                        <div className="px-4 py-1.5 text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-800/30 border-b border-slate-100 dark:border-slate-800">
                          Reason: <span className="text-slate-700 dark:text-slate-300">{reason}</span>
                        </div>
                      )}

                      {/* Order Items — click any item to see the full order details */}
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {ord.items && ord.items.map((item, iIdx) => (
                          <div
                            key={iIdx}
                            role="button"
                            tabIndex={0}
                            onClick={() => { setTrackedOrder(ord); setCurrentView('tracking'); }}
                            onKeyDown={(e) => { if (e.key === 'Enter') { setTrackedOrder(ord); setCurrentView('tracking'); } }}
                            className="flex items-center gap-3 px-4 py-3 cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                          >
                            <div className="w-12 h-12 bg-slate-50 dark:bg-slate-800 rounded-lg flex-shrink-0 flex items-center justify-center border border-slate-100 dark:border-slate-700 overflow-hidden">
                              {item.product_details?.image ? (
                                <img loading="lazy" src={item.product_details.image} alt={item.product_details.name} className="w-full h-full object-cover" />
                              ) : (
                                <ShoppingBag className="w-4 h-4 text-slate-300" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-xs font-medium text-slate-800 dark:text-white truncate">{item.product_details?.name || 'Product'}</p>
                              {item.variant_sku && (
                                <p className="text-[10px] text-slate-400">
                                  {Object.entries(item.variant_attributes || {}).map(([k, v]) => `${k}: ${v}`).join(' | ')}
                                  <span className="text-slate-300 dark:text-slate-600"> · SKU {item.variant_sku}</span>
                                </p>
                              )}
                              <p className="text-[11px] text-slate-500 dark:text-slate-400">Qty: {item.quantity}</p>
                            </div>
                            <p className="text-xs font-semibold text-slate-700 dark:text-slate-200 shrink-0">₹{Number(item.price).toLocaleString()}</p>
                            <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                          </div>
                        ))}
                      </div>

                      <div className="px-4 py-2 bg-slate-50/60 dark:bg-slate-800/30 flex items-center flex-wrap gap-x-3 gap-y-1">
                        {ord.payment_method === 'cod' ? (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400">COD</span>
                        ) : (
                          <span className={`text-[10px] font-medium px-1.5 py-0.5 rounded ${ord.payment_status === 'completed' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400' : 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-400'}`}>
                            {ord.payment_status === 'completed' ? 'Paid online' : 'Payment pending'}
                          </span>
                        )}
                        {ord.tracking_number && ord.status === 'shipped' && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">Tracking: {ord.tracking_number}{ord.shipping_provider ? ` (${ord.shipping_provider})` : ''}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            </>
            )}
          </div>
          );
        })()}

        {/* VIEW: WISHLIST */}
        {currentView === 'wishlist' && (
          <div className="space-y-8">
            <div className="flex items-center gap-3">
              <button onClick={() => window.history.back()} className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                <ChevronLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              </button>
              <h1 className="text-2xl font-black tracking-tight dark:text-white">My Wishlist <span className="text-sm font-bold text-slate-400">({wishlist.length})</span></h1>
            </div>

            {wishlist.length > 0 ? (
              <div className="space-y-3 max-w-4xl">
                {productsList.filter(p => wishlist.includes(p.id)).map((prod) => (
                  <div
                    key={prod.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/70 dark:border-slate-800 p-3 sm:p-4 flex items-center gap-3 sm:gap-5 hover:shadow-md transition-all"
                  >
                    <div
                      onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                      className="w-20 h-20 sm:w-28 sm:h-28 shrink-0 rounded-xl overflow-hidden bg-slate-50 dark:bg-slate-800 cursor-pointer"
                    >
                      <ProductImage src={prod.image} alt={prod.name} />
                    </div>

                    <div className="flex-1 min-w-0 space-y-1">
                      {prod.brand ? <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest truncate">{prod.brand}</span> : null}
                      <h3
                        onClick={() => { setSelectedProduct(prod); setCurrentView('details'); }}
                        className="font-bold text-sm sm:text-base tracking-tight line-clamp-2 cursor-pointer hover:text-orange-500 dark:text-white"
                      >
                        {prod.name}
                      </h3>
                      <div className="flex items-baseline flex-wrap gap-x-2 gap-y-0.5">
                        <span className="text-base sm:text-lg font-black dark:text-white">₹{prod.discountPrice.toLocaleString()}</span>
                        {prod.price > prod.discountPrice && (
                          <>
                            <span className="text-xs text-slate-400 line-through">₹{prod.price.toLocaleString()}</span>
                            <DiscountBadge price={prod.price} discounted={prod.discountPrice} className="text-xs" />
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
                      <button
                        onClick={() => {
                          addToCart(prod);
                          toggleWishlist(prod);
                        }}
                        className="bg-slate-950 hover:bg-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-extrabold text-[10px] sm:text-xs uppercase tracking-wider px-4 py-2.5 rounded-xl transition-colors whitespace-nowrap"
                      >
                        Add to Cart
                      </button>
                      <button
                        onClick={() => toggleWishlist(prod)}
                        title="Remove from wishlist"
                        className="inline-flex items-center justify-center gap-1.5 text-[11px] font-bold text-slate-500 hover:text-rose-600 border border-slate-200 dark:border-slate-700 hover:border-rose-200 rounded-xl px-3 py-2.5 transition-colors"
                      >
                        <X className="w-3.5 h-3.5" /> Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-12 rounded-[32px] text-center max-w-sm mx-auto space-y-4 shadow-sm">
                <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto text-slate-400">
                  <Heart className="w-6 h-6" />
                </div>
                <h3 className="font-extrabold text-base dark:text-white">Wishlist is Empty</h3>
                <p className="text-slate-500 text-xs font-medium leading-relaxed">
                  Start tracking premium devices and apparel you love.
                </p>
                <button 
                  onClick={() => setCurrentView('home')}
                  className="bg-slate-950 text-white dark:bg-slate-800 hover:bg-slate-900 font-bold text-xs py-2.5 px-6 rounded-xl transition-colors"
                >
                  Start Shop
                </button>
              </div>
            )}
          </div>
        )}

        {/* VIEW: ORDER TRACKING */}
        {currentView === 'tracking' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 sm:p-10 rounded-[36px] max-w-xl mx-auto space-y-8 shadow-sm">
            <div className="flex justify-between items-center border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-4">
                <button onClick={() => window.history.back()} className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                  <ChevronLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
                </button>
                <div className="space-y-1">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Courier Tracker</span>
                  <h2 className="text-2xl font-black tracking-tight dark:text-white">{trackedOrder?.order_id || 'ORD-XYZ'}</h2>
                </div>
              </div>
              <span className={`text-[10px] font-black px-3.5 py-1 rounded-full border uppercase ${
                trackedOrder?.status === 'delivered' ? 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-500 border-emerald-100' :
                trackedOrder?.status === 'cancelled' ? 'bg-rose-50 dark:bg-rose-950/20 text-rose-500 border-rose-100' :
                ['returned', 'refunded', 'return_rejected'].includes(trackedOrder?.status) ? 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700' :
                'bg-orange-50 dark:bg-orange-950/20 text-orange-500 border-orange-100 animate-pulse'
              }`}>
                {trackedOrder?.status || 'IN TRANSIT'}
              </span>
            </div>

            {/* Shipping status: just the current position by default; the full step-by-step
                courier path only appears once the shopper asks to see it. */}
            {(() => {
                const status = trackedOrder?.status || 'pending';
                const isCancelled = status === 'cancelled';
                // Returns/refunds only happen after an order was delivered — so for these, show
                // what actually happened (Confirmed → Delivered → the return step) instead of the
                // forward-looking "Processing / In Transit / Out for Delivery" projection below,
                // which would otherwise show fake "Pending, expected by <future date>" steps for an
                // order that isn't progressing toward delivery at all anymore.
                const RETURN_STATUS_STEP = {
                  return_requested: { title: 'Return Requested', desc: 'We are reviewing your return request.' },
                  returned: { title: 'Return Approved', desc: 'Your return has been approved.' },
                  refunded: { title: 'Refund Issued', desc: 'Your refund has been issued to your original payment method.' },
                  return_rejected: { title: 'Return Rejected', desc: 'Your return request was not approved.' },
                };
                const isReturnFlow = Object.prototype.hasOwnProperty.call(RETURN_STATUS_STEP, status);
                const orderDate = trackedOrder?.created_at ? new Date(trackedOrder.created_at) : new Date();
                const fmtDate = (d) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
                const addDays = (d, n) => { const r = new Date(d); r.setDate(r.getDate() + n); return r; };

                const expectedDelivery = trackedOrder?.expected_delivery_date
                  ? new Date(trackedOrder.expected_delivery_date)
                  : addDays(orderDate, 5);

                const confirmedDate = orderDate;
                const processingDate = addDays(orderDate, 1);
                const transitDate = addDays(orderDate, 2);
                const outForDeliveryDate = addDays(expectedDelivery, -1);
                const deliveryDate = expectedDelivery;

                const steps = isCancelled ? [
                  { title: 'Order Confirmed', time: 'Completed', desc: 'Secure checkout processed.', date: fmtDate(confirmedDate), active: true },
                  { title: 'Order Cancelled', time: 'Cancelled', desc: 'This order has been cancelled.', date: '', active: true, current: true }
                ] : isReturnFlow ? [
                  { title: 'Order Confirmed', time: 'Completed', desc: 'Secure checkout completed.', date: fmtDate(confirmedDate), active: true },
                  { title: 'Delivered', time: 'Completed', desc: 'Package dropped off at destination.', date: '', active: true },
                  { title: RETURN_STATUS_STEP[status].title, time: status === 'returned' || status === 'refunded' ? 'Completed' : status === 'return_rejected' ? 'Declined' : 'In review', desc: RETURN_STATUS_STEP[status].desc, date: '', active: true, current: true }
                ] : [
                  { title: 'Order Confirmed', time: 'Completed', desc: 'Secure checkout completed.', date: fmtDate(confirmedDate), active: true, current: status === 'pending' },
                  { title: 'Processing', time: (status === 'processing' || status === 'shipped' || status === 'delivered') ? 'Completed' : 'Pending', desc: 'Preparing package and dispatch details.', date: fmtDate(processingDate), active: status === 'processing' || status === 'shipped' || status === 'delivered', current: status === 'processing' },
                  { title: 'In Transit', time: (status === 'shipped' || status === 'delivered') ? 'In progress' : 'Pending', desc: 'Parcel on the way to carrier terminal.', date: fmtDate(transitDate), active: status === 'shipped' || status === 'delivered', current: status === 'shipped' },
                  { title: 'Out for Delivery', time: status === 'delivered' ? 'Completed' : 'Pending', desc: 'Local delivery agent assigned.', date: fmtDate(outForDeliveryDate), active: status === 'delivered', current: false },
                  { title: 'Delivered Successfully', time: status === 'delivered' ? 'Arrived' : 'Expected', desc: 'Package dropped off at destination.', date: fmtDate(deliveryDate), active: status === 'delivered', current: status === 'delivered' }
                ];

                const currentStep = steps.find((s) => s.current) || [...steps].reverse().find((s) => s.active) || steps[0];

                if (!showFullTracking) {
                  return (
                    <div className="space-y-4">
                      <div className="flex items-start gap-3">
                        <div className={`w-8 h-8 shrink-0 rounded-full flex items-center justify-center border-4 ${currentStep.current ? 'bg-orange-500 border-orange-100 dark:border-orange-950 text-white shadow animate-pulse' : 'bg-slate-950 dark:bg-white text-white dark:text-slate-950 border-slate-100 dark:border-slate-900'}`}>
                          <Check className="w-3.5 h-3.5" />
                        </div>
                        <div>
                          <h4 className={`font-black text-sm ${currentStep.current ? 'text-orange-500' : 'text-slate-900 dark:text-white'}`}>{currentStep.title}</h4>
                          <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold mt-0.5">{currentStep.desc}</p>
                          {currentStep.date && (
                            <p className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-1">📅 {currentStep.date}</p>
                          )}
                        </div>
                      </div>
                      <button
                        onClick={() => setShowFullTracking(true)}
                        className="text-xs font-extrabold text-orange-600 hover:underline"
                      >
                        View Full Tracking Details →
                      </button>
                    </div>
                  );
                }

                return (
                  <div className="space-y-3">
                    <div className="relative space-y-6 pl-8">
                      <div className="absolute left-3.5 top-2 bottom-2 w-0.5 bg-slate-200 dark:bg-slate-800" />
                      {steps.map((step, idx) => (
                        <div key={idx} className="relative space-y-1">
                          <div className={`absolute -left-8 top-1 w-7 h-7 rounded-full flex items-center justify-center border-4 ${step.current ? 'bg-orange-500 border-orange-100 dark:border-orange-950 text-white scale-110 shadow animate-pulse' : step.active ? 'bg-slate-950 dark:bg-white text-white dark:text-slate-950 border-slate-100 dark:border-slate-900' : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-800'}`}>
                            {step.active ? (
                              <Check className="w-3 h-3" />
                            ) : (
                              <div className="w-1.5 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full" />
                            )}
                          </div>

                          <h4 className={`font-black text-xs ${step.current ? 'text-orange-500' : 'text-slate-900 dark:text-white'}`}>{step.title}</h4>
                          <span className="text-[9px] text-slate-400 font-bold">{step.time}</span>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold leading-relaxed">{step.desc}</p>
                          {step.date && (
                            <p className={`text-[10px] font-bold ${step.active ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'}`}>
                              📅 {step.active ? '' : 'Expected by '}{step.date}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                    <button
                      onClick={() => setShowFullTracking(false)}
                      className="text-xs font-extrabold text-slate-500 hover:underline"
                    >
                      ← Hide tracking details
                    </button>
                  </div>
                );
              })()}

            {/* Reason, if the order was cancelled or returned */}
            {trackedOrder && (trackedOrder.cancel_reason || trackedOrder.return_reason) && (
              <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900/40 rounded-2xl p-4">
                <p className="text-[10px] font-black text-rose-500 uppercase tracking-widest mb-1">
                  {trackedOrder.status === 'cancelled' ? 'Cancellation reason' : 'Return reason'}
                </p>
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">{trackedOrder.cancel_reason || trackedOrder.return_reason}</p>
                {(trackedOrder.cancel_comment || trackedOrder.return_comment) && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{trackedOrder.cancel_comment || trackedOrder.return_comment}</p>
                )}
              </div>
            )}

            {/* Items in this order */}
            {trackedOrder?.items?.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Items in this order</h4>
                <div className="border border-slate-100 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
                  {trackedOrder.items.map((item, iIdx) => (
                    <div key={iIdx} className="flex items-center gap-3 p-3">
                      <div className="w-12 h-12 bg-slate-50 dark:bg-slate-800 rounded-lg flex-shrink-0 flex items-center justify-center border border-slate-100 dark:border-slate-700 overflow-hidden">
                        {item.product_details?.image ? (
                          <img loading="lazy" src={item.product_details.image} alt={item.product_details.name} className="w-full h-full object-cover" />
                        ) : (
                          <ShoppingBag className="w-4 h-4 text-slate-300" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-slate-800 dark:text-white truncate">{item.product_details?.name || 'Product'}</p>
                        {item.variant_sku && (
                          <p className="text-[10px] text-slate-400">
                            {Object.entries(item.variant_attributes || {}).map(([k, v]) => `${k}: ${v}`).join(' | ')}
                            <span className="text-slate-300 dark:text-slate-600"> · SKU {item.variant_sku}</span>
                          </p>
                        )}
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">Qty: {item.quantity}</p>
                      </div>
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">₹{Number(item.price * item.quantity).toLocaleString()}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Delivery address */}
            {trackedOrder?.address_details && (
              <div className="space-y-2">
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Delivery details</h4>
                <div className="border border-slate-100 dark:border-slate-800 rounded-2xl p-4 text-xs font-semibold text-slate-700 dark:text-slate-300 leading-relaxed">
                  <p className="font-black text-slate-900 dark:text-white">{trackedOrder.address_details.name}</p>
                  <p>{trackedOrder.address_details.street_address}</p>
                  <p>
                    {trackedOrder.address_details.city}
                    {trackedOrder.address_details.district ? `, ${trackedOrder.address_details.district}` : ''}
                    {`, ${trackedOrder.address_details.state} - ${trackedOrder.address_details.postal_code}`}
                  </p>
                  {trackedOrder.address_details.phone && <p className="text-slate-500 dark:text-slate-400 mt-1">📞 {trackedOrder.address_details.phone}</p>}
                </div>
              </div>
            )}

            {/* Price breakdown */}
            {trackedOrder && (
              <div className="space-y-2">
                <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Order price</h4>
                <div className="border border-slate-100 dark:border-slate-800 rounded-2xl p-4 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>Subtotal</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">₹{Number(trackedOrder.total_amount).toLocaleString()}</span>
                  </div>
                  {Number(trackedOrder.discount_amount) > 0 && (
                    <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                      <span>Discount</span>
                      <span className="font-semibold">-₹{Number(trackedOrder.discount_amount).toLocaleString()}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-500 dark:text-slate-400">
                    <span>Delivery charge</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">{Number(trackedOrder.delivery_charge) > 0 ? `₹${Number(trackedOrder.delivery_charge).toLocaleString()}` : 'Free'}</span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
                    <span className="font-black text-slate-900 dark:text-white">Order total</span>
                    <span className="font-black text-slate-900 dark:text-white">₹{Number(trackedOrder.final_amount).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between text-slate-500 dark:text-slate-400 pt-1">
                    <span>Payment mode</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300 uppercase">
                      {trackedOrder.payment_method === 'cod' ? 'COD' : (trackedOrder.payment_status === 'completed' ? `${trackedOrder.payment_method} - Paid` : `${trackedOrder.payment_method} - Pending`)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {trackedOrder && ['pending', 'processing', 'shipped'].includes(trackedOrder.status) && (
              <button
                onClick={() => { setCancelModal(trackedOrder); setCancelComment(''); }}
                className="w-full bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 font-bold text-xs py-3.5 rounded-2xl transition-all border border-rose-200 dark:border-rose-800"
              >
                Cancel Order
              </button>
            )}

            <button
              onClick={() => setCurrentView('home')}
              className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-800 dark:text-white font-bold text-xs py-3.5 rounded-2xl transition-all text-center block"
            >
              Continue Shopping
            </button>
          </div>
        )}

        {/* VIEW: USER PROFILE */}
        {currentView === 'profile' && (
          <div className="space-y-8">
            <div className="flex items-center gap-3">
              <button onClick={() => window.history.back()} className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                <ChevronLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              </button>
              <h1 className="text-2xl font-black tracking-tight dark:text-white">My Profile</h1>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-4 space-y-4">
                {/* Profile Card */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl overflow-hidden shadow-sm">
                  <div className="p-5 flex items-center gap-4">
                    <div className="w-14 h-14 bg-gradient-to-br from-orange-400 to-rose-500 rounded-full flex items-center justify-center text-white font-black text-xl flex-shrink-0 shadow-md">
                      {(user?.username || '?')[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="font-black text-base dark:text-white truncate">{user?.username}</h3>
                      <p className="text-[11px] text-slate-500 truncate">{user?.email}</p>
                      {user?.reward_points >= 500 ? (
                        <span className="inline-flex items-center gap-1 mt-1 text-[9px] font-black uppercase tracking-wider text-amber-700 bg-amber-100 dark:bg-amber-900/30 dark:text-amber-400 px-2 py-0.5 rounded-md">
                          <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" /> Gold Member
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 mt-1 text-[9px] font-black uppercase tracking-wider text-slate-500 bg-slate-100 dark:bg-slate-800 dark:text-slate-400 px-2 py-0.5 rounded-md">
                          Member
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Reward Points Card */}
                {user?.reward_points >= 0 && (
                  <button onClick={() => setShowRewardModal(true)} className="w-full bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl p-4 hover:shadow-md transition-all text-left">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-amber-100 dark:bg-amber-900/30 rounded-xl flex items-center justify-center">
                          <Award className="w-5 h-5 text-amber-600" />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Reward Points</p>
                          <p className="text-lg font-black text-slate-800 dark:text-white">{user.reward_points}</p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-300" />
                    </div>
                    <p className="text-[9px] text-slate-400 mt-2">₹100 spent = 1 pt | Review = 5 pts | Tap for details</p>
                  </button>
                )}

                {/* Referral Wallet Card */}
                {walletData && (
                  <button onClick={() => setShowWalletModal(true)} className="w-full bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl p-4 hover:shadow-md transition-all text-left">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 bg-violet-100 dark:bg-violet-900/30 rounded-xl flex items-center justify-center">
                          <Gift className="w-5 h-5 text-violet-600" />
                        </div>
                        <div>
                          <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Referral Wallet</p>
                          <p className="text-lg font-black text-slate-800 dark:text-white">₹{walletData.balance}</p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-300" />
                    </div>
                    <p className="text-[9px] text-slate-400 mt-2">
                      {walletData.pending > 0 ? `₹${walletData.pending} pending · ` : ''}Refer products you love and earn on every sale
                    </p>
                  </button>
                )}

                {/* Account Info */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl p-4 space-y-3">
                  <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Account Info</h4>
                  <div className="space-y-2.5">
                    <div className="flex items-center gap-3">
                      <Mail className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      <div className="min-w-0">
                        <p className="text-[9px] text-slate-400 font-bold">Email</p>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 truncate">{user?.email}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Shield className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      <div>
                        <p className="text-[9px] text-slate-400 font-bold">Role</p>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 capitalize">{user?.user_type || 'Customer'}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Calendar className="w-4 h-4 text-slate-400 flex-shrink-0" />
                      <div>
                        <p className="text-[9px] text-slate-400 font-bold">Member Since</p>
                        <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">{user?.created_at ? new Date(user.created_at).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }) : '2026'}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-3">
                      <Calendar className="w-4 h-4 text-slate-400 flex-shrink-0 mt-0.5" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-[9px] text-slate-400 font-bold">Date of Birth</p>
                          {profileDob === null && (
                            <button
                              type="button"
                              onClick={() => setProfileDob(user?.date_of_birth || '')}
                              className="text-[10px] font-bold text-orange-500 hover:text-orange-600"
                            >
                              {user?.date_of_birth ? 'Edit' : 'Add'}
                            </button>
                          )}
                        </div>
                        {profileDob === null ? (
                          <p className={`text-xs font-semibold ${user?.date_of_birth ? 'text-slate-700 dark:text-slate-300' : 'text-slate-400'}`}>
                            {user?.date_of_birth
                              ? new Date(`${user.date_of_birth}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })
                              : 'Not added'}
                          </p>
                        ) : (
                          <div className="mt-1 space-y-2">
                            <DatePicker
                              value={profileDob}
                              onChange={setProfileDob}
                              min={yearsAgoStr(110)}
                              max={yearsAgoStr(13)}
                              openTo={yearsAgoStr(25)}
                              startIn="years"
                              showToday={false}
                              placeholder="Select your date of birth"
                              buttonClassName="w-full flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold text-left focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={profileDobSaving}
                                onClick={async () => {
                                  setProfileDobSaving(true);
                                  try {
                                    const { data } = await api.patch('/auth/profile/', { date_of_birth: profileDob || null });
                                    updateUser({ date_of_birth: data.date_of_birth });
                                    setProfileDob(null);
                                    toast.success(data.date_of_birth ? 'Date of birth saved' : 'Date of birth removed');
                                  } catch (err) {
                                    const msg = err.response?.data?.date_of_birth;
                                    toast.error(Array.isArray(msg) ? msg[0] : 'Could not save date of birth');
                                  } finally {
                                    setProfileDobSaving(false);
                                  }
                                }}
                                className="px-3 py-1 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-[10px] font-bold disabled:opacity-50"
                              >
                                {profileDobSaving ? 'Saving...' : 'Save'}
                              </button>
                              <button
                                type="button"
                                disabled={profileDobSaving}
                                onClick={() => setProfileDob(null)}
                                className="px-3 py-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-bold"
                              >
                                Cancel
                              </button>
                            </div>
                            <p className="text-[9px] text-slate-400 font-semibold">Only used for anonymous age-group statistics, never shown publicly.</p>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl overflow-hidden">
                  <button onClick={() => setActiveProfileModal('username')} className="w-full text-left px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition-colors border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5"><Edit className="w-4 h-4 text-slate-400" /><span>Change Username</span></div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  </button>
                  <button onClick={() => setActiveProfileModal('password')} className="w-full text-left px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition-colors border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5"><Lock className="w-4 h-4 text-slate-400" /><span>Change Password</span></div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  </button>
                  <button onClick={() => setActiveProfileModal('devices')} className="w-full text-left px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition-colors border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5"><Monitor className="w-4 h-4 text-slate-400" /><span>Manage Devices</span></div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  </button>
                  <button onClick={() => { fetchSupportTickets(); setCurrentView('support'); }} className="w-full text-left px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-orange-50 dark:hover:bg-orange-900/20 flex items-center justify-between transition-colors border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5"><Mail className="w-4 h-4 text-orange-500" /><span>Contact Support</span></div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  </button>
                  <button onClick={() => { logout(); setWishlist([]); localStorage.removeItem('collabo_wishlist'); setCurrentView('home'); }} className="w-full text-left px-4 py-3 text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between transition-colors border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2.5"><LogOut className="w-4 h-4 text-slate-400" /><span>Sign Out</span></div>
                    <ChevronRight className="w-3.5 h-3.5 text-slate-300" />
                  </button>
                  <button onClick={() => setActiveProfileModal('delete')} className="w-full text-left px-4 py-3 text-xs font-bold text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-900/20 flex items-center justify-between transition-colors">
                    <div className="flex items-center gap-2.5"><Trash2 className="w-4 h-4 text-rose-400" /><span>Delete Account</span></div>
                    <ChevronRight className="w-3.5 h-3.5 text-rose-300" />
                  </button>
                </div>
              </div>
            <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[32px] space-y-6 shadow-sm">
              <h3 className="font-extrabold text-sm dark:text-white">Recent Purchases</h3>

              <div className="space-y-4">
                {customerOrders.length === 0 ? (
                  <p className="text-xs text-slate-500 font-semibold text-center py-4">No recent purchases found.</p>
                ) : (
                  customerOrders.map((ord, idx) => {
                    const firstItem = ord.items?.[0];
                    const prodName = firstItem ? firstItem.product_details.name : 'Unknown Product';
                    const prodImage = firstItem?.product_details?.image || '';
                    const itemsCount = ord.items?.length || 0;
                    const displayTitle = itemsCount > 1 ? `${prodName} + ${itemsCount - 1} other item${itemsCount > 2 ? 's' : ''}` : prodName;
                    const orderDate = new Date(ord.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
                    
                    const getStatusColor = (status) => {
                      switch (status?.toLowerCase()) {
                        case 'delivered': return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400';
                        case 'processing': return 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400';
                        case 'shipped': return 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-400';
                        case 'cancelled': return 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-400';
                        default: return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
                      }
                    };
                    
                    return (
                      <div key={idx} className="p-4 bg-white dark:bg-slate-800/80 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between border border-slate-200/60 dark:border-slate-700/50 shadow-sm hover:shadow-md transition-shadow gap-4 text-xs">
                        <div className="flex items-center gap-4">
                          <div className="w-16 h-16 rounded-xl bg-slate-50 dark:bg-slate-700/50 border border-slate-100 dark:border-slate-600 flex items-center justify-center overflow-hidden shrink-0">
                            {prodImage ? (
                              <img loading="lazy" src={prodImage} alt={prodName} className="w-full h-full object-cover" />
                            ) : (
                              <Package className="w-6 h-6 text-slate-300" />
                            )}
                          </div>
                          <div className="space-y-1">
                            <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Order ID: {ord.order_id}</span>
                            <h4 className="font-extrabold text-slate-800 dark:text-white line-clamp-1">{displayTitle}</h4>
                            <span className="text-[10px] text-slate-500 font-semibold">{orderDate} • <span className="text-slate-700 dark:text-slate-300">₹{Number(ord.final_amount).toLocaleString()}</span></span>
                            {ord.payment_method === 'cod' && (
                              <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-400 uppercase tracking-wider">
                                Cash on Delivery {Number(ord.cod_fee) > 0 ? `(incl. ₹${Number(ord.cod_fee)} COD fee)` : ''} {ord.payment_status === 'pending' ? '• Pay on arrival' : '• Paid'}
                              </span>
                            )}
                            {ord.payment_method === 'partial_cod' && (
                              <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 uppercase tracking-wider">
                                Partial COD • ₹{Number(ord.online_paid_amount || 100).toLocaleString()} Paid Online • ₹{Number(ord.cod_remaining_amount || 0).toLocaleString()} Due on Delivery
                              </span>
                            )}
                          </div>
                        </div>
                        
                        <div className="flex items-center gap-3 sm:shrink-0 mt-2 sm:mt-0 flex-wrap">
                          <span className={`text-[9px] font-black px-2.5 py-1 rounded-md uppercase ${getStatusColor(ord.status)}`}>
                            {ord.status}
                          </span>
                          <button
                            onClick={() => {
                              setTrackedOrder(ord);
                              setCurrentView('tracking');
                            }}
                            className="bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 px-4 py-2 rounded-xl text-xs font-bold transition-colors shadow-sm"
                          >
                            Track Order
                          </button>
                          {['pending', 'processing', 'shipped'].includes(ord.status) && (
                            <button
                              onClick={() => { setCancelModal(ord); setCancelComment(''); }}
                              className="bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800 px-4 py-2 rounded-xl text-xs font-bold transition-colors"
                            >
                              Cancel
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
          </div>
        )}

        {/* VIEW: AUTH */}
        {currentView === 'auth' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-8 sm:p-10 rounded-[36px] max-w-md mx-auto space-y-6 shadow-2xl mt-12 sm:mt-16">
            
            <div className="text-center space-y-1 relative">
              <button onClick={() => window.history.back()} className="absolute -left-2 sm:-left-4 top-1 flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                <ChevronLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              </button>
              <h2 className="text-2xl font-black tracking-tight dark:text-white">
                {authMode === 'login' ? 'Welcome Back' : authMode === 'signup' ? 'Create Account' : authMode === 'forgot' ? (forgotSent ? 'Check Your Email' : 'Forgot Password') : authMode === 'reset' ? 'Set New Password' : authMode === 'verify' ? 'Email Verification' : 'Verify Security OTP'}
              </h2>
              {authMode !== 'signup' && <p className="text-slate-400 text-xs font-semibold">
                {authMode === 'login' ? 'Access your buyer dashboard credentials' : authMode === 'forgot' ? (forgotSent ? 'Password reset link sent' : "Enter your email and we'll send you a reset link") : authMode === 'reset' ? 'Choose a new password for your account' : authMode === 'verify' ? 'Confirming your account' : 'Check security code sent to phone'}
              </p>}
            </div>

            {authMode === 'forgot' ? (
              <div className="space-y-4">
                {forgotSent ? (
                  <div className="text-center space-y-4">
                    <div className="mx-auto w-14 h-14 rounded-full bg-orange-50 dark:bg-orange-900/20 flex items-center justify-center">
                      <Mail className="w-7 h-7 text-orange-500" />
                    </div>
                    <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 leading-relaxed">
                      If an account exists for<br />
                      <span className="font-extrabold text-slate-800 dark:text-white break-all">{forgotEmail}</span>,<br />
                      we've sent a link to reset your password.
                    </p>
                    <ul className="text-left text-[11px] font-semibold text-slate-400 space-y-1.5 bg-slate-50 dark:bg-slate-800/60 rounded-xl p-3.5">
                      <li>• The link can be used once and expires soon.</li>
                      <li>• Can't find it? Check your spam or junk folder.</li>
                    </ul>
                    <button
                      disabled={resendIn > 0 || resetBusy}
                      onClick={async () => {
                        setResetBusy(true);
                        try {
                          await api.post('/auth/password-reset/', { email: forgotEmail.trim() });
                          setResendIn(60);
                          showToast('Reset link sent again');
                        } catch (err) {
                          showToast(err.response?.status === 429 ? 'Too many requests. Please try again later.' : 'Could not resend the link. Please try again.', 'error');
                        } finally {
                          setResetBusy(false);
                        }
                      }}
                      className="w-full border border-slate-200 dark:border-slate-700 hover:border-orange-400 text-slate-700 dark:text-slate-200 font-extrabold text-xs py-3 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {resendIn > 0 ? `Resend link in ${resendIn}s` : 'Resend link'}
                    </button>
                    <button
                      onClick={() => { setAuthMode('login'); setForgotSent(false); setResendIn(0); }}
                      className="w-full bg-slate-950 hover:bg-slate-900 text-white font-extrabold text-xs py-3 rounded-xl shadow-md transition-colors flex items-center justify-center gap-1.5"
                    >
                      <LogIn className="w-4 h-4" /> Back to Log In
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Email Address</label>
                      <div className="relative">
                        <input
                          type="email"
                          value={forgotEmail}
                          onChange={(e) => setForgotEmail(e.target.value)}
                          onKeyDown={(e) => { if (e.key === 'Enter') { document.getElementById('forgot-submit')?.click(); } }}
                          placeholder="you@example.com"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-4 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                        <User className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                      </div>
                    </div>
                    <button
                      id="forgot-submit"
                      disabled={resetBusy}
                      onClick={async () => {
                        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forgotEmail.trim())) { showToast('Please enter a valid email address', 'error'); return; }
                        setResetBusy(true);
                        try {
                          await api.post('/auth/password-reset/', { email: forgotEmail.trim() });
                          setForgotSent(true);
                          setResendIn(60);
                        } catch (err) {
                          showToast(err.response?.status === 429 ? 'Too many requests. Please try again later.' : (err.response?.data?.email?.[0] || 'Could not send the reset link. Please try again.'), 'error');
                        } finally {
                          setResetBusy(false);
                        }
                      }}
                      className="w-full bg-slate-950 hover:bg-slate-900 text-white font-extrabold text-xs py-3 rounded-xl shadow-md transition-colors disabled:opacity-50"
                    >
                      {resetBusy ? 'Sending...' : 'Send Reset Link'}
                    </button>
                  </>
                )}
                {!forgotSent && (
                  <button
                    onClick={() => { setAuthMode('login'); setForgotSent(false); }}
                    className="w-full text-center text-[11px] font-bold text-slate-400 hover:text-orange-500 transition-colors"
                  >
                    Back to Log In
                  </button>
                )}
              </div>
            ) : authMode === 'reset' ? (
              <div className="space-y-4">
                {resetDone ? (
                  <>
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-900/20 dark:border-emerald-800 p-4 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      Your password has been reset. You can now log in with your new password.
                    </div>
                    <button
                      onClick={() => { setAuthMode('login'); setResetDone(false); setResetPw(''); setResetPw2(''); }}
                      className="w-full bg-slate-950 hover:bg-slate-900 text-white font-extrabold text-xs py-3 rounded-xl shadow-md transition-colors"
                    >
                      Go to Log In
                    </button>
                  </>
                ) : (
                  <>
                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">New Password</label>
                      <div className="relative">
                        <input
                          type={showAuthPassword ? 'text' : 'password'}
                          value={resetPw}
                          onChange={(e) => setResetPw(e.target.value)}
                          placeholder="At least 8 characters"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-10 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                        <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                        <button type="button" onClick={() => setShowAuthPassword(!showAuthPassword)} className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-600 transition-colors">
                          {showAuthPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                    <div className="space-y-2">
                      <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Confirm New Password</label>
                      <div className="relative">
                        <input
                          type={showAuthPassword ? 'text' : 'password'}
                          value={resetPw2}
                          onChange={(e) => setResetPw2(e.target.value)}
                          placeholder="Re-enter the password"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-4 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                        <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                      </div>
                    </div>
                    <button
                      disabled={resetBusy}
                      onClick={async () => {
                        if (resetPw.length < 8) { showToast('Password must be at least 8 characters', 'error'); return; }
                        if (resetPw !== resetPw2) { showToast('Passwords do not match', 'error'); return; }
                        setResetBusy(true);
                        try {
                          await api.post('/auth/password-reset/confirm/', { uid: resetLink.uid, token: resetLink.token, new_password: resetPw });
                          setResetDone(true);
                          setResetLink({ uid: '', token: '' });
                        } catch (err) {
                          showToast(err.response?.data?.error || 'Could not reset the password. Please request a new link.', 'error');
                        } finally {
                          setResetBusy(false);
                        }
                      }}
                      className="w-full bg-slate-950 hover:bg-slate-900 text-white font-extrabold text-xs py-3 rounded-xl shadow-md transition-colors disabled:opacity-50"
                    >
                      {resetBusy ? 'Saving...' : 'Reset Password'}
                    </button>
                    <button
                      onClick={() => { setAuthMode('forgot'); setForgotSent(false); }}
                      className="w-full text-center text-[11px] font-bold text-slate-400 hover:text-orange-500 transition-colors"
                    >
                      Link expired? Request a new one
                    </button>
                  </>
                )}
              </div>
            ) : authMode === 'verify' ? (
              <div className="space-y-4">
                {verifyStatus === 'pending' && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 dark:bg-slate-800 dark:border-slate-700 p-4 text-xs font-semibold text-slate-500 text-center">
                    Verifying your email...
                  </div>
                )}
                {verifyStatus === 'success' && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-900/20 dark:border-emerald-800 p-4 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                    {verifyMessage}
                  </div>
                )}
                {verifyStatus === 'error' && (
                  <div className="rounded-xl border border-red-200 bg-red-50 dark:bg-red-900/20 dark:border-red-800 p-4 text-xs font-semibold text-red-600 dark:text-red-300">
                    {verifyMessage}
                  </div>
                )}
                <button
                  onClick={() => { setAuthMode('login'); setVerifyStatus('pending'); setVerifyMessage(''); }}
                  className="w-full bg-slate-950 hover:bg-slate-900 text-white font-extrabold text-xs py-3 rounded-xl shadow-md transition-colors"
                >
                  Go to Log In
                </button>
              </div>
            ) : authMode === 'otp' ? (
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Security Pin</label>
                  <div className="relative">
                    <input 
                      type="text" 
                      placeholder="1234" 
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 text-center font-mono font-bold tracking-widest text-sm focus:outline-none dark:text-white"
                    />
                    <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                  </div>
                </div>

                <button 
                  onClick={() => {
                    setCurrentView('home');
                  }}
                  className="w-full bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs py-3 rounded-xl shadow-md transition-colors"
                >
                  Verify Access Pin
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Email Address</label>
                  <div className="relative">
                    <input 
                      type="email" 
                      value={authEmail}
                      onChange={(e) => setAuthEmail(e.target.value)}
                      placeholder="name@company.com" 
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                    />
                    <User className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                  </div>
                </div>

                {authMode === 'signup' && (
                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Full Name</label>
                    <div className="relative">
                      <input
                        type="text"
                        value={authUsername}
                        onChange={(e) => setAuthUsername(e.target.value)}
                        placeholder="Your name"
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                      />
                      <User className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                    </div>
                  </div>
                )}

                {authMode === 'signup' && (
                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Mobile Number</label>
                    <div className="flex">
                      <div className="flex items-center px-3 bg-slate-100 dark:bg-slate-700 border border-r-0 border-slate-200 dark:border-slate-700 rounded-l-xl">
                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">+91</span>
                      </div>
                      <input
                        type="tel"
                        value={authPhone}
                        onChange={(e) => setAuthPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="10 digit number"
                        className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-r-xl py-2.5 px-3 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        maxLength={10}
                      />
                    </div>
                  </div>
                )}

                {authMode === 'signup' && (
                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Date of Birth <span className="normal-case tracking-normal font-semibold">(optional)</span></label>
                    <DatePicker
                      value={authDob}
                      onChange={setAuthDob}
                      min={yearsAgoStr(110)}
                      max={yearsAgoStr(13)}
                      openTo={yearsAgoStr(25)}
                      startIn="years"
                      showToday={false}
                      placeholder="Select your date of birth"
                      buttonClassName="w-full flex items-center justify-between gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 px-3.5 text-xs font-bold text-left focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                    />
                    <p className="text-[10px] text-slate-400 font-semibold">Only used for anonymous age-group statistics, never shown publicly.</p>
                  </div>
                )}

                <div className="space-y-2">
                  <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Password</label>
                  <div className="relative">
                    <input 
                      type={showAuthPassword ? "text" : "password"} 
                      value={authPassword}
                      onChange={(e) => setAuthPassword(e.target.value)}
                      placeholder="••••••••" 
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-10 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                    />
                    <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                    <button 
                      type="button" 
                      onClick={() => setShowAuthPassword(!showAuthPassword)}
                      className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors"
                    >
                      {showAuthPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {authMode === 'login' && (
                  <div className="flex justify-end -mt-2">
                    <button
                      type="button"
                      onClick={() => { setForgotEmail(authEmail || ''); setForgotSent(false); setAuthMode('forgot'); }}
                      className="text-[11px] font-bold text-orange-600 hover:text-orange-700 transition-colors"
                    >
                      Forgot password?
                    </button>
                  </div>
                )}

                {authMode === 'login' && loginUnverifiedEmail && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-800 p-3 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
                    <span>Didn't get the verification email?</span>
                    <button
                      type="button"
                      disabled={resendVerifyBusy}
                      onClick={async () => {
                        setResendVerifyBusy(true);
                        try {
                          await api.post('/auth/resend-verification/', { email: loginUnverifiedEmail });
                          showToast('Verification email sent — check your inbox.', 'success');
                        } catch {
                          showToast('Could not resend right now. Please try again shortly.', 'error');
                        } finally {
                          setResendVerifyBusy(false);
                        }
                      }}
                      className="font-bold text-orange-600 hover:underline disabled:opacity-50 shrink-0"
                    >
                      {resendVerifyBusy ? 'Sending...' : 'Resend'}
                    </button>
                  </div>
                )}

                {authMode === 'signup' && (
                  <div className="space-y-2">
                    <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest">Confirm Password</label>
                    <div className="relative">
                      <input
                        type={showAuthPassword ? "text" : "password"}
                        value={authPasswordConfirm}
                        onChange={(e) => setAuthPasswordConfirm(e.target.value)}
                        placeholder="••••••••"
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2.5 pl-10 pr-10 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                      />
                      <Lock className="absolute left-3.5 top-3 w-4 h-4 text-slate-400" />
                    </div>
                  </div>
                )}

                {authMode === 'signup' && (
                  <div className="space-y-1.5">
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={authAgreedToTerms}
                        onChange={(e) => setAuthAgreedToTerms(e.target.checked)}
                        className="mt-0.5 w-3.5 h-3.5 shrink-0 rounded border-slate-300 text-orange-600 focus:ring-1 focus:ring-orange-500"
                      />
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                        I agree to the <a href="/terms" className="text-orange-600 font-bold hover:underline">Terms &amp; Conditions</a> and <a href="/privacy" className="text-orange-600 font-bold hover:underline">Privacy Policy</a>
                      </span>
                    </label>
                    <label className="flex items-start gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={authMarketingConsent}
                        onChange={(e) => setAuthMarketingConsent(e.target.checked)}
                        className="mt-0.5 w-3.5 h-3.5 shrink-0 rounded border-slate-300 text-orange-600 focus:ring-1 focus:ring-orange-500"
                      />
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">Send me promotional emails and SMS offers (optional)</span>
                    </label>
                  </div>
                )}

                {authMode === 'login' ? (
                  <button
                    onClick={async () => {
                      if (!authEmail || !authPassword) {
                        showToast("Please enter email and password", 'error');
                        return;
                      }
                      const result = await login(authEmail, authPassword);
                      if (result.success) {
                        setLoginUnverifiedEmail('');
                        setCurrentView(postAuthView || 'home');
                        setPostAuthView('home');
                      } else {
                        setLoginUnverifiedEmail(result.code === 'unverified' ? authEmail : '');
                        showToast(result.error || "Login failed", 'error');
                      }
                    }}
                    className="w-full bg-slate-950 hover:bg-slate-900 text-white font-extrabold text-xs py-3 rounded-xl shadow-md transition-colors flex items-center justify-center gap-1.5"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Log In</span>
                  </button>
                ) : (
                  <button
                    onClick={async () => {
                      if (!authUsername.trim()) { toast.error('Please enter your name'); return; }
                      if (!authEmail || !authPassword) { toast.error('Please enter email and password'); return; }
                      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authEmail)) { toast.error('Please enter a valid email address'); return; }
                      if (authPhone && authPhone.length !== 10) { toast.error('Mobile number must be exactly 10 digits'); return; }
                      if (authPassword.length < 8) { toast.error('Password must be at least 8 characters'); return; }
                      if (authPassword !== authPasswordConfirm) { toast.error('Passwords do not match'); return; }
                      if (!authAgreedToTerms) { toast.error('Please agree to the Terms & Conditions and Privacy Policy'); return; }
                      localStorage.setItem('collabo_new_user', '1');
                      const result = await register({
                        email: authEmail,
                        username: authUsername.trim(),
                        password: authPassword,
                        password_confirm: authPasswordConfirm,
                        phone: authPhone ? `+91${authPhone}` : '',
                        date_of_birth: authDob || null,
                        user_type: 'buyer',
                        agreed_to_terms: authAgreedToTerms,
                        marketing_consent: authMarketingConsent,
                        // Prefer a personal "Invite Friends" code; fall back to whatever
                        // product referral link brought this visitor here, so a brand-new
                        // signup via either link type binds to whoever sent it.
                        referred_by_code: signupAffiliateCode || localStorage.getItem('referral_code') || ''
                      });
                      if (result.success) {
                        localStorage.removeItem('signup_affiliate_code');
                        showToast('Account created! Check your email to verify it before logging in.', 'success');
                        // No session is started until the email is verified — land back
                        // on the login form (prefilled) with the resend-verification banner shown.
                        setAuthPassword('');
                        setAuthPasswordConfirm('');
                        setLoginUnverifiedEmail(result.email || authEmail);
                        setAuthMode('login');
                      } else {
                        localStorage.removeItem('collabo_new_user');
                        toast.error(result.error || 'Registration failed');
                      }
                    }}
                    className="w-full bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs py-3 rounded-xl shadow-md transition-colors"
                  >
                    Register
                  </button>
                )}

                <div className="text-center pt-2">
                  {authMode === 'login' ? (
                    <button onClick={() => setAuthMode('signup')} className="text-[10px] text-slate-400 font-bold hover:text-orange-500 hover:underline">
                      Create Member Account
                    </button>
                  ) : (
                    <button onClick={() => setAuthMode('login')} className="text-[10px] text-slate-400 font-bold hover:text-orange-500 hover:underline">
                      Have account? Log In
                    </button>
                  )}
                </div>

              </div>
            )}

          </div>
        )}

        {/* VIEW: SUPPORT TICKETS */}
        {currentView === 'support' && (
          <div className="space-y-8">
            <div className="flex items-center gap-3">
              <button onClick={() => window.history.back()} className="flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                <ChevronLeft className="w-5 h-5 text-slate-600 dark:text-slate-300" />
              </button>
              <h1 className="text-2xl font-black tracking-tight dark:text-white">Contact Support</h1>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              {/* Raise Ticket Form */}
              <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[28px] space-y-4 shadow-sm">
                <h3 className="font-black text-xs uppercase tracking-wider dark:text-white flex items-center gap-2">
                  <Mail className="w-4 h-4 text-orange-500" />
                  <span>Raise a Ticket</span>
                </h3>
                <div className="space-y-3">
                  <div className="space-y-1">
                    <label className="font-bold text-[11px] text-slate-400">Subject</label>
                    <input type="text" value={supportSubject} onChange={e => setSupportSubject(e.target.value)} placeholder="Brief summary of your issue" className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="font-bold text-[11px] text-slate-400">Category</label>
                      <select value={supportCategory} onChange={e => setSupportCategory(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold dark:text-white">
                        <option value="technical">Technical</option>
                        <option value="payment">Payment</option>
                        <option value="account">Account</option>
                        <option value="campaign">Campaign</option>
                        <option value="partnership">Partnership</option>
                        <option value="other">Other</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-[11px] text-slate-400">Priority</label>
                      <select value={supportPriority} onChange={e => setSupportPriority(e.target.value)} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold dark:text-white">
                        <option value="low">Low</option>
                        <option value="medium">Medium</option>
                        <option value="high">High</option>
                      </select>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="font-bold text-[11px] text-slate-400">Message</label>
                    <textarea value={supportMessage} onChange={e => setSupportMessage(e.target.value)} rows={5} placeholder="Describe your issue in detail..." className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white resize-none" />
                  </div>
                  <button onClick={submitSupportTicket} disabled={supportSubmitting} className="w-full bg-orange-500 hover:bg-orange-600 text-white font-black text-xs py-3 rounded-xl transition-colors disabled:opacity-50">
                    {supportSubmitting ? 'Submitting...' : 'Submit Ticket'}
                  </button>
                </div>
              </div>

              {/* My Tickets */}
              <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-[28px] space-y-4 shadow-sm">
                <h3 className="font-black text-xs uppercase tracking-wider dark:text-white flex items-center gap-2">
                  <Package className="w-4 h-4 text-orange-500" />
                  <span>My Tickets</span>
                </h3>
                {supportTickets.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8">No tickets yet. Submit a ticket and we'll get back to you.</p>
                ) : (
                  <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
                    {supportTickets.map(ticket => (
                      <div key={ticket.id} className="p-4 bg-slate-50 dark:bg-slate-800/60 rounded-2xl border border-slate-100 dark:border-slate-700/50 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">{ticket.ticket_number}</span>
                          <span className={`text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full ${ticket.status === 'open' ? 'bg-blue-100 text-blue-700' : ticket.status === 'in_progress' ? 'bg-amber-100 text-amber-700' : ticket.status === 'resolved' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{ticket.status}</span>
                        </div>
                        <h4 className="text-xs font-bold dark:text-white">{ticket.subject}</h4>
                        <p className="text-[10px] text-slate-500 line-clamp-2">{ticket.message}</p>
                        <div className="flex items-center gap-3 text-[9px] text-slate-400">
                          <span className="capitalize">{ticket.category}</span>
                          <span>•</span>
                          <span className={`font-bold ${ticket.priority === 'high' ? 'text-red-500' : ticket.priority === 'medium' ? 'text-amber-500' : 'text-slate-400'}`}>{ticket.priority} priority</span>
                          <span>•</span>
                          <span>{new Date(ticket.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                        </div>
                        {ticket.admin_reply && (
                          <div className="mt-2 p-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-xl">
                            <span className="text-[9px] font-black text-emerald-600 uppercase tracking-wider">Admin Reply</span>
                            <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-1">{ticket.admin_reply}</p>
                          </div>
                        )}
                        {(ticket.status === 'open' || ticket.status === 'in_progress') && (
                          <button
                            onClick={() => setConfirmModal({
                              title: 'Cancel Ticket',
                              message: `Are you sure you want to cancel ticket ${ticket.ticket_number}? This action cannot be undone.`,
                              confirmText: 'Yes, Cancel Ticket',
                              confirmColor: 'bg-rose-500 hover:bg-rose-600',
                              onConfirm: async () => {
                                try {
                                  await api.patch(`/support/tickets/${ticket.id}/`, { status: 'closed' });
                                  fetchSupportTickets();
                                  toast.success('Ticket cancelled');
                                } catch (err) { toast.error('Failed to cancel ticket'); }
                                setConfirmModal(null);
                              }
                            })}
                            className="text-[10px] font-bold text-rose-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-900/20 px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1 self-start"
                          >
                            <X className="w-3 h-3" /> Cancel Ticket
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* VIEW: SELLER PORTAL */}
        {currentView === 'dashboard' && (
          <div className="space-y-3">
            {/* Tab Navigation */}
            <nav className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-1.5 sticky top-0 z-10 shadow-sm">
              <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar">
                {[
                  { id: 'overview', label: 'Metrics', icon: BarChart3 },
                  { id: 'products', label: 'Inventories', icon: Package },
                  { id: 'orders', label: 'Orders', icon: ShoppingBag },
                  ...(user?.is_staff || user?.user_type === 'admin' ? [
                    { id: 'vendors', label: 'Vendors', icon: Store },
                    { id: 'categories', label: 'Categories', icon: Tag },
                    { id: 'brands', label: 'Brands', icon: Award },
                    { id: 'store-settings', label: 'Store Settings', icon: Settings },
                    { id: 'wallets', label: 'Referral Wallets', icon: Gift },
                    { id: 'tickets', label: 'Tickets', icon: Mail },
                    { id: 'broadcast', label: 'Broadcast', icon: Sparkles }
                  ] : [])
                ].map((tab) => {
                  const Icon = tab.icon;
                  const isActive = adminView === tab.id;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => {
                        if (tab.id === 'store-settings') {
                          if (!editSettings) setEditSettings(storeSettings);
                        } else if (tab.id === 'tickets') {
                          fetchSupportTickets();
                        }
                        setAdminView(tab.id);
                      }}
                      className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                        isActive
                          ? 'bg-slate-950 text-white dark:bg-slate-800 dark:text-white shadow-sm'
                          : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {tab.label}
                    </button>
                  );
                })}
                {(
                  <div className="ml-auto pl-2 flex items-center gap-1.5 shrink-0">
                    {!inlineMode && (
                      <button onClick={() => window.history.back()} title="Back" className="flex shrink-0 items-center justify-center w-7 h-7 rounded-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 transition-colors">
                        <ChevronLeft className="w-4 h-4 text-slate-600 dark:text-slate-300" />
                      </button>
                    )}
                    {inlineMode && onBackToSelect && (
                      <button onClick={onBackToSelect} title="Back to Portals" className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap">
                        &larr; Portals
                      </button>
                    )}
                    <div className="bg-slate-950 dark:bg-slate-800 text-white px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 shadow-sm whitespace-nowrap">
                      <Shield className="w-3.5 h-3.5 text-orange-500" /> Store Admin
                    </div>
                  </div>
                )}
              </div>
            </nav>

            {/* OVERVIEW METRICS */}
            {adminView === 'overview' && (
              <div className="space-y-6">
                
                {/* Stats */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { title: 'Revenue Earned', value: `₹${sellerRevenue.toLocaleString()}`, change: 'Real-time sales revenue', icon: TrendingUp, color: 'text-orange-500' },
                    { title: 'Merchant Orders', value: sellerOrders.length.toString(), change: 'Total orders received', icon: Package, color: 'text-indigo-500' },
                    { title: 'Active Listings', value: sellerProducts.length.toString(), change: 'Products in catalog', icon: Users, color: 'text-cyan-500' },
                    { title: 'Low Inventory Alert', value: `${lowStockCount} items warning`, change: lowStockCount > 0 ? 'Requires attention' : 'All items well stocked', icon: Info, color: 'text-rose-500' }
                  ].map((stat, idx) => (
                    <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl space-y-2.5 shadow-sm hover:shadow-md transition-all">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest">{stat.title}</span>
                        <stat.icon className={`w-3.5 h-3.5 ${stat.color}`} />
                      </div>
                      <div className="space-y-0.5">
                        <h3 className="text-lg font-bold dark:text-white">{stat.value}</h3>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">{stat.change}</p>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Sales Chart using orange/coral themes */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 rounded-xl space-y-4 shadow-sm">
                  <h3 className="font-semibold text-xs dark:text-white flex items-center gap-1.5 uppercase tracking-wider text-slate-450">
                    <BarChart3 className="w-4 h-4 text-orange-500" />
                    <span>Monthly Revenue Statistics (Last 6 Months)</span>
                  </h3>
                  
                  <div className="w-full aspect-[4/1] bg-[#FFFDF9] dark:bg-slate-850 rounded-xl p-4 flex items-end justify-between gap-3 border border-orange-200/10">
                    {monthlyRevenueData.map((bar, idx) => (
                      <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end">
                        <div 
                          className="w-full bg-gradient-to-t from-orange-500 to-amber-500 rounded-t-lg transition-all duration-1000"
                          style={{ height: `${bar.val}%` }}
                          title={`₹${bar.revenue.toLocaleString()}`}
                        />
                        <span className="text-[9px] font-bold text-slate-450 dark:text-slate-400 uppercase tracking-widest">{bar.month}</span>
                      </div>
                    ))}
                  </div>
                </div>

              </div>
            )}

            {/* INVENTORY */}
            {adminView === 'products' && (
              <div className="space-y-6">
                {/* Dashboard stat cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[
                    { title: 'Total Products', value: sellerProducts.length.toLocaleString(), change: 'Last 7 days', icon: Package, color: 'text-violet-500' },
                    { title: 'Total Revenue', value: `₹${sellerRevenue.toLocaleString()}`, change: 'Last 7 days', icon: TrendingUp, color: 'text-emerald-500' },
                    { title: 'Total Orders', value: sellerOrders.length.toLocaleString(), change: 'Last 7 days', icon: ShoppingBag, color: 'text-cyan-500' },
                    { title: 'Customers', value: sellerCustomerCount.toLocaleString(), change: 'Last 7 days', icon: Users, color: 'text-amber-500' },
                  ].map((stat, idx) => (
                    <div key={idx} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 rounded-xl space-y-2.5 shadow-sm hover:shadow-md transition-all">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest">{stat.title}</span>
                        <stat.icon className={`w-3.5 h-3.5 ${stat.color}`} />
                      </div>
                      <div className="space-y-0.5">
                        <h3 className="text-lg font-bold dark:text-white">{stat.value}</h3>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-medium">{stat.change}</p>
                      </div>
                    </div>
                  ))}
                </div>

              <div className={`grid grid-cols-1 ${(showAddProductForm || editingProduct) ? 'lg:grid-cols-12 gap-8' : ''}`}>

                {/* Add/Edit product Form */}
                {(showAddProductForm || editingProduct) && (
                <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                  <h3 className="font-black text-xs uppercase tracking-wider dark:text-white flex items-center gap-2">
                    <PlusCircle className="w-4 h-4 text-orange-500" />
                    <span>{editingProduct ? 'Edit Catalog Entry' : 'New Catalog Entry'}</span>
                    {editingProduct && <span className="text-[10px] font-black text-orange-500 bg-orange-50 dark:bg-orange-900/20 px-2 py-0.5 rounded-lg">#{[...sellerProducts].sort((a, b) => a.id - b.id).findIndex(p => p.id === editingProduct.id) + 1}</span>}
                  </h3>
                  
                  <div className="space-y-3.5 text-xs max-h-[600px] overflow-y-auto pr-1">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Item Name</label>
                      <input 
                        type="text" 
                        value={editingProduct ? editProdName : newProdName}
                        onChange={(e) => editingProduct ? setEditProdName(e.target.value) : setNewProdName(e.target.value)}
                        placeholder="e.g. AuraPure Humidifier 2" 
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Brand (Optional)</label>
                        <input
                          type="text"
                          value={editingProduct ? editProdBrand : newProdBrand}
                          onChange={(e) => editingProduct ? setEditProdBrand(e.target.value) : setNewProdBrand(e.target.value)}
                          placeholder="e.g. Samsung, Nike (optional)"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Category Selection</label>
                        <select 
                          value={editingProduct ? editProdCategory : newProdCategory}
                          onChange={(e) => editingProduct ? setEditProdCategory(e.target.value) : setNewProdCategory(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs"
                        >
                          {dynamicCategories.slice(1).map((cat, idx) => (
                            <option key={idx} value={cat.name}>{cat.name}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Retail Price (INR)</label>
                        <input 
                          type="number" 
                          value={editingProduct ? editProdPrice : newProdPrice}
                          onChange={(e) => editingProduct ? setEditProdPrice(e.target.value) : setNewProdPrice(e.target.value)}
                          placeholder="4999" 
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Discount Price (INR)</label>
                        <input 
                          type="number" 
                          value={editingProduct ? editProdDiscountPrice : newProdDiscountPrice}
                          onChange={(e) => editingProduct ? setEditProdDiscountPrice(e.target.value) : setNewProdDiscountPrice(e.target.value)}
                          placeholder="3999" 
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Rating (0-5)</label>
                        <input 
                          type="number" 
                          step="0.1" 
                          value={editingProduct ? editProdRating : newProdRating}
                          onChange={(e) => editingProduct ? setEditProdRating(e.target.value) : setNewProdRating(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Vendor</label>
                        <select
                          value={editingProduct ? editProdVendor : newProdVendor}
                          onChange={(e) => handleVendorChange(e, !!editingProduct)}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-normal text-sm"
                        >
                          <option value="">Select Vendor (Optional)</option>
                          {vendorsList.map(v => (
                            <option key={v.id} value={v.id}>{v.name}</option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1 lg:col-span-2">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Return Policy</label>
                        <textarea
                          value={editingProduct ? editProdReturnPolicy : newProdReturnPolicy}
                          onChange={(e) => editingProduct ? setEditProdReturnPolicy(e.target.value) : setNewProdReturnPolicy(e.target.value)}
                          rows="2"
                          placeholder="e.g. 7 Days Replacement Policy"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-sm resize-none"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Stock</label>
                        <input
                          type="number"
                          value={editingProduct ? editProdStock : newProdStock}
                          onChange={(e) => editingProduct ? setEditProdStock(e.target.value) : setNewProdStock(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                      </div>

                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Shipping Charge (₹)</label>
                        <input
                          type="number"
                          value={editingProduct ? editProdShippingCharge : newProdShippingCharge}
                          onChange={(e) => editingProduct ? setEditProdShippingCharge(e.target.value) : setNewProdShippingCharge(e.target.value)}
                          placeholder="0 for free shipping"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                        <p className="text-[9px] text-slate-400">Free shipping on orders above ₹{storeSettings.free_shipping_threshold ?? 500}</p>
                      </div>

                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Link Discount %</label>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          value={editingProduct ? editProdLinkDiscount : newProdLinkDiscount}
                          onChange={(e) => editingProduct ? setEditProdLinkDiscount(e.target.value) : setNewProdLinkDiscount(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between items-center">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Main Image URL</label>
                        <span className="text-[10px] text-slate-400 font-bold">Or upload file</span>
                      </div>
                      <div className="flex gap-2">
                        <input 
                          type="text" 
                          value={editingProduct ? editProdImage : newProdImage}
                          onChange={(e) => editingProduct ? setEditProdImage(e.target.value) : setNewProdImage(e.target.value)}
                          placeholder="Image URL"
                          className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs"
                        />
                        <label className="cursor-pointer bg-slate-950 hover:bg-slate-900 text-white font-black text-xs px-4 rounded-xl flex items-center justify-center transition-colors">
                          <span>Browse</span>
                          <input 
                            type="file" 
                            accept="image/*"
                            onChange={(e) => {
                              const file = e.target.files[0];
                              if (file) {
                                const reader = new FileReader();
                                reader.onloadend = () => {
                                  if (editingProduct) {
                                    setEditProdImage(reader.result);
                                  } else {
                                    setNewProdImage(reader.result);
                                  }
                                };
                                reader.readAsDataURL(file);
                              }
                            }}
                            className="hidden" 
                          />
                        </label>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex justify-between items-center">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Sub Images</label>
                        <span className="text-[10px] text-slate-400 font-bold">{(editingProduct ? editProdImages : newProdImages).length} added</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {(editingProduct ? editProdImages : newProdImages).map((img, i) => (
                          <div key={i} className="relative group">
                            <img loading="lazy" src={img} alt={`Sub ${i+1}`} className="w-14 h-14 rounded-lg object-cover border border-slate-200 dark:border-slate-700" />
                            <button
                              type="button"
                              onClick={() => {
                                if (editingProduct) {
                                  setEditProdImages(prev => prev.filter((_, idx) => idx !== i));
                                } else {
                                  setNewProdImages(prev => prev.filter((_, idx) => idx !== i));
                                }
                              }}
                              className="absolute -top-1.5 -right-1.5 w-4 h-4 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                            >
                              <X className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        ))}
                        <label className="w-14 h-14 rounded-lg border-2 border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center cursor-pointer hover:border-orange-400 transition-colors">
                          <Plus className="w-5 h-5 text-slate-400" />
                          <input
                            type="file"
                            accept="image/*"
                            multiple
                            onChange={(e) => {
                              const files = Array.from(e.target.files);
                              files.forEach(file => {
                                const reader = new FileReader();
                                reader.onloadend = () => {
                                  if (editingProduct) {
                                    setEditProdImages(prev => [...prev, reader.result]);
                                  } else {
                                    setNewProdImages(prev => [...prev, reader.result]);
                                  }
                                };
                                reader.readAsDataURL(file);
                              });
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <input
                        type="text"
                        placeholder="Or paste image URL and press Enter"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && e.target.value.trim()) {
                            e.preventDefault();
                            const url = e.target.value.trim();
                            if (editingProduct) {
                              setEditProdImages(prev => [...prev, url]);
                            } else {
                              setNewProdImages(prev => [...prev, url]);
                            }
                            e.target.value = '';
                          }
                        }}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex justify-between items-center">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Delivery Information</label>
                        <span className="text-[10px] text-slate-400 font-bold">Or pick a delivery date</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <input 
                          type="text" 
                          value={editingProduct ? editProdDelivery : newProdDelivery}
                          onChange={(e) => editingProduct ? setEditProdDelivery(e.target.value) : setNewProdDelivery(e.target.value)}
                          placeholder="e.g. Free delivery by Tomorrow"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                        <input 
                          type="date"
                          min={new Date().toISOString().split('T')[0]}
                          onChange={(e) => {
                            const dateVal = e.target.value;
                            if (dateVal) {
                              const d = new Date(dateVal);
                              const options = { weekday: 'long', month: 'short', day: 'numeric' };
                              const formatted = `Delivery by ${d.toLocaleDateString('en-US', options)}`;
                              if (editingProduct) {
                                setEditProdDelivery(formatted);
                              } else {
                                setNewProdDelivery(formatted);
                              }
                            }
                          }}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Commission Rate (%)</label>
                      <input 
                        type="number" 
                        min="0"
                        max="100"
                        value={editingProduct ? editProdCommissionRate : newProdCommissionRate}
                        onChange={(e) => editingProduct ? setEditProdCommissionRate(e.target.value) : setNewProdCommissionRate(e.target.value)}
                        placeholder="e.g. 10" 
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Product Description</label>
                      <textarea 
                        rows="3"
                        value={editingProduct ? editProdDescription : newProdDescription}
                        onChange={(e) => editingProduct ? setEditProdDescription(e.target.value) : setNewProdDescription(e.target.value)}
                        placeholder="Write detailed specifications or features..."
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Seller Info & Policy</label>
                      <input 
                        type="text" 
                        value={editingProduct ? editProdSellerInfo : newProdSellerInfo}
                        onChange={(e) => editingProduct ? setEditProdSellerInfo(e.target.value) : setNewProdSellerInfo(e.target.value)}
                        placeholder="e.g. Sold by Appario Retail (4.8 ★). 7 Days Replacement Policy."
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Highlights (One per line)</label>
                        <textarea 
                          rows="3"
                          value={editingProduct ? editProdHighlights : newProdHighlights}
                          onChange={(e) => editingProduct ? setEditProdHighlights(e.target.value) : setNewProdHighlights(e.target.value)}
                          placeholder="8GB RAM&#10;5000mAh Battery"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-450 dark:text-slate-400">Offers (One per line)</label>
                        <textarea 
                          rows="3"
                          value={editingProduct ? editProdOffers : newProdOffers}
                          onChange={(e) => editingProduct ? setEditProdOffers(e.target.value) : setNewProdOffers(e.target.value)}
                          placeholder="Bank Offer: 5% Cashback&#10;Special Price: Extra ₹500 off"
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Specifications (JSON or Key:Value per line)</label>
                      <textarea 
                        rows="3"
                        value={editingProduct ? editProdSpecifications : newProdSpecifications}
                        onChange={(e) => editingProduct ? setEditProdSpecifications(e.target.value) : setNewProdSpecifications(e.target.value)}
                        placeholder='{"Brand": "Apple", "Color": "Red"} OR&#10;Brand: Apple&#10;Color: Red'
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Structured Attributes (Key: Value per line — used for consistent filtering)</label>
                      <textarea
                        rows="3"
                        value={editingProduct ? editProdAttributes : newProdAttributes}
                        onChange={(e) => editingProduct ? setEditProdAttributes(e.target.value) : setNewProdAttributes(e.target.value)}
                        placeholder={'Material: Cotton\nSize: M\nColor: Black'}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs font-mono"
                      />
                      <p className="text-[10px] text-slate-400">Unlike free-text specifications, these are exact key:value pairs buyers can filter by (e.g. Material = Cotton).</p>
                    </div>

                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Q&A Section (JSON array of {"{q, a}"})</label>
                      <textarea
                        rows="3"
                        value={editingProduct ? editProdQaSection : newProdQaSection}
                        onChange={(e) => editingProduct ? setEditProdQaSection(e.target.value) : setNewProdQaSection(e.target.value)}
                        placeholder='[{"q": "Is this original?", "a": "Yes"}]'
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs font-mono"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Color Variants (Name|Image URL, one per line)</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={colorVariantNameDraft}
                          onChange={(e) => setColorVariantNameDraft(e.target.value)}
                          placeholder="Color name, e.g. Black"
                          className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs"
                        />
                        <label className={`cursor-pointer font-black text-xs px-4 rounded-xl flex items-center justify-center transition-colors shrink-0 ${colorVariantNameDraft.trim() ? 'bg-slate-950 hover:bg-slate-900 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'}`}>
                          <span>Upload Image</span>
                          <input
                            type="file"
                            accept="image/*"
                            disabled={!colorVariantNameDraft.trim()}
                            onChange={(e) => {
                              const file = e.target.files[0];
                              if (!file) return;
                              if (file.size > 5 * 1024 * 1024) { showToast('Image must be under 5MB', 'error'); e.target.value = ''; return; }
                              const name = colorVariantNameDraft.trim();
                              const reader = new FileReader();
                              reader.onloadend = () => {
                                const newLine = `${name}|${reader.result}`;
                                const append = (prev) => (prev && prev.trim() ? `${prev}\n${newLine}` : newLine);
                                if (editingProduct) setEditProdColors(append(editProdColors));
                                else setNewProdColors(append(newProdColors));
                                setColorVariantNameDraft('');
                              };
                              reader.readAsDataURL(file);
                              e.target.value = '';
                            }}
                            className="hidden"
                          />
                        </label>
                      </div>
                      <p className="text-[10px] text-slate-400">Type a color name above, then upload its image — it's added as a new line below. You can also paste image URLs directly.</p>
                      <textarea
                        rows="3"
                        value={editingProduct ? editProdColors : newProdColors}
                        onChange={(e) => editingProduct ? setEditProdColors(e.target.value) : setNewProdColors(e.target.value)}
                        placeholder={'Black|https://example.com/black.jpg\nBlue|https://example.com/blue.jpg'}
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-xs font-mono"
                      />
                    </div>

                    <div className="flex gap-3 pt-2">
                      <button 
                        onClick={async () => {
                          const nameVal = editingProduct ? editProdName : newProdName;
                          const priceVal = editingProduct ? editProdPrice : newProdPrice;
                          
                          if (nameVal.trim() && priceVal) {
                            try {
                              const parseSpecs = (val) => {
                                if (!val) return [];
                                if (typeof val !== 'string') return val;
                                try { 
                                  const parsed = JSON.parse(val); 
                                  if (Array.isArray(parsed)) return parsed;
                                  return Object.entries(parsed).map(([name, value]) => ({name, value}));
                                } catch {
                                  return val.split('\n').filter(s => s.includes(':')).map(s => {
                                    const [k, ...v] = s.split(':');
                                    return { name: k.trim(), value: v.join(':').trim() };
                                  });
                                }
                              };
                              const parseAttrs = (val) => {
                                if (!val) return {};
                                if (typeof val !== 'string') return val;
                                return val.split('\n').filter(s => s.includes(':')).reduce((acc, s) => {
                                  const [k, ...v] = s.split(':');
                                  const key = k.trim();
                                  const value = v.join(':').trim();
                                  if (key && value) acc[key] = value;
                                  return acc;
                                }, {});
                              };
                              const parseQa = (val) => {
                                if (!val) return [];
                                if (typeof val !== 'string') return val;
                                try { return JSON.parse(val); } catch { return []; }
                              };
                              const parseColors = (val) => {
                                if (!val) return [];
                                if (typeof val !== 'string') return val;
                                return val.split('\n').filter(s => s.includes('|')).map(s => {
                                  const [name, ...img] = s.split('|');
                                  return { name: name.trim(), image: img.join('|').trim() };
                                }).filter(c => c.name && c.image);
                              };

                              if (editingProduct) {
                                // Update Product Details
                                await api.patch(`/ecommerce/products/${editingProduct.id}/`, {
                                  name: editProdName,
                                  category: editProdCategory,
                                  brand: editProdBrand,
                                  price: Number(editProdPrice),
                                  discount_price: editProdDiscountPrice ? Number(editProdDiscountPrice) : Number(editProdPrice),
                                  rating: Number(editProdRating),
                                  reviews_count: Number(editProdReviewsCount),
                                  description: editProdDescription,
                                  image: editProdImage,
                                  images: editProdImages,
                                  stock: Number(editProdStock),
                                  product_shipping_charge: Number(editProdShippingCharge) || 0,
                                  delivery: editProdDelivery,
                                  commission_rate: Number(editProdCommissionRate),
                                  link_discount_percent: Number(editProdLinkDiscount),
                                  seller_info: editProdSellerInfo,
                                  highlights: editProdHighlights.split('\n').filter(s=>s.trim()),
                                  offers: editProdOffers.split('\n').filter(s=>s.trim()),
                                  specifications: parseSpecs(editProdSpecifications),
                                  attributes: parseAttrs(editProdAttributes),
                                  qa_section: parseQa(editProdQaSection),
                                  colors: parseColors(editProdColors)
                                });
                                setEditingProduct(null);
                                setShowAddProductForm(false);
                              } else {
                                // Add Product Details
                                await api.post('/ecommerce/products/', {
                                  name: newProdName,
                                  category: newProdCategory,
                                  brand: newProdBrand,
                                  price: Number(newProdPrice),
                                  discount_price: newProdDiscountPrice ? Number(newProdDiscountPrice) : Number(newProdPrice),
                                  rating: Number(newProdRating),
                                  reviews_count: Number(newProdReviewsCount),
                                  description: newProdDescription || `Premium listed product: ${newProdName}`,
                                  image: newProdImage || '',
                                  images: newProdImages,
                                  stock: Number(newProdStock),
                                  product_shipping_charge: Number(newProdShippingCharge) || 0,
                                  delivery: newProdDelivery || 'Free delivery by Tomorrow',
                                  vendor: newProdVendor || null,
                                  return_policy: newProdReturnPolicy,
                                  commission_rate: Number(newProdCommissionRate),
                                  link_discount_percent: Number(newProdLinkDiscount),
                                  seller_info: newProdSellerInfo,
                                  highlights: newProdHighlights.split('\n').filter(s=>s.trim()),
                                  offers: newProdOffers.split('\n').filter(s=>s.trim()),
                                  specifications: parseSpecs(newProdSpecifications),
                                  attributes: parseAttrs(newProdAttributes),
                                  qa_section: parseQa(newProdQaSection),
                                  colors: parseColors(newProdColors)
                                });
                                // Clear Add Product form
                                setNewProdName('');
                                setNewProdPrice('');
                                setNewProdDiscountPrice('');
                                setNewProdDescription('');
                                setNewProdStock('10');
                                setNewProdRating('4.5');
                                setNewProdReviewsCount('10');
                                setNewProdCommissionRate('10');
                                setNewProdLinkDiscount('0');
                                setNewProdSellerInfo('');
                                setNewProdHighlights('');
                                setNewProdOffers('');
                                setNewProdSpecifications('');
                                setNewProdAttributes('');
                                setNewProdQaSection('');
                                setNewProdColors('');
                                setNewProdImages([]);
                              }
                              fetchSellerProducts();
                              fetchProducts();
                            } catch (err) {
                                console.error("Error saving product:", err);
                                let errorMsg = "Failed to save product details";
                                if (err.response && err.response.data) {
                                  errorMsg = typeof err.response.data === 'object'
                                    ? JSON.stringify(err.response.data)
                                    : err.response.data;
                                }
                                showToast(errorMsg);
                            }
                          }
                        }}
                        className="flex-1 bg-slate-950 hover:bg-slate-900 text-white font-black text-xs py-3 rounded-xl transition-colors"
                      >
                        {editingProduct ? 'Update Listing' : 'Publish Listing'}
                      </button>
                      
                      <button
                        onClick={() => { setEditingProduct(null); setShowAddProductForm(false); }}
                        className="px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 font-black text-xs py-3 rounded-xl transition-colors"
                      >
                        {editingProduct ? 'Cancel' : 'Close'}
                      </button>
                    </div>
                  </div>
                </div>
                )}

                {/* Products list */}
                <div className={`${(showAddProductForm || editingProduct) ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm`}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <h3 className="font-extrabold text-sm dark:text-white">Products</h3>
                      <span className="text-[10px] text-slate-400 font-semibold">Manage inventory, pricing and availability across your store</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => exportCatalogCsv(sellerProducts)}
                        className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-black px-3 py-1.5 rounded-xl transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" /> Export
                      </button>
                      <button
                        onClick={() => setShowBulkUpload(true)}
                        className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-black px-3 py-1.5 rounded-xl transition-colors"
                      >
                        <Upload className="w-3.5 h-3.5" /> Bulk Upload
                      </button>
                      {selectedCatalogIds.length === 0 && (
                        <button
                          onClick={() => { setEditingProduct(null); setShowAddProductForm(true); }}
                          className="flex items-center gap-1.5 bg-slate-950 hover:bg-slate-900 text-white text-[11px] font-black px-3 py-1.5 rounded-xl transition-colors"
                        >
                          <PlusCircle className="w-3.5 h-3.5" /> Add product
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 flex-1 max-w-[420px] justify-end">
                      <select
                        value={catalogVendorFilter || ''}
                        onChange={(e) => setCatalogVendorFilter(e.target.value)}
                        className="w-[40%] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-1.5 px-2 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                      >
                        <option value="">All Vendors</option>
                        {vendorsList.map(v => (
                          <option key={v.id} value={v.id}>{v.name}</option>
                        ))}
                      </select>
                      <div className="relative flex-1">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-400" />
                        <input
                          type="text"
                          placeholder="Search by product name or ID"
                          value={catalogSearch || ''}
                          onChange={(e) => setCatalogSearch(e.target.value)}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-1.5 pl-8 pr-3 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Status tabs */}
                  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide">
                    {[
                      { key: 'all', label: 'All' },
                      { key: 'Published', label: 'Active' },
                      { key: 'Draft', label: 'Drafts' },
                      { key: 'Inactive', label: 'Archived' },
                    ].map(tab => (
                      <button
                        key={tab.key}
                        onClick={() => setCatalogStatusFilter(tab.key)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${catalogStatusFilter === tab.key ? 'bg-slate-950 text-white dark:bg-white dark:text-slate-900' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  {(() => {
                    const filteredCatalog = [...sellerProducts]
                      .sort((a, b) => a.id - b.id)
                      .filter(p => !catalogSearch || p.name?.toLowerCase().includes(catalogSearch.toLowerCase()) || p.category?.toLowerCase().includes(catalogSearch.toLowerCase()) || String(p.id).includes(catalogSearch))
                      .filter(p => !catalogVendorFilter || String(p.vendor) === String(catalogVendorFilter))
                      .filter(p => catalogStatusFilter === 'all' || productDisplayStatus(p).label === catalogStatusFilter);

                    return (
                      <div className="space-y-3">
                        <div className="overflow-x-auto -mx-1">
                          <table className="w-full text-xs border-collapse min-w-[720px]">
                            <thead>
                              <tr className="text-left text-[10px] font-bold text-slate-400 uppercase tracking-wider border-b border-slate-100 dark:border-slate-800">
                                <th className="py-2.5 px-2 w-8">
                                  <input
                                    type="checkbox"
                                    checked={filteredCatalog.length > 0 && filteredCatalog.every(p => selectedCatalogIds.includes(p.id))}
                                    onChange={(e) => {
                                      const ids = filteredCatalog.map(p => p.id);
                                      setSelectedCatalogIds(prev => e.target.checked ? Array.from(new Set([...prev, ...ids])) : prev.filter(id => !ids.includes(id)));
                                    }}
                                    className="w-3.5 h-3.5 accent-orange-500"
                                  />
                                </th>
                                <th className="py-2.5 px-2">Product Name</th>
                                <th className="py-2.5 px-2">ID &amp; Create Date</th>
                                <th className="py-2.5 px-2">Price</th>
                                <th className="py-2.5 px-2">Stock</th>
                                <th className="py-2.5 px-2">Status</th>
                                <th className="py-2.5 px-2 text-right">Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {filteredCatalog.length === 0 ? (
                                <tr><td colSpan={7} className="text-center py-8 text-slate-400 font-semibold">No products found.</td></tr>
                              ) : (
                                filteredCatalog.map((p) => {
                                  const st = productDisplayStatus(p);
                                  return (
                                    <tr key={p.id} className={`border-b border-slate-50 dark:border-slate-800/60 ${p.is_active === false ? 'opacity-60' : ''} hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors`}>
                                      <td className="py-2.5 px-2">
                                        <input
                                          type="checkbox"
                                          checked={selectedCatalogIds.includes(p.id)}
                                          onChange={(e) => setSelectedCatalogIds(prev => e.target.checked ? [...prev, p.id] : prev.filter(id => id !== p.id))}
                                          className="w-3.5 h-3.5 accent-orange-500"
                                        />
                                      </td>
                                      <td className="py-2.5 px-2">
                                        <div className="flex items-center gap-2.5 min-w-[200px]">
                                          <div
                                            className="w-9 h-9 bg-slate-200 rounded-lg overflow-hidden shrink-0 flex items-center justify-center cursor-pointer hover:ring-2 hover:ring-orange-400 transition-all"
                                            onClick={() => setLightboxImage(p.image)}
                                          >
                                            <img loading="lazy" src={p.image} className="max-h-full object-cover" alt="prod" />
                                          </div>
                                          <div className="min-w-0">
                                            <h4
                                              onClick={() => handleEditProduct(p)}
                                              className="text-xs font-semibold text-slate-800 dark:text-white line-clamp-1 hover:text-orange-500 cursor-pointer transition-colors"
                                            >
                                              {p.name}
                                            </h4>
                                            <span className="text-[10px] text-slate-400 font-semibold">{p.brand || p.category}</span>
                                          </div>
                                        </div>
                                      </td>
                                      <td className="py-2.5 px-2 text-slate-500 dark:text-slate-400">
                                        <div className="font-bold text-slate-700 dark:text-slate-300">#{p.id}</div>
                                        <div className="text-[10px]">{p.created_at ? new Date(p.created_at).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—'}</div>
                                      </td>
                                      <td className="py-2.5 px-2">
                                        <div className="font-bold text-slate-800 dark:text-slate-200">₹{Number(p.price).toLocaleString()}</div>
                                        <div className="text-[10px] text-slate-400">Sell Price ₹{p.discountPrice.toLocaleString()}</div>
                                      </td>
                                      <td className="py-2.5 px-2 font-bold text-slate-700 dark:text-slate-300">{p.stock}</td>
                                      <td className="py-2.5 px-2">
                                        <span className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-bold ${st.cls}`}>
                                          <span className="w-1.5 h-1.5 rounded-full bg-current" /> {st.label}
                                        </span>
                                      </td>
                                      <td className="py-2.5 px-2">
                                        <div className="flex items-center justify-end gap-1.5">
                                          <button
                                            onClick={async () => {
                                              try {
                                                await api.post(`/ecommerce/products/${p.id}/toggle-active/`);
                                                fetchSellerProducts();
                                                fetchProducts();
                                              } catch (err) {
                                                console.error("Error toggling product visibility:", err);
                                                showToast("Failed to update listing visibility", 'error');
                                              }
                                            }}
                                            className={`p-1.5 rounded-lg border ${p.is_active === false ? 'text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/20 border-emerald-100 dark:border-emerald-900/30' : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-700/40 border-slate-200 dark:border-slate-700'}`}
                                            title={p.is_active === false ? 'Activate Listing (show to buyers)' : 'Deactivate Listing (hide from buyers, keep stock/history)'}
                                          >
                                            {p.is_active === false ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                                          </button>
                                          <button
                                            onClick={() => openMediaUpload(p)}
                                            className="p-1.5 text-violet-500 hover:bg-violet-50 dark:hover:bg-violet-950/20 rounded-lg border border-violet-100 dark:border-violet-900/30"
                                            title="Upload Media for Influencers"
                                          >
                                            <Film className="w-4 h-4" />
                                          </button>
                                          <button
                                            onClick={() => handleEditProduct(p)}
                                            className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-950/20 rounded-lg border border-blue-100 dark:border-blue-900/30"
                                            title="Edit Product"
                                          >
                                            <Edit className="w-4 h-4" />
                                          </button>
                                          <button
                                            onClick={() => setConfirmModal({
                                              title: 'Delete Listing',
                                              message: `Delete "${p.name}"? This can't be undone.`,
                                              confirmText: 'Delete',
                                              confirmColor: 'bg-rose-500 hover:bg-rose-600',
                                              onConfirm: async () => {
                                                setConfirmModal(null);
                                                try {
                                                  await api.delete(`/ecommerce/products/${p.id}/`);
                                                  fetchSellerProducts();
                                                  fetchProducts();
                                                } catch (err) {
                                                  console.error("Error deleting product:", err);
                                                  showToast(err.response?.data?.error || "Failed to delete product", 'error');
                                                }
                                              },
                                            })}
                                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-lg border border-rose-100 dark:border-rose-900/30"
                                            title="Delete Product"
                                          >
                                            <Trash2 className="w-4 h-4" />
                                          </button>
                                        </div>
                                      </td>
                                    </tr>
                                  );
                                })
                              )}
                            </tbody>
                          </table>
                        </div>

                        {selectedCatalogIds.length > 0 && (
                          <div className="sticky bottom-2 flex items-center gap-2 bg-slate-950 dark:bg-white text-white dark:text-slate-900 px-4 py-2.5 rounded-xl shadow-lg w-fit mx-auto">
                            <span className="text-xs font-bold">{selectedCatalogIds.length} Selected</span>
                            <button onClick={() => exportCatalogCsv(filteredCatalog.filter(p => selectedCatalogIds.includes(p.id)))} className="flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg hover:bg-white/10 dark:hover:bg-slate-900/10">
                              <Download className="w-3.5 h-3.5" /> Export
                            </button>
                            <button onClick={() => setBulkEditOpen(true)} className="flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg hover:bg-white/10 dark:hover:bg-slate-900/10">
                              <Edit className="w-3.5 h-3.5" /> Edit Info
                            </button>
                            <button
                              onClick={() => setConfirmModal({
                                title: 'Delete Listings',
                                message: `Delete ${selectedCatalogIds.length} selected listing(s)? This can't be undone.`,
                                confirmText: 'Delete',
                                confirmColor: 'bg-rose-500 hover:bg-rose-600',
                                onConfirm: async () => {
                                  setConfirmModal(null);
                                  const failures = [];
                                  for (const id of selectedCatalogIds) {
                                    try {
                                      await api.delete(`/ecommerce/products/${id}/`);
                                    } catch (err) {
                                      console.error('Delete failed', id, err);
                                      failures.push(err.response?.data?.error || `Product #${id} could not be deleted`);
                                    }
                                  }
                                  if (failures.length > 0) {
                                    showToast(`${failures.length} listing(s) could not be deleted: ${failures[0]}${failures.length > 1 ? ` (+${failures.length - 1} more)` : ''}`, 'error');
                                  }
                                  setSelectedCatalogIds([]);
                                  fetchSellerProducts();
                                  fetchProducts();
                                },
                              })}
                              className="flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg hover:bg-white/10 dark:hover:bg-slate-900/10"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Delete
                            </button>
                            <button onClick={() => setSelectedCatalogIds([])} className="p-1 rounded-lg hover:bg-white/10 dark:hover:bg-slate-900/10">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </div>

              </div>
              </div>
            )}

            {/* ORDERS MANAGEMENT */}
            
            {adminView === 'vendors' && (user?.is_staff || user?.user_type === 'admin') && (
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 shadow-sm border border-slate-100 dark:border-slate-800 mt-6">
                <VendorManagement />
              </div>
            )}

            {adminView === 'orders' && (
              <div className="space-y-6">
                {(() => {
                  const isAdminView = !!(user?.is_staff || user?.user_type === 'admin');
                  const myItemsOf = (o) => (o.items || []).filter(i => isAdminView || i.product_details?.seller === user?.id);
                  const visible = sellerOrders.filter(o => myItemsOf(o).length > 0);
                  const countOf = (key) => visible.filter(o => orderMatchesFilter(o, key)).length;
                  const PAGE_SIZE = 10;
                  const customerName = (o) => o.address_details?.name || o.user_username || 'Customer';

                  const q = orderSearch.trim().toLowerCase();
                  const rangeDays = { today: 1, '7': 7, '30': 30, '90': 90 }[orderDateRange];
                  const since = rangeDays ? Date.now() - rangeDays * 86400000 : 0;
                  const filtered = visible
                    .filter(o => orderMatchesFilter(o, orderFilter))
                    .filter(o => orderPayment === 'all' || (orderPayment === 'cod' ? o.payment_method === 'cod' : o.payment_method !== 'cod'))
                    .filter(o => !since || new Date(o.created_at).getTime() >= since)
                    .filter(o => !q || [o.order_id, customerName(o), o.address_details?.phone, ...myItemsOf(o).map(i => i.product_details?.name),
                      // admins can also search by vendor / store
                      ...(isAdminView ? myItemsOf(o).flatMap(i => [i.product_details?.vendor_details?.name, i.product_details?.seller_store_name]) : [])]
                      .some(v => String(v || '').toLowerCase().includes(q)));
                  const amountOf = (o) => (isAdminView ? Number(o.final_amount) : myItemsOf(o).reduce((t, i) => t + Number(i.price) * i.quantity, 0));
                  const sorted = [...filtered].sort((a, b) => {
                    if (orderSort === 'oldest') return new Date(a.created_at) - new Date(b.created_at);
                    if (orderSort === 'high') return amountOf(b) - amountOf(a);
                    if (orderSort === 'low') return amountOf(a) - amountOf(b);
                    const byNew = new Date(b.created_at) - new Date(a.created_at);
                    if (orderSort === 'newest') return byNew;
                    return ((b.status === 'return_requested') - (a.status === 'return_requested')) || byNew;
                  });
                  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
                  const page = Math.min(orderPage, totalPages);
                  const pageItems = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
                  const from = sorted.length === 0 ? 0 : (page - 1) * PAGE_SIZE + 1;
                  const to = Math.min(page * PAGE_SIZE, sorted.length);
                  const filtersActive = orderFilter !== 'all' || orderSearch || orderDateRange !== 'all' || orderPayment !== 'all' || orderSort !== 'priority';
                  const resetFilters = () => { setOrderFilter('all'); setOrderSearch(''); setOrderDateRange('all'); setOrderPayment('all'); setOrderSort('priority'); setOrderPage(1); };
                  const pick = (setter) => (e) => { setter(e.target.value); setOrderPage(1); };

                  const pageNums = [];
                  let lastP = 0;
                  for (let p = 1; p <= totalPages; p++) {
                    if (p === 1 || p === totalPages || Math.abs(p - page) <= 1) {
                      if (lastP && p - lastP > 1) pageNums.push('gap' + p);
                      pageNums.push(p);
                      lastP = p;
                    }
                  }

                  const exportCsv = () => {
                    const esc = (v) => '"' + String(v === null || v === undefined ? '' : v).replace(/"/g, '""') + '"';
                    const head = ['Order ID', 'Date', 'Customer', 'Phone', 'Items', 'Amount', 'Payment', 'Status'];
                    const lines = sorted.map(o => [
                      o.order_id, new Date(o.created_at).toLocaleString('en-IN'), customerName(o), o.address_details?.phone || '',
                      myItemsOf(o).map(i => `${i.product_details?.name} x${i.quantity}`).join('; '),
                      amountOf(o), o.payment_method === 'cod' ? 'COD' : (o.payment_status === 'completed' ? 'Paid online' : 'Payment pending'), o.status,
                    ].map(esc).join(','));
                    const blob = new Blob(['﻿' + [head.map(esc).join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
                    const url = URL.createObjectURL(blob);
                    const link = document.createElement('a');
                    link.href = url;
                    link.download = `collabo-orders-${new Date().toISOString().slice(0, 10)}.csv`;
                    link.click();
                    URL.revokeObjectURL(url);
                  };

                  const statusPill = (st) => {
                    const map = {
                      delivered: ['bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300', 'bg-emerald-500'],
                      shipped: ['bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-300', 'bg-blue-500'],
                      cancelled: ['bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-300', 'bg-rose-500'],
                      return_requested: ['bg-red-600 text-white', 'bg-white'],
                      returned: ['bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', 'bg-slate-500'],
                      refunded: ['bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', 'bg-slate-500'],
                      return_rejected: ['bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300', 'bg-slate-500'],
                    };
                    const [cls, dot] = map[st] || ['bg-orange-50 text-orange-700 dark:bg-orange-950/30 dark:text-orange-300', 'bg-orange-500'];
                    const label = { return_requested: 'Return requested', returned: 'Return approved', return_rejected: 'Return rejected' }[st] || String(st).replace(/_/g, ' ');
                    return (
                      <span className={`inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full capitalize whitespace-nowrap ${cls}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${dot}`}></span>{label}
                      </span>
                    );
                  };

                  const statCards = [
                    { key: 'all', label: 'Total orders', n: visible.length, icon: <Package className="w-4 h-4" />, box: '', ic: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
                    { key: 'new', label: 'To ship', n: countOf('new'), icon: <Truck className="w-4 h-4" />, box: '', ic: 'bg-orange-50 text-orange-500 dark:bg-orange-900/30 dark:text-orange-300', action: true },
                    { key: 'returns', label: 'Return requests', n: countOf('returns'), icon: <span className="text-sm font-black leading-none">↩</span>, box: '', ic: 'bg-red-50 text-red-500 dark:bg-red-900/30 dark:text-red-300', action: true },
                    { key: 'cancelled', label: 'Cancelled', n: countOf('cancelled'), icon: <X className="w-4 h-4" />, box: '', ic: 'bg-rose-50 text-rose-500 dark:bg-rose-900/30 dark:text-rose-300' },
                  ];
                  // Red blinking dot = something is waiting for action; steady green dot = nothing pending.
                  const actionDot = (n, onColour) => (n > 0
                    ? (
                      <span className="relative flex h-1.5 w-1.5 shrink-0" title="Needs action">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"></span>
                        <span className={`relative inline-flex rounded-full h-1.5 w-1.5 bg-red-500 ${onColour ? 'ring-1 ring-white' : ''}`}></span>
                      </span>
                    )
                    : <span className={`inline-flex rounded-full h-1.5 w-1.5 shrink-0 bg-emerald-500 ${onColour ? 'ring-1 ring-white' : ''}`} title="All clear"></span>);
                  const inputCls = 'w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-orange-400/50';
                  const COLS = 'md:grid-cols-[1.1fr_0.95fr_1.35fr_1.6fr_1fr_1.15fr_108px]';

                  return (
                    <>
                      {/* Title */}
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <h3 className="font-extrabold text-lg dark:text-white">Order Management</h3>
                        </div>
                        <button onClick={exportCsv} disabled={sorted.length === 0} className="inline-flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-extrabold px-4 py-2.5 rounded-xl transition-colors">
                          <Download className="w-4 h-4" /> Export orders (CSV)
                        </button>
                      </div>

                      {/* Summary cards (click to filter) */}
                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                        {statCards.map(c => (
                          <button key={c.key} onClick={() => { setOrderFilter(c.key); setOrderPage(1); }} className={`text-left rounded-xl border bg-white dark:bg-slate-900 px-3 py-2 flex items-center gap-2.5 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 ${orderFilter === c.key ? 'border-orange-400' : 'border-slate-200/70 dark:border-slate-800'}`}>
                            <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${c.ic}`}>{c.icon}</span>
                            <span className="min-w-0">
                              <span className="block text-[10px] font-bold text-slate-500 dark:text-slate-400 leading-none mb-0.5">{c.label}</span>
                              <span className="flex items-center gap-2">
                                <span className="text-base font-black text-slate-900 dark:text-white leading-tight">{c.n}</span>
                                {c.action && actionDot(c.n)}
                              </span>
                            </span>
                          </button>
                        ))}
                      </div>

                      {/* Status tabs with counts */}
                      <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl p-1.5 flex gap-1 overflow-x-auto">
                        {ORDER_FILTERS.map(f => {
                          const n = countOf(f.key);
                          const active = orderFilter === f.key;
                          return (
                            <button
                              key={f.key}
                              onClick={() => { setOrderFilter(f.key); setOrderPage(1); }}
                              className={`shrink-0 inline-flex items-center gap-2 text-xs font-extrabold px-4 py-2 rounded-xl transition-colors ${active ? 'bg-orange-500 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                            >
                              {f.action && actionDot(n, active)}
                              {f.label}
                              <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${active ? 'bg-white/25' : f.action && n > 0 ? 'bg-red-100 text-red-700' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>{n}</span>
                            </button>
                          );
                        })}
                      </div>

                      {/* Search + filters */}
                      <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl p-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[2fr_1fr_1fr_1fr_auto] gap-3 items-end">
                        <label className="space-y-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Search</span>
                          <span className="relative block">
                            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                            <input value={orderSearch} onChange={pick(setOrderSearch)} placeholder={isAdminView ? "Order ID, customer, phone, product, vendor..." : "Order ID, customer, phone, product..."} className={`${inputCls} pl-9`} />
                          </span>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Date range</span>
                          <select value={orderDateRange} onChange={pick(setOrderDateRange)} className={inputCls}>
                            <option value="all">All time</option>
                            <option value="today">Last 24 hours</option>
                            <option value="7">Last 7 days</option>
                            <option value="30">Last 30 days</option>
                            <option value="90">Last 90 days</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Payment</span>
                          <select value={orderPayment} onChange={pick(setOrderPayment)} className={inputCls}>
                            <option value="all">All methods</option>
                            <option value="cod">Cash on delivery</option>
                            <option value="online">Paid online</option>
                          </select>
                        </label>
                        <label className="space-y-1">
                          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400">Sort by</span>
                          <select value={orderSort} onChange={pick(setOrderSort)} className={inputCls}>
                            <option value="priority">Needs action first</option>
                            <option value="newest">Newest first</option>
                            <option value="oldest">Oldest first</option>
                            <option value="high">Amount: high to low</option>
                            <option value="low">Amount: low to high</option>
                          </select>
                        </label>
                        <button onClick={resetFilters} disabled={!filtersActive} className="text-xs font-extrabold px-4 py-2.5 rounded-xl border border-orange-300 text-orange-600 hover:bg-orange-50 dark:hover:bg-orange-950/20 disabled:opacity-40 disabled:cursor-default transition-colors">Reset</button>
                      </div>

                      {/* Orders table */}
                      {visible.length === 0 ? (
                        <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-12 rounded-[32px] text-center max-w-sm mx-auto space-y-4 shadow-sm">
                          <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto text-slate-400">
                            <Package className="w-6 h-6" />
                          </div>
                          <h3 className="font-extrabold text-base dark:text-white">No Orders Received</h3>
                          <p className="text-slate-500 text-xs font-medium leading-relaxed">When clients purchase your products, they will appear here.</p>
                        </div>
                      ) : (
                      <div className="bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800 rounded-2xl overflow-hidden">
                        <div className={`hidden md:grid ${COLS} gap-3 px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200/70 dark:border-slate-800 text-[10px] font-black uppercase tracking-wider text-slate-500`}>
                          <span>Order</span><span>Date &amp; time</span><span>Customer</span><span>Items</span><span>{isAdminView ? 'Amount' : 'Your payout'}</span><span>Status</span><span></span>
                        </div>
                        {pageItems.length === 0 ? (
                          <div className="py-14 text-center space-y-2">
                            <p className="text-sm font-extrabold text-slate-700 dark:text-slate-200">No orders match these filters</p>
                            <button onClick={resetFilters} className="text-xs font-extrabold text-orange-600 hover:underline">Clear filters</button>
                          </div>
                        ) : pageItems.map((ord) => {
                      const isAdmin = isAdminView;
                      const myItems = myItemsOf(ord);
                      // Admin-only: which vendor (supplier) each item comes from; falls
                      // back to the selling store when the product has no vendor set.
                      const sourceOf = (it) => {
                        const v = it.product_details?.vendor_details?.name;
                        if (v) return { label: 'Vendor', name: v };
                        const st = it.product_details?.seller_store_name || it.product_details?.seller_username;
                        return st ? { label: 'Store', name: st } : null;
                      };
                      const orderSources = isAdmin ? [...new Set(myItems.map(it => sourceOf(it)?.name).filter(Boolean))] : [];
                      const sellerSubtotal = myItems.reduce((sum, item) => sum + (Number(item.price) * item.quantity), 0);
                      const orderDate = new Date(ord.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                      const isOpen = !!expandedOrders[ord.id];
                      const toggle = () => setExpandedOrders(prev => ({ ...prev, [ord.id]: !prev[ord.id] }));
                      const name = customerName(ord);
                      const isReturn = ord.status === 'return_requested';

                      return (
                        <div key={ord.id} className={`border-b border-slate-100 dark:border-slate-800 last:border-b-0 ${isReturn ? 'bg-red-50/60 dark:bg-red-950/10 border-l-4 border-l-red-500' : ''}`}>
                          <div
                            role="button"
                            tabIndex={0}
                            aria-expanded={isOpen}
                            onClick={toggle}
                            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } }}
                            className={`grid grid-cols-1 ${COLS} gap-x-3 gap-y-3 items-center px-5 py-4 cursor-pointer select-none transition-colors ${isOpen ? 'bg-orange-50/40 dark:bg-slate-800/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'}`}
                          >
                            {/* Order */}
                            <div className="min-w-0">
                              <p className="font-mono text-xs font-semibold tracking-tight text-slate-700 dark:text-slate-200 truncate">{ord.order_id}</p>
                            </div>
                            {/* Date */}
                            <div className="text-xs font-semibold text-slate-600 dark:text-slate-300 leading-snug">
                              <p>{new Date(ord.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                              <p className="text-slate-400">{new Date(ord.created_at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</p>
                            </div>
                            {/* Customer */}
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span className="w-9 h-9 rounded-full bg-orange-100 dark:bg-orange-900/30 text-orange-700 dark:text-orange-300 font-black text-sm flex items-center justify-center shrink-0">{String(name).charAt(0).toUpperCase()}</span>
                              <span className="min-w-0">
                                <span className="block text-xs font-extrabold text-slate-800 dark:text-white truncate">{name}</span>
                                <span className="block text-[11px] font-medium text-slate-400 truncate">{ord.address_details?.phone || ord.user_username || ''}</span>
                              </span>
                            </div>
                            {/* Items */}
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="flex -space-x-2 shrink-0">
                                {myItems.slice(0, 2).map((it, k) => (
                                  <span key={k} className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 border-2 border-white dark:border-slate-900 overflow-hidden flex items-center justify-center">
                                    <img loading="lazy" src={it.product_details?.image} alt="" className="w-full h-full object-cover" />
                                  </span>
                                ))}
                              </div>
                              <span className="min-w-0">
                                <span className="block text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{myItems[0]?.product_details?.name}</span>
                                <span className="block text-[11px] font-medium text-slate-400">{myItems.length > 1 ? `+${myItems.length - 1} more` : `Qty ${myItems[0]?.quantity}`}</span>
                                {isAdmin && orderSources.length > 0 && (
                                  <span className="mt-1 inline-flex max-w-full items-center gap-1 px-1.5 py-0.5 rounded-md bg-violet-50 dark:bg-violet-900/30 text-violet-700 dark:text-violet-300 text-[10px] font-bold" title={orderSources.join(', ')}>
                                    <Store className="w-3 h-3 shrink-0" />
                                    <span className="truncate">{sourceOf(myItems[0])?.label}: {orderSources[0]}{orderSources.length > 1 ? ` +${orderSources.length - 1}` : ''}</span>
                                  </span>
                                )}
                              </span>
                            </div>
                            {/* Amount */}
                            <div className="leading-snug">
                              <p className="font-black text-sm text-slate-900 dark:text-white">₹{(isAdminView ? Number(ord.final_amount) : sellerSubtotal).toLocaleString()}</p>
                              {ord.payment_method === 'cod'
                                ? <p className="text-[11px] font-bold text-amber-600 flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>COD</p>
                                : ord.payment_status === 'completed'
                                  ? <p className="text-[11px] font-bold text-emerald-600 flex items-center gap-1"><CheckCircle2 className="w-3 h-3" />Paid online</p>
                                  : <p className="text-[11px] font-bold text-orange-600">Payment pending</p>}
                            </div>
                            {/* Status */}
                            <div className="space-y-1">
                              {statusPill(ord.status)}
                              {isReturn && ord.return_reason && <p className="text-[10px] font-bold text-red-600 dark:text-red-400 line-clamp-2">↩ {ord.return_reason}</p>}
                            </div>
                            <div className="md:justify-self-end">
                              <span className="inline-flex items-center gap-1 text-[10px] font-extrabold text-orange-600 border border-orange-200 dark:border-orange-900/50 rounded-full px-2.5 py-1 whitespace-nowrap hover:bg-orange-50 dark:hover:bg-orange-950/20 transition-colors">
                                {isOpen ? 'Hide details' : 'View details'} <ChevronDown className={`w-3 h-3 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                              </span>
                            </div>
                          </div>

                          {isOpen && (
                          <div className="space-y-4 px-5 pb-5 pt-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60">
                          {/* Order Items */}
                          <div className="space-y-3">
                            {myItems.map((item, itemIdx) => (
                              <div key={itemIdx} className="flex items-center gap-3">
                                <div className="w-12 h-12 bg-slate-100 dark:bg-slate-800 rounded-xl overflow-hidden shrink-0 flex items-center justify-center border border-slate-100 dark:border-slate-700/50">
                                  <img loading="lazy" src={item.product_details?.image} className="max-h-full object-cover" alt="item" />
                                </div>
                                <div className="space-y-0.5 font-bold">
                                  <h4 className="font-extrabold text-slate-800 dark:text-white line-clamp-1 text-xs">{item.product_details?.name}</h4>
                                  <span className="text-[10px] text-slate-400 font-semibold">Qty: {item.quantity} • Unit Price: ₹{Number(item.price).toLocaleString()}</span>
                                  {isAdmin && sourceOf(item) && (
                                    <span className="flex items-center gap-1 text-[10px] font-bold text-violet-700 dark:text-violet-300">
                                      <Store className="w-3 h-3" /> {sourceOf(item).label}: {sourceOf(item).name}
                                    </span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Shipping Details */}
                          <div className="bg-slate-50 dark:bg-slate-800/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-700/30 text-xs font-semibold text-slate-600 dark:text-slate-350 space-y-1">
                            <h5 className="font-black text-[10px] text-slate-400 uppercase tracking-widest flex items-center gap-1.5 font-extrabold">
                              <MapPin className="w-3.5 h-3.5 text-orange-500" />
                              <span>Shipping Destination</span>
                            </h5>
                            <p className="font-bold dark:text-white">{ord.address_details?.name} ({ord.address_details?.phone})</p>
                            <p>{ord.address_details?.street_address}</p>
                            <p>{ord.address_details?.city}{ord.address_details?.district ? `, ${ord.address_details.district}` : ''}, {ord.address_details?.state} - {ord.address_details?.postal_code}</p>
                          </div>

                          {/* Cancellation Details — shown to seller/admin when order is cancelled */}
                          {ord.status === 'cancelled' && ord.cancel_reason && (
                            <div className="bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-800/50 rounded-2xl p-4 space-y-2">
                              <h5 className="text-[10px] font-black text-rose-600 dark:text-rose-400 uppercase tracking-widest flex items-center gap-1.5">
                                <span>🚫</span> Cancellation Details
                              </h5>
                              <div className="space-y-1.5 text-xs">
                                <div className="flex items-start gap-2">
                                  <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wide shrink-0 pt-0.5">Reason:</span>
                                  <span className="font-bold text-slate-800 dark:text-white">{ord.cancel_reason}</span>
                                </div>
                                {ord.cancel_comment && ord.cancel_comment !== ord.cancel_reason && (
                                  <div className="flex items-start gap-2">
                                    <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wide shrink-0 pt-0.5">Details:</span>
                                    <span className="font-semibold text-slate-600 dark:text-slate-300">{ord.cancel_comment}</span>
                                  </div>
                                )}
                                {ord.cancelled_at && (
                                  <div className="flex items-start gap-2">
                                    <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wide shrink-0 pt-0.5">Cancelled at:</span>
                                    <span className="font-semibold text-slate-600 dark:text-slate-300">{new Date(ord.cancelled_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                  </div>
                                )}
                                {Array.isArray(ord.cancel_attachments) && ord.cancel_attachments.length > 0 && (
                                  <div className="space-y-1 pt-1">
                                    <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wide">Attachments ({ord.cancel_attachments.length}):</span>
                                    <div className="flex flex-wrap gap-2 pt-1">
                                      {ord.cancel_attachments.map((url, ai) => {
                                        const fullUrl = url.startsWith('http') ? url : `${window.location.origin}${url}`;
                                        const isVideo = typeof url === 'string' && (url.endsWith('.mp4') || url.endsWith('.mov') || url.endsWith('.webm'));
                                        return (
                                          <a key={ai} href={fullUrl} target="_blank" rel="noopener noreferrer"
                                            className="flex items-center gap-1.5 bg-white dark:bg-slate-800 border border-rose-200 dark:border-rose-800/50 rounded-xl px-3 py-1.5 text-[10px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-900/20 transition-colors">
                                            {isVideo ? '🎥' : '🖼️'} View {isVideo ? 'Video' : 'Image'} {ai + 1}
                                          </a>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}

                          {/* Return Details: shown to seller/admin once a customer has asked to return the order */}
                          {ord.return_reason && ['return_requested', 'returned', 'refunded', 'return_rejected'].includes(ord.status) && (
                            <div className="bg-orange-50 dark:bg-orange-950/20 border border-orange-200 dark:border-orange-800/50 rounded-2xl p-4 space-y-2">
                              <h5 className="text-[10px] font-black text-orange-600 dark:text-orange-400 uppercase tracking-widest flex items-center gap-1.5">
                                <span>↩</span> Return Details
                              </h5>
                              <div className="space-y-1.5 text-xs">
                                <div className="flex items-start gap-2">
                                  <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wide shrink-0 pt-0.5">Reason:</span>
                                  <span className="font-bold text-slate-800 dark:text-white">{ord.return_reason}</span>
                                </div>
                                {ord.return_comment && ord.return_comment !== ord.return_reason && (
                                  <div className="flex items-start gap-2">
                                    <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wide shrink-0 pt-0.5">Details:</span>
                                    <span className="font-semibold text-slate-600 dark:text-slate-300 whitespace-pre-line">{ord.return_comment}</span>
                                  </div>
                                )}
                                {ord.return_requested_at && (
                                  <div className="flex items-start gap-2">
                                    <span className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wide shrink-0 pt-0.5">Requested at:</span>
                                    <span className="font-semibold text-slate-600 dark:text-slate-300">{new Date(ord.return_requested_at).toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                                  </div>
                                )}
                              </div>
                              {ord.status === 'return_requested' && (
                                <div className="flex flex-wrap items-center gap-2 pt-2">
                                  <button onClick={() => updateOrderStatus(ord.id, 'returned')} className="bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-[10px] uppercase tracking-wider px-4 py-2 rounded-xl shadow-sm transition-colors">Approve Return</button>
                                  <button onClick={() => rejectReturn(ord.id)} className="bg-red-500 hover:bg-red-600 text-white font-extrabold text-[10px] uppercase tracking-wider px-4 py-2 rounded-xl shadow-sm transition-colors">Reject Return</button>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Status Management Actions */}
                          <div className="space-y-3 pt-2">
                            <div className="flex flex-wrap items-center gap-3">
                              <div className="flex items-center gap-2">
                                <span className="text-[10px] text-slate-450 font-black uppercase tracking-wider">Update Status:</span>
                                <select
                                  value={ord.status}
                                  onChange={(e) => (e.target.value === 'return_rejected' ? rejectReturn(ord.id) : updateOrderStatus(ord.id, e.target.value))}
                                  className="bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-750 rounded-xl py-1.5 px-3 text-xs font-bold text-slate-750 dark:text-white focus:outline-none"
                                >
                                  <option value="pending">Pending</option>
                                  <option value="processing">Processing</option>
                                  <option value="shipped">Shipped</option>
                                  <option value="delivered">Delivered</option>
                                  <option value="cancelled">Cancelled</option>
                                  <option value="return_requested">Return Requested</option>
                                  <option value="returned">Return Approved</option>
                                  <option value="return_rejected">Return Rejected</option>
                                  <option value="refunded">Refunded</option>
                                </select>
                              </div>

                              <div className="flex items-center gap-2">
                                {ord.status === 'processing' && (
                                  <button
                                    onClick={() => {
                                      const tracking = prompt('Enter tracking number (optional):');
                                      const provider = prompt('Enter shipping provider (e.g. Delhivery, BlueDart, Shiprocket):');
                                      updateOrderStatus(ord.id, 'shipped', tracking || '', provider || '');
                                    }}
                                    className="bg-blue-500 hover:bg-blue-600 text-white font-extrabold text-[10px] uppercase tracking-wider px-4 py-2 rounded-xl shadow-sm transition-all flex items-center gap-1.5"
                                  >
                                    <Truck className="w-3.5 h-3.5" /> Mark as Shipped
                                  </button>
                                )}
                                {ord.status === 'shipped' && (
                                  <button
                                    onClick={() => updateOrderStatus(ord.id, 'delivered')}
                                    className="bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-[10px] uppercase tracking-wider px-4 py-2 rounded-xl shadow-sm transition-all flex items-center gap-1.5"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" /> Mark as Delivered
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Tracking info display */}
                            {(ord.tracking_number || ord.shipping_provider) && (
                              <div className="flex items-center gap-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-xl px-4 py-2">
                                <Truck className="w-4 h-4 text-blue-500 flex-shrink-0" />
                                <div className="text-xs">
                                  {ord.shipping_provider && <span className="font-black text-blue-700 dark:text-blue-300">{ord.shipping_provider}</span>}
                                  {ord.tracking_number && <span className="ml-2 font-semibold text-slate-600 dark:text-slate-400">Tracking: {ord.tracking_number}</span>}
                                </div>
                              </div>
                            )}
                          </div>
                          </div>
                          )}
                        </div>
                      );
                        })}
                        {/* Footer: count + pagination */}
                        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-5 py-3 bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200/70 dark:border-slate-800">
                          <p className="text-xs font-semibold text-slate-500">Showing {from}&ndash;{to} of {sorted.length} order{sorted.length === 1 ? '' : 's'}</p>
                          {totalPages > 1 && (
                            <div className="flex items-center gap-1">
                              <button onClick={() => setOrderPage(Math.max(1, page - 1))} disabled={page === 1} className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 disabled:opacity-30"><ChevronLeft className="w-4 h-4" /></button>
                              {pageNums.map(p => typeof p === 'string'
                                ? <span key={p} className="px-1 text-slate-400">&hellip;</span>
                                : <button key={p} onClick={() => setOrderPage(p)} className={`w-8 h-8 rounded-lg text-xs font-extrabold ${p === page ? 'bg-orange-500 text-white' : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}>{p}</button>)}
                              <button onClick={() => setOrderPage(Math.min(totalPages, page + 1))} disabled={page === totalPages} className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 disabled:opacity-30"><ChevronRight className="w-4 h-4" /></button>
                            </div>
                          )}
                        </div>
                      </div>
                      )}
                    </>
                  );
                })()}
              </div>
            )}

            {/* CATEGORIES MANAGEMENT */}
            {adminView === 'categories' && (user?.is_staff || user?.user_type === 'admin') && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 animate-fadeIn">
                {/* Add category */}
                <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                  <h3 className="font-black text-xs uppercase tracking-wider dark:text-white flex items-center gap-2">
                    <PlusCircle className="w-4 h-4 text-orange-500" />
                    <span>Create Category</span>
                  </h3>
                  <div className="space-y-3 text-xs">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Category Name</label>
                      <input
                        type="text"
                        value={newCatName}
                        onChange={(e) => {
                          const name = e.target.value;
                          setNewCatName(name);
                          if (!newCatIconEditedRef.current) setNewCatIcon(guessCategoryIcon(name));
                        }}
                        placeholder="e.g. Health & Fitness"
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Icon / Emoji <span className="font-semibold text-slate-400">(auto-suggested, or type your own)</span></label>
                      <input
                        type="text"
                        value={newCatIcon}
                        onChange={(e) => { newCatIconEditedRef.current = true; setNewCatIcon(e.target.value); }}
                        placeholder="e.g. 🧘"
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Or upload an image <span className="font-semibold text-slate-400">(optional, replaces the emoji)</span></label>
                      <div className="flex items-center gap-3">
                        <label className="flex-1 cursor-pointer text-center bg-slate-50 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 hover:border-orange-400 rounded-xl py-2.5 px-3 font-bold text-slate-500 dark:text-slate-300 transition-colors">
                          {newCatImage ? 'Change image' : 'Choose image'}
                          <input type="file" accept="image/*" className="hidden" onChange={async (e) => { const d = await pickCategoryImage(e.target.files[0]); e.target.value = ''; if (d) setNewCatImage(d); }} />
                        </label>
                        {newCatImage && (
                          <div className="relative">
                            <img src={newCatImage} alt="Category preview" className="w-11 h-11 rounded-xl object-contain bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700" />
                            <button type="button" onClick={() => setNewCatImage('')} title="Remove image" className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-500 text-white flex items-center justify-center"><X className="w-3 h-3" /></button>
                          </div>
                        )}
                      </div>
                    </div>
                    <button 
                      onClick={async () => {
                        if (newCatName.trim()) {
                          try {
                            await api.post('/ecommerce/categories/', {
                              name: newCatName,
                              icon: newCatIcon
                            });
                            if (newCatImage) {
                              try { await saveCategoryImage(newCatName.trim(), newCatImage); }
                              catch (imgErr) { console.error('Category image save failed:', imgErr); showToast('Category added, but the image could not be saved', 'error'); }
                            }
                            setNewCatName('');
                            setNewCatIcon('📦');
                            setNewCatImage('');
                            newCatIconEditedRef.current = false;
                            fetchCategoriesAndBrands();
                          } catch (err) {
                            console.error("Error creating category:", err);
                            const data = err.response?.data;
                            const msg = data && typeof data === 'object'
                              ? Object.values(data).flat().join(' ')
                              : null;
                            showToast(msg || "Failed to add category", 'error');
                          }
                        }
                      }}
                      className="w-full bg-slate-950 hover:bg-slate-900 text-white font-black text-xs py-3 rounded-xl transition-colors mt-2"
                    >
                      Save Category
                    </button>
                  </div>
                </div>

                {/* Categories List */}
                <div className="lg:col-span-8 bg-white dark:bg-slate-905 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                  <h3 className="font-extrabold text-sm dark:text-white">Active Product Categories</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[400px] overflow-y-auto pr-1">
                    {categoriesList.length === 0 ? (
                      <p className="text-xs text-slate-500 font-semibold text-center col-span-2 py-4">No categories found.</p>
                    ) : (
                      categoriesList.map((cat, idx) => (
                        <div key={idx} className="p-3.5 bg-slate-50 dark:bg-slate-800/60 rounded-2xl flex items-center justify-between border border-slate-100 dark:border-slate-700/50 text-xs">
                          <div className="flex items-center gap-3 font-bold">
                            {storeSettings.category_images?.[cat.name]
                              ? <img src={storeSettings.category_images[cat.name]} alt={cat.name} className="w-8 h-8 object-contain" />
                              : <span className="text-2xl">{cat.icon}</span>}
                            <span className="dark:text-white">{cat.name}</span>
                          </div>
                          <div className="flex items-center gap-1.5">
                          <div className="flex flex-col -my-1">
                            <button
                              title="Move up"
                              disabled={idx === 0}
                              onClick={async () => {
                                const reordered = [...categoriesList];
                                [reordered[idx - 1], reordered[idx]] = [reordered[idx], reordered[idx - 1]];
                                setCategoriesList(reordered);
                                try { await api.post('/ecommerce/categories/reorder/', { ids: reordered.map(c => c.id) }); }
                                catch (err) { console.error(err); showToast('Failed to save order', 'error'); fetchCategoriesAndBrands(); }
                              }}
                              className="p-0.5 text-slate-400 hover:text-orange-500 disabled:opacity-20 disabled:cursor-not-allowed"
                            >
                              <ChevronUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              title="Move down"
                              disabled={idx === categoriesList.length - 1}
                              onClick={async () => {
                                const reordered = [...categoriesList];
                                [reordered[idx], reordered[idx + 1]] = [reordered[idx + 1], reordered[idx]];
                                setCategoriesList(reordered);
                                try { await api.post('/ecommerce/categories/reorder/', { ids: reordered.map(c => c.id) }); }
                                catch (err) { console.error(err); showToast('Failed to save order', 'error'); fetchCategoriesAndBrands(); }
                              }}
                              className="p-0.5 text-slate-400 hover:text-orange-500 disabled:opacity-20 disabled:cursor-not-allowed"
                            >
                              <ChevronDown className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <label title="Upload image" className="cursor-pointer p-1.5 text-slate-500 hover:text-orange-500 hover:bg-orange-50 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700">
                            <Upload className="w-4 h-4" />
                            <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                              const d = await pickCategoryImage(e.target.files[0]); e.target.value = '';
                              if (!d) return;
                              try { await saveCategoryImage(cat.name, d); showToast('Category image updated'); }
                              catch (err) { console.error(err); showToast('Failed to save image', 'error'); }
                            }} />
                          </label>
                          {storeSettings.category_images?.[cat.name] && (
                            <button title="Remove image" onClick={async () => {
                              try { await saveCategoryImage(cat.name, ''); showToast('Category image removed'); }
                              catch (err) { console.error(err); showToast('Failed to remove image', 'error'); }
                            }} className="p-1.5 text-slate-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-slate-700 rounded-lg border border-slate-200 dark:border-slate-700">
                              <X className="w-4 h-4" />
                            </button>
                          )}
                          <button 
                            onClick={async () => {
                              if (window.confirm(`Are you sure you want to delete category "${cat.name}"?`)) {
                                try {
                                  await api.delete(`/ecommerce/categories/${cat.id}/`);
                                  fetchCategoriesAndBrands();
                                } catch (err) {
                                  console.error("Error deleting category:", err);
                                  showToast("Failed to delete category", 'error');
                                }
                              }
                            }}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-lg border border-rose-100 dark:border-rose-900/30"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* BRANDS MANAGEMENT */}
            {adminView === 'brands' && (user?.is_staff || user?.user_type === 'admin') && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 animate-fadeIn">
                {/* Add brand */}
                <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                  <h3 className="font-black text-xs uppercase tracking-wider dark:text-white flex items-center gap-2">
                    <PlusCircle className="w-4 h-4 text-orange-500" />
                    <span>Create Brand</span>
                  </h3>
                  <div className="space-y-3 text-xs">
                    <div className="space-y-1">
                      <label className="font-bold text-slate-450 dark:text-slate-400">Brand Name</label>
                      <input 
                        type="text" 
                        value={newBrandName}
                        onChange={(e) => setNewBrandName(e.target.value)}
                        placeholder="e.g. ZenFit" 
                        className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold"
                      />
                    </div>
                    <button 
                      onClick={async () => {
                        if (newBrandName.trim()) {
                          try {
                            await api.post('/ecommerce/brands/', {
                              name: newBrandName
                            });
                            setNewBrandName('');
                            fetchCategoriesAndBrands();
                          } catch (err) {
                            console.error("Error creating brand:", err);
                            showToast("Failed to add brand", 'error');
                          }
                        }
                      }}
                      className="w-full bg-slate-950 hover:bg-slate-900 text-white font-black text-xs py-3 rounded-xl transition-colors mt-2"
                    >
                      Save Brand
                    </button>
                  </div>
                </div>

                {/* Brands List */}
                <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                  <h3 className="font-extrabold text-sm dark:text-white">Active Product Brands</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 max-h-[400px] overflow-y-auto pr-1">
                    {brandsList.length === 0 ? (
                      <p className="text-xs text-slate-500 font-semibold text-center col-span-3 py-4">No brands found.</p>
                    ) : (
                      brandsList.map((brand, idx) => (
                        <div key={idx} className="p-3 bg-slate-50 dark:bg-slate-800/60 rounded-2xl flex items-center justify-between border border-slate-100 dark:border-slate-700/50 text-xs">
                          <span className="font-bold dark:text-white">{brand.name}</span>
                          <button 
                            onClick={async () => {
                              if (window.confirm(`Are you sure you want to delete brand "${brand.name}"?`)) {
                                try {
                                  await api.delete(`/ecommerce/brands/${brand.id}/`);
                                  fetchCategoriesAndBrands();
                                  toast.success(`Brand "${brand.name}" deleted`);
                                } catch (err) {
                                  console.error("Error deleting brand:", err);
                                  toast.error(err.response?.data?.detail || err.response?.data?.error || "Failed to delete brand");
                                }
                              }
                            }}
                            className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-lg border border-rose-100 dark:border-rose-900/30"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}

            {/* STORE SETTINGS MANAGEMENT */}
            {adminView === 'store-settings' && (user?.is_staff || user?.user_type === 'admin') && editSettings && (
              <div className="space-y-8 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-black text-lg dark:text-white flex items-center gap-2">
                      <Settings className="w-5 h-5 text-orange-500" />
                      Store Settings
                    </h3>
                    <p className="text-[10px] text-slate-400 font-semibold mt-1">All changes here are reflected live on the storefront homepage.</p>
                  </div>
                  <button
                    onClick={async () => {
                      setSettingsSaving(true);
                      try {
                        const res = await api.post('/ecommerce/store-settings/', editSettings);
                        setStoreSettings(res.data);
                        setEditSettings(res.data);
                        showToast('Store settings saved successfully!');
                      } catch (err) {
                        console.error('Error saving store settings:', err);
                        showToast('Failed to save settings. Please try again.');
                      } finally {
                        setSettingsSaving(false);
                      }
                    }}
                    className="bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs uppercase tracking-wider px-6 py-3 rounded-2xl shadow-md transition-all flex items-center gap-2"
                    disabled={settingsSaving}
                  >
                    <Check className="w-4 h-4" />
                    {settingsSaving ? 'Saving...' : 'Save All Changes'}
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

                  {/* Ticker / Banner */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Tag className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Promo Ticker Bar</h4>
                    </div>
                    <div className="space-y-3 text-xs">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Full Ticker Message</label>
                        <textarea
                          value={editSettings.ticker_text || ''}
                          onChange={e => setEditSettings(prev => ({ ...prev, ticker_text: e.target.value }))}
                          rows={2}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-semibold resize-none"
                          placeholder="e.g. Limited Offer: 20% off using COLLABO20"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Highlighted Coupon/Word (shown in orange)</label>
                        <input
                          type="text"
                          value={editSettings.ticker_coupon_highlight || ''}
                          onChange={e => setEditSettings(prev => ({ ...prev, ticker_coupon_highlight: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-bold"
                          placeholder="e.g. COLLABO20"
                        />
                      </div>
                    </div>
                    <div className="bg-slate-950 text-white py-2 px-4 rounded-xl flex items-center gap-2 text-xs font-bold">
                      <Tag className="w-3 h-3 text-orange-500" />
                      <span>
                        {editSettings.ticker_text?.replace(editSettings.ticker_coupon_highlight, '')}
                        <span className="text-orange-400">{editSettings.ticker_coupon_highlight}</span>
                      </span>
                    </div>
                  </div>

                  {/* Hero Section */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Sparkles className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Hero Section</h4>
                    </div>
                    <div className="space-y-3 text-xs">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Badge Text</label>
                        <input type="text" value={editSettings.hero_badge_text || ''} onChange={e => setEditSettings(prev => ({ ...prev, hero_badge_text: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-bold" placeholder="e.g. Curated Digital Marketplace" />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Main Headline</label>
                        <input type="text" value={editSettings.hero_headline || ''} onChange={e => setEditSettings(prev => ({ ...prev, hero_headline: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-bold" placeholder="e.g. Architectural Utility & Style" />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Subheadline / Description</label>
                        <textarea value={editSettings.hero_subheadline || ''} onChange={e => setEditSettings(prev => ({ ...prev, hero_subheadline: e.target.value }))}
                          rows={2} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-semibold resize-none" />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="font-bold text-slate-400">Primary CTA Button</label>
                          <input type="text" value={editSettings.hero_cta_primary || ''} onChange={e => setEditSettings(prev => ({ ...prev, hero_cta_primary: e.target.value }))}
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-bold" />
                        </div>
                        <div className="space-y-1">
                          <label className="font-bold text-slate-400">Secondary CTA Button</label>
                          <input type="text" value={editSettings.hero_cta_secondary || ''} onChange={e => setEditSettings(prev => ({ ...prev, hero_cta_secondary: e.target.value }))}
                            className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-bold" />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* -- Top Rated Card Editor -- */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm lg:col-span-2">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div className="flex items-center gap-2">
                        <TrendingUp className="w-4 h-4 text-orange-500" />
                        <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Top Rated Hero Card (right-side dark card)</h4>
                      </div>
                      {/* Carousel toggle */}
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Carousel</span>
                        <button
                          onClick={() => setEditSettings(prev => ({ ...prev, hero_card_carousel_enabled: !prev.hero_card_carousel_enabled }))}
                          className={`relative w-10 h-5 rounded-full transition-colors duration-300 focus:outline-none ${editSettings.hero_card_carousel_enabled ? 'bg-orange-500' : 'bg-slate-200 dark:bg-slate-700'}`}
                        >
                          <span className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform duration-300 ${editSettings.hero_card_carousel_enabled ? 'translate-x-5' : 'translate-x-0'}`} />
                        </button>
                        <span className={`text-[10px] font-bold ${editSettings.hero_card_carousel_enabled ? 'text-orange-500' : 'text-slate-400'}`}>
                          {editSettings.hero_card_carousel_enabled ? 'ON' : 'OFF'}
                        </span>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-400 font-semibold">
                      Add one or more slides for the dark hero card. If empty, defaults are shown. Enable carousel to auto-advance between slides.
                    </p>

                    {/* Slides list */}
                    <div className="space-y-4">
                      {(editSettings.hero_card_slides || []).map((slide, idx) => (
                        <div key={idx} className="bg-slate-50 dark:bg-slate-800 rounded-2xl p-4 space-y-3 border border-slate-200 dark:border-slate-700">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Slide #{idx + 1}</span>
                            <button
                              onClick={() => {
                                const slides = [...(editSettings.hero_card_slides || [])];
                                slides.splice(idx, 1);
                                setEditSettings(prev => ({ ...prev, hero_card_slides: slides }));
                              }}
                              className="text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 p-1 rounded-lg transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Title</label>
                              <input
                                type="text"
                                value={slide.title || ''}
                                placeholder="e.g. Top Rated"
                                onChange={e => {
                                  const slides = [...(editSettings.hero_card_slides || [])];
                                  slides[idx] = { ...slides[idx], title: e.target.value };
                                  setEditSettings(prev => ({ ...prev, hero_card_slides: slides }));
                                }}
                                className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Label / Badge</label>
                              <input
                                type="text"
                                value={slide.label || ''}
                                placeholder="e.g. 4.8 Rating"
                                onChange={e => {
                                  const slides = [...(editSettings.hero_card_slides || [])];
                                  slides[idx] = { ...slides[idx], label: e.target.value };
                                  setEditSettings(prev => ({ ...prev, hero_card_slides: slides }));
                                }}
                                className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Image URL</label>
                              <input
                                type="text"
                                value={slide.image || ''}
                                placeholder="https://... (optional)"
                                onChange={e => {
                                  const slides = [...(editSettings.hero_card_slides || [])];
                                  slides[idx] = { ...slides[idx], image: e.target.value };
                                  setEditSettings(prev => ({ ...prev, hero_card_slides: slides }));
                                }}
                                className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                              />
                            </div>
                          </div>

                          <div className="space-y-1 text-xs">
                            <label className="font-bold text-slate-400">Subtitle / Description</label>
                            <textarea
                              value={slide.subtitle || ''}
                              placeholder="e.g. Voted best acoustic audio product of the year by global reviewers."
                              rows={2}
                              onChange={e => {
                                const slides = [...(editSettings.hero_card_slides || [])];
                                slides[idx] = { ...slides[idx], subtitle: e.target.value };
                                setEditSettings(prev => ({ ...prev, hero_card_slides: slides }));
                              }}
                              className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white resize-none"
                            />
                          </div>

                          {/* Live mini-preview */}
                          {(slide.title || slide.subtitle || slide.label) && (
                            <div className="mt-1">
                              <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider">Preview</span>
                              <div className="mt-1 bg-slate-950 text-white p-3 rounded-xl relative overflow-hidden max-w-xs">
                                {slide.image && (
                                  <div className="absolute inset-0 rounded-xl overflow-hidden">
                                    <img loading="lazy" src={slide.image} alt={slide.title} className="w-full h-full object-cover opacity-30" />
                                    <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/60 to-slate-950/30" />
                                  </div>
                                )}
                                <div className="relative z-10 space-y-1">
                                  <TrendingUp className="w-4 h-4 text-orange-500" />
                                  <p className="text-sm font-black leading-tight">{slide.title || 'Top Rated'}</p>
                                  <p className="text-white/60 text-[9px] leading-relaxed">{slide.subtitle || ''}</p>
                                </div>
                                <div className="relative z-10 flex items-center justify-between mt-2">
                                  <span className="text-[9px] font-black uppercase tracking-widest text-orange-500">{slide.label || ''}</span>
                                  <ArrowRight className="w-3 h-3 text-white" />
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      ))}

                      <button
                        onClick={() => {
                          const slides = [...(editSettings.hero_card_slides || []), {
                            title: 'Top Rated',
                            subtitle: 'Voted best acoustic audio product of the year by global reviewers.',
                            label: '4.8 Rating',
                            image: ''
                          }];
                          setEditSettings(prev => ({ ...prev, hero_card_slides: slides }));
                        }}
                        className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-orange-500/10 border border-dashed border-slate-300 dark:border-slate-600 hover:border-orange-400 text-slate-500 dark:text-slate-400 hover:text-orange-500 font-bold text-xs py-2.5 rounded-2xl transition-all flex items-center justify-center gap-2"
                      >
                        <PlusCircle className="w-4 h-4" />
                        Add Slide
                      </button>

                      {(editSettings.hero_card_slides || []).length > 0 && (
                        <button
                          onClick={() => setEditSettings(prev => ({ ...prev, hero_card_slides: [] }))}
                          className="w-full text-[10px] text-rose-500 font-bold hover:underline"
                        >
                          Clear all slides (use defaults)
                        </button>
                      )}
                    </div>
                  </div>

                  {/* -- Hero Sidecar Banners Editor -- */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm lg:col-span-2">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div className="flex items-center gap-2">
                        <Zap className="w-4 h-4 text-orange-500" />
                        <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Hero Sidecar Banners (Right Side Stacked)</h4>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-400 font-semibold">
                      Add up to 2 sidecar banners that appear next to the main carousel.
                    </p>

                    <div className="space-y-4">
                      {(editSettings.hero_sidecars || []).map((slide, idx) => (
                        <div key={idx} className="bg-slate-50 dark:bg-slate-800 rounded-2xl p-4 space-y-3 border border-slate-200 dark:border-slate-700">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Sidecar #{idx + 1}</span>
                            <button
                              onClick={() => {
                                const slides = [...(editSettings.hero_sidecars || [])];
                                slides.splice(idx, 1);
                                setEditSettings(prev => ({ ...prev, hero_sidecars: slides }));
                              }}
                              className="text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 p-1 rounded-lg transition-colors"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Title</label>
                              <input
                                type="text"
                                value={slide.title || ''}
                                placeholder="e.g. Deal of the Day"
                                onChange={e => {
                                  const slides = [...(editSettings.hero_sidecars || [])];
                                  slides[idx] = { ...slides[idx], title: e.target.value };
                                  setEditSettings(prev => ({ ...prev, hero_sidecars: slides }));
                                }}
                                className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Subtitle</label>
                              <input
                                type="text"
                                value={slide.subtitle || ''}
                                placeholder="e.g. Extra 50% Off"
                                onChange={e => {
                                  const slides = [...(editSettings.hero_sidecars || [])];
                                  slides[idx] = { ...slides[idx], subtitle: e.target.value };
                                  setEditSettings(prev => ({ ...prev, hero_sidecars: slides }));
                                }}
                                className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Product ID</label>
                              <input
                                type="number"
                                value={slide.product_id || ''}
                                placeholder="e.g. 5"
                                onChange={e => {
                                  const val = parseInt(e.target.value);
                                  const slides = [...(editSettings.hero_sidecars || [])];
                                  slides[idx] = { ...slides[idx], product_id: isNaN(val) ? '' : val };
                                  setEditSettings(prev => ({ ...prev, hero_sidecars: slides }));
                                }}
                                className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                              />
                            </div>
                          </div>
                        </div>
                      ))}

                      <button
                        onClick={() => {
                          const slides = [...(editSettings.hero_sidecars || [])];
                          if (slides.length >= 2) return;
                          slides.push({ title: '', subtitle: '', product_id: '' });
                          setEditSettings(prev => ({ ...prev, hero_sidecars: slides }));
                        }}
                        disabled={(editSettings.hero_sidecars || []).length >= 2}
                        className="w-full flex items-center justify-center gap-2 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 font-bold py-2 rounded-xl transition-colors text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Add Sidecar Banner
                      </button>

                      {(editSettings.hero_sidecars || []).length > 0 && (
                        <button
                          onClick={() => setEditSettings(prev => ({ ...prev, hero_sidecars: [] }))}
                          className="w-full text-[10px] text-rose-500 font-bold hover:underline"
                        >
                          Clear all sidecars (use defaults)
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Featured Products: Deals of the Day */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Percent className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Deals of the Day (pick up to 10)</h4>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Show this section on the storefront</span>
                      <button
                        type="button"
                        onClick={() => setEditSettings(prev => ({ ...prev, show_deals_section: !(prev.show_deals_section ?? true) }))}
                        className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${(editSettings.show_deals_section ?? true) ? 'bg-orange-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${(editSettings.show_deals_section ?? true) ? 'translate-x-5' : 'translate-x-0'}`} />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Countdown timer duration (hours)</span>
                      <input
                        type="number"
                        min={1}
                        max={72}
                        value={editSettings.deals_timer_hours ?? 4}
                        onChange={e => setEditSettings(prev => ({ ...prev, deals_timer_hours: Math.max(1, Number(e.target.value) || 1) }))}
                        className="w-20 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-white outline-none focus:border-orange-400"
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 font-semibold">If empty, the first 10 products from your catalog are shown automatically.</p>
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {productsList.map(p => {
                        const isSelected = (editSettings.deals_product_ids || []).includes(p.id);
                        return (
                          <div key={p.id} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all text-xs ${isSelected ? 'border-orange-500 bg-orange-500/5' : 'border-slate-200 dark:border-slate-700 hover:border-orange-300'}`}
                            onClick={() => {
                              const cur = editSettings.deals_product_ids || [];
                              if (isSelected) {
                                setEditSettings(prev => ({ ...prev, deals_product_ids: cur.filter(id => id !== p.id) }));
                              } else if (cur.length < 10) {
                                setEditSettings(prev => ({ ...prev, deals_product_ids: [...cur, p.id] }));
                              }
                            }}>
                            <img loading="lazy" src={p.image} alt={p.name} className="w-8 h-8 rounded-lg object-cover shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="font-bold dark:text-white truncate">{p.name}</p>
                              <p className="text-slate-400">₹{Number(p.discountPrice).toLocaleString()} · {p.category}</p>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-orange-500 shrink-0" />}
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-orange-500 font-bold">{(editSettings.deals_product_ids || []).length}/10 selected</p>
                    {(editSettings.deals_product_ids || []).length > 0 && (
                      <button onClick={() => setEditSettings(prev => ({ ...prev, deals_product_ids: [] }))}
                        className="text-[10px] text-rose-500 font-bold hover:underline">Clear selection (use auto-defaults)</button>
                    )}
                  </div>

                  {/* Featured Products: Weekly Best Deals */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Sparkles className="w-4 h-4 text-teal-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Weekly Best Deals Section (pick up to 10)</h4>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Show this section on the storefront</span>
                      <button
                        type="button"
                        onClick={() => setEditSettings(prev => ({ ...prev, show_weekly_deals_section: !(prev.show_weekly_deals_section ?? true) }))}
                        className={`relative w-10 h-5 rounded-full transition-colors shrink-0 ${(editSettings.show_weekly_deals_section ?? true) ? 'bg-teal-500' : 'bg-slate-300 dark:bg-slate-700'}`}
                      >
                        <span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${(editSettings.show_weekly_deals_section ?? true) ? 'translate-x-5' : 'translate-x-0'}`} />
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">Countdown timer duration (hours)</span>
                      <input
                        type="number"
                        min={1}
                        max={336}
                        value={editSettings.weekly_deals_timer_hours ?? 168}
                        onChange={e => setEditSettings(prev => ({ ...prev, weekly_deals_timer_hours: Math.max(1, Number(e.target.value) || 1) }))}
                        className="w-20 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-white outline-none focus:border-teal-400"
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 font-semibold">Select products to highlight in the Weekly Best Deals forest banner.</p>
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {productsList.map(p => {
                        const isSelected = (editSettings.weekly_deals_product_ids || []).includes(p.id);
                        return (
                          <div key={p.id} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all text-xs ${isSelected ? 'border-teal-500 bg-teal-500/5' : 'border-slate-200 dark:border-slate-700 hover:border-teal-300'}`}
                            onClick={() => {
                              const cur = editSettings.weekly_deals_product_ids || [];
                              if (isSelected) {
                                setEditSettings(prev => ({ ...prev, weekly_deals_product_ids: cur.filter(id => id !== p.id) }));
                              } else if (cur.length < 10) {
                                setEditSettings(prev => ({ ...prev, weekly_deals_product_ids: [...cur, p.id] }));
                              }
                            }}>
                            <img loading="lazy" src={p.image} alt={p.name} className="w-8 h-8 rounded-lg object-cover shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="font-bold dark:text-white truncate">{p.name}</p>
                              <p className="text-slate-400">₹{Number(p.discountPrice).toLocaleString()} · {p.category}</p>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-teal-500 shrink-0" />}
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-teal-500 font-bold">{(editSettings.weekly_deals_product_ids || []).length}/10 selected</p>
                    {(editSettings.weekly_deals_product_ids || []).length > 0 && (
                      <button onClick={() => setEditSettings(prev => ({ ...prev, weekly_deals_product_ids: [] }))}
                        className="text-[10px] text-rose-500 font-bold hover:underline">Clear selection (use auto-defaults)</button>
                    )}
                  </div>

                  {/* Featured Products: Trending */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <TrendingUp className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Trending Products (pick up to 4)</h4>
                    </div>
                    <p className="text-[10px] text-slate-400 font-semibold">If empty, products 5–8 from your catalog are shown automatically.</p>
                    <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                      {productsList.map(p => {
                        const isSelected = (editSettings.trending_product_ids || []).includes(p.id);
                        return (
                          <div key={p.id} className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all text-xs ${isSelected ? 'border-orange-500 bg-orange-500/5' : 'border-slate-200 dark:border-slate-700 hover:border-orange-300'}`}
                            onClick={() => {
                              const cur = editSettings.trending_product_ids || [];
                              if (isSelected) {
                                setEditSettings(prev => ({ ...prev, trending_product_ids: cur.filter(id => id !== p.id) }));
                              } else if (cur.length < 4) {
                                setEditSettings(prev => ({ ...prev, trending_product_ids: [...cur, p.id] }));
                              }
                            }}>
                            <img loading="lazy" src={p.image} alt={p.name} className="w-8 h-8 rounded-lg object-cover shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="font-bold dark:text-white truncate">{p.name}</p>
                              <p className="text-slate-400">₹{Number(p.discountPrice).toLocaleString()} · {p.category}</p>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-orange-500 shrink-0" />}
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-orange-500 font-bold">{(editSettings.trending_product_ids || []).length}/4 selected</p>
                    {(editSettings.trending_product_ids || []).length > 0 && (
                      <button onClick={() => setEditSettings(prev => ({ ...prev, trending_product_ids: [] }))}
                        className="text-[10px] text-rose-500 font-bold hover:underline">Clear selection (use auto-defaults)</button>
                    )}
                  </div>

                  {/* Trending Phones Section Editor */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-5 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Phone className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Trending Phones Section</h4>
                    </div>

                    {/* Title & Subtitle */}
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-500 dark:text-slate-400">Section Title</label>
                        <input
                          type="text"
                          value={editSettings.trending_phones_title || ''}
                          placeholder="e.g. Trending Phones"
                          onChange={e => setEditSettings(prev => ({ ...prev, trending_phones_title: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-500 dark:text-slate-400">Subtitle / Tag</label>
                        <input
                          type="text"
                          value={editSettings.trending_phones_subtitle || ''}
                          placeholder="e.g. MOBILES"
                          onChange={e => setEditSettings(prev => ({ ...prev, trending_phones_subtitle: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                      </div>
                    </div>

                    {/* Product Picker */}
                    <div className="space-y-2">
                      <p className="text-[10px] text-slate-400 font-semibold">
                        Pin specific phones to feature (up to 8). Leave empty to auto-show all Mobiles products.
                      </p>
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {productsList
                          .filter(p => (p.category || '').toLowerCase() === 'mobiles')
                          .map(p => {
                            const isSelected = (editSettings.trending_phones_product_ids || []).some(id => String(id) === String(p.id));
                            return (
                              <div
                                key={p.id}
                                onClick={() => {
                                  const cur = editSettings.trending_phones_product_ids || [];
                                  if (isSelected) {
                                    setEditSettings(prev => ({ ...prev, trending_phones_product_ids: cur.filter(id => String(id) !== String(p.id)) }));
                                  } else if (cur.length < 8) {
                                    setEditSettings(prev => ({ ...prev, trending_phones_product_ids: [...cur, p.id] }));
                                  }
                                }}
                                className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all text-xs ${isSelected ? 'border-orange-500 bg-orange-500/5' : 'border-slate-200 dark:border-slate-700 hover:border-orange-300'}`}
                              >
                                <img loading="lazy" src={p.image} alt={p.name} className="w-8 h-8 rounded-lg object-cover shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <p className="font-bold dark:text-white truncate">{p.name}</p>
                                  <p className="text-slate-400">{p.brand} · ₹{Number(p.discountPrice).toLocaleString()}</p>
                                </div>
                                {isSelected && <Check className="w-4 h-4 text-orange-500 shrink-0" />}
                              </div>
                            );
                          })}
                        {productsList.filter(p => (p.category || '').toLowerCase() === 'mobiles').length === 0 && (
                          <p className="text-slate-400 text-xs italic py-4 text-center">No Mobiles products in inventory yet.</p>
                        )}
                      </div>
                      <p className="text-[10px] text-orange-500 font-bold">
                        {(editSettings.trending_phones_product_ids || []).length}/8 pinned
                      </p>
                      {(editSettings.trending_phones_product_ids || []).length > 0 && (
                        <button
                          onClick={() => setEditSettings(prev => ({ ...prev, trending_phones_product_ids: [] }))}
                          className="text-[10px] text-rose-500 font-bold hover:underline"
                        >
                          Clear selection (show all Mobiles automatically)
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Coupon Codes Manager */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Tag className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Coupon Codes</h4>
                    </div>
                    <div className="space-y-3">
                      {(editSettings.coupon_codes || []).map((coupon, idx) => (
                        <div key={idx} className="bg-slate-50 dark:bg-slate-800 rounded-2xl p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Coupon #{idx + 1}</span>
                            <button onClick={() => {
                              const coupons = [...(editSettings.coupon_codes || [])];
                              coupons.splice(idx, 1);
                              setEditSettings(prev => ({ ...prev, coupon_codes: coupons }));
                            }} className="text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 p-1 rounded-lg transition-colors">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Code</label>
                              <input type="text" value={coupon.code} onChange={e => {
                                const coupons = [...(editSettings.coupon_codes || [])];
                                coupons[idx] = { ...coupons[idx], code: e.target.value.toUpperCase() };
                                setEditSettings(prev => ({ ...prev, coupon_codes: coupons }));
                              }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white uppercase" />
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Discount %</label>
                              <input type="number" min="1" max="100" value={coupon.discount_percent} onChange={e => {
                                const coupons = [...(editSettings.coupon_codes || [])];
                                coupons[idx] = { ...coupons[idx], discount_percent: Number(e.target.value) };
                                setEditSettings(prev => ({ ...prev, coupon_codes: coupons }));
                              }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                            </div>
                          </div>
                          <div className="space-y-1 text-xs">
                            <label className="font-bold text-slate-400">Description</label>
                            <input type="text" value={coupon.description || ''} onChange={e => {
                              const coupons = [...(editSettings.coupon_codes || [])];
                              coupons[idx] = { ...coupons[idx], description: e.target.value };
                              setEditSettings(prev => ({ ...prev, coupon_codes: coupons }));
                            }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" placeholder="e.g. 20% off all tech products" />
                          </div>
                        </div>
                      ))}
                      <button onClick={() => {
                        const coupons = [...(editSettings.coupon_codes || []), { code: 'NEWCODE', discount_percent: 10, description: 'New coupon code' }];
                        setEditSettings(prev => ({ ...prev, coupon_codes: coupons }));
                      }} className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-orange-500/10 border border-dashed border-slate-300 dark:border-slate-600 hover:border-orange-400 text-slate-500 dark:text-slate-400 hover:text-orange-500 font-bold text-xs py-2.5 rounded-2xl transition-all flex items-center justify-center gap-2">
                        <PlusCircle className="w-4 h-4" />
                        Add New Coupon Code
                      </button>
                    </div>
                  </div>

                  {/* Product Ads Manager */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm lg:col-span-2">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Sparkles className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Product Ads (Details Page)</h4>
                    </div>
                    <div className="space-y-3">
                      {(editSettings.product_ads || []).map((ad, idx) => (
                        <div key={idx} className="bg-slate-50 dark:bg-slate-800 rounded-2xl p-4 space-y-3 relative group">
                          <button onClick={() => {
                            const ads = [...(editSettings.product_ads || [])];
                            ads.splice(idx, 1);
                            setEditSettings(prev => ({ ...prev, product_ads: ads }));
                          }} className="absolute top-3 right-3 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 p-1 rounded-lg transition-colors z-10">
                            <X className="w-4 h-4" />
                          </button>
                          
                          <div className="flex flex-col sm:flex-row gap-4">
                             <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl overflow-hidden bg-white shrink-0 border border-slate-200 dark:border-slate-700">
                               <img loading="lazy" src={ad.image || 'https://via.placeholder.com/80'} className="w-full h-full object-cover" alt="Ad thumb" />
                             </div>
                             <div className="flex-1 space-y-2 text-xs">
                               <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                 <div className="space-y-1">
                                   <label className="font-bold text-slate-400">Product Name</label>
                                   <input type="text" value={ad.name} onChange={e => {
                                      const ads = [...(editSettings.product_ads || [])];
                                      ads[idx] = { ...ads[idx], name: e.target.value };
                                      setEditSettings(prev => ({ ...prev, product_ads: ads }));
                                   }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                                 </div>
                                 <div className="space-y-1">
                                   <label className="font-bold text-slate-400">Image URL</label>
                                   <input type="text" value={ad.image} onChange={e => {
                                      const ads = [...(editSettings.product_ads || [])];
                                      ads[idx] = { ...ads[idx], image: e.target.value };
                                      setEditSettings(prev => ({ ...prev, product_ads: ads }));
                                   }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                                 </div>
                               </div>
                               <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                 <div className="space-y-1">
                                   <label className="font-bold text-slate-400">Price (₹)</label>
                                   <input type="number" value={ad.price} onChange={e => {
                                      const ads = [...(editSettings.product_ads || [])];
                                      ads[idx] = { ...ads[idx], price: Number(e.target.value) };
                                      setEditSettings(prev => ({ ...prev, product_ads: ads }));
                                   }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                                 </div>
                                 <div className="space-y-1">
                                   <label className="font-bold text-slate-400">Discount Price</label>
                                   <input type="number" value={ad.discountPrice} onChange={e => {
                                      const ads = [...(editSettings.product_ads || [])];
                                      ads[idx] = { ...ads[idx], discountPrice: Number(e.target.value) };
                                      setEditSettings(prev => ({ ...prev, product_ads: ads }));
                                   }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                                 </div>
                                 <div className="space-y-1">
                                   <label className="font-bold text-slate-400">Discount Text</label>
                                   <input type="text" value={ad.discountText} onChange={e => {
                                      const ads = [...(editSettings.product_ads || [])];
                                      ads[idx] = { ...ads[idx], discountText: e.target.value };
                                      setEditSettings(prev => ({ ...prev, product_ads: ads }));
                                   }} placeholder="e.g. 50% OFF" className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                                 </div>
                                 <div className="space-y-1">
                                   <label className="font-bold text-slate-400">Link Product ID</label>
                                   <input type="text" value={ad.linkId} onChange={e => {
                                      const ads = [...(editSettings.product_ads || [])];
                                      ads[idx] = { ...ads[idx], linkId: e.target.value };
                                      setEditSettings(prev => ({ ...prev, product_ads: ads }));
                                   }} placeholder="e.g. 1" className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                                 </div>
                               </div>
                             </div>
                          </div>
                        </div>
                      ))}
                      <button onClick={() => {
                        setEditSettings(prev => ({
                          ...prev,
                          product_ads: [...(prev.product_ads || []), { id: Date.now(), name: 'New Ad', image: '', price: 1000, discountPrice: 500, discountText: '50% OFF', linkId: '1' }]
                        }))
                      }} className="w-full bg-slate-100 dark:bg-slate-800 hover:bg-orange-500/10 border border-dashed border-slate-300 dark:border-slate-600 hover:border-orange-400 text-slate-500 dark:text-slate-400 hover:text-orange-500 font-bold text-xs py-2.5 rounded-2xl transition-all flex items-center justify-center gap-2">
                        <PlusCircle className="w-4 h-4" />
                        Add New Product Ad
                      </button>
                    </div>
                  </div>

                  {/* Promo Cards (Category Sidebar Ads) */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                      <div className="flex items-center gap-2">
                        <Zap className="w-4 h-4 text-orange-500" />
                        <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Promo Cards (Category Sidebar)</h4>
                      </div>
                      <button onClick={() => setEditSettings({...editSettings, promo_cards: [...(editSettings.promo_cards || []), {badge: 'NEW', title: 'Sale Title', subtitle: 'Description', cta: 'Shop Now', category: 'All', bg: 'from-orange-500 to-rose-500'}]})} className="text-[10px] font-bold text-orange-500 hover:text-orange-600 flex items-center gap-1"><PlusCircle className="w-3 h-3" /> Add Card</button>
                    </div>
                    {(editSettings.promo_cards || []).map((card, idx) => (
                      <div key={idx} className="border border-slate-200 dark:border-slate-700 rounded-xl p-4 space-y-2 relative">
                        <button onClick={() => { const c = [...editSettings.promo_cards]; c.splice(idx, 1); setEditSettings({...editSettings, promo_cards: c}); }} className="absolute top-2 right-2 text-slate-400 hover:text-red-500"><X className="w-3.5 h-3.5" /></button>
                        <div className="grid grid-cols-2 gap-2">
                          <div><label className="font-bold text-slate-400 text-[10px]">Badge</label><input className="w-full border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs dark:bg-slate-800 dark:text-white" value={card.badge} onChange={e => { const c = [...editSettings.promo_cards]; c[idx] = {...c[idx], badge: e.target.value}; setEditSettings({...editSettings, promo_cards: c}); }} /></div>
                          <div><label className="font-bold text-slate-400 text-[10px]">Title</label><input className="w-full border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs dark:bg-slate-800 dark:text-white" value={card.title} onChange={e => { const c = [...editSettings.promo_cards]; c[idx] = {...c[idx], title: e.target.value}; setEditSettings({...editSettings, promo_cards: c}); }} /></div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div><label className="font-bold text-slate-400 text-[10px]">Subtitle</label><input className="w-full border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs dark:bg-slate-800 dark:text-white" value={card.subtitle} onChange={e => { const c = [...editSettings.promo_cards]; c[idx] = {...c[idx], subtitle: e.target.value}; setEditSettings({...editSettings, promo_cards: c}); }} /></div>
                          <div><label className="font-bold text-slate-400 text-[10px]">CTA Button</label><input className="w-full border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs dark:bg-slate-800 dark:text-white" value={card.cta} onChange={e => { const c = [...editSettings.promo_cards]; c[idx] = {...c[idx], cta: e.target.value}; setEditSettings({...editSettings, promo_cards: c}); }} /></div>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div><label className="font-bold text-slate-400 text-[10px]">Category</label><select className="w-full border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs dark:bg-slate-800 dark:text-white" value={card.category} onChange={e => { const c = [...editSettings.promo_cards]; c[idx] = {...c[idx], category: e.target.value}; setEditSettings({...editSettings, promo_cards: c}); }}>{dynamicCategories.map(cat => <option key={cat.name} value={cat.name}>{cat.name}</option>)}</select></div>
                          <div><label className="font-bold text-slate-400 text-[10px]">Gradient</label><select className="w-full border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 text-xs dark:bg-slate-800 dark:text-white" value={card.bg} onChange={e => { const c = [...editSettings.promo_cards]; c[idx] = {...c[idx], bg: e.target.value}; setEditSettings({...editSettings, promo_cards: c}); }}><option value="from-amber-500 to-orange-600">Orange</option><option value="from-violet-600 to-purple-700">Purple</option><option value="from-sky-500 to-blue-600">Blue</option><option value="from-rose-500 to-pink-600">Pink</option><option value="from-emerald-500 to-teal-600">Green</option><option value="from-slate-700 to-slate-900">Dark</option></select></div>
                        </div>
                      </div>
                    ))}
                    {(!editSettings.promo_cards || editSettings.promo_cards.length === 0) && <p className="text-xs text-slate-400 text-center py-2">No promo cards configured. Default cards will be used.</p>}
                  </div>

                  {/* Shipping Settings */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Package className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Shipping Settings</h4>
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-xs">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Shipping Charge (₹)</label>
                        <input
                          type="number"
                          min="0"
                          value={editSettings.shipping_charge ?? 99}
                          onChange={e => setEditSettings(prev => ({ ...prev, shipping_charge: Number(e.target.value) }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-bold"
                          placeholder="e.g. 99"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Free Shipping Above (₹)</label>
                        <input
                          type="number"
                          min="0"
                          value={editSettings.free_shipping_threshold ?? 1500}
                          onChange={e => setEditSettings(prev => ({ ...prev, free_shipping_threshold: Number(e.target.value) }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-bold"
                          placeholder="e.g. 1500"
                        />
                      </div>
                    </div>
                    <div className="bg-slate-50 dark:bg-slate-800 rounded-xl py-2 px-3 text-[11px] text-slate-500 dark:text-slate-400 font-semibold">
                      Orders above ₹{editSettings.free_shipping_threshold ?? 1500} get free shipping; others are charged ₹{editSettings.shipping_charge ?? 99}.
                    </div>
                  </div>

                  {/* Testimonials Editor */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Users className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Customer Testimonials</h4>
                    </div>
                    <div className="space-y-4 max-h-80 overflow-y-auto pr-1">
                      {(editSettings.testimonials || []).map((t, idx) => (
                        <div key={idx} className="bg-slate-50 dark:bg-slate-800 rounded-2xl p-4 space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Testimonial #{idx + 1}</span>
                            <div className="flex items-center gap-2">
                              <button onClick={() => {
                                const tests = [...(editSettings.testimonials || []), { name: 'New Reviewer', title: 'Verified Buyer', rating: 5, text: 'Great product!' }];
                                setEditSettings(prev => ({ ...prev, testimonials: tests }));
                              }} className="text-[10px] text-orange-500 font-bold hover:underline flex items-center gap-1">
                                <PlusCircle className="w-3 h-3" /> Add
                              </button>
                              {(editSettings.testimonials || []).length > 1 && (
                                <button onClick={() => {
                                  const tests = [...(editSettings.testimonials || [])];
                                  tests.splice(idx, 1);
                                  setEditSettings(prev => ({ ...prev, testimonials: tests }));
                                }} className="text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 p-1 rounded-lg transition-colors">
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Name</label>
                              <input type="text" value={t.name || ''} onChange={e => {
                                const tests = [...(editSettings.testimonials || [])];
                                tests[idx] = { ...tests[idx], name: e.target.value };
                                setEditSettings(prev => ({ ...prev, testimonials: tests }));
                              }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                            </div>
                            <div className="space-y-1">
                              <label className="font-bold text-slate-400">Title / Role</label>
                              <input type="text" value={t.title || ''} onChange={e => {
                                const tests = [...(editSettings.testimonials || [])];
                                tests[idx] = { ...tests[idx], title: e.target.value };
                                setEditSettings(prev => ({ ...prev, testimonials: tests }));
                              }} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white" />
                            </div>
                          </div>
                          <div className="space-y-1 text-xs">
                            <label className="font-bold text-slate-400">Rating (1–5)</label>
                            <div className="flex gap-1">
                              {[1,2,3,4,5].map(star => (
                                <button key={star} onClick={() => {
                                  const tests = [...(editSettings.testimonials || [])];
                                  tests[idx] = { ...tests[idx], rating: star };
                                  setEditSettings(prev => ({ ...prev, testimonials: tests }));
                                }} className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${Number(t.rating) >= star ? 'bg-orange-500 text-white' : 'bg-slate-200 dark:bg-slate-600 text-slate-400'}`}>
                                  <Star className="w-3.5 h-3.5" />
                                </button>
                              ))}
                            </div>
                          </div>
                          <div className="space-y-1 text-xs">
                            <label className="font-bold text-slate-400">Review Text</label>
                            <textarea value={t.text || ''} onChange={e => {
                              const tests = [...(editSettings.testimonials || [])];
                              tests[idx] = { ...tests[idx], text: e.target.value };
                              setEditSettings(prev => ({ ...prev, testimonials: tests }));
                            }} rows={2} className="w-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 rounded-xl py-1.5 px-3 font-semibold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white resize-none" />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Footer Settings */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 p-6 rounded-3xl space-y-4 shadow-sm lg:col-span-2">
                    <div className="flex items-center gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                      <Info className="w-4 h-4 text-orange-500" />
                      <h4 className="font-black text-xs uppercase tracking-wider dark:text-white">Footer Content</h4>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Brand Tagline (below logo)</label>
                        <textarea value={editSettings.footer_tagline || ''} onChange={e => setEditSettings(prev => ({ ...prev, footer_tagline: e.target.value }))}
                          rows={2} className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-semibold resize-none" />
                      </div>
                      <div className="space-y-1">
                        <label className="font-bold text-slate-400">Copyright Text</label>
                        <input type="text" value={editSettings.copyright_text || ''} onChange={e => setEditSettings(prev => ({ ...prev, copyright_text: e.target.value }))}
                          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white font-bold" placeholder="© 2026 YourStore. All rights reserved." />
                      </div>
                    </div>
                  </div>


                </div>

                {/* Save button at the bottom */}
                <div className="flex justify-end pt-4 border-t border-slate-200 dark:border-slate-800">
                  <button
                    onClick={async () => {
                      setSettingsSaving(true);
                      try {
                        const res = await api.post('/ecommerce/store-settings/', editSettings);
                        setStoreSettings(res.data);
                        setEditSettings(res.data);
                        showToast('Store settings saved successfully!');
                      } catch (err) {
                        console.error('Error saving store settings:', err);
                        showToast('Failed to save settings. Please try again.');
                      } finally {
                        setSettingsSaving(false);
                      }
                    }}
                    className="bg-orange-500 hover:bg-orange-600 text-white font-extrabold text-xs uppercase tracking-wider px-8 py-3.5 rounded-2xl shadow-lg transition-all flex items-center gap-2"
                    disabled={settingsSaving}
                  >
                    <Check className="w-4 h-4" />
                    {settingsSaving ? 'Saving...' : 'Save All Store Settings'}
                  </button>
                </div>
              </div>
            )}

            {adminView === 'wallets' && (user?.is_staff || user?.user_type === 'admin') && (
              <div className="space-y-6 animate-fadeIn">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="font-black text-lg dark:text-white flex items-center gap-2">
                      <Gift className="w-5 h-5 text-violet-500" />
                      Customer Referral Wallets
                    </h3>
                    <p className="text-[10px] text-slate-400 font-semibold mt-1">
                      Every customer-generated referral link, who referred whom, and every wallet reward paid out.
                    </p>
                  </div>
                  <button
                    onClick={fetchAdminWallets}
                    className="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold text-xs py-2 px-4 rounded-xl transition-all flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Refresh
                  </button>
                </div>

                {adminWallets && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl p-4">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Active Links</p>
                      <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{adminWallets.summary.total_links}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl p-4">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Total Paid Out</p>
                      <p className="text-2xl font-black text-emerald-600 mt-1">₹{adminWallets.summary.total_paid.toLocaleString()}</p>
                    </div>
                    <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl p-4">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Pending</p>
                      <p className="text-2xl font-black text-amber-500 mt-1">₹{adminWallets.summary.total_pending.toLocaleString()}</p>
                    </div>
                  </div>
                )}

                {/* Cash Withdrawal Requests */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-3xl overflow-hidden shadow-sm">
                  <div className="px-4 pt-4">
                    <h4 className="font-black text-[11px] text-slate-800 dark:text-white uppercase tracking-wider">Cash Withdrawal Requests</h4>
                    <p className="text-[9px] text-slate-400 font-semibold mt-0.5 mb-2">Users can request to withdraw their referral wallet balance any time — review and process each request below.</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800 text-slate-400 uppercase tracking-widest font-black text-[9px] border-b border-slate-100 dark:border-slate-800">
                          <th className="py-3 px-4">User</th>
                          <th className="py-3 px-4 text-right">Amount</th>
                          <th className="py-3 px-4 text-center">Status</th>
                          <th className="py-3 px-4 text-center">Requested</th>
                          <th className="py-3 px-4">Bank Account (pay out to)</th>
                          <th className="py-3 px-4 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                        {adminWalletPayouts.length > 0 ? (
                          adminWalletPayouts.map((p) => (
                            <tr key={p.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors">
                              <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">@{p.username}</td>
                              <td className="py-2.5 px-4 text-right font-black text-slate-900 dark:text-white">₹{Number(p.amount).toLocaleString()}</td>
                              <td className="py-2.5 px-4 text-center">
                                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${p.status === 'completed' ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600' : p.status === 'rejected' ? 'bg-rose-100 dark:bg-rose-900/30 text-rose-500' : 'bg-amber-100 dark:bg-amber-900/30 text-amber-600'}`}>
                                  {p.status}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-center text-[10px] text-slate-500 font-bold">{new Date(p.requested_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                              <td className="py-2.5 px-4 text-[10px]">
                                {p.account_holder_name ? (
                                  <div>
                                    <p className="font-bold text-slate-700 dark:text-slate-200">{p.account_holder_name}</p>
                                    <p className="text-slate-400 font-mono">{p.account_number} · {p.ifsc_code}</p>
                                    {(p.bank_reference || p.admin_note) && (
                                      <p className="text-slate-400 italic mt-0.5">{p.bank_reference || p.admin_note}</p>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-400">— no bank details (legacy request)</span>
                                )}
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                {p.status === 'pending' ? (
                                  <div className="flex items-center justify-center gap-2">
                                    <button
                                      onClick={() => processWalletPayout(p.id, 'complete')}
                                      disabled={processingPayoutId === p.id}
                                      className="bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-[10px] py-1.5 px-3 rounded-lg font-bold transition-all"
                                    >
                                      Complete
                                    </button>
                                    <button
                                      onClick={() => processWalletPayout(p.id, 'reject')}
                                      disabled={processingPayoutId === p.id}
                                      className="bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-[10px] py-1.5 px-3 rounded-lg font-bold transition-all"
                                    >
                                      Reject
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[10px] text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={6} className="py-8 text-center text-slate-400 italic">No withdrawal requests yet.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Referral Links table */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-3xl overflow-hidden shadow-sm">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800 text-slate-400 uppercase tracking-widest font-black text-[9px] border-b border-slate-100 dark:border-slate-800">
                          <th className="py-4 px-4">Referrer</th>
                          <th className="py-4 px-4">Referred By (Upline)</th>
                          <th className="py-4 px-4">Product</th>
                          <th className="py-4 px-4">Referral Code</th>
                          <th className="py-4 px-4 text-center">Clicks</th>
                          <th className="py-4 px-4 text-center">Conversions</th>
                          <th className="py-4 px-4 text-center">Discount %</th>
                          <th className="py-4 px-4 text-right">Paid</th>
                          <th className="py-4 px-4 text-right">Pending</th>
                          <th className="py-4 px-4 text-center">Created</th>
                          <th className="py-4 px-4 text-center">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                        {adminWallets && adminWallets.links.length > 0 ? (
                          adminWallets.links.map((link) => {
                            const isExpanded = expandedWalletLinkId === link.id;
                            return (
                              <React.Fragment key={link.id}>
                                <tr className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors">
                                  <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">@{link.referrer}</td>
                                  <td className="py-3 px-4">
                                    {link.referred_by ? (
                                      <span className="font-bold text-violet-600">@{link.referred_by}</span>
                                    ) : (
                                      <span className="text-slate-400 text-[10px]">—</span>
                                    )}
                                  </td>
                                  <td className="py-3 px-4 font-bold">{link.product_name}</td>
                                  <td className="py-3 px-4 font-mono text-slate-500 text-[10px]">{link.referral_code}</td>
                                  <td className="py-3 px-4 text-center">
                                    <span className={`font-black text-sm ${link.clicks > 0 ? 'text-violet-600' : 'text-slate-400'}`}>{link.clicks}</span>
                                  </td>
                                  <td className="py-3 px-4 text-center font-black text-slate-900 dark:text-white">{link.conversions}</td>
                                  <td className="py-3 px-4 text-center font-bold text-violet-500">{link.link_discount_percent}%</td>
                                  <td className="py-3 px-4 text-right font-black text-emerald-600">₹{Number(link.total_paid).toLocaleString()}</td>
                                  <td className="py-3 px-4 text-right font-black text-amber-500">₹{Number(link.pending).toLocaleString()}</td>
                                  <td className="py-3 px-4 text-center text-[10px] text-slate-500 font-bold">{link.created_at}</td>
                                  <td className="py-3 px-4 text-center">
                                    <button
                                      onClick={() => setExpandedWalletLinkId(isExpanded ? null : link.id)}
                                      className="bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-[10px] py-1.5 px-3 rounded-lg font-bold transition-all text-slate-600 dark:text-slate-350"
                                    >
                                      {isExpanded ? 'Hide' : `Show (${link.buyers.length})`}
                                    </button>
                                  </td>
                                </tr>
                                {isExpanded && (
                                  <tr className="bg-slate-50/30 dark:bg-slate-900/30">
                                    <td colSpan={11} className="py-4 px-8 border-t border-b border-slate-100 dark:border-slate-800">
                                      <div className="space-y-3">
                                        <h4 className="font-black text-[9px] uppercase tracking-wider text-slate-400">Buyer Purchase Logs</h4>
                                        {link.buyers.length > 0 ? (
                                          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                            {link.buyers.map((buyer, bIdx) => (
                                              <div key={bIdx} className="bg-white dark:bg-slate-850 p-3.5 rounded-2xl border border-slate-200/50 dark:border-slate-800/50 flex flex-col gap-1 text-[11px]">
                                                <div className="flex justify-between items-center">
                                                  <span className="font-bold text-slate-900 dark:text-white">{buyer.username}</span>
                                                  <span className="text-[10px] text-slate-400 font-bold">{buyer.date}</span>
                                                </div>
                                                <span className="text-slate-400 font-mono text-[10px]">{buyer.order_id}</span>
                                                <div className="flex justify-between items-center mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 font-bold">
                                                  <span className="text-slate-400 font-bold">Order:</span>
                                                  <span className="text-slate-900 dark:text-white font-bold">₹{buyer.order_amount.toLocaleString()}</span>
                                                </div>
                                                <div className="flex justify-between items-center font-bold">
                                                  <span className="text-slate-400 font-bold">Reward:</span>
                                                  <span className={`font-black ${buyer.status === 'completed' ? 'text-emerald-600' : 'text-amber-500'}`}>₹{buyer.reward.toLocaleString()} ({buyer.status})</span>
                                                </div>
                                              </div>
                                            ))}
                                          </div>
                                        ) : (
                                          <p className="text-slate-400 text-xs italic">No buyers have purchased using this link yet.</p>
                                        )}
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })
                        ) : (
                          <tr>
                            <td colSpan={11} className="py-12 text-center text-slate-400 italic">No customer referral links generated yet.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Full transaction ledger */}
                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-3xl overflow-hidden shadow-sm">
                  <div className="px-4 pt-4">
                    <h4 className="font-black text-[11px] text-slate-800 dark:text-white uppercase tracking-wider">Full Wallet Ledger</h4>
                    <p className="text-[9px] text-slate-400 font-semibold mt-0.5 mb-2">Every credit — direct referrals and upline bonuses — across all users.</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-800 text-slate-400 uppercase tracking-widest font-black text-[9px] border-b border-slate-100 dark:border-slate-800">
                          <th className="py-3 px-4">User</th>
                          <th className="py-3 px-4 text-center">Level</th>
                          <th className="py-3 px-4">Product</th>
                          <th className="py-3 px-4">Buyer</th>
                          <th className="py-3 px-4">Order</th>
                          <th className="py-3 px-4 text-right">Amount</th>
                          <th className="py-3 px-4 text-center">Status</th>
                          <th className="py-3 px-4 text-center">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-semibold text-slate-600 dark:text-slate-300">
                        {adminWallets && adminWallets.ledger.length > 0 ? (
                          adminWallets.ledger.map((tx) => (
                            <tr key={tx.id} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/50 transition-colors">
                              <td className="py-2.5 px-4 font-bold text-slate-900 dark:text-white">@{tx.user}</td>
                              <td className="py-2.5 px-4 text-center">
                                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${tx.level === 2 ? 'bg-violet-100 dark:bg-violet-900/30 text-violet-600' : 'bg-slate-100 dark:bg-slate-800 text-slate-500'}`}>
                                  {tx.level === 2 ? 'Upline' : 'Direct'}
                                </span>
                              </td>
                              <td className="py-2.5 px-4">{tx.product_name || '—'}</td>
                              <td className="py-2.5 px-4 text-slate-500">{tx.buyer ? `@${tx.buyer}` : '—'}</td>
                              <td className="py-2.5 px-4 font-mono text-[10px] text-slate-500">{tx.order_id || '—'}</td>
                              <td className="py-2.5 px-4 text-right font-black text-slate-900 dark:text-white">₹{Number(tx.amount).toLocaleString()}</td>
                              <td className="py-2.5 px-4 text-center">
                                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full ${tx.status === 'completed' ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600' : tx.status === 'pending' ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-600' : 'bg-rose-100 dark:bg-rose-900/30 text-rose-500'}`}>
                                  {tx.status}
                                </span>
                              </td>
                              <td className="py-2.5 px-4 text-center text-[10px] text-slate-500 font-bold">{tx.created_at}</td>
                            </tr>
                          ))
                        ) : (
                          <tr>
                            <td colSpan={8} className="py-12 text-center text-slate-400 italic">No wallet transactions yet.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* BROADCAST MESSAGES */}
            {adminView === 'broadcast' && (user?.is_staff || user?.user_type === 'admin') && (
              <div className="space-y-6 animate-fadeIn max-w-2xl">
                <div>
                  <h3 className="font-extrabold text-sm dark:text-white flex items-center gap-2">📢 Broadcast WhatsApp Message</h3>
                  <p className="text-[11px] text-slate-500 mt-1">Send a message to all users or a specific group via Gupshup WhatsApp.</p>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-3xl p-6 space-y-5 shadow-sm">

                  {/* Target audience */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Send To</label>
                    <div className="flex gap-2 flex-wrap">
                      {[
                        { key: 'all', label: '👥 All Users' },
                        { key: 'buyers', label: '🛒 Buyers Only' },
                        { key: 'sellers', label: '🏪 Sellers Only' },
                      ].map(opt => (
                        <button key={opt.key} onClick={() => setBroadcastTarget(opt.key)}
                          className={`px-4 py-2 rounded-xl text-xs font-bold border transition-all ${broadcastTarget === opt.key ? 'bg-green-600 text-white border-green-600' : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-green-400'}`}>
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Message templates */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Quick Templates</label>
                    <div className="grid grid-cols-1 gap-2">
                      {[
                        { label: '🎉 Sale Offer', msg: `Hi! 🎉 Big Sale is LIVE on Collabo!\n\nGet up to 50% OFF on top products. Limited time only!\n\n👉 Shop now: collabokart.com\n\nUse code *SALE50* at checkout.` },
                        { label: '🆕 New Arrivals', msg: `Hi! 🆕 New products just dropped on Collabo!\n\nCheck out the latest arrivals — fresh styles, unbeatable prices.\n\n👉 collabokart.com` },
                        { label: '⏰ Flash Deal', msg: `⚡ FLASH DEAL ALERT!\n\nHurry! Exclusive deals for the next 24 hours only on Collabo.\n\nDon't miss out 👉 collabokart.com` },
                      ].map((t, i) => (
                        <button key={i} onClick={() => setBroadcastMessage(t.msg)}
                          className="text-left px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-green-400 hover:bg-green-50/30 dark:hover:bg-green-900/10 transition-all">
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Message editor */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Message *</label>
                    <textarea
                      rows={7}
                      value={broadcastMessage}
                      onChange={e => setBroadcastMessage(e.target.value)}
                      placeholder="Type your WhatsApp message here...&#10;&#10;Tip: Use *bold* for emphasis."
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 text-xs font-semibold text-slate-800 dark:text-white outline-none focus:border-green-400 resize-none transition-colors"
                    />
                    <p className="text-[10px] text-slate-400">{broadcastMessage.length} characters</p>
                  </div>

                  {/* Result */}
                  {broadcastResult && (
                    <div className={`rounded-2xl px-4 py-3 text-xs font-bold flex items-center gap-2 ${broadcastResult.error ? 'bg-rose-50 dark:bg-rose-950/20 text-rose-600' : 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400'}`}>
                      {broadcastResult.error ? '❌' : '✅'} {broadcastResult.message || broadcastResult.error}
                      {!broadcastResult.error && broadcastResult.sent !== undefined && (
                        <span className="ml-auto text-slate-500 font-semibold">Sent: {broadcastResult.sent} | Failed: {broadcastResult.failed}</span>
                      )}
                    </div>
                  )}

                  {/* Send button */}
                  <button
                    onClick={async () => {
                      if (!broadcastMessage.trim()) { toast.error('Please write a message first'); return; }
                      if (!window.confirm(`Send this message to ${broadcastTarget === 'all' ? 'ALL users' : broadcastTarget === 'buyers' ? 'all buyers' : 'all sellers'}?`)) return;
                      setBroadcastSending(true);
                      setBroadcastResult(null);
                      try {
                        const res = await api.post('/ecommerce/admin/broadcast-offer/', {
                          message: broadcastMessage,
                          target: broadcastTarget,
                        });
                        setBroadcastResult(res.data);
                        toast.success(`Sent to ${res.data.sent} users!`);
                      } catch (err) {
                        const errMsg = err.response?.data?.error || 'Failed to send broadcast';
                        setBroadcastResult({ error: errMsg });
                        toast.error(errMsg);
                      } finally {
                        setBroadcastSending(false);
                      }
                    }}
                    disabled={broadcastSending || !broadcastMessage.trim()}
                    className="w-full bg-green-600 hover:bg-green-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs py-4 rounded-2xl transition-colors flex items-center justify-center gap-2"
                  >
                    {broadcastSending ? (
                      <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Sending...</>
                    ) : (
                      <>📤 Send WhatsApp Broadcast</>
                    )}
                  </button>
                </div>

                {/* Info box */}
                <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 rounded-2xl p-4 text-xs font-semibold text-amber-700 dark:text-amber-400 space-y-1">
                  <p className="font-black">⚠️ How this works</p>
                  <p>• Messages are sent via Gupshup WhatsApp API to each user's registered phone number.</p>
                  <p>• Only users who have a saved delivery address with a phone number will receive the message.</p>
                  <p>• Sending to large lists takes a few seconds — wait for the result before closing.</p>
                </div>

                {/* Divider */}
                <div className="flex items-center gap-3 pt-2">
                  <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                  <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest">or</span>
                  <div className="flex-1 h-px bg-slate-200 dark:bg-slate-700" />
                </div>

                {/* Email Newsletter Broadcast */}
                <div>
                  <h3 className="font-extrabold text-sm dark:text-white flex items-center gap-2">✉️ Email Newsletter Broadcast</h3>
                  <p className="text-[11px] text-slate-500 mt-1">Send a promotional email to all newsletter subscribers.</p>
                </div>

                <div className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-3xl p-6 space-y-5 shadow-sm">

                  {/* Subscriber list */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">
                        📧 Subscribers
                        {subscriberCount !== null && (
                          <span className="ml-2 bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-300 px-2 py-0.5 rounded-full text-[9px]">
                            {subscriberCount} active
                          </span>
                        )}
                      </label>
                      <button
                        onClick={async () => {
                          setSubscriberListLoading(true);
                          try {
                            const res = await api.get('/ecommerce/newsletter/broadcast/');
                            setSubscriberList(res.data.subscribers || []);
                            setSubscriberCount(res.data.count);
                          } catch { setSubscriberList([]); }
                          finally { setSubscriberListLoading(false); }
                        }}
                        className="text-[10px] font-black text-blue-600 hover:text-blue-800 dark:text-blue-400 underline"
                      >
                        {subscriberListLoading ? 'Loading...' : subscriberList.length === 0 ? 'Load Subscribers →' : 'Refresh'}
                      </button>
                    </div>

                    {subscriberList.length > 0 && (
                      <div className="border border-slate-200 dark:border-slate-700 rounded-2xl overflow-hidden">
                        <div className="max-h-56 overflow-y-auto">
                          <table className="w-full text-xs">
                            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
                              <tr>
                                <th className="text-left px-4 py-2.5 font-black text-slate-500 dark:text-slate-400 text-[10px] uppercase tracking-wider">#</th>
                                <th className="text-left px-4 py-2.5 font-black text-slate-500 dark:text-slate-400 text-[10px] uppercase tracking-wider">Email</th>
                                <th className="text-left px-4 py-2.5 font-black text-slate-500 dark:text-slate-400 text-[10px] uppercase tracking-wider">Subscribed</th>
                                <th className="text-left px-4 py-2.5 font-black text-slate-500 dark:text-slate-400 text-[10px] uppercase tracking-wider">Status</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {subscriberList.map((sub, i) => (
                                <tr key={sub.id} className="bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                  <td className="px-4 py-2.5 font-bold text-slate-400">{i + 1}</td>
                                  <td className="px-4 py-2.5 font-semibold text-slate-700 dark:text-slate-300">{sub.email}</td>
                                  <td className="px-4 py-2.5 font-semibold text-slate-400 whitespace-nowrap">{sub.subscribed_at}</td>
                                  <td className="px-4 py-2.5">
                                    <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${sub.is_active ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600' : 'bg-slate-100 dark:bg-slate-800 text-slate-400'}`}>
                                      {sub.is_active ? 'Active' : 'Inactive'}
                                    </span>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div className="bg-slate-50 dark:bg-slate-800 px-4 py-2 text-[10px] font-semibold text-slate-400 border-t border-slate-200 dark:border-slate-700">
                          {subscriberList.length} total · {subscriberCount} active · emails will be sent to active subscribers only
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Quick email templates */}
                  <div className="space-y-2">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Quick Templates</label>
                    <div className="grid grid-cols-1 gap-2">
                      {[
                        { label: '🎉 Sale Offer', subject: '🎉 Big Sale is LIVE on Collabo!', msg: `Hi there!\n\nBig Sale is LIVE on Collabo right now!\n\nGet up to 50% OFF on top products. Limited time only — don't miss out!\n\n👉 Shop now: https://collabokart.com\n\nUse code SALE50 at checkout for extra savings.\n\nHappy Shopping,\nTeam Collabo` },
                        { label: '🆕 New Arrivals', subject: '🆕 New Products Just Dropped on Collabo!', msg: `Hi there!\n\nExciting news — new products just dropped on Collabo!\n\nCheck out the latest arrivals — fresh styles, unbeatable prices.\n\n👉 Browse now: https://collabokart.com\n\nBe the first to grab them before they sell out!\n\nHappy Shopping,\nTeam Collabo` },
                        { label: '⚡ Flash Deal', subject: '⚡ Flash Deal Alert — 24 Hours Only!', msg: `Hi there!\n\nFLASH DEAL ALERT!\n\nExclusive deals available for the next 24 hours only on Collabo.\n\nHurry — stock is limited!\n\n👉 Shop now: https://collabokart.com\n\nDon't miss out!\n\nTeam Collabo` },
                      ].map((t, i) => (
                        <button key={i} onClick={() => { setEmailSubject(t.subject); setEmailMessage(t.msg); }}
                          className="text-left px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-blue-400 hover:bg-blue-50/30 dark:hover:bg-blue-900/10 transition-all">
                          {t.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Subject */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Subject *</label>
                    <input
                      type="text"
                      value={emailSubject}
                      onChange={e => setEmailSubject(e.target.value)}
                      placeholder="e.g. Big Sale is LIVE on Collabo!"
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 text-xs font-semibold text-slate-800 dark:text-white outline-none focus:border-blue-400 transition-colors"
                    />
                  </div>

                  {/* Message */}
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest">Message *</label>
                    <textarea
                      rows={8}
                      value={emailMessage}
                      onChange={e => setEmailMessage(e.target.value)}
                      placeholder="Write your email message here..."
                      className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 text-xs font-semibold text-slate-800 dark:text-white outline-none focus:border-blue-400 resize-none transition-colors"
                    />
                    <p className="text-[10px] text-slate-400">{emailMessage.length} characters</p>
                  </div>

                  {/* Result */}
                  {emailResult && (
                    <div className={`rounded-2xl px-4 py-3 text-xs font-bold flex items-center gap-2 ${emailResult.error ? 'bg-rose-50 dark:bg-rose-950/20 text-rose-600' : 'bg-emerald-50 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400'}`}>
                      {emailResult.error ? '❌' : '✅'} {emailResult.message || emailResult.error}
                      {!emailResult.error && emailResult.sent !== undefined && (
                        <span className="ml-auto text-slate-500 font-semibold">Sent: {emailResult.sent} | Failed: {emailResult.failed}</span>
                      )}
                    </div>
                  )}

                  {/* Send button */}
                  <button
                    onClick={async () => {
                      if (!emailSubject.trim()) { toast.error('Please enter a subject'); return; }
                      if (!emailMessage.trim()) { toast.error('Please write a message'); return; }
                      if (!window.confirm(`Send this email to all newsletter subscribers?`)) return;
                      setEmailSending(true);
                      setEmailResult(null);
                      try {
                        const res = await api.post('/ecommerce/newsletter/broadcast/', {
                          subject: emailSubject.trim(),
                          message: emailMessage.trim(),
                        });
                        setEmailResult(res.data);
                        setSubscriberCount(null);
                        toast.success(`Email sent to ${res.data.sent} subscribers!`);
                      } catch (err) {
                        const errMsg = err.response?.data?.error || 'Failed to send email';
                        setEmailResult({ error: errMsg });
                        toast.error(errMsg);
                      } finally {
                        setEmailSending(false);
                      }
                    }}
                    disabled={emailSending || !emailSubject.trim() || !emailMessage.trim()}
                    className="w-full bg-blue-600 hover:bg-blue-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs py-4 rounded-2xl transition-colors flex items-center justify-center gap-2"
                  >
                    {emailSending ? (
                      <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Sending Emails...</>
                    ) : (
                      <>✉️ Send Email to All Subscribers</>
                    )}
                  </button>
                </div>

                <div className="bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800/40 rounded-2xl p-4 text-xs font-semibold text-blue-700 dark:text-blue-400 space-y-1">
                  <p className="font-black">📧 How email broadcast works</p>
                  <p>• Sends to all subscribers who signed up via the newsletter form in the footer.</p>
                  <p>• Requires Gmail SMTP or Brevo SMTP configured in server settings.</p>
                  <p>• Large lists may take 1-2 minutes — don't close the page until you see the result.</p>
                </div>
              </div>
            )}

            {/* Admin Ticket Management */}
            {adminView === 'tickets' && (user?.is_staff || user?.user_type === 'admin') && (
              <div className="space-y-6 animate-fadeIn">
                <div>
                  <h3 className="font-black text-lg dark:text-white flex items-center gap-2">
                    <Mail className="w-5 h-5 text-rose-500" /> Support Tickets
                  </h3>
                  <p className="text-[10px] text-slate-400 font-semibold mt-1">Manage customer support tickets. Reply and update status.</p>
                </div>
                {supportTickets.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-8 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/50 dark:border-slate-800/50">No support tickets found.</p>
                ) : (
                  <div className="space-y-4">
                    {supportTickets.map(ticket => (
                      <div key={ticket.id} className="bg-white dark:bg-slate-900 border border-slate-200/50 dark:border-slate-800/50 rounded-2xl p-5 space-y-3 shadow-sm">
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[9px] font-black text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">{ticket.ticket_number}</span>
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${ticket.priority === 'high' ? 'bg-red-100 text-red-700' : ticket.priority === 'medium' ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>{ticket.priority}</span>
                            <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded-full ${ticket.status === 'open' ? 'bg-blue-100 text-blue-700' : ticket.status === 'in_progress' ? 'bg-amber-100 text-amber-700' : ticket.status === 'resolved' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>{ticket.status}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <select
                              value={ticket.status}
                              onChange={async (e) => {
                                try {
                                  await api.patch(`/support/tickets/${ticket.id}/`, { status: e.target.value });
                                  fetchSupportTickets();
                                  toast.success('Ticket status updated');
                                } catch (err) { toast.error('Failed to update status'); }
                              }}
                              className="text-[10px] font-bold bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1 dark:text-white"
                            >
                              <option value="open">Open</option>
                              <option value="in_progress">In Progress</option>
                              <option value="resolved">Resolved</option>
                              <option value="closed">Closed</option>
                            </select>
                          </div>
                        </div>
                        <div>
                          <h4 className="text-sm font-bold dark:text-white">{ticket.subject}</h4>
                          <p className="text-[10px] text-slate-400 mt-0.5">By: {ticket.user_details?.username || 'User'} ({ticket.user_details?.email}) • {ticket.category} • {new Date(ticket.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800 rounded-xl p-3">{ticket.message}</p>
                        {ticket.admin_reply && (
                          <div className="p-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 rounded-xl">
                            <span className="text-[9px] font-black text-emerald-600 uppercase">Your Reply</span>
                            <p className="text-[11px] text-slate-700 dark:text-slate-300 mt-1">{ticket.admin_reply}</p>
                          </div>
                        )}
                        <div className="flex gap-2">
                          <input
                            type="text"
                            placeholder="Type your reply..."
                            id={`reply-${ticket.id}`}
                            className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                          />
                          <button
                            onClick={async () => {
                              const input = document.getElementById(`reply-${ticket.id}`);
                              const reply = input?.value?.trim();
                              if (!reply) { toast.error('Please type a reply'); return; }
                              try {
                                await api.patch(`/support/tickets/${ticket.id}/`, { admin_reply: reply, status: 'resolved' });
                                input.value = '';
                                fetchSupportTickets();
                                toast.success('Reply sent & ticket resolved');
                              } catch (err) { toast.error('Failed to send reply'); }
                            }}
                            className="bg-emerald-500 hover:bg-emerald-600 text-white font-black text-[10px] px-4 py-2 rounded-xl transition-colors"
                          >
                            Reply & Resolve
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

          </div>
        )}
      </main>

      {/* Media Upload Modal for Admin */}
      {mediaUploadProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl w-full max-w-lg max-h-[85vh] flex flex-col border border-slate-200 dark:border-slate-700">
            <div className="flex items-center justify-between p-4 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h3 className="font-black text-sm dark:text-white">Upload Media for Influencers</h3>
                <p className="text-[10px] text-slate-400 font-semibold">{mediaUploadProduct.name}</p>
              </div>
              <button onClick={() => setMediaUploadProduct(null)} className="p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <div className="p-4 space-y-4 overflow-y-auto flex-1">
              {/* Existing media */}
              {productMediaList.length > 0 && (
                <div>
                  <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-2">Uploaded Media ({productMediaList.length})</p>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {productMediaList.map((m) => (
                      <div key={m.id} className="relative group rounded-xl overflow-hidden border border-slate-100 dark:border-slate-700 bg-slate-50 dark:bg-slate-800">
                        {m.media_type === 'video' ? (
                          <div className="aspect-square flex items-center justify-center bg-slate-900">
                            <video src={m.file_url || m.file} className="w-full h-full object-cover" muted />
                            <div className="absolute inset-0 flex items-center justify-center"><Film className="w-5 h-5 text-white/70" /></div>
                          </div>
                        ) : (
                          <img loading="lazy" src={m.file_url || m.file} alt={m.title} className="aspect-square w-full object-cover" />
                        )}
                        <button
                          onClick={() => deleteMedia(m.id)}
                          className="absolute top-1 right-1 w-5 h-5 bg-red-500 text-white rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity text-[9px] font-black"
                        >X</button>
                        {m.title && <p className="text-[8px] text-slate-400 p-1 truncate">{m.title}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Upload new */}
              <div className="space-y-3">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Upload New</p>
                <div className="flex gap-2">
                  <select value={mediaUploadType} onChange={(e) => setMediaUploadType(e.target.value)}
                    className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold focus:outline-none dark:text-white">
                    <option value="image">Photo</option>
                    <option value="video">Video</option>
                  </select>
                  <input type="text" value={mediaUploadTitle} onChange={(e) => setMediaUploadTitle(e.target.value)}
                    placeholder="Title (optional)"
                    className="flex-1 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 text-xs font-bold focus:outline-none dark:text-white" />
                </div>
                <label className="flex flex-col items-center justify-center gap-2 py-6 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                  <Film className="w-5 h-5 text-slate-400" />
                  <span className="text-xs font-bold text-slate-400">
                    {mediaUploadFiles.length > 0
                      ? mediaUploadFiles.map(f => f.name).join(', ')
                      : 'Click to select photos or videos'}
                  </span>
                  <input type="file" className="hidden" multiple
                    accept="image/*,video/*"
                    onChange={(e) => {
                      const files = Array.from(e.target.files);
                      if (files.length > 0) {
                        setMediaUploadFiles(files);
                        if (files[0].type.startsWith('video')) setMediaUploadType('video');
                        else setMediaUploadType('image');
                      }
                    }} />
                </label>
              </div>
            </div>

            <div className="p-4 border-t border-slate-100 dark:border-slate-800 flex gap-2">
              <button onClick={() => setMediaUploadProduct(null)}
                className="flex-1 py-2.5 text-xs font-bold text-slate-500 bg-slate-100 dark:bg-slate-800 rounded-xl hover:bg-slate-200 transition-colors">
                Close
              </button>
              <button onClick={handleMediaUpload} disabled={mediaUploading || !mediaUploadFiles.length}
                className="flex-1 py-2.5 text-xs font-bold text-white bg-violet-600 hover:bg-violet-700 rounded-xl transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5">
                {mediaUploading ? 'Uploading...' : <><Film className="w-3.5 h-3.5" /> Upload</>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Order Modal */}
      {cancelModal && (
        <div className="fixed inset-0 z-[9999] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => { setCancelModal(null); setCancelReason(''); setCancelComment(''); setCancelFiles([]); }}>
          <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl max-w-md w-full overflow-hidden" onClick={e => e.stopPropagation()}>

            {/* Header */}
            <div className="bg-rose-50 dark:bg-rose-950/30 px-6 pt-6 pb-4 text-center border-b border-rose-100 dark:border-rose-900/40">
              <div className="w-12 h-12 bg-white dark:bg-slate-800 rounded-full flex items-center justify-center mx-auto mb-3 shadow-sm">
                <span className="text-2xl">🚫</span>
              </div>
              <h3 className="font-black text-base dark:text-white">Cancel Order</h3>
              <p className="text-[11px] text-slate-500 font-semibold mt-0.5">Order ID: <span className="font-black text-slate-700 dark:text-slate-300">{cancelModal.order_id}</span></p>
            </div>

            <div className="p-6 space-y-5 max-h-[70vh] overflow-y-auto">

              {/* Step 1: Reason dropdown */}
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1">
                  <span className="w-4 h-4 bg-rose-500 text-white rounded-full text-[9px] flex items-center justify-center font-black">1</span>
                  Select reason for cancellation *
                </label>
                <div className="relative">
                  <select
                    value={cancelReason}
                    onChange={e => { setCancelReason(e.target.value); if (e.target.value !== 'Other') setCancelComment(''); }}
                    className={`w-full appearance-none bg-slate-50 dark:bg-slate-800 border rounded-xl px-4 py-3 text-xs font-semibold outline-none transition-colors cursor-pointer pr-10 ${cancelReason ? 'border-rose-400 text-slate-800 dark:text-white' : 'border-slate-200 dark:border-slate-700 text-slate-400 dark:text-slate-500'} focus:border-rose-400`}
                  >
                    <option value="" disabled>— Choose a reason —</option>
                    {CANCEL_REASONS.map(reason => (
                      <option key={reason} value={reason}>{reason}</option>
                    ))}
                  </select>
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                  </span>
                </div>
                {cancelReason && cancelReason !== 'Other' && (
                  <p className="text-[10px] font-semibold text-rose-500 flex items-center gap-1 pl-1">✓ Selected: {cancelReason}</p>
                )}
              </div>

              {/* Step 2: Additional details */}
              <div className="space-y-2">
                <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1">
                  <span className="w-4 h-4 bg-slate-400 text-white rounded-full text-[9px] flex items-center justify-center font-black">2</span>
                  {cancelReason === 'Other' ? 'Describe your reason *' : 'Additional comments (optional)'}
                </label>
                <textarea
                  rows={3}
                  placeholder={cancelReason === 'Other' ? 'Please describe your reason...' : 'Any additional details? (optional)'}
                  value={cancelComment}
                  onChange={e => setCancelComment(e.target.value)}
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-800 dark:text-white outline-none focus:border-rose-400 resize-none transition-colors"
                />
              </div>

              {/* Step 3: Attachments — only makes sense once the buyer has actually received the product;
                  payment method/status is irrelevant since there's nothing physical to prove before that. */}
              {cancelModal.status === 'delivered' && (
                <div className="space-y-2">
                  <label className="text-[10px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-widest flex items-center gap-1">
                    <span className="w-4 h-4 bg-slate-400 text-white rounded-full text-[9px] flex items-center justify-center font-black">3</span>
                    Attach proof — screenshots / images / videos (optional)
                  </label>
                  <label className="flex flex-col items-center justify-center gap-1.5 border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl py-4 px-3 cursor-pointer hover:border-rose-300 dark:hover:border-rose-700 hover:bg-rose-50/40 dark:hover:bg-rose-950/10 transition-all">
                    <span className="text-xl">📎</span>
                    <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">Click to upload images or videos</span>
                    <span className="text-[9px] text-slate-400">JPG, PNG, MP4, MOV — max 10MB each</span>
                    <input type="file" multiple accept="image/*,video/*" className="hidden" onChange={e => setCancelFiles(prev => [...prev, ...Array.from(e.target.files)])} />
                  </label>
                  {cancelFiles.length > 0 && (
                    <div className="space-y-1.5">
                      {cancelFiles.map((f, i) => (
                        <div key={i} className="flex items-center justify-between bg-slate-50 dark:bg-slate-800 rounded-xl px-3 py-2 border border-slate-100 dark:border-slate-700">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm shrink-0">{f.type.startsWith('video') ? '🎥' : '🖼️'}</span>
                            <span className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate">{f.name}</span>
                            <span className="text-[9px] text-slate-400 shrink-0">{(f.size / 1024 / 1024).toFixed(1)}MB</span>
                          </div>
                          <button onClick={() => setCancelFiles(prev => prev.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-rose-500 ml-2 font-black text-xs shrink-0 transition-colors">✕</button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer Buttons */}
            <div className="flex gap-3 px-6 pb-6 pt-2">
              <button
                onClick={() => { setCancelModal(null); setCancelReason(''); setCancelComment(''); setCancelFiles([]); }}
                className="flex-1 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-white font-bold text-xs py-3.5 rounded-xl transition-colors"
              >
                Keep Order
              </button>
              <button
                onClick={handleCancelOrder}
                disabled={cancellingOrder || !cancelReason || (cancelReason === 'Other' && !cancelComment.trim())}
                className="flex-1 bg-rose-500 hover:bg-rose-600 disabled:opacity-40 disabled:cursor-not-allowed text-white font-bold text-xs py-3.5 rounded-xl transition-colors shadow-sm"
              >
                {cancellingOrder ? 'Cancelling...' : 'Yes, Cancel Order'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modals */}
      {activeProfileModal === 'username' && (
        <ChangeUsernameModal isOpen={true} onClose={() => setActiveProfileModal(null)} />
      )}
      {activeProfileModal === 'password' && (
        <ChangePasswordModal isOpen={true} onClose={() => setActiveProfileModal(null)} />
      )}
      {activeProfileModal === 'delete' && (
        <DeleteAccountModal isOpen={true} onClose={() => setActiveProfileModal(null)} />
      )}
      {activeProfileModal === 'devices' && (
        <DeviceManagementModal isOpen={true} onClose={() => setActiveProfileModal(null)} />
      )}

      {/* Confirm Modal */}
      {confirmModal && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setConfirmModal(null)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-6 text-center space-y-4">
              <div className="w-12 h-12 bg-rose-100 dark:bg-rose-900/30 rounded-full flex items-center justify-center mx-auto">
                <Info className="w-6 h-6 text-rose-500" />
              </div>
              <h3 className="text-base font-black text-slate-800 dark:text-white">{confirmModal.title}</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">{confirmModal.message}</p>
            </div>
            <div className="flex border-t border-slate-100 dark:border-slate-800">
              <button onClick={() => setConfirmModal(null)} className="flex-1 py-3 text-xs font-bold text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                Go Back
              </button>
              <button onClick={confirmModal.onConfirm} className={`flex-1 py-3 text-xs font-bold text-white ${confirmModal.confirmColor || 'bg-rose-500 hover:bg-rose-600'} transition-colors`}>
                {confirmModal.confirmText || 'Confirm'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reward Points Modal */}
      {showRewardModal && user && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowRewardModal(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden max-h-[90vh] overflow-y-auto" style={{ scrollbarWidth: 'none' }} onClick={e => e.stopPropagation()}>
            <div className="bg-gradient-to-r from-amber-500 to-orange-500 px-5 py-4 flex items-center gap-3 relative">
              <button onClick={() => setShowRewardModal(false)} className="absolute top-3 right-3 text-white/70 hover:text-white"><X className="w-4 h-4" /></button>
              <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm flex-shrink-0">
                <Award className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-black text-white leading-none">{user.reward_points} <span className="text-sm font-bold text-white/80">Points</span></h2>
                <p className="text-[10px] text-white/70 font-semibold">Collabo Reward Points</p>
              </div>
            </div>
            <div className="p-4 space-y-3">
              <h3 className="font-black text-[11px] text-slate-800 dark:text-white uppercase tracking-wider">How to Earn Points</h3>
              <div className="space-y-2">
                <div className="flex items-center gap-2.5 bg-slate-50 dark:bg-slate-800 rounded-lg p-2.5">
                  <div className="w-7 h-7 rounded-md bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center flex-shrink-0">
                    <LogIn className="w-3.5 h-3.5 text-violet-600" />
                  </div>
                  <div className="flex-1">
                    <p className="text-[11px] font-bold text-slate-800 dark:text-white">Signup Bonus</p>
                    <p className="text-[9px] text-slate-500">Create a new account and get <span className="font-black text-violet-600">+10 points</span> instantly as a welcome gift!</p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 bg-slate-50 dark:bg-slate-800 rounded-lg p-2.5">
                  <div className="w-7 h-7 rounded-md bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center flex-shrink-0">
                    <ShoppingBag className="w-3.5 h-3.5 text-blue-600" />
                  </div>
                  <div className="flex-1">
                    <p className="text-[11px] font-bold text-slate-800 dark:text-white">Purchase Rewards</p>
                    <p className="text-[9px] text-slate-500">For every <span className="font-black text-blue-600">₹100 you spend</span>, you earn <span className="font-black text-blue-600">1 reward point (₹1)</span>. Points are added automatically after your order is placed.</p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 bg-slate-50 dark:bg-slate-800 rounded-lg p-2.5">
                  <div className="w-7 h-7 rounded-md bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center flex-shrink-0">
                    <Star className="w-3.5 h-3.5 text-emerald-600" />
                  </div>
                  <div className="flex-1">
                    <p className="text-[11px] font-bold text-slate-800 dark:text-white">Write a Review</p>
                    <p className="text-[9px] text-slate-500">Share your experience! You earn <span className="font-black text-emerald-600">+5 points</span> for every product review you write after purchasing.</p>
                  </div>
                </div>
              </div>

              <hr className="border-slate-100 dark:border-slate-800" />

              <h3 className="font-black text-[11px] text-slate-800 dark:text-white uppercase tracking-wider">How to Redeem</h3>
              <div className="space-y-2">
                <div className="flex items-center gap-2.5 bg-amber-50 dark:bg-amber-900/20 rounded-lg p-2.5">
                  <div className="w-7 h-7 rounded-md bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center flex-shrink-0">
                    <CreditCard className="w-3.5 h-3.5 text-amber-600" />
                  </div>
                  <div className="flex-1">
                    <p className="text-[11px] font-bold text-slate-800 dark:text-white">Apply at Checkout</p>
                    <p className="text-[9px] text-slate-500">Once you reach <span className="font-black text-amber-600">100 points</span>, a "Redeem" button appears at checkout. Each point = ₹1 discount on your order total.</p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 bg-rose-50 dark:bg-rose-900/20 rounded-lg p-2.5">
                  <div className="w-7 h-7 rounded-md bg-rose-100 dark:bg-rose-900/30 flex items-center justify-center flex-shrink-0">
                    <Info className="w-3.5 h-3.5 text-rose-600" />
                  </div>
                  <div className="flex-1">
                    <p className="text-[11px] font-bold text-slate-800 dark:text-white">Important</p>
                    <p className="text-[9px] text-slate-500">Minimum <span className="font-black text-rose-600">100 points</span> needed to redeem. Points below 100 cannot be used. Keep shopping & reviewing to reach the threshold!</p>
                  </div>
                </div>
              </div>

              <hr className="border-slate-100 dark:border-slate-800" />

              <h3 className="font-black text-[11px] text-slate-800 dark:text-white uppercase tracking-wider">Examples</h3>
              <div className="bg-slate-50 dark:bg-slate-800 rounded-lg p-2.5 space-y-1.5">
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-500">Create a new account</span>
                  <span className="font-black text-violet-600">+10 points (₹10)</span>
                </div>
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-500">Purchase worth ₹500</span>
                  <span className="font-black text-blue-600">+5 points (₹5)</span>
                </div>
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-500">Purchase worth ₹1,000</span>
                  <span className="font-black text-blue-600">+10 points (₹10)</span>
                </div>
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-500">Write a product review</span>
                  <span className="font-black text-emerald-600">+5 points (₹5)</span>
                </div>
                <hr className="border-slate-200 dark:border-slate-700" />
                <div className="flex justify-between text-[10px]">
                  <span className="text-slate-500 font-bold">Redeem 150 points</span>
                  <span className="font-black text-amber-600">₹150 off your order</span>
                </div>
              </div>

              <div className="bg-slate-100 dark:bg-slate-800 rounded-lg p-2.5 text-center">
                <p className="text-[10px] text-slate-500 dark:text-slate-400 font-semibold">
                  {user.reward_points >= 100
                    ? <span className="text-emerald-600 dark:text-emerald-400 font-black">You can redeem ₹{user.reward_points} off at checkout!</span>
                    : <span>Earn <span className="font-black text-amber-600">{100 - user.reward_points} more</span> points to start redeeming.</span>
                  }
                </p>
              </div>

              <button
                onClick={() => { setShowRewardModal(false); setCurrentView('home'); }}
                className="w-full bg-gradient-to-r from-amber-500 to-orange-500 text-white font-black text-[11px] py-2.5 rounded-xl hover:opacity-90 transition-opacity"
              >
                Shop & Earn More Points
              </button>
            </div>
          </div>
        </div>
      )}

      {referModalData && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setReferModalData(null)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-sm w-full overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="bg-gradient-to-r from-violet-600 to-fuchsia-600 px-5 py-4 flex items-center gap-3 relative">
              <button onClick={() => setReferModalData(null)} className="absolute top-4 right-4 text-white/70 hover:text-white"><X className="w-4 h-4" /></button>
              <div className="w-10 h-10 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm flex-shrink-0">
                <Gift className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-base font-black text-white leading-tight">Refer & Earn</h2>
                <p className="text-[10px] text-white/80 font-medium">Earn wallet cash rewards</p>
              </div>
            </div>
            
            <div className="p-5 space-y-4">
              {/* Product Summary */}
              <div className="bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-slate-800 rounded-xl p-3 flex gap-3 items-center">
                <div className="w-10 h-10 rounded-lg bg-violet-100 dark:bg-violet-900/30 flex items-center justify-center shrink-0">
                  <Gift className="w-5 h-5 text-violet-600 dark:text-violet-400" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[9px] text-slate-400 font-bold uppercase tracking-wider">Product</p>
                  <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{referModalData.product_name}</p>
                </div>
              </div>

              {/* Steps */}
              <div className="space-y-3.5">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">How it works</p>
                <div className="space-y-3">
                  <div className="flex gap-3">
                    <div className="w-6 h-6 rounded-full bg-violet-50 dark:bg-violet-900/20 text-violet-600 dark:text-violet-400 flex items-center justify-center text-xs font-black shrink-0">
                      1
                    </div>
                    <div>
                      <h4 className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Copy your link</h4>
                      <p className="text-[10px] text-slate-400">Get the unique referral link generated for your account.</p>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <div className="w-6 h-6 rounded-full bg-violet-50 dark:bg-violet-900/20 text-violet-600 dark:text-violet-400 flex items-center justify-center text-xs font-black shrink-0">
                      2
                    </div>
                    <div>
                      <h4 className="text-[11px] font-bold text-slate-700 dark:text-slate-200">Share it with friends</h4>
                      <p className="text-[10px] text-slate-400">Send the link to others or post it on social media platforms.</p>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <div className="w-6 h-6 rounded-full bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xs font-black shrink-0">
                      3
                    </div>
                    <div>
                      <h4 className="text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                        Earn <span className="text-emerald-600 dark:text-emerald-400 font-black">{referModalData.link_discount_percent}% Cash Reward</span>
                      </h4>
                      <p className="text-[10px] text-slate-400">Get {referModalData.link_discount_percent}% of the order amount in your wallet when someone buys through your link.</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Link Container */}
              <div className="space-y-1.5">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">Your Referral Link</p>
                <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl p-2.5">
                  <span className="flex-1 text-[10px] font-mono text-slate-600 dark:text-slate-300 truncate select-all">{referModalData.referral_link}</span>
                  <button
                    onClick={() => { navigator.clipboard.writeText(referModalData.referral_link); showToast('Referral link copied!'); }}
                    className="flex-shrink-0 p-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 dark:bg-slate-700 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 transition-colors"
                    title="Copy link"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Share button */}
              <button
                onClick={() => {
                  if (navigator.share) {
                    navigator.share({
                      title: `${referModalData.product_name} on Collabo`,
                      text: `Check out ${referModalData.product_name} on Collabo! Use my link and we both benefit 🎁`,
                      url: referModalData.referral_link,
                    }).catch(() => {});
                  } else {
                    navigator.clipboard.writeText(referModalData.referral_link);
                    showToast('Referral link copied!');
                  }
                  setReferModalData(null);
                }}
                className="w-full bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white font-black text-xs py-3 rounded-xl hover:opacity-95 transition-opacity flex items-center justify-center gap-2 shadow-lg shadow-violet-500/20"
              >
                <Share2 className="w-4 h-4" />
                Share & Earn
              </button>
            </div>
          </div>
        </div>
      )}

      {showInviteModal && user && (() => {
        const inviteLink = `${window.location.origin}/register?affiliate=${user.affiliate_code}`;
        return (
          <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowInviteModal(false)}>
            <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden" onClick={e => e.stopPropagation()}>
              <div className="bg-gradient-to-r from-[#004e6e] to-orange-500 px-7 py-6 flex items-center gap-4 relative">
                <button onClick={() => setShowInviteModal(false)} className="absolute top-4 right-4 text-white/70 hover:text-white"><X className="w-5 h-5" /></button>
                <div className="w-14 h-14 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm flex-shrink-0">
                  <Users className="w-7 h-7 text-white" />
                </div>
                <div>
                  <h2 className="text-2xl font-black text-white leading-tight">Invite Friends</h2>
                  <p className="text-sm text-white/70 font-semibold">Your personal invite link</p>
                </div>
              </div>
              <div className="p-7 space-y-5">
                <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
                  Share this link with friends and contacts who don't have an account yet. When they sign up through it, you earn a wallet reward on <span className="font-bold text-slate-700 dark:text-slate-200">every order they ever place</span> — and if you were invited by someone, they earn half of that too. 2 levels deep.
                </p>
                <div className="flex items-center gap-3 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-4">
                  <span className="flex-1 text-sm font-mono text-slate-600 dark:text-slate-300 truncate">{inviteLink}</span>
                  <button
                    onClick={() => { navigator.clipboard.writeText(inviteLink); showToast('Invite link copied!'); }}
                    className="flex-shrink-0 p-2.5 rounded-lg bg-[#004e6e] hover:bg-[#003a52] text-white transition-colors"
                    title="Copy link"
                  >
                    <Copy className="w-5 h-5" />
                  </button>
                </div>
                <button
                  onClick={() => {
                    if (navigator.share) {
                      navigator.share({
                        title: 'Join me on Collabo',
                        text: 'Join Collabo using my invite link — sign up and start shopping!',
                        url: inviteLink,
                      }).catch(() => {});
                    } else {
                      navigator.clipboard.writeText(inviteLink);
                      showToast('Invite link copied!');
                    }
                    setShowInviteModal(false);
                  }}
                  className="w-full bg-gradient-to-r from-[#004e6e] to-orange-500 text-white font-black text-sm py-3.5 rounded-xl hover:opacity-90 transition-opacity flex items-center justify-center gap-2"
                >
                  <Share2 className="w-5 h-5" />
                  Copy & Share
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {bulkEditOpen && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => !bulkSubmitting && setBulkEditOpen(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-black text-sm dark:text-white flex items-center gap-2"><Edit className="w-4 h-4 text-orange-500" /> Bulk edit {selectedCatalogIds.length} product{selectedCatalogIds.length === 1 ? '' : 's'}</h3>
              <button onClick={() => !bulkSubmitting && setBulkEditOpen(false)} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-500 dark:text-slate-400 font-semibold leading-relaxed">
                Leave a field blank to leave it unchanged. Price % and stock change apply to every selected product's current values. Products with variants are skipped here — edit their variants individually.
              </p>
              <div className="space-y-1">
                <label className="font-bold text-slate-450 dark:text-slate-400">Change price by % (e.g. 10 = +10%, -10 = -10%)</label>
                <input
                  type="number" value={bulkPriceDelta}
                  onChange={(e) => setBulkPriceDelta(e.target.value)}
                  placeholder="e.g. -10"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-sm"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold text-slate-450 dark:text-slate-400">Change stock by (e.g. 20 = add 20, -5 = remove 5)</label>
                <input
                  type="number" value={bulkStockDelta}
                  onChange={(e) => setBulkStockDelta(e.target.value)}
                  placeholder="e.g. 20"
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 focus:outline-none dark:text-white font-bold text-sm"
                />
              </div>
              <div className="flex gap-3 pt-2">
                <button
                  disabled={bulkSubmitting || (!bulkPriceDelta && !bulkStockDelta)}
                  onClick={async () => {
                    setBulkSubmitting(true);
                    try {
                      const priceFactor = bulkPriceDelta ? (1 + Number(bulkPriceDelta) / 100) : null;
                      const stockDelta = bulkStockDelta ? Number(bulkStockDelta) : null;
                      const updates = selectedCatalogIds.map(id => {
                        const p = sellerProducts.find(sp => sp.id === id);
                        const row = { id };
                        if (p && priceFactor !== null) {
                          row.price = Math.max(0, Math.round(Number(p.price) * priceFactor * 100) / 100);
                        }
                        if (p && stockDelta !== null) {
                          row.stock = Math.max(0, Number(p.stock) + stockDelta);
                        }
                        return row;
                      });
                      const res = await api.post('/ecommerce/products/bulk-update/', { updates });
                      const errCount = (res.data.errors || []).length;
                      showToast(errCount ? `Updated ${res.data.updated.length}, ${errCount} skipped (has variants or not owned)` : `Updated ${res.data.updated.length} product(s)`, errCount ? 'error' : 'success');
                      setBulkEditOpen(false);
                      setSelectedCatalogIds([]);
                      setBulkPriceDelta('');
                      setBulkStockDelta('');
                      fetchSellerProducts();
                      fetchProducts();
                    } catch (err) {
                      console.error('Bulk update failed:', err);
                      showToast('Bulk update failed', 'error');
                    } finally {
                      setBulkSubmitting(false);
                    }
                  }}
                  className="flex-1 bg-slate-950 hover:bg-slate-900 disabled:opacity-40 disabled:cursor-not-allowed text-white font-black text-xs py-3 rounded-xl transition-colors"
                >
                  {bulkSubmitting ? 'Applying…' : 'Apply to selected'}
                </button>
                <button
                  disabled={bulkSubmitting}
                  onClick={() => setBulkEditOpen(false)}
                  className="px-4 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-750 text-slate-700 dark:text-slate-300 font-black text-xs py-3 rounded-xl transition-colors"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showBulkUpload && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={closeBulkUpload}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-2xl w-full max-h-[90vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-black text-sm dark:text-white flex items-center gap-2"><Upload className="w-4 h-4 text-orange-500" /> Bulk upload products (Excel / CSV)</h3>
              <button onClick={closeBulkUpload} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-5 space-y-4 text-xs">
              <p className="text-slate-500 dark:text-slate-400 font-semibold leading-relaxed">
                Download the inventory template, add your products under its headings (Shopify product export layout: Handle, Title, Body (HTML), Type = category, Variant Price, Variant Inventory Qty, Image Src; extra photos go on extra rows with the same Handle), then upload it here. Products that already exist (same name) are skipped.
              </p>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => downloadBulkTemplate()} className="flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold px-3 py-2 rounded-lg transition-colors">Download inventory CSV template</button>
              </div>

              <label className="block cursor-pointer text-center bg-slate-50 dark:bg-slate-800 border border-dashed border-slate-300 dark:border-slate-600 hover:border-orange-400 rounded-xl py-5 px-3 font-bold text-slate-500 dark:text-slate-300 transition-colors">
                {bulkFile ? `${bulkFile.name} (${(bulkFile.size / 1024).toFixed(0)} KB)` : 'Choose Excel (.xlsx) or CSV file'}
                <input type="file" accept=".xlsx,.csv,text/csv" className="hidden" onChange={(e) => { setBulkFile(e.target.files[0] || null); setBulkPreview(null); e.target.value = ''; }} />
              </label>

              <div className="flex items-center gap-3">
                <label className="font-bold text-slate-500 dark:text-slate-400 flex-1">Stock to use when the file says 0 or blank</label>
                <input
                  type="number" min="0" value={bulkStock}
                  onChange={(e) => { setBulkStock(e.target.value); setBulkPreview(null); }}
                  className="w-24 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl py-2 px-3 font-bold focus:outline-none dark:text-white"
                />
              </div>

              {bulkPreview && (
                <div className="space-y-3">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    {[
                      { key: 'new', n: bulkPreview.new_count ?? bulkPreview.created_count ?? 0, label: bulkPreview.dry_run === false ? 'imported' : 'will be added', box: 'bg-emerald-50 dark:bg-emerald-900/20', num: 'text-emerald-600', lab: 'text-emerald-700 dark:text-emerald-300', ring: 'ring-emerald-400' },
                      { key: 'duplicate', n: bulkPreview.duplicate_count || 0, label: 'already exist', box: 'bg-amber-50 dark:bg-amber-900/20', num: 'text-amber-600', lab: 'text-amber-700 dark:text-amber-300', ring: 'ring-amber-400' },
                      { key: 'skipped', n: bulkPreview.skipped_count || 0, label: 'skipped', box: 'bg-slate-100 dark:bg-slate-800', num: 'text-slate-600 dark:text-slate-200', lab: 'text-slate-500', ring: 'ring-slate-400' },
                    ].map(t => (
                      <button
                        key={t.key}
                        type="button"
                        disabled={t.n === 0}
                        onClick={() => setBulkFilter(bulkFilter === t.key ? 'all' : t.key)}
                        className={`rounded-xl py-2 transition-all ${t.box} ${t.n === 0 ? 'opacity-60 cursor-default' : 'hover:shadow-md cursor-pointer'} ${bulkFilter === t.key ? `ring-2 ${t.ring}` : ''}`}
                      >
                        <div className={`text-lg font-black ${t.num}`}>{t.n}</div>
                        <div className={`text-[10px] font-bold ${t.lab}`}>{t.label}</div>
                      </button>
                    ))}
                  </div>
                  {bulkFilter !== 'all' && (
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-500">
                      <span>Showing: {bulkFilter === 'new' ? (bulkPreview.dry_run === false ? 'imported products' : 'products that will be added') : bulkFilter === 'duplicate' ? 'products that already exist' : 'skipped rows'}</span>
                      <button onClick={() => setBulkFilter('all')} className="text-orange-600 hover:text-orange-700 underline">Show all</button>
                    </div>
                  )}
                  <div className="max-h-56 overflow-y-auto rounded-xl border border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                    {(bulkPreview.items || []).filter(it => bulkFilter === 'all' || (bulkFilter === 'new' ? (it.status === 'new' || it.status === 'created') : it.status === bulkFilter)).map((it, i) => (
                      <div key={i} className="flex items-center gap-2 px-3 py-2">
                        <span className={`w-2 h-2 rounded-full flex-shrink-0 ${it.status === 'new' || it.status === 'created' ? 'bg-emerald-500' : it.status === 'duplicate' ? 'bg-amber-500' : 'bg-slate-400'}`} />
                        <div className="w-11 h-11 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 overflow-hidden flex items-center justify-center flex-shrink-0">
                          {it.image ? (
                            <img
                              src={it.image}
                              alt=""
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-contain"
                              onError={(e) => { e.currentTarget.style.display = 'none'; e.currentTarget.parentNode.dataset.broken = '1'; }}
                            />
                          ) : null}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-slate-700 dark:text-slate-200 truncate">{it.name || it.handle}</div>
                          <div className="text-[10px] text-slate-400 font-semibold truncate">
                            {it.status === 'new' || it.status === 'created'
                              ? `${it.category}${it.new_category ? ' (new category)' : ''} · ₹${it.price} · stock ${it.stock} · ${it.images} photo${it.images === 1 ? '' : 's'}${it.variants > 1 ? ` · ${it.variants} options in file (first one imported)` : ''}`
                              : it.status === 'duplicate' && it.existing_id
                                ? `Already in your catalog as "${it.existing_name}" (ID ${it.existing_id}) · ₹${it.existing_price} · stock ${it.existing_stock} · left unchanged`
                                : it.reason}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  {!isAdminUser && (bulkPreview.new_count > 0) && (
                    <p className="text-[11px] font-semibold text-amber-600">Your products will appear in the shop after an admin approves them.</p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button onClick={closeBulkUpload} className="px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 font-extrabold text-slate-600 dark:text-slate-300">Cancel</button>
                {bulkPreview && bulkPreview.dry_run && bulkPreview.new_count > 0 ? (
                  <button disabled={bulkBusy} onClick={() => sendBulkCsv(false)} className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-extrabold disabled:opacity-50">
                    {bulkBusy ? 'Importing...' : `Import ${bulkPreview.new_count} product${bulkPreview.new_count === 1 ? '' : 's'}`}
                  </button>
                ) : (
                  <button disabled={bulkBusy || !bulkFile} onClick={() => sendBulkCsv(true)} className="px-4 py-2.5 rounded-xl bg-slate-950 hover:bg-slate-900 text-white font-extrabold disabled:opacity-50">
                    {bulkBusy ? 'Checking...' : 'Preview'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showAddressPicker && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowAddressPicker(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-md w-full max-h-[85vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800">
              <h3 className="font-black text-sm dark:text-white flex items-center gap-2"><MapPin className="w-4 h-4 text-orange-500" /> Choose your delivery address</h3>
              <button onClick={() => setShowAddressPicker(false)} className="text-slate-400 hover:text-slate-600"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4 space-y-3">
              {(Array.isArray(addresses) ? addresses : []).length === 0 && (
                <p className="text-xs text-slate-500 font-semibold">You have no saved addresses yet.</p>
              )}
              {(Array.isArray(addresses) ? addresses : []).map((addr, idx) => (
                <div
                  key={addr.id || idx}
                  role="button"
                  tabIndex={0}
                  onClick={() => { setSelectedAddress(idx); setShowAddressPicker(false); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { setSelectedAddress(idx); setShowAddressPicker(false); } }}
                  className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer ${selectedAddress === idx ? 'border-orange-500 bg-orange-500/5' : 'border-slate-200 dark:border-slate-800 hover:border-slate-300'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-xs dark:text-white">{addr.name}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => { handleEditAddress(addr, e); setShowAddressPicker(false); setCurrentView('checkout'); }}
                        title="Edit address"
                        aria-label="Edit address"
                        className="p-1 rounded-md text-orange-600 hover:text-orange-700 hover:bg-orange-100/70 transition-colors"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      {selectedAddress === idx && <CheckCircle2 className="w-4 h-4 text-orange-500" />}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 font-semibold leading-relaxed mt-1">
                    {addr.street_address}, {addr.city}{addr.district ? `, ${addr.district}` : ''}, {addr.state} - {addr.postal_code}
                  </p>
                  {addr.is_default && <span className="inline-block mt-1 text-[9px] font-black uppercase tracking-wider text-slate-400">Default</span>}
                </div>
              ))}
              <button
                onClick={() => { setShowAddressPicker(false); setShowAddressForm(true); setCurrentView('checkout'); }}
                className="w-full py-2.5 rounded-xl border border-dashed border-orange-300 text-orange-600 hover:bg-orange-50 dark:hover:bg-slate-800 text-xs font-extrabold flex items-center justify-center gap-1.5"
              >
                <PlusCircle className="w-3.5 h-3.5" /> Add a new address
              </button>
            </div>
          </div>
        </div>
      )}

      {showWalletModal && walletData && (
        <div className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setShowWalletModal(false)}>
          <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden max-h-[90vh] overflow-y-auto border border-slate-200 dark:border-slate-800" style={{ scrollbarWidth: 'none' }} onClick={e => e.stopPropagation()}>
            <div className="bg-gradient-to-r from-orange-500 to-amber-500 px-7 py-6 flex items-center gap-4 relative shadow-sm">
              <button onClick={() => setShowWalletModal(false)} className="absolute top-4 right-4 text-white/80 hover:text-white transition-colors"><X className="w-5 h-5" /></button>
              <div className="w-14 h-14 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm flex-shrink-0">
                <Gift className="w-7 h-7 text-white" />
              </div>
              <div>
                <h2 className="text-3xl font-black text-white leading-none">₹{walletData.balance}</h2>
                <p className="text-sm text-white/80 font-semibold">Referral Wallet Balance{walletData.pending > 0 ? ` · ₹${walletData.pending} pending` : ''}</p>
              </div>
              <button
                type="button"
                onClick={() => { setShowWalletModal(false); navigate('/creators'); }}
                className="absolute bottom-4 right-4 inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-white/20 hover:bg-white/30 border border-white/30 text-white text-xs font-bold backdrop-blur-sm transition-colors"
              >
                Know more <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="p-7 space-y-5">
              {/* Total earnings & referral count */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm">
                  <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">Total Earnings</p>
                  <p className="text-xl font-black text-slate-800 dark:text-white">₹{walletData.total_earnings ?? 0}</p>
                </div>
                <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm">
                  <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1">Referred Users</p>
                  <p className="text-xl font-black text-slate-800 dark:text-white">{walletData.referred_users_count ?? 0}</p>
                </div>
              </div>

              {/* How it works — numbered steps */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm">
                <p className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-3">How it works</p>
                <div className="space-y-3">
                  <div className="flex gap-3">
                    <div className="w-6 h-6 rounded-full bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 flex items-center justify-center text-xs font-black shrink-0">1</div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">Get your link</h4>
                      <p className="text-[11px] text-slate-400">Tap "Refer & Earn" on any product to generate your unique referral link.</p>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <div className="w-6 h-6 rounded-full bg-orange-50 dark:bg-orange-900/20 text-orange-600 dark:text-orange-400 flex items-center justify-center text-xs font-black shrink-0">2</div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">Share it</h4>
                      <p className="text-[11px] text-slate-400">Send the link to friends or post it wherever you like.</p>
                    </div>
                  </div>
                  <div className="flex gap-3">
                    <div className="w-6 h-6 rounded-full bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xs font-black shrink-0">3</div>
                    <div>
                      <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">Earn when they buy</h4>
                      <p className="text-[11px] text-slate-400">You get a cash reward in this wallet — and if someone referred you, they earn a share too.</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Withdraw as cash — redeemable any time, independent of checkout */}
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-md bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center flex-shrink-0">
                      <Wallet className="w-4 h-4 text-orange-600" />
                    </div>
                    <p className="text-sm font-bold text-slate-800 dark:text-white">Withdraw as Cash</p>
                  </div>
                  {walletData.balance > 0 && (
                    <button
                      onClick={() => {
                        if (!showWithdrawForm) setWithdrawAmount(String(walletData.balance));
                        setShowWithdrawForm(!showWithdrawForm);
                      }}
                      className="text-xs font-black text-orange-600 hover:underline"
                    >
                      {showWithdrawForm ? 'Cancel' : 'Claim'}
                    </button>
                  )}
                </div>
                {walletData.balance <= 0 ? (
                  <p className="text-xs text-slate-500">You have ₹0 to withdraw right now — refer a product to start earning.</p>
                ) : showWithdrawForm ? (
                  <div className="space-y-3">
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      max={walletData.balance}
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(e.target.value)}
                      placeholder={`Amount — up to ₹${walletData.balance}`}
                      className="w-full text-sm bg-white dark:bg-slate-800 border border-orange-200 dark:border-orange-700 rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                    />

                    {walletData.bank_details && !editBankDetails ? (
                      <div className="flex items-center justify-between bg-white dark:bg-slate-800 border border-orange-200 dark:border-orange-700 rounded-lg px-3.5 py-3">
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-700 dark:text-slate-200 truncate">{walletData.bank_details.account_holder_name}</p>
                          <p className="text-xs text-slate-400 font-mono">••••{walletData.bank_details.account_number.slice(-4)} · {walletData.bank_details.ifsc_code}</p>
                        </div>
                        <button
                          onClick={() => {
                            setEditBankDetails(true);
                            setWithdrawAccountName(walletData.bank_details.account_holder_name);
                            setWithdrawAccountNumber(walletData.bank_details.account_number);
                            setWithdrawIfsc(walletData.bank_details.ifsc_code);
                          }}
                          className="text-xs font-black text-orange-600 hover:underline flex-shrink-0 ml-2"
                        >
                          Change
                        </button>
                      </div>
                    ) : (
                      <>
                        <input
                          type="text"
                          value={withdrawAccountName}
                          onChange={(e) => setWithdrawAccountName(e.target.value)}
                          placeholder="Account holder name"
                          className="w-full text-sm bg-white dark:bg-slate-800 border border-orange-200 dark:border-orange-700 rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                        <input
                          type="text"
                          value={withdrawAccountNumber}
                          onChange={(e) => setWithdrawAccountNumber(e.target.value.replace(/\D/g, ''))}
                          placeholder="Bank account number"
                          className="w-full text-sm bg-white dark:bg-slate-800 border border-orange-200 dark:border-orange-700 rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white"
                        />
                        <input
                          type="text"
                          value={withdrawIfsc}
                          onChange={(e) => setWithdrawIfsc(e.target.value.toUpperCase())}
                          placeholder="IFSC code"
                          className="w-full text-sm bg-white dark:bg-slate-800 border border-orange-200 dark:border-orange-700 rounded-lg px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-orange-500 dark:text-white uppercase"
                        />
                      </>
                    )}

                    <p className="text-xs text-slate-400">
                      {walletData.bank_details ? "This is a one-time save — you won't be asked again unless you tap Change." : "Saved after your first request — you won't need to enter it again."}
                    </p>

                    <button
                      onClick={handleWithdraw}
                      disabled={withdrawing}
                      className="w-full bg-slate-950 hover:bg-slate-900 dark:bg-orange-600 dark:hover:bg-orange-700 disabled:opacity-50 text-white text-sm font-black px-4 py-3 rounded-lg transition-colors shadow-sm"
                    >
                      {withdrawing ? 'Requesting...' : 'Request Withdrawal'}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">Request a cash withdrawal any time — an admin reviews and processes it to your bank.</p>
                )}
              </div>

              {walletPayouts.length > 0 && (
                <>
                  <h3 className="font-black text-sm text-slate-800 dark:text-white uppercase tracking-wider pt-1">Withdrawal Requests</h3>
                  <div className="space-y-2">
                    {walletPayouts.map(p => (
                      <div key={p.id} className="flex items-center justify-between bg-slate-50 dark:bg-slate-800 rounded-lg p-3.5">
                        <div>
                          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">₹{p.amount}</p>
                          <p className="text-xs text-slate-400">{new Date(p.requested_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                        </div>
                        <span className={`text-xs font-black px-2.5 py-1 rounded-full ${p.status === 'completed' ? 'bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600' : p.status === 'rejected' ? 'bg-rose-100 dark:bg-rose-900/30 text-rose-500' : 'bg-amber-100 dark:bg-amber-900/30 text-amber-600'}`}>
                          {p.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}

              <h3 className="font-black text-sm text-slate-800 dark:text-white uppercase tracking-wider pt-1">Recent Activity</h3>
              {walletData.transactions.length === 0 ? (
                <p className="text-sm text-slate-400 text-center py-4">No referral earnings yet — start sharing product links!</p>
              ) : (
                <div className="space-y-2">
                  {walletData.transactions.map(tx => {
                    const levelLabel = tx.level === 0 ? 'Redeemed' : tx.level === 2 ? 'Upline bonus' : 'Direct referral';
                    const levelBadgeClass = tx.level === 0
                      ? 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300'
                      : tx.level === 2
                        ? 'bg-indigo-100 dark:bg-indigo-900/30 text-indigo-600 dark:text-indigo-400'
                        : 'bg-orange-100 dark:bg-orange-900/30 text-orange-600 dark:text-orange-400';
                    return (
                      <div key={tx.id} className="flex items-center justify-between gap-3 bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-750 rounded-lg px-3.5 py-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-bold text-slate-700 dark:text-slate-200 truncate">{tx.reason}</p>
                          <div className="flex items-center gap-1.5 mt-1">
                            <span className={`text-[9px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded ${levelBadgeClass}`}>{levelLabel}</span>
                            <span className="text-[10px] text-slate-400">{new Date(tx.created_at).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                          </div>
                        </div>
                        <span className={`text-xs font-black flex-shrink-0 ${tx.amount < 0 ? 'text-rose-500' : tx.status === 'completed' ? 'text-emerald-600' : tx.status === 'pending' ? 'text-amber-500' : 'text-slate-400 line-through'}`}>{tx.amount < 0 ? '-' : '+'}₹{Math.abs(tx.amount)}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div className={`fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:bottom-6 px-6 py-3.5 rounded-2xl shadow-2xl border backdrop-blur-md z-50 flex items-center gap-3 animate-slideIn ${
          toastType === 'error'
            ? 'bg-red-600/95 dark:bg-red-500/95 text-white border-red-700 dark:border-red-400'
            : 'bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-950 border-slate-800 dark:border-slate-200'
        }`}>
          <div className={`w-5 h-5 rounded-full flex items-center justify-center text-xs text-white shrink-0 ${toastType === 'error' ? 'bg-white/20' : 'bg-orange-500'}`}>
            {toastType === 'error' ? '✕' : '✓'}
          </div>
          <span className="text-xs font-bold">{toastMessage}</span>
        </div>
      )}

      {lightboxImage && (
        <div
          className="fixed inset-0 z-[9999] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setLightboxImage(null)}
        >
          <button
            onClick={() => setLightboxImage(null)}
            className="absolute top-4 right-4 w-10 h-10 bg-white/10 hover:bg-white/20 rounded-full flex items-center justify-center text-white transition-colors"
          >
            <X className="w-6 h-6" />
          </button>
          <img loading="lazy"
            src={lightboxImage}
            alt="Preview"
            className="max-w-[90vw] max-h-[85vh] object-contain rounded-2xl shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}

      {/* Mobile Bottom Navigation (Flipkart Style) */}
      {!inlineMode && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex justify-around items-center h-16 z-50 pb-safe shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)]">
          <button onClick={() => setCurrentView('home')} className={`flex flex-col items-center justify-center w-full h-full space-y-1 ${currentView === 'home' ? 'text-orange-500' : 'text-slate-500 dark:text-slate-400'}`}>
            <HomeIcon className="w-5 h-5" />
            <span className="text-[10px] font-bold">Home</span>
          </button>
          <button onClick={() => setCurrentView('categories')} className={`flex flex-col items-center justify-center w-full h-full space-y-1 ${currentView === 'categories' ? 'text-orange-500' : 'text-slate-500 dark:text-slate-400'}`}>
            <LayoutGrid className="w-5 h-5" />
            <span className="text-[10px] font-bold">Categories</span>
          </button>
          <button data-cart-target="mobile" onClick={() => setCurrentView('cart')} className={`relative flex flex-col items-center justify-center w-full h-full space-y-1 transition-transform duration-300 ${cartBounce ? 'scale-115 text-[#F26B3A]' : currentView === 'cart' ? 'text-orange-500' : 'text-slate-500 dark:text-slate-400'}`}>
            <div className="relative">
              <ShoppingCart className="w-5 h-5" />
              {cart.length > 0 && <span className="absolute -top-1.5 -right-2.5 w-4 h-4 bg-orange-500 text-[9px] font-black text-white rounded-full flex items-center justify-center">{cart.reduce((s, i) => s + i.quantity, 0)}</span>}
            </div>
            <span className="text-[10px] font-bold">Cart</span>
          </button>
          <button onClick={() => isLoggedIn ? setCurrentView('profile') : setCurrentView('auth')} className={`flex flex-col items-center justify-center w-full h-full space-y-1 ${['profile', 'auth'].includes(currentView) ? 'text-orange-500' : 'text-slate-500 dark:text-slate-400'}`}>
            <User className="w-5 h-5" />
            <span className="text-[10px] font-bold">Account</span>
          </button>
        </div>
      )}

    </div>
  );
}
