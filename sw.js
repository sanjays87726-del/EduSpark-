const CACHE_NAME = "eduspark-v22.14";

const APP_SHELL = ["/", "/index.html", "/es-rich.js", "/manifest.json", "/icon-192.png", "/icon-512.png", "/badge-96.png", "/donate-qr.png"];

// Firebase SDK + fonts: pehle ye offline me cache nahi hote the (opaque response ko
// "ok" nahi mana jaata tha) — isi wajah se internet band hone par app khulta hi nahi tha.
const CDN_ASSETS = [
  "https://www.gstatic.com/firebasejs/9.23.0/firebase-app-compat.js",
  "https://www.gstatic.com/firebasejs/9.23.0/firebase-auth-compat.js",
  "https://www.gstatic.com/firebasejs/9.23.0/firebase-firestore-compat.js",
  "https://www.gstatic.com/firebasejs/9.23.0/firebase-messaging-compat.js",
  "https://www.gstatic.com/firebasejs/9.23.0/firebase-analytics-compat.js",
  "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700;800&display=swap"
];
const CDN_HOSTS = ["www.gstatic.com", "fonts.gstatic.com", "fonts.googleapis.com"];

// Admin portal kabhi cache se nahi: stale-while-revalidate se purana ops-portal JS naye Worker/rules ke saath
// mismatch karke "Session verify nahi hua / expired" dikhata tha. Ye pages hamesha network se (no-cache revalidate).
const NO_CACHE_PATH = /^\/(ops-portal[^/]*|admin[^/]*|about)\.html$/;

const API_HOSTS = [
  "firestore.googleapis.com", "identitytoolkit.googleapis.com", "securetoken.googleapis.com",
  "firebaseinstallations.googleapis.com", "fcmregistrations.googleapis.com", "firebase.googleapis.com",
  "www.googleapis.com", "apis.google.com", "accounts.google.com", "firebaseio.com", "firebaseapp.com",
  "googlesyndication.com", "doubleclick.net", "googleadservices.com", "adservice.google.com",
  "google-analytics.com", "googletagmanager.com"
];

self.addEventListener("install", event => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE_NAME).then(cache => Promise.all([
    ...APP_SHELL.map(u => cache.add(u).catch(() => {})),
    ...CDN_ASSETS.map(u => fetch(u, { mode: "no-cors" }).then(r => cache.put(u, r)).catch(() => {}))
  ])));
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => caches.open(CACHE_NAME))
      .then(cache => cache.keys().then(reqs => Promise.all(reqs.filter(r => NO_CACHE_PATH.test(new URL(r.url).pathname)).map(r => cache.delete(r)))))   // purani cached admin copy hatao
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.searchParams.has("__probe")) return;                       // online-check hamesha asli network se
  if (API_HOSTS.some(h => url.hostname === h || url.hostname.endsWith("." + h))) return;
  if (url.origin === location.origin && NO_CACHE_PATH.test(url.pathname)) {
    event.respondWith(fetch(req, { cache: "no-cache" }).catch(() => new Response("Admin portal ke liye internet chahiye", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } })));
    return;
  }
  const isCdn = CDN_HOSTS.includes(url.hostname);
  if (url.origin !== location.origin && !isCdn) return;              // baaki cross-origin (video/images) cache nahi

  // Stale-while-revalidate: cache se turant, background me fresh copy
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(req, { ignoreSearch: req.mode === "navigate" });
    const net = fetch(req).then(res => {
      if (res && (res.status === 200 || (isCdn && res.type === "opaque"))) cache.put(req, res.clone()).catch(() => {});
      return res;
    }).catch(() => null);
    if (cached) { event.waitUntil(net); return cached; }
    // Data khatam/slow net: network ka intezaar sirf 4 sec — phir cache/shell par fallback (pehle yahan page atak jaata tha)
    const res = await Promise.race([net, new Promise(r=>setTimeout(()=>r(null),4000))]);
    if (res) return res;
    if (req.mode === "navigate") { const shell = await cache.match("/index.html"); if (shell) return shell; }
    return new Response("Offline", { status: 503, statusText: "Offline" });
  })());
});

// ── PUSH (app band ho tab bhi) ──
self.addEventListener("push", event => {
  let data = { title: "EduSpark", body: "Naya update aa gaya hai! 📚" };
  if (event.data) {
    try { data = event.data.json(); } catch (e) { data = { body: event.data.text() }; }
  }
  const n = data.notification || ((data.data && (data.data.title || data.data.body)) ? data.data : data);
  const title = n.title || "EduSpark";
  const body = n.body || "";
  const d = data.data || {};
  const image = n.image || n.imageUrl || d.image || "";
  const isOffer = d.kind === "offer";                       // offerwall: link bahar ki website ka ho sakta hai
  let url = d.url || d.link || (data.fcmOptions && data.fcmOptions.link) || "/";
  try {
    const u = new URL(url, self.location.origin);
    // Normal notification: sirf app ka apna link (purane domain ka ho to bhi app hi khule). Offer: koi bhi https link.
    url = (u.origin === self.location.origin || (isOffer && u.protocol === "https:")) ? u.href : "/";
  } catch (e) { url = "/"; }
  const opts = {
    body,
    icon: "/icon-192.png",
    badge: "/badge-96.png",                      // Android status-bar icon: sirf safed shape + transparent (rangeen icon dene par khali square dikhta tha)
    vibrate: [200, 100, 200],
    tag: "fcm-" + (title + body).slice(0, 60),   // app khuli ho to duplicate notification na bane
    data: { url }
  };
  if (typeof image === "string" && image.indexOf("https://") === 0) opts.image = image;   // offer ki image notification me dikhti hai (URL text nahi)
  event.waitUntil(self.registration.showNotification(title, opts));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const target = (event.notification.data && event.notification.data.url) || "/";
  let external = false;
  try { external = new URL(target, self.location.origin).origin !== self.location.origin; } catch (e) {}
  if (external) { event.waitUntil(clients.openWindow ? clients.openWindow(target) : undefined); return; }   // offer link seedha khule
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
      for (const c of list) {
        if (new URL(c.url).origin === location.origin && "focus" in c) return c.focus();
      }
      return clients.openWindow ? clients.openWindow(target) : undefined;
    })
  );
});
