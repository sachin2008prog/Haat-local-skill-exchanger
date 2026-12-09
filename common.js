/* =========================================================================
   Haat — common.js
   Shared Firebase (Firestore + Auth) data layer, UI chrome, and features.
   This file is loaded as an ES module: <script type="module" src="common.js">
   ========================================================================= */

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js";
import {
  getFirestore, collection, doc, getDoc, getDocs, setDoc, updateDoc,
  addDoc, deleteDoc, query, where
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import {
  getAuth, createUserWithEmailAndPassword, signInWithEmailAndPassword,
  onAuthStateChanged, signOut, deleteUser
} from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";

/* -------------------------------------------------------------------------
   1. FIREBASE SETUP — paste your own project config here.
   Firebase Console → Project settings → General → Your apps → SDK config.
   ------------------------------------------------------------------------- */
const firebaseConfig = {
  apiKey: "AIzaSyAin9YILa0uxHyMmH4zgcoJLOGIX4JyeV0",
  authDomain: "haat-local-skill-exchanger.firebaseapp.com",
  databaseURL: "https://haat-local-skill-exchanger-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "haat-local-skill-exchanger",
  storageBucket: "haat-local-skill-exchanger.firebasestorage.app",
  messagingSenderId: "829282302508",
  appId: "1:829282302508:web:0be1ce88a0ca28cffaaf89",
  measurementId: "G-30DVVBXWDC"
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);

/* -------------------------------------------------------------------------
   2. CONSTANTS
   ------------------------------------------------------------------------- */
export const CATEGORIES = ['Technology', 'Music', 'Business', 'Language', 'Craft & Art', 'Fitness', 'Academics', 'Other'];
export const LANGUAGES = ['English', 'Hindi', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi'];
export const AVAILABILITY_SLOTS = [
  { id: 'morning', label: 'Morning · 6–12' },
  { id: 'afternoon', label: 'Afternoon · 12–5' },
  { id: 'evening', label: 'Evening · 5–9' },
  { id: 'night', label: 'Night · 9–12' }
];
export const PRO_UNLOCK_COST = 50;
export const CREDITS_PER_SESSION = 5;
export const AVATAR_COLORS = ['#2D9E8F', '#F0A93B', '#E1613F', '#6ec6a1', '#d98f52', '#7a9cc6'];

// Any account signed in with one of these emails is treated as an admin.
// (A real product would use Firebase custom claims — this is a demo shortcut.)
export const ADMIN_EMAILS = ['admin@haat.app'];

const THEME_KEY = 'haat_theme';
const LANG_KEY = 'haat_lang_cache';

/* -------------------------------------------------------------------------
   3. TINY I18N — site-wide language toggle (English / Hindi shown here;
   easy to extend with more languages in the same shape).
   ------------------------------------------------------------------------- */
const STRINGS = {
  en: {
    nav_home: 'Home', nav_browse: 'Browse', nav_matches: 'Matches', nav_admin: 'Verify',
    nav_impact: 'Impact', nav_login: 'Login / Join', nav_logout: 'Log out',
    wallet: 'credits'
  },
  hi: {
    nav_home: 'होम', nav_browse: 'खोजें', nav_matches: 'मैच', nav_admin: 'सत्यापन',
    nav_impact: 'प्रभाव', nav_login: 'लॉगिन / जुड़ें', nav_logout: 'लॉग आउट',
    wallet: 'क्रेडिट'
  }
};

export function t(key, me) {
  const lang = (me && me.preferredLanguage === 'Hindi') ? 'hi' : 'en';
  return (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
}

/* -------------------------------------------------------------------------
   4. AUTH + PROFILE HELPERS
   ------------------------------------------------------------------------- */

// Resolves once with the Firebase auth user (or null). Does not redirect.
function waitForAuth() {
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (user) => { unsub(); resolve(user); });
  });
}

export async function getUserProfile(uid) {
  const snap = await getDoc(doc(db, 'users', uid));
  return snap.exists() ? { uid, ...snap.data() } : null;
}

export async function getAllUsers() {
  const snap = await getDocs(collection(db, 'users'));
  return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
}

export async function createUserProfile(uid, data) {
  await setDoc(doc(db, 'users', uid), data);
}

export async function updateUserProfile(uid, changes) {
  await updateDoc(doc(db, 'users', uid), changes);
}

// For pages that REQUIRE login. Redirects to login.html if not signed in,
// otherwise resolves with the full Firestore profile.
export async function requireLogin() {
  const user = await waitForAuth();
  if (!user) { window.location.href = 'login.html'; return null; }
  const profile = await getUserProfile(user.uid);
  if (!profile) { window.location.href = 'login.html'; return null; }
  return profile;
}

// For public pages (index.html) that want to know who's logged in without forcing login.
export async function optionalUser() {
  const user = await waitForAuth();
  if (!user) return null;
  return getUserProfile(user.uid);
}

