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
    { id: '1_month', label: '1 Month', stars: 1900, price: 1900, priceText: '1,900 Stars', priceUsd: 19, textUsd: '$19' },
    { id: '2_months', label: '2 Months', stars: 2500, price: 2500, priceText: '2,500 Stars', priceUsd: 25, textUsd: '$25' },
    { id: '1_year', label: '1 Year', stars: 9500, price: 9500, priceText: '9,500 Stars', priceUsd: 95, textUsd: '$95' },
    { id: 'life_time', label: 'LifeTime', stars: 25000, price: 25000, priceText: '25,000 Stars', priceUsd: 250, textUsd: '$250' }
  ],

  // 🟢 Crypto Payment Options (Sleek dark aesthetics blending with modal)
  cryptoOptions: [
    { id: 'usdttrc20', label: 'USDT (TRC-20)', badge: 'TRC20', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'usdtbsc', label: 'USDT (BSC)', badge: 'BEP20', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'btc', label: 'Bitcoin (BTC)', badge: 'BTC', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'eth', label: 'Ethereum (ETH)', badge: 'ETH', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'ltc', label: 'Litecoin (LTC)', badge: 'LTC', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'bnbbsc', label: 'BNB (BSC)', badge: 'BSC', bg: '#202024', text: '#f4f4f5', span: 1 },
    { id: 'ton', label: 'Toncoin (TON)', badge: 'TON', bg: '#202024', text: '#f4f4f5', span: 2 } // spans 2 columns at the bottom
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