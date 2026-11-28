# Phase 0 spike results

Status: **not yet measured.** Fill this in after following `docs/spike-setup.md`.

Date: ____  Phone(s) and OS: ____  Network: ____

## Pass update latency (stamp confirmed to count visible)

| Run | Wallet open (s) | Phone locked, then opened (s) | Notification shown? |
|---|---|---|---|
| 1 | | | |
| 2 | | | |
| 3 | | | |
| 4 | | | |
| 5 | | | |

Median: ____  Worst: ____

## Apps Script round trip (ms)

| | Ping (no work) | Stamp total (page) | `patchMs` (server to Wallet API) | `tokenMs` |
|---|---|---|---|---|
| Cold (after 15+ min idle) | | | | |
| Warm, median of 4 | | | | |

Preliminary, from a Windows laptop with curl, 2026-11-28 (not the phone): 5 pings took
1.82, 1.64, 1.55, 1.98, 1.54 s. A POST with a wrong secret was rejected in 2.24 s.
The script was already warm from deployment, so none of these is a cold start.

From the phone, 2026-11-28 (warm):
- Ping: 0.98 to 2.18 s, typically about 1.3 s.
- Stamp, tap to confirm: 2.07 s and 3.20 s. Server time 0.75 s and 1.21 s;
  Wallet PATCH (`patchMs`) 346 and 405 ms; cached token 50 and 80 ms.
- Camera: worked on the phone over GitHub Pages. Scans took 3.6 to 6.2 s from camera start,
  including aiming. One scan returned an empty string after 33.6 s (now ignored).
- Notifications: none appeared after the stamps (plain PATCH, no `notifyPreference`).
  Phone state during these stamps (open or locked) was not recorded.

## Camera on GitHub Pages

| Device / browser | Camera opens? | Scans pass QR? | Time to decode |
|---|---|---|---|
| Android Chrome | | | |
| iPhone Safari | | | |

## Verdict (2026-11-28)

- Updates under 10 s? **Yes**, per the human's observation on the phone ("under 10 sec for sure").
  Per-run times were not recorded.
- Updates silent by default? **Yes**, no notification appeared for a plain PATCH.
- Apps Script fast enough? **Yes when warm**: stamp round trip 2.1 to 3.2 s from the phone.
- Cold start: **not measured.** The human chose to skip it for now. Risk: the first stamp of the day
  may be slower. Measure during the Phase 2 till test.
- Camera on GitHub Pages: **works** on the test phone. iPhone Safari not yet tested.
- **Proceed.** The human approved moving on.