export async function signUpWithEmail(email, password) {
  const cred = await createUserWithEmailAndPassword(auth, email, password);
  return cred.user.uid;
}

export async function logInWithEmail(email, password) {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  return cred.user.uid;
}

export function logout() {
  signOut(auth).finally(() => { window.location.href = 'index.html'; });
}

// Shrinks and re-compresses an uploaded image before it's stored as base64
// in Firestore. Firestore documents cap out at 1MB total — an un-resized
// phone photo (often 3-8MB) can blow past that limit by itself, which makes
// EVERY future write to that profile silently fail (Firestore rejects the
// whole document, not just the oversized field). Resizing here fixes that
// at the source.
export function resizeImageFile(file, maxDim = 480, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) { height = Math.round(height * (maxDim / width)); width = maxDim; }
          else { width = Math.round(width * (maxDim / height)); height = maxDim; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Could not read that image.'));
      img.src = reader.result;
    };
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

export function isAdmin(user) {
  return !!(user && user.email && ADMIN_EMAILS.includes(user.email));
}

// Permanently erases a user's data: their chats, their sessions, any reports
// they filed or were filed against them, their profile document, and finally
// their Firebase Auth account itself. Returns { ok, authDeleted } — if
// authDeleted is false, Firestore data is still fully gone, but Firebase
// required a recent login to remove the auth record itself (a security
// rule on Firebase's side, not something this app can bypass) — the caller
// should ask the person to log in again and retry if that happens.
export async function deleteMyProfile(uid) {
  // 1. Delete every chat thread this user is part of.
  const chatsSnap = await getDocs(query(collection(db, 'chats'), where('participants', 'array-contains', uid)));
  for (const d of chatsSnap.docs) await deleteDoc(d.ref);

  // 2. Delete every session record this user is part of.
  const sessionsSnap = await getDocs(query(collection(db, 'sessions'), where('pair', 'array-contains', uid)));
  for (const d of sessionsSnap.docs) await deleteDoc(d.ref);

  // 3. Delete reports filed BY this user.
  const reportsByMe = await getDocs(query(collection(db, 'reports'), where('reportedBy', '==', uid)));
  for (const d of reportsByMe.docs) await deleteDoc(d.ref);

  // 4. Delete reports filed AGAINST this user.
  const reportsAgainstMe = await getDocs(query(collection(db, 'reports'), where('reportedUser', '==', uid)));
  for (const d of reportsAgainstMe.docs) await deleteDoc(d.ref);

  // 5. Remove this user from anyone else's block list (tidy, not essential).
  const all = await getAllUsers();
  for (const u of all) {
    if ((u.blockedUsers || []).includes(uid)) {
      await updateUserProfile(u.uid, { blockedUsers: u.blockedUsers.filter(id => id !== uid) });
    }
  }

  // 6. Delete the profile document itself.
  await deleteDoc(doc(db, 'users', uid));

  // 7. Delete the Firebase Auth account so the email can be reused.
  let authDeleted = true;
  try {
    if (auth.currentUser) await deleteUser(auth.currentUser);
  } catch (e) {
    authDeleted = false; // likely 'auth/requires-recent-login' — Firestore data is still gone
  }

  return { ok: true, authDeleted };
}

/* -------------------------------------------------------------------------
   5. SMALL UTILITIES
   ------------------------------------------------------------------------- */

export function splitSkills(str) {
  return str.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
}

export function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

