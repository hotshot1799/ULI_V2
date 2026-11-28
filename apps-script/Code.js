/**
 * Web app entry point and Apps Script wiring. Logic lives in core.js.
 *
 * Script Properties:
 *   ISSUER_ID, SA_KEY_JSON   Google Wallet issuer and service-account key (never commit)
 *   LOGO_URL                 public HTTPS PNG for the pass, e.g. GitHub Pages web/assets/logo.png
 *   PAGES_BASE               e.g. https://you.github.io/ULI/web  (used to print links)
 *   SHEET_ID                 set automatically on first run
 *   CAFES                    set by addCafe(); JSON {id: {id, name, target, secretHash}}
 *   NEW_CAFE_ID / NEW_CAFE_NAME / NEW_CAFE_TARGET   inputs for addCafe(), removed after use
 */

var JOINS_PER_MINUTE_PER_CAFE = 60;

function props_() { return PropertiesService.getScriptProperties(); }

function cafes_() { return JSON.parse(props_().getProperty('CAFES') || '{}'); }

function wallet_() {
  var p = props_();
  return GoogleWalletProvider({
    issuerId: p.getProperty('ISSUER_ID'),
    saKeyJson: p.getProperty('SA_KEY_JSON'),
    logoUrl: p.getProperty('LOGO_URL')
  });
}

function sha256Hex_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
    .map(function (b) { return ((b & 255) + 256).toString(16).slice(1); }).join('');
}

function safeEqual_(a, b) {
  if (a.length !== b.length) return false;
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** 128 random bits: SHA-256 over two v4 UUIDs (SecureRandom), first 16 bytes, base32. */
function randomBytes_(n) {
  var seed = Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid();
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, seed).slice(0, n);
}
function newId_() { return base32Encode(randomBytes_(16)); }

function deps_() {
  return {
    getCafe: function (id) { return cafes_()[id] || null; },
    checkSecret: function (cafe, token) { return !!token && safeEqual_(sha256Hex_(token), cafe.secretHash); },
    store: SheetStore(openCardsSheet_()),
    wallet: wallet_(),
    now: function () { return Date.now(); },
    newId: newId_,
    withLock: function (fn) {
      var lock = LockService.getScriptLock();
      lock.waitLock(10000);
      try { return fn(); } finally { lock.releaseLock(); }
    },
    allowJoin: function (cafeId) {
      var cache = CacheService.getScriptCache();
      var key = 'join:' + cafeId + ':' + Math.floor(Date.now() / 60000);
      var n = Number(cache.get(key) || 0) + 1;
      cache.put(key, String(n), 120);
      return n <= JOINS_PER_MINUTE_PER_CAFE;
    },
    minStampIntervalMs: DEFAULT_MIN_STAMP_INTERVAL_MS
  };
}

function json_(x) {
  return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return json_({ ok: true });
}

/** Bodies are sent as text/plain JSON so browsers skip the CORS preflight. */
function doPost(e) {
  try {
    return json_(handleRequest(JSON.parse(e.postData.contents), deps_()));
  } catch (err) {
    console.error(err); // no request contents are logged
    return json_({ ok: false, error: 'server_error' });
  }
}

// ---------- Admin: run from the Apps Script editor ----------

/**
 * Set NEW_CAFE_ID (lowercase letters, digits, dashes), NEW_CAFE_NAME and optionally
 * NEW_CAFE_TARGET in Script Properties, then run this. Prints the staff link (contains
 * the café secret) and the counter QR link. Running it again for the same ID rotates the secret.
 */
function addCafe() {
  var p = props_();
  var id = (p.getProperty('NEW_CAFE_ID') || '').trim();
  var name = (p.getProperty('NEW_CAFE_NAME') || '').trim();
  var target = Number(p.getProperty('NEW_CAFE_TARGET') || DEFAULT_TARGET);
  if (!id) throw new Error('NEW_CAFE_ID is not set. addCafe removes the NEW_CAFE_* properties after each run, so add them again.');
  if (!CAFE_ID_RE.test(id)) throw new Error('NEW_CAFE_ID "' + id + '" is not allowed: use 2-32 lowercase letters, digits or dashes, e.g. friend-cafe');
  if (!name) throw new Error('NEW_CAFE_NAME is not set.');
  if (!(target >= 1 && target <= 20)) throw new Error('NEW_CAFE_TARGET must be 1-20');

  openCardsSheet_();
  var secret = base32Encode(randomBytes_(20));
  var cafe = { id: id, name: name, target: target, secretHash: sha256Hex_(secret) };
  wallet_().setupCafe(cafe);

  var all = cafes_();
  all[id] = cafe;
  p.setProperty('CAFES', JSON.stringify(all));
  ['NEW_CAFE_ID', 'NEW_CAFE_NAME', 'NEW_CAFE_TARGET'].forEach(function (k) { p.deleteProperty(k); });

  var base = (p.getProperty('PAGES_BASE') || '<PAGES_BASE>').replace(/\/$/, '');
  Logger.log('Cafe "' + name + '" ready, target ' + target + '.');
  Logger.log('Counter QR page (print it):  ' + base + '/counter.html?c=' + id);
  Logger.log('Staff stamping link (keep private, open once on each staff phone):\n' +
    base + '/stamp.html#c=' + id + '&k=' + secret);
}
