# Decisions

Choices made where the brief was silent. Each keeps every "Do not" rule.

## 2026-11-28: Phase 0 spike

- **Plain PATCH, no `notifyPreference`.** Google's docs say field-update notifications only fire
  when a request sets `notifyPreference` (it applies to one request and has to be sent each time) on an allowlisted field. Leaving it out
  should make updates silent, which fits the no-push rule. The spike checks this on a real phone.
- **Spike count kept in Script Properties**, not a Sheet. The spike has one hard-coded pass, so a Sheet
  adds nothing yet. Phase 1 introduces the Sheet.
- **Service-account key stored as the whole JSON in one Script Property (`SA_KEY_JSON`).** Pasting the
  whole file avoids broken `\n` line endings in the private key. Never committed.
- **POSTs sent as `text/plain`** so the browser makes a simple CORS request: Apps Script cannot answer a
  preflight `OPTIONS` request.
- **qr-scanner loaded from jsDelivr in the spike only.** The real stamping page will serve a vendored copy
  from GitHub Pages so no third-party host is contacted at runtime.
- **Ignore empty QR results.** On the phone, qr-scanner once returned `""` after 33 s of scanning.
  The real stamping page must ignore empty or malformed scans and keep scanning, and the server
  must reject any card ID it doesn't know.
- **Spike logo uses Google's Wallet codelab sample image** unless `LOGO_URL` is set. Spike only.