export function avatarHtml(user, size) {
  const cls = size === 'lg' ? 'avatar-circle avatar-lg' : 'avatar-circle';
  if (user.photo) {
    return `<div class="${cls}"><img src="${user.photo}" alt="${escapeHtml(user.name)}"></div>`;
  }
  const initials = (user.name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  let hash = 0;
  const name = user.name || '';
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  const color = AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
  return `<div class="${cls}" style="background:${color}">${initials}</div>`;
}

export function avgRating(user) {
  if (!user.ratings || user.ratings.length === 0) return 0;
  return user.ratings.reduce((s, r) => s + r.score, 0) / user.ratings.length;
}

export function starsHtml(user) {
  const avg = avgRating(user);
  const count = (user.ratings || []).length;
  let stars = '';
  for (let i = 1; i <= 5; i++) {
    stars += `<span class="star ${i <= Math.round(avg) ? 'filled' : ''}">&#9733;</span>`;
  }
  const label = count > 0 ? `${avg.toFixed(1)} (${count})` : 'No ratings yet';
  return `<span class="star-rating">${stars}</span><span class="rating-count">${label}</span>`;
}

export function makeVideoLink(idA, idB) {
  // Deterministic room name (sorted ids) so BOTH sides land in the same room,
  // regardless of who clicks "start call" first.
  const key = [idA, idB].sort().join('-').replace(/[^a-zA-Z0-9-]/g, '');
  return `https://meet.jit.si/Haat-${key}`;
}

export function pairKey(idA, idB) {
  return [idA, idB].sort().join('_');
}

/* -------------------------------------------------------------------------
   6. DAY & TIME AVAILABILITY (resets every morning automatically)
   ------------------------------------------------------------------------- */

export function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

// Returns today's slot ids for a user, or [] if they haven't set today's yet
// (yesterday's availability never carries over — this IS the daily reset).
export function getTodayAvailability(user) {
  if (!user.availability || user.availability.date !== todayStr()) return [];
  return user.availability.slots || [];
}

export async function setTodayAvailability(uid, slots) {
  const profile = await getUserProfile(uid);
  const today = todayStr();
  let streak = profile.streak || 0;
  const last = profile.lastActiveDate;
  if (last === today) {
    // already logged in today, streak unchanged
  } else if (isYesterday(last, today)) {
    streak += 1;
  } else {
    streak = 1;
  }
  await updateUserProfile(uid, {
    availability: { date: today, slots },
    lastActiveDate: today,
    streak
  });
  return streak;
}

function isYesterday(dateStr, todayStrVal) {
  if (!dateStr) return false;
  const d1 = new Date(dateStr);
  const d2 = new Date(todayStrVal);
  const diff = (d2 - d1) / (1000 * 60 * 60 * 24);
  return Math.round(diff) === 1;
}

/* -------------------------------------------------------------------------
   7. BADGES / STREAKS
   ------------------------------------------------------------------------- */

export function computeBadges(user) {
  const badges = [];
  const n = user.completedSessions || 0;
  if (n >= 1) badges.push({ id: 'first', label: '🌱 First Swap' });
  if (n >= 5) badges.push({ id: 'helper', label: '🤝 Community Helper' });
  if (n >= 10) badges.push({ id: 'champion', label: '🏆 Skill Champion' });
  if ((user.streak || 0) >= 3) badges.push({ id: 'streak3', label: `🔥 ${user.streak}-day streak` });
  if (user.role === 'professional' && user.verified) badges.push({ id: 'verified', label: '✓ Verified Pro' });
  return badges;
}

/* -------------------------------------------------------------------------
   8. CHAT (per-pair message thread stored on one document)
   ------------------------------------------------------------------------- */

export async function getChat(idA, idB) {
  const snap = await getDoc(doc(db, 'chats', pairKey(idA, idB)));
  return snap.exists() ? (snap.data().messages || []) : [];
}

export async function addChatMessage(idA, idB, fromId, text) {
  const ref = doc(db, 'chats', pairKey(idA, idB));
  const snap = await getDoc(ref);
  const messages = snap.exists() ? (snap.data().messages || []) : [];
  messages.push({ from: fromId, text, ts: Date.now() });
  await setDoc(ref, { messages, participants: [idA, idB] });
}

// Call this when a user opens a chat thread, so unread-message notifications
// for that thread stop firing until a new message arrives after this point.
export async function markChatSeen(myId, otherId) {
  const profile = await getUserProfile(myId);
  const lastSeenChats = { ...(profile.lastSeenChats || {}), [otherId]: Date.now() };
  await updateUserProfile(myId, { lastSeenChats });
}

/* -------------------------------------------------------------------------
   9. SESSION CONFIRMATION + SKILL CREDIT WALLET
   ------------------------------------------------------------------------- */

export async function getSession(idA, idB) {
  const snap = await getDoc(doc(db, 'sessions', pairKey(idA, idB)));
  return snap.exists() ? snap.data() : { pair: [idA, idB], confirmedBy: [], status: 'pending' };
}

// Call when a user says "we finished our session". Once BOTH sides have
// confirmed, each earns CREDITS_PER_SESSION and the session locks as completed.
export async function confirmSession(myId, otherId) {
  const ref = doc(db, 'sessions', pairKey(myId, otherId));
  const snap = await getDoc(ref);
  const data = snap.exists() ? snap.data() : { pair: [myId, otherId], confirmedBy: [], status: 'pending' };

  if (data.status === 'completed') return data;
  if (!data.confirmedBy.includes(myId)) data.confirmedBy.push(myId);

  let justCompleted = false;
  if (data.confirmedBy.length >= 2) {
    data.status = 'completed';
    justCompleted = true;
  }
  await setDoc(ref, data);

  if (justCompleted) {
    await awardSessionCredits(myId);
    await awardSessionCredits(otherId);
  }
  return data;
}

async function awardSessionCredits(uid) {
  const profile = await getUserProfile(uid);
  if (!profile) return;
  const credits = (profile.credits || 0) + CREDITS_PER_SESSION;
  const lifetimeCredits = (profile.lifetimeCredits || 0) + CREDITS_PER_SESSION;
  const completedSessions = (profile.completedSessions || 0) + 1;
  const badges = computeBadges({ ...profile, completedSessions });
  await updateUserProfile(uid, { credits, lifetimeCredits, completedSessions, badges });
}

// Spend PRO_UNLOCK_COST credits to unlock one free-professional session.
export async function unlockProfessionalSession(myId) {
  const profile = await getUserProfile(myId);
  const balance = profile.credits || 0;
  if (balance < PRO_UNLOCK_COST) {
    return { ok: false, needed: PRO_UNLOCK_COST - balance, balance };
  }
  await updateUserProfile(myId, { credits: balance - PRO_UNLOCK_COST });
  return { ok: true, balance: balance - PRO_UNLOCK_COST };
}

/* -------------------------------------------------------------------------
   10. REPORT / BLOCK
   ------------------------------------------------------------------------- */

export async function submitReport(reportedBy, reportedUser, reason) {
  await addDoc(collection(db, 'reports'), { reportedBy, reportedUser, reason, ts: Date.now() });
}

export async function blockUser(myId, otherId) {
  const profile = await getUserProfile(myId);
  const blocked = new Set(profile.blockedUsers || []);
  blocked.add(otherId);
  await updateUserProfile(myId, { blockedUsers: Array.from(blocked) });
}

export function isBlockedEitherWay(me, other) {
  const iBlockedThem = (me.blockedUsers || []).includes(other.uid);
  const theyBlockedMe = (other.blockedUsers || []).includes(me.uid);
  return iBlockedThem || theyBlockedMe;
}

/* -------------------------------------------------------------------------
   11. MATCHING LOGIC (shared by matches.html and the floating AI)
   ------------------------------------------------------------------------- */

// Perfect match = mutual (they teach what you want to learn, AND you teach
// what they want to learn). Partial match = only one direction works.
export function computeSkillMatches(me, allUsers) {
  const candidates = allUsers.filter(p =>
    (p.role === 'exchanger' || p.role === 'student') &&
    p.uid !== me.uid &&
    !isBlockedEitherWay(me, p)
  );

  const perfect = [];
  const partial = [];

  candidates.forEach(p => {
    const theyGiveMe = (p.offer || []).filter(s => (me.want || []).includes(s));
    const iGiveThem = (me.offer || []).filter(s => (p.want || []).includes(s));

    if (theyGiveMe.length > 0 && iGiveThem.length > 0) {
      perfect.push({ user: p, theyGiveMe, iGiveThem });
    } else if (theyGiveMe.length > 0 || iGiveThem.length > 0) {
      partial.push({ user: p, theyGiveMe, iGiveThem });
    }
  });

  return { perfect, partial };
}

// Kept for backward compatibility (e.g. the floating AI's quick match count) —
// now correctly includes students, and counts perfect matches only.
export function computeDirectMatches(me, allUsers) {
  return computeSkillMatches(me, allUsers).perfect.map(m => m.user);
}

export function computeChainMatches(me, allUsers) {
  const exchangers = allUsers.filter(p => (p.role === 'exchanger' || p.role === 'student') && p.uid !== me.uid && !isBlockedEitherWay(me, p));
  const chains = [];
  exchangers.forEach(b => {
    const bTeachesMe = (b.offer || []).find(s => (me.want || []).includes(s));
    if (!bTeachesMe) return;
    exchangers.forEach(c => {
      if (c.uid === b.uid) return;
      const cTeachesB = (c.offer || []).find(s => (b.want || []).includes(s));
      const meTeachesC = (me.offer || []).find(s => (c.want || []).includes(s));
      if (cTeachesB && meTeachesC) chains.push({ b, c, bTeachesMe, cTeachesB, meTeachesC });
    });
  });
  return chains;
}

export function computeProMatches(me, allUsers) {
  if (me.role === 'professional') return [];
  const want = me.want || [];
  return allUsers.filter(p => p.role === 'professional' && p.verified && (p.offer || []).some(s => want.includes(s)));
}

/* -------------------------------------------------------------------------
   12. IMPACT DASHBOARD DATA
   ------------------------------------------------------------------------- */

export async function getImpactStats() {
  const users = await getAllUsers();
  const sessionsSnap = await getDocs(collection(db, 'sessions'));
  const sessions = sessionsSnap.docs.map(d => d.data());
  const completed = sessions.filter(s => s.status === 'completed');

  const skillTally = {};
  users.forEach(u => (u.offer || []).forEach(s => { skillTally[s] = (skillTally[s] || 0) + 1; }));
  const topSkills = Object.entries(skillTally).sort((a, b) => b[1] - a[1]).slice(0, 5);

  return {
    totalUsers: users.length,
    exchangers: users.filter(u => u.role === 'exchanger').length,
    professionals: users.filter(u => u.role === 'professional').length,
    verifiedPros: users.filter(u => u.role === 'professional' && u.verified).length,
    sessionsCompleted: completed.length,
    lifetimeCredits: users.reduce((s, u) => s + (u.lifetimeCredits || 0), 0),
    topSkills
  };
}

/* -------------------------------------------------------------------------
   13. NOTIFICATIONS (who wants what I teach)
   ------------------------------------------------------------------------- */

export async function getNotifications(me) {
  if (!me) return [];
  const notifs = [];
  const all = await getAllUsers();
  const usersById = {};
  all.forEach(u => { usersById[u.uid] = u; });

  // 1. Skill-overlap opportunities (exchangers & students only — professionals
  // don't have a "want" list to match against).
  if (me.role !== 'professional') {
    const others = all.filter(u => u.uid !== me.uid && (u.role === 'exchanger' || u.role === 'student') && !isBlockedEitherWay(me, u));
    others.forEach(o => {
      const overlap = (o.want || []).filter(s => (me.offer || []).includes(s));
      if (overlap.length > 0) {
        notifs.push({ key: `opp-${o.uid}`, text: `${o.name} wants to learn ${overlap.join(', ')} — you teach that!`, href: 'browse.html' });
      }
    });
  }

  // 2. Unread messages
  try {
    const chatsSnap = await getDocs(query(collection(db, 'chats'), where('participants', 'array-contains', me.uid)));
    const lastSeen = me.lastSeenChats || {};
    chatsSnap.forEach(docSnap => {
      const data = docSnap.data();
      const messages = data.messages || [];
      if (messages.length === 0) return;
      const last = messages[messages.length - 1];
      if (last.from === me.uid) return; // last message was mine, nothing unread
      const otherId = (data.participants || []).find(id => id !== me.uid);
      if (!otherId || isBlockedEitherWay(me, { uid: otherId, blockedUsers: usersById[otherId]?.blockedUsers })) return;
      const seenTs = lastSeen[otherId] || 0;
      if (last.ts > seenTs) {
        const otherName = usersById[otherId]?.name || 'Someone';
        notifs.push({ key: `msg-${otherId}-${last.ts}`, text: `💬 New message from ${otherName}`, href: `browse.html?openChat=${otherId}` });
      }
    });
  } catch (e) { /* chats collection may be empty on a fresh project — ignore */ }

  // 3. Sessions waiting on YOUR confirmation (the other side already confirmed)
  try {
    const sessionsSnap = await getDocs(query(collection(db, 'sessions'), where('pair', 'array-contains', me.uid)));
    sessionsSnap.forEach(docSnap => {
      const data = docSnap.data();
      if (data.status === 'completed') return;
      const confirmedBy = data.confirmedBy || [];
      const otherId = (data.pair || []).find(id => id !== me.uid);
      if (!otherId) return;
      if (confirmedBy.includes(otherId) && !confirmedBy.includes(me.uid)) {
        const otherName = usersById[otherId]?.name || 'Someone';
        notifs.push({ key: `session-${otherId}`, text: `✓ ${otherName} confirmed your session — your turn to confirm!`, href: 'matches.html' });
      }
    });
  } catch (e) { /* sessions collection may be empty on a fresh project — ignore */ }

  return notifs;
}

/* -------------------------------------------------------------------------
   14. THEME TOGGLE
   ------------------------------------------------------------------------- */

export function initTheme() {
  const saved = localStorage.getItem(THEME_KEY) || 'dark';
  document.documentElement.setAttribute('data-theme', saved);
}

export function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme') || 'dark';
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(THEME_KEY, next);
  const icon = document.getElementById('themeIcon');
  if (icon) icon.textContent = next === 'dark' ? '☀️' : '🌙';
}

