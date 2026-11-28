/**
 * PHASE 0 SPIKE: throwaway code. Do not build on it.
 *
 * Answers three questions:
 *   1. How long until a PATCHed loyalty object shows the new count on a phone?
 *   2. Is a plain PATCH silent? (No notifyPreference is ever sent here.)
 *   3. How long is an Apps Script web-app round trip, cold and warm?
 *
 * Script Properties (Project Settings > Script Properties). Never commit these:
 *   ISSUER_ID     numeric issuer ID from the Google Pay & Wallet Console
 *   SA_KEY_JSON   the whole service-account key JSON file, pasted as one value
 *   SPIKE_SECRET  any long random string; the spike page sends it in POST bodies
 *   LOGO_URL      (optional) public HTTPS PNG used as the class logo
 */

var WALLET_API = 'https://walletobjects.googleapis.com/walletobjects/v1';
var WALLET_SCOPE = 'https://www.googleapis.com/auth/wallet_object.issuer';
// Google's own sample logo from the Wallet codelab. Spike only; replace via LOGO_URL.
var DEFAULT_LOGO = 'https://farm4.staticflickr.com/3723/11177041115_6e6a3b6f49_o.jpg';
var TARGET = 9;

function cfg_() {
  var p = PropertiesService.getScriptProperties();
  var raw = p.getProperty('SA_KEY_JSON');
  var issuer = p.getProperty('ISSUER_ID');
  if (!raw || !issuer) throw new Error('Set ISSUER_ID and SA_KEY_JSON in Script Properties');
  return {
    key: JSON.parse(raw),
    issuer: issuer,
    secret: p.getProperty('SPIKE_SECRET'),
    logo: p.getProperty('LOGO_URL') || DEFAULT_LOGO,
    classId: issuer + '.spike_class',
    objectId: issuer + '.spike_card_1'
  };
}

// ---------- JWT / auth ----------

function b64url_(data) {
  return Utilities.base64EncodeWebSafe(data).replace(/=+$/, '');
}

function signJwt_(claims, key) {
  var head = b64url_(Utilities.newBlob(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).getBytes());
  var body = b64url_(Utilities.newBlob(JSON.stringify(claims)).getBytes());
  var sig = Utilities.computeRsaSha256Signature(head + '.' + body, key.private_key);
  return head + '.' + body + '.' + b64url_(sig);
}

/** OAuth access token for the service account, cached for 50 minutes. */
function accessToken_(c) {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('wallet_token');
  if (hit) return hit;
  var now = Math.floor(Date.now() / 1000);
  var assertion = signJwt_({
    iss: c.key.client_email,
    scope: WALLET_SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600
  }, c.key);
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    payload: { grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: assertion },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) throw new Error('Token error: ' + res.getContentText());
  var tok = JSON.parse(res.getContentText()).access_token;
  cache.put('wallet_token', tok, 50 * 60);
  return tok;
}

function wallet_(c, method, path, body) {
  var opts = {
    method: method,
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + accessToken_(c) },
    muteHttpExceptions: true
  };
  if (body) opts.payload = JSON.stringify(body);
  var res = UrlFetchApp.fetch(WALLET_API + path, opts);
  var text = res.getContentText();
  return { code: res.getResponseCode(), json: text ? JSON.parse(text) : null };
}

// ---------- Pass ----------

function points_(count) {
  return { label: 'Stamps', balance: { string: count + '/' + TARGET } };
}

function saveLink_(c) {
  var jwt = signJwt_({
    iss: c.key.client_email,
    aud: 'google',
    typ: 'savetowallet',
    origins: [],
    payload: { loyaltyObjects: [{ id: c.objectId, classId: c.classId }] }
  }, c.key);
  return 'https://pay.google.com/gp/v/save/' + jwt;
}

/** Run once from the editor. Creates the class and the single hard-coded pass. */
function setupSpike() {
  var c = cfg_();
  var cls = wallet_(c, 'post', '/loyaltyClass', {
    id: c.classId,
    issuerName: 'Spike Cafe',
    programName: 'Stamp card (test)',
    programLogo: { sourceUri: { uri: c.logo } },
    hexBackgroundColor: '#5b3a29',
    reviewStatus: 'UNDER_REVIEW'
  });
  Logger.log('class: ' + cls.code + (cls.code === 409 ? ' (already exists, fine)' : ' ' + JSON.stringify(cls.json)));

  var obj = wallet_(c, 'post', '/loyaltyObject', {
    id: c.objectId,
    classId: c.classId,
    state: 'ACTIVE',
    loyaltyPoints: points_(0),
    barcode: { type: 'QR_CODE', value: 'spike-card-1', alternateText: 'SPIKE-1' }
  });
  Logger.log('object: ' + obj.code + (obj.code === 409 ? ' (already exists, fine)' : ' ' + JSON.stringify(obj.json)));
  PropertiesService.getScriptProperties().setProperty('SPIKE_COUNT', '0');
  Logger.log('Save link (open on the test phone):\n' + saveLink_(c));
}

/** Increment the count under a lock and PATCH the pass. Returns timings in ms. */
function bump_() {
  var t0 = Date.now();
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var c = cfg_();
    var props = PropertiesService.getScriptProperties();
    var count = (Number(props.getProperty('SPIKE_COUNT') || 0) + 1) % (TARGET + 1);
    var tTok0 = Date.now();
    accessToken_(c);
    var tTok = Date.now() - tTok0;
    var tPatch0 = Date.now();
    // Deliberately no notifyPreference: we want to learn whether a plain update is silent.
    var res = wallet_(c, 'patch', '/loyaltyObject/' + encodeURIComponent(c.objectId), {
      loyaltyPoints: points_(count)
    });
    var tPatch = Date.now() - tPatch0;
    if (res.code !== 200) throw new Error('PATCH ' + res.code + ': ' + JSON.stringify(res.json));
    props.setProperty('SPIKE_COUNT', String(count));
    return { count: count, tokenMs: tTok, patchMs: tPatch, serverMs: Date.now() - t0, patchedAt: new Date().toISOString() };
  } finally {
    lock.releaseLock();
  }
}

/** Editor helper: five back-to-back bumps, logs Wallet API latency without the web-app hop. */
function timeBumpsFromEditor() {
  for (var i = 0; i < 5; i++) Logger.log(JSON.stringify(bump_()));
}

// ---------- Web app ----------

function json_(x) {
  return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);
}

/** GET ?action=ping  -> cheap round trip, no auth, touches nothing. */
function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) || 'ping';
  if (action === 'ping') return json_({ ok: true, serverTime: Date.now() });
  return json_({ ok: false, error: 'unknown action' });
}

/**
 * POST body (sent as text/plain to avoid a CORS preflight):
 *   {"token":"<SPIKE_SECRET>","action":"stamp"|"link"}
 */
function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents);
    var c = cfg_();
    if (!c.secret || body.token !== c.secret) return json_({ ok: false, error: 'unauthorised' });
    if (body.action === 'stamp') return json_({ ok: true, result: bump_() });
    if (body.action === 'link') return json_({ ok: true, link: saveLink_(c) });
    return json_({ ok: false, error: 'unknown action' });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}
