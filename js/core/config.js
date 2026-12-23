/* Supabase address, the list of pages, icons, categories and other fixed lists. */
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';

/* ══════════════════════════ config ══════════════════════════ */
export const SUPABASE_URL  = 'https://qkfwbkqdhnxmpjyzdoav.supabase.co';
export const SUPABASE_ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFrZndia3FkaG54bXBqeXpkb2F2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzUxNjUwMDYsImV4cCI6MjA5MDc0MTAwNn0.1dxHUmr-LstLWwhiB3v-JorRtbezMFxXSZJZ9_q8prY';
export const db = createClient(SUPABASE_URL, SUPABASE_ANON, { auth: { persistSession: true, autoRefreshToken: true } });

/* every page has its own html file. Moving between them inside the app does not reload anything */
export const VIEWS = {
  home:     { emoji: '🏠', title: 'Home', file: 'index.html', icon: 'home', group: 1 },
  expenses: { emoji: '💸', title: 'Expenses', file: 'expenses.html', icon: 'wallet', group: 1 },
  analysis: { emoji: '📊', title: 'Analysis', file: 'analysis.html', icon: 'chart', group: 1 },
  trips:    { emoji: '🧳', title: 'Trips', file: 'trips.html', icon: 'case', group: 1 },
  invest:   { emoji: '📈', title: 'Investments', file: 'investments.html', icon: 'trend', group: 2 },
  gold:     { emoji: '🪙', title: 'Gold', file: 'gold.html', icon: 'bars', group: 2 },
  networth: { emoji: '🏦', title: 'Net worth', file: 'net-worth.html', icon: 'bank', group: 2 },
  calendar: { emoji: '🗓️', title: 'Calendar', file: 'calendar.html', icon: 'calendar', group: 3 },
  missions: { emoji: '🎯', title: 'Missions', file: 'missions.html', icon: 'target', group: 3 },
  pass: { emoji: '🔐', title: 'FD Pass', file: 'pass.html', icon: 'key', group: 3 },
};
/* line icons for navigation, drawn on a 24 by 24 grid */
const ICONS = {
  home: '<path d="M3.5 10.2 12 3.5l8.5 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-4.2v-5.8H9.2v5.8H5A1.5 1.5 0 0 1 3.5 19z"/>',
  wallet: '<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><path d="M4 7.5V17a2.5 2.5 0 0 0 2.5 2.5H20V8H6.5A2.5 2.5 0 0 1 4 7.5z"/><circle cx="16" cy="13.8" r="1.1"/>',
  chart: '<path d="M4 20h16"/><path d="M7 16.5v-5"/><path d="M12 16.5V6.5"/><path d="M17 16.5v-8"/>',
  case: '<rect x="3.5" y="7.5" width="17" height="12" rx="2.5"/><path d="M8.5 7.5V6a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v1.5"/><path d="M3.5 12.5h17"/>',
  trend: '<path d="m4 16.5 5.5-5.5 4 4L20 8.5"/><path d="M14.5 8.5H20V14"/>',
  gem: '<path d="M7 4h10l3.5 5L12 20.5 3.5 9z"/><path d="M3.5 9h17"/><path d="m9.5 4-1.5 5 4 11.5L16 9l-1.5-5"/>',
  key: '<circle cx="8" cy="15" r="4.5"/><path d="m11.3 11.7 8.2-8.2"/><path d="m16.5 6.7 2.6 2.6"/><path d="m14.3 8.9 2 2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 10h17"/><path d="M8 3v4M16 3v4"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 17.2h.01M12 17.2h.01"/>',
  runway: '<path d="M3 20.5h18"/><path d="m3.8 14.6 2.9 1.5 3.6-1.6-3.4-4.9 1.8-.8 6.5 3.7 4.1-1.9a1.6 1.6 0 0 1 1.3 2.9L8.3 18.6 3.8 16.4z"/>',
  bars: '<path d="M2.6 20.5h8.6l-1.5-4.6H4.1z"/><path d="M12.8 20.5h8.6l-1.5-4.6h-5.6z"/><path d="M7.7 13.9h8.6l-1.5-4.6H9.2z"/><path d="M12 3.2v2.3M8.9 4.6l1.1 1.4M15.1 4.6 14 6"/>',
  bank: '<path d="M3.5 9.5 12 4l8.5 5.5"/><path d="M5.5 10v7.5M10 10v7.5M14 10v7.5M18.5 10v7.5"/><path d="M3.5 20h17"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.2"/>',
  more: '<rect x="4" y="4" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="2"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="2"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4 6 18M18 6l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  arrow: '<path d="M9 6l6 6-6 6"/>',
  refresh: '<path d="M20 11.5A8 8 0 1 0 17.7 17"/><path d="M20 5v6.5h-6.5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.3 0 1.9-1 1.4-2-.6-1.2.3-2.3 1.5-2.3H17a3.5 3.5 0 0 0 3.5-3.5c0-5.3-3.8-9.2-8.5-9.2z"/><circle cx="7.6" cy="11.2" r="1.1"/><circle cx="10.2" cy="7.4" r="1.1"/><circle cx="14.6" cy="7.6" r="1.1"/>',
};
export function ico(name) {
  const sp = document.createElement('span');
  sp.className = 'ico'; sp.setAttribute('aria-hidden', 'true');
  sp.innerHTML = '<svg viewBox="0 0 24 24">' + (ICONS[name] || '') + '</svg>';
  return sp;
}
/* the main action of each page, used by the raised + on a phone and the Add button on a computer */
export const PRIMARY = {};
export const EXPENSE_CATS = ['Restaurant','Food Order','Market','Meat','Cigarettes','Transport','Trip','Shopping','Health','Entertainment','Housing','Monthly Payments','Date & Romantic','Laundry','Barber','Fees','Other'];
export const INCOME_CATS  = ['Scholarship','Mama','Manat','Salary','Freelance','Sales','Cashback','VAT','Other'];
export const SUBCATS = { 'Transport': ['Taxi','Bus','Subway','Train','Airplane','Car Rental'], 'Housing': ['Dorm','Rent','Bills','Deposit'], 'Monthly Payments': ['Subscriptions','Credit','Lebara','iCloud','Spotify'], 'Date & Romantic': ['Flowers','Gifts','Date','Other'], 'Fees': ['ATM','Transfer','Exchange'], 'Sales': ['Vinted'] };
export const CAT_EMOJI = {
  'Restaurant':'🍽️','Food Order':'🛵','Market':'🛒','Meat':'🥩','Cigarettes':'🚬','Transport':'🚕','Shopping':'🛍️','Health':'💊',
  'Entertainment':'🎬','Housing':'🏠','Monthly Payments':'🧾','Date & Romantic':'💕','Laundry':'🧺','Barber':'💈','Fees':'🏧','Other':'📦',
  'Scholarship':'🎓','Mama':'👩','Manat':'💵','Salary':'💼','Freelance':'💻',
  'Food & Drink':'🍔','Housing':'🏠','Utilities':'💡',
  'Cashback':'🪙','VAT':'🏛️','Sales':'🏷️',
  'Trip':'🧳','Hotel / Hostel':'🏨','Coffee & Snacks':'☕','Gifts & Souvenirs':'🎁','Tickets & Tours':'🎟️','SIM & Internet':'📶','Visa & Insurance':'🛂'
};
export const SUB_EMOJI = { 'Taxi':'🚕','Bus':'🚌','Subway':'🚇','Train':'🚆','Airplane':'✈️','Ferry':'⛴️','Car Rental':'🚗', 'Subscriptions':'🔁','Credit':'💳','Lebara':'📱','iCloud':'☁️','Spotify':'🎧','Flowers':'💐','Gifts':'🎁','Date':'🥂','Dorm':'🏢','Rent':'🔑','Bills':'💡','Deposit':'🔐','Vinted':'👕','ATM':'🏧','Transfer':'⇄','Exchange':'💱' };
export const KARATS = [[24,'99.9%'],[22,'91.6%'],[21,'87.5%'],[18,'75%'],[14,'58.5%'],[9,'37.5%']];
export const KARAT_FINENESS = { 24: 0.999, 22: 0.916, 21: 0.875, 18: 0.750, 14: 0.585, 9: 0.375 };
export const SYM = { GBP: '£', AZN: '₼', USD: '$', TRY: '₺', EUR: '€' };
export const CUR_NAME = { GBP: 'Pounds', AZN: 'Manat', USD: 'Dollars', TRY: 'Lira', EUR: 'Euro' };
export const ACCOUNT_KINDS = { bank: ['🏦','Bank'], cash: ['💵','Cash'], savings: ['🐷','Savings'], other: ['📦','Other'] };
export const INTL_TICKERS = new Set(['VEU','VXUS','IXUS','VWO','VEA','IEFA','EFA']);
export const TECH_TICKERS = new Set(['QQQM','QQQ','VGT','XLK','SMH','SOXX']);
export const SERIES = ['var(--c1)','var(--c2)','var(--c3)','var(--c4)','var(--c5)','var(--c6)','var(--c7)','var(--c8)'];
export const GRAMS_PER_TROY_OZ = 31.1034768;
export const WEEKDAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