initTheme();

/* -------------------------------------------------------------------------
   15. NAV + FOOTER (chrome shared by every page)
   me: profile object or null. activePage: string key.
   ------------------------------------------------------------------------- */

const READ_NOTIF_KEY = 'haat_read_notif_keys';

function getReadNotifSet() {
  try { return new Set(JSON.parse(localStorage.getItem(READ_NOTIF_KEY) || '[]')); }
  catch (e) { return new Set(); }
}
function saveReadNotifSet(set) {
  localStorage.setItem(READ_NOTIF_KEY, JSON.stringify(Array.from(set).slice(-300)));
}
// Call when the person has "read" a batch of notifications (opening the bell
// dropdown) — those exact items stop counting/showing until something about
// them genuinely changes (e.g. a brand new message gets a new timestamp key).
export function markNotifsRead(keys) {
  const set = getReadNotifSet();
  keys.forEach(k => set.add(k));
  saveReadNotifSet(set);
}

function notifBtnInnerHtml(notifs) {
  return `🔔${notifs.length > 0 ? `<span class="notif-count">${notifs.length}</span>` : ''}`;
}

function notifDropdownInnerHtml(notifs) {
  return notifs.length > 0
    ? notifs.map(n => `<a class="notif-item" href="${n.href}">${escapeHtml(n.text)}</a>`).join('')
    : `<div class="notif-empty">Nothing new right now.</div>`;
}

// Re-fetches notifications and updates just the bell badge + dropdown in
// place — call this after an action that should immediately clear a
// notification (like opening a chat) instead of waiting for a page reload.
export async function refreshNotifications(me) {
  const btn = document.getElementById('notifBtn');
  const dropdown = document.getElementById('notifDropdown');
  if (!btn || !dropdown) return;
  const readSet = getReadNotifSet();
  const notifs = (await getNotifications(me)).filter(n => !readSet.has(n.key));
  btn.innerHTML = notifBtnInnerHtml(notifs);
  dropdown.innerHTML = notifDropdownInnerHtml(notifs);
  return notifs;
}

export async function renderNav(activePage, me) {
  const readSet = getReadNotifSet();
  const notifs = (await getNotifications(me)).filter(n => !readSet.has(n.key));
  const admin = isAdmin(auth.currentUser);

  const links = [
    { href: 'index.html', label: t('nav_home', me), key: 'index' },
    { href: 'browse.html', label: t('nav_browse', me), key: 'browse' },
    { href: 'matches.html', label: t('nav_matches', me), key: 'matches' },
    { href: 'impact.html', label: t('nav_impact', me), key: 'impact' },
  ];
  if (admin) links.push({ href: 'admin.html', label: t('nav_admin', me), key: 'admin' });

  const linksHtml = links.map(l =>
    `<a href="${l.href}" class="nav-link ${activePage === l.key ? 'active' : ''}">${l.label}</a>`
  ).join('');

  const walletHtml = me
    ? `<a href="profile.html" class="wallet-chip" title="Skill credit wallet">⭐ ${me.credits || 0} ${t('wallet', me)}</a>`
    : '';

  const sessionHtml = me
    ? `<a href="profile.html" class="nav-avatar" title="${escapeHtml(me.name)}">${avatarHtml(me)}</a>
       <button class="btn-ghost" style="padding:8px 14px; font-size:0.8rem;" id="logoutBtn">${t('nav_logout', me)}</button>`
    : `<a href="login.html" class="btn-primary" style="padding:9px 18px; font-size:0.82rem;">${t('nav_login', me)}</a>`;

  const notifBtnHtml = notifBtnInnerHtml(notifs);
  const notifDropdown = notifDropdownInnerHtml(notifs);

  const currentTheme = localStorage.getItem(THEME_KEY) || 'dark';

  const nav = `
  <header class="site-header">
    <div class="header-inner">
      <a href="index.html" class="brand">
        <svg class="brand-mark" viewBox="0 0 60 60" aria-hidden="true">
          <circle cx="30" cy="14" r="8" fill="var(--teal)"/>
          <circle cx="14" cy="42" r="8" fill="var(--clay)"/>
          <circle cx="46" cy="42" r="8" fill="var(--turmeric)"/>
          <path d="M30 22 L18 36 M30 22 L42 36 M20 42 L40 42" stroke="var(--ink-soft)" stroke-width="2" fill="none"/>
        </svg>
        <span class="brand-name">Haat<span class="dot">.</span></span>
      </a>
      <nav class="nav-links">
        ${linksHtml}
        ${walletHtml}
        <div class="notif-wrap">
          <button class="nav-icon-btn" id="notifBtn" title="Notifications">${notifBtnHtml}</button>
          <div class="notif-dropdown" id="notifDropdown">${notifDropdown}</div>
        </div>
        <button class="nav-icon-btn" id="themeBtn" title="Toggle theme"><span id="themeIcon">${currentTheme === 'dark' ? '☀️' : '🌙'}</span></button>
        <div class="session-area">${sessionHtml}</div>
      </nav>
    </div>
  </header>`;

  const placeholder = document.getElementById('navPlaceholder');
  if (!placeholder) return;
  placeholder.outerHTML = nav;

  document.getElementById('themeBtn').addEventListener('click', toggleTheme);
  document.getElementById('notifBtn').addEventListener('click', () => {
    const dd = document.getElementById('notifDropdown');
    const opening = !dd.classList.contains('open');
    dd.classList.toggle('open');
    if (opening && notifs.length > 0) {
      markNotifsRead(notifs.map(n => n.key));
      // Keep the list visible for this viewing, but the badge count clears
      // immediately since those items are now marked read.
      document.getElementById('notifBtn').innerHTML = notifBtnInnerHtml([]);
    }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.notif-wrap')) {
      const dd = document.getElementById('notifDropdown');
      if (dd) dd.classList.remove('open');
    }
  });
  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) logoutBtn.addEventListener('click', logout);

  if (me) {
    initFloatingAI(me);
    initLiveNotifications(me);
  }
}

/* -------------------------------------------------------------------------
   16b. LIVE (BROWSER) NOTIFICATIONS
   Fires a real OS-level notification banner — the kind that shows up even if
   Haat is just a backgrounded tab on a phone — whenever a NEW unread message
   or session update appears. This works for as long as a Haat tab stays open
   somewhere (desktop or mobile browser). It cannot wake up a fully closed
   browser/app — that requires Firebase Cloud Messaging with a service worker
   and a small backend to trigger sends, which is a bigger addition.
   ------------------------------------------------------------------------- */

let _notifPollingWired = false;
const NOTIFIED_KEY = 'haat_notified_keys';

function getNotifiedSet() {
  try { return new Set(JSON.parse(localStorage.getItem(NOTIFIED_KEY) || '[]')); }
  catch (e) { return new Set(); }
}
function saveNotifiedSet(set) {
  // Keep this list from growing forever.
  const arr = Array.from(set).slice(-200);
  localStorage.setItem(NOTIFIED_KEY, JSON.stringify(arr));
}

export function initLiveNotifications(me) {
  if (_notifPollingWired) return;
  _notifPollingWired = true;

  if (!('Notification' in window)) return; // unsupported browser — fail quietly
  if (Notification.permission === 'default') {
    Notification.requestPermission().catch(() => {});
  }

  const poll = async () => {
    const readSet = getReadNotifSet();
    const notifs = (await getNotifications(me)).filter(n => !readSet.has(n.key));
    const btn = document.getElementById('notifBtn');
    const dropdown = document.getElementById('notifDropdown');
    if (btn && dropdown && !dropdown.classList.contains('open')) {
      btn.innerHTML = notifBtnInnerHtml(notifs);
      dropdown.innerHTML = notifDropdownInnerHtml(notifs);
    }

    if (Notification.permission !== 'granted') return;
    const seen = getNotifiedSet();
    let changed = false;

    notifs.forEach(n => {
      if (seen.has(n.key)) return;
      seen.add(n.key);
      changed = true;
      try {
        const banner = new Notification('Haat', { body: n.text, icon: 'assets/ai2-logo.png', tag: n.key });
        banner.onclick = () => { window.focus(); window.location.href = n.href; banner.close(); };
      } catch (e) { /* some mobile browsers restrict this outside a user gesture */ }
    });

    if (changed) saveNotifiedSet(seen);
  };

  poll(); // check once immediately
  setInterval(poll, 45000); // then every 45s while a Haat tab is open
}

export function renderFooter() {
  const el = document.getElementById('footerPlaceholder');
  if (!el) return;
  el.outerHTML = `
  <footer>
    <svg class="footer-mark" viewBox="0 0 60 60" aria-hidden="true">
      <circle cx="30" cy="14" r="8" fill="var(--teal)"/>
      <circle cx="14" cy="42" r="8" fill="var(--clay)"/>
      <circle cx="46" cy="42" r="8" fill="var(--turmeric)"/>
    </svg>
    <p>Built for Smart India Hackathon · Smart Education · Local skill bartering, zero cost.</p>
  </footer>`;
}

/* -------------------------------------------------------------------------
   16. FLOATING AI ASSISTANT
   A lightweight assistant that answers questions by querying Firestore data
   directly (no external API) — availability, matches, skills, wallet status.
   ------------------------------------------------------------------------- */

let _aiWired = false;

export function initFloatingAI(me) {
  if (_aiWired) return;
  _aiWired = true;

  const wrap = document.createElement('div');
  wrap.className = 'ai-float-wrap';
  const aiIconImg = `<img src="ai2-logo.png" alt="Haat" class="ai-icon-img">`;

  wrap.innerHTML = `
    <button class="ai-float-btn" id="aiFloatBtn" title="Ask Haat">${aiIconImg}</button>
    <div class="ai-panel" id="aiPanel">
      <div class="ai-panel-head">
        <span class="ai-panel-title">${aiIconImg} Haat Assistant</span>
        <button class="ai-close" id="aiClose">✕</button>
      </div>
      <div class="ai-messages" id="aiMessages">
        <div class="ai-msg them">Hi ${escapeHtml(me.name || '')}! Ask me things like "who teaches guitar", "who's free this evening", or "how many credits do I need".</div>
      </div>
      <div class="ai-input-row">
        <input type="text" id="aiInput" placeholder="Ask Haat...">
        <button class="btn-secondary" id="aiSend">Ask</button>
      </div>
    </div>`;
  document.body.appendChild(wrap);

  const panel = document.getElementById('aiPanel');
  const floatBtn = document.getElementById('aiFloatBtn');
  floatBtn.addEventListener('click', () => {
    panel.classList.toggle('open');
    // Pause the floating bob animation while the panel is open so it doesn't
    // jiggle the button right next to an open chat.
    floatBtn.classList.toggle('paused', panel.classList.contains('open'));
  });
  document.getElementById('aiClose').addEventListener('click', () => {
    panel.classList.remove('open');
    floatBtn.classList.remove('paused');
  });

  const input = document.getElementById('aiInput');
  const send = async () => {
    const text = input.value.trim();
    if (!text) return;
    appendAiMsg(text, 'me');
    input.value = '';
    const reply = await answerAI(text, me);
    appendAiMsg(reply, 'them');
  };
  document.getElementById('aiSend').addEventListener('click', send);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
}

function appendAiMsg(text, who) {
  const container = document.getElementById('aiMessages');
  const div = document.createElement('div');
  div.className = `ai-msg ${who}`;
  div.textContent = text;
  container.appendChild(div);
  container.scrollTop = container.scrollHeight;
}

async function answerAI(query, me) {
  const q = query.toLowerCase();
  const all = await getAllUsers();
  const others = all.filter(u => u.uid !== me.uid && !isBlockedEitherWay(me, u));

  if (q.includes('credit') || q.includes('wallet') || q.includes('point')) {
    const bal = me.credits || 0;
    if (bal >= PRO_UNLOCK_COST) return `You have ${bal} credits — enough to unlock a professional session (${PRO_UNLOCK_COST} needed)!`;
    return `You have ${bal} credits. You need ${PRO_UNLOCK_COST - bal} more to unlock a free professional session.`;
  }

  if (q.includes('match')) {
    const direct = computeDirectMatches(me, all);
    const chains = computeChainMatches(me, all);
    const pros = computeProMatches(me, all);
    return `You currently have ${direct.length} direct swap match(es), ${chains.length} chain swap circle(s), and ${pros.length} verified professional(s) who teach what you want. Check the Matches page for details.`;
  }

  const timeWords = ['morning', 'afternoon', 'evening', 'night', 'today', 'now', 'available', 'free'];
  if (timeWords.some(w => q.includes(w))) {
    let slot = AVAILABILITY_SLOTS.find(s => q.includes(s.id))?.id;
    const availableNow = others.filter(u => {
      const slots = getTodayAvailability(u);
      if (slots.length === 0) return false;
      return slot ? slots.includes(slot) : true;
    });
    if (availableNow.length === 0) return `No one has marked themselves available for that time yet today.`;
    return `Available today: ${availableNow.slice(0, 6).map(u => u.name).join(', ')}${availableNow.length > 6 ? ', and more' : ''}.`;
  }

  // Fallback: treat the message as a skill search.
  const stop = ['who', 'teaches', 'teach', 'can', 'i', 'learn', 'find', 'me', 'a', 'the', 'want', 'to', 'is', 'there', 'anyone'];
  const tokens = q.replace(/[^a-z0-9 ]/g, '').split(' ').filter(w => w && !stop.includes(w));
  if (tokens.length > 0) {
    const matches = others.filter(u => (u.offer || []).some(s => tokens.some(tok => s.includes(tok))));
    if (matches.length > 0) {
      return `People who can teach that: ${matches.slice(0, 6).map(u => u.name).join(', ')}${matches.length > 6 ? ', and more' : ''}. Visit Browse to message them.`;
    }
  }

  return `I couldn't find anything specific for that. Try asking about a skill (e.g. "who teaches excel"), availability (e.g. "who's free tonight"), your matches, or your credit wallet.`;
}

/* -------------------------------------------------------------------------
   17. SCROLL-REVEAL ANIMATION
   Call once per page after your content is in the DOM. Any element with
   class="reveal" will fade + slide up the first time it scrolls into view.
   ------------------------------------------------------------------------- */

export function initScrollReveal() {
  const els = document.querySelectorAll('.reveal');
  if (els.length === 0) return;

  if (!('IntersectionObserver' in window)) {
    els.forEach(el => el.classList.add('visible'));
    return;
  }

  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        entry.target.classList.add('visible');
        observer.unobserve(entry.target);
      }
    });
  }, { threshold: 0.15 });

  // Wait two animation frames before starting observation. This guarantees
  // the browser has actually painted the elements' initial opacity:0 state
  // at least once first — without this, on a fast first load the 'visible'
  // class can get added in the very same frame as the initial style, so the
  // CSS transition never gets a "before" state to animate from and the
  // content just snaps in instantly (looking like the animation didn't run
  // at all). This is what caused the "works after refresh, not on first
  // load" inconsistency — refreshes were incidentally slower due to cache
  // warmup, which accidentally gave the browser enough time to paint first.
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      els.forEach(el => observer.observe(el));
      // Safety net: guarantees nothing is ever permanently stuck invisible,
      // even in an edge case the observer doesn't catch.
      setTimeout(() => els.forEach(el => el.classList.add('visible')), 1800);
    });
  });
}
