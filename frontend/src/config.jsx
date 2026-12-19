import { AtelierCategoryGlyph } from "./components/AtelierIdentity";

export const APP_CONFIG = {
  // 🟢 1. Core API & Ads
  apiUrl: import.meta.env.VITE_API_URL || "https://naijahomemade.com",
  exoClickZoneId: import.meta.env.VITE_EXOCLICK_ZONE_ID || "5882826", // <-- This missing comma caused the crash!

  pythonEngineUrl: import.meta.env.VITE_PYTHON_ENGINE_URL || "https://engine.naijahomemade.com",

  // 🟢 2. App Branding
  appNamePrefix: "Naija",
  appNameSuffix: "homemade", 
  
  // 🟢 3. Search & UI Text
  searchPlaceholder: "Search shots...",
  defaultCaption: "View trending shot...",
  defaultUploader: "Member",
  searchKeywords: ["Knacks", "Trending", "Lagos Baddies", "Exclusive"],

  // 🟢 4. Profile Page Branding
  profileBioTitle: "Official Preview Channel",
  profileBioSubtitle: "Catch my latest shots here before they hit Premium 💎",
  profileSubscribeText: "SUBSCRIBE PREMIUM",
  profileVipText: "VIP MEMBER",
  
  // 🟢 5. Profile Grid Tabs
  profileTabs: {
    posts: "PREVIEWS",
    premium: "PREMIUM VIDEOS",
    liked: "LIKED"
  },

  // 🟢 6. Categories & Navigation Tabs
  categories: ["knacks", "hotties", "baddies", "amateurs", "trends", "premium"],
  tabs: [
    { icon: <AtelierCategoryGlyph name="knacks" size={24} />, label: "Knacks" },
    { icon: <AtelierCategoryGlyph name="hotties" size={24} />, label: "Hotties" },
    { icon: <AtelierCategoryGlyph name="baddies" size={24} />, label: "Baddies" },
    { icon: <AtelierCategoryGlyph name="amateurs" size={24} />, label: "Amateurs" },
    { icon: <AtelierCategoryGlyph name="trends" size={24} />, label: "Trends" },
    { icon: <AtelierCategoryGlyph name="vip" size={24} />, label: "Vip" }
  ],

  // 🟢 NEW: Paywall & Monetization Config
  ads: {
    smartlinkUrl: "https://auctionr.org/4/4ed8b051fe5dded5ce7bfe8c6bcda90f",
    vastTag: "https://s.magsrv.com/v1/vast.php?idzone=5880122",
    adFrequency: 2, // Smartlink triggers on every 6th free video
    vastFrequency: 3, // VAST pre-roll triggers every 3rd free video
    vastSkipSeconds: 5, // Skip ad countdown duration
    minMinutesBetweenAds: 4, // Minimum 6 minutes cooldown between any full-page ads/smartlinks
    initialFreeVideos: 2, // First 2 videos are 100% ad-free
    exoClickPopZoneId: "5883574",
    storyInterstitialZoneId: "5968872"
  },
  supportTelegramLink: "",
  bankDetails: {
    bankName: "",
    accountNumber: "",
    accountName: ""
  },

  subscriptionPackages: [
    { id: '1_month', label: '1 Month', stars: 1200, price: 1200, priceText: '1,200 Stars', priceUsd: 12, priceNgn: 14000, textUsd: '$12' },
    { id: '2_months', label: '2 Months', stars: 2000, price: 2000, priceText: '2,000 Stars', priceUsd: 20, priceNgn: 24000, textUsd: '$20' },
    { id: '1_year', label: '1 Year', stars: 7500, price: 7500, priceText: '7,500 Stars', priceUsd: 75, priceNgn: 90000, textUsd: '$75' },
    { id: 'life_time', label: 'LifeTime', stars: 18000, price: 18000, priceText: '18,000 Stars', priceUsd: 180, priceNgn: 215000, textUsd: '$180' }
  ],

  // 🟢 Crypto Payment Options (Ordered lowest minimum & lowest network fee FIRST!)
  cryptoOptions: [
    { id: 'usdtbsc', label: 'USDT (BEP-20)', badge: 'LOW FEE', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'ton', label: 'Toncoin (TON)', badge: 'FAST', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'ltc', label: 'Litecoin (LTC)', badge: 'LTC', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'bnbbsc', label: 'BNB (BSC)', badge: 'BSC', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'btc', label: 'Bitcoin (BTC)', badge: 'BTC', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'eth', label: 'Ethereum (ETH)', badge: 'ETH', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'usdttrc20', label: 'USDT (TRC-20)', badge: 'TRC20', bg: '#202024', text: '#f4f4f5', span: 2 }
  ],

  // Admin Upload Destinations & IDs
  adminUsers: [
    { id: "458", label: "Main Admin" },
    { id: "5441995861", label: "Secondary Admin" }
  ],
  telegramDestinations: [
    { id: "@mini_video_app_bot", label: "🤖 Main Bot" },
    { id: "-1001844042622", label: "NaijaBaddies TV" },
    { id: "-1001539197699", label: "Main Channel" },
    { id: "-1003952752560", label: "Link Channel" },
    { id: "-1003701122531", label: "X Channel" },
    { id: "-1002190329728", label: "Full HD Membership" },
    { id: "-1003768125972", label: "VIP April 06" }
  ],

  // 🟢 NEW: Marketing Pitch Slides
  pitchSlides: [
    { title: "CATCH THE SHOTS", description: "Sneak peeks of your favorite creators before the main drop.", image: "/assets/slide4.jpg" },
    { title: "PREMIUM ACCESS", description: "Unlock exclusive full-length videos and 4K content.", image: "/assets/slide2.jpg" },
    { title: "JOIN THE HUB", description: "Connect with the biggest hub for homegrown talent.", image: "/assets/slide3.jpg" }
  ],

  // 🟢 NEW: Legal & Corporate Details
  companyName: "Naija Homemade LLC",
  supportEmail: "support@naijahomemade.com",
  legalAddress: [
    "123 Legal Avenue",
    "Port Harcourt, Rivers State, Nigeria"
  ]
};