# Project Handoff & Changelog (v0.2.0 → v0.3.3)

**Repo:** `C:\Users\savsis\Documents\Codex\2026-12-17\new-chat-2\work\nodeshift-pw-messenger`  
**Git HEAD:** `1f3b798` (pushed to `imsavsis` remote `https://github.com/ImSavsis/nodeshift-pw-messenger`, because `gh` CLI is logged in as `ImSavsis`, while `origin` points to `savsisbtw/nodeshift-pw-messenger`)  
**Live Server:** `192.168.0.243:/opt/nodeshift-messenger/main.cjs` (`systemctl status nodeshift-messenger`, `https://i.savsis.xyz/messenger/health` → `version: 0.3.3`)  
**DB:** `/var/lib/nodeshift-messenger/data.sqlite` — wiped clean on 2026-12-17 (`users: 0, pending: 0, blocks: 0`)  
**Desktop Builds:** `C:\Users\savsis\Desktop\mess.apk`, `mess.ipa`, `mess.exe` (all `v0.3.3`)

---

## Critical Fixes (DO NOT REVERT)

### 1. Opus Audio Noise / Silence Fix (`build.cjs`, `src/media.js`, `src/stream.js`)
- **`build.cjs:37`**: Changed `Buffer={from:arr=>arr.slice()}` → **`Buffer={from:arr=>Uint8Array.from(arr)}`**.
  - *Why:* `opusscript/index.js` returns `Buffer.from(this.outPCM.subarray(...))` where `outPCM` is a `Uint16Array` (1 byte per 16-bit slot). `arr.slice()` returned a `Uint16Array(1920)` (3840 bytes, 2x duration, 0..255 noise) instead of `Uint8Array(1920)` (960 `Int16` samples).
  - Regression test added in `tests/bundle.test.mjs` (`bundled OpusScript encodes and decodes 16kHz PCM cleanly`).
- **`src/media.js` & `src/stream.js`**:
  - `enableAudio()` unlocks the global `audio` `AudioContext` on `pointerdown`/`touchstart`/`dial()`/`acceptCall()` (including a 1-sample silent buffer start for iOS WebKit) and resumes whenever `audio.state !== 'running'` (handles `'interrupted'` on iOS).
  - **NEVER** create `new AudioContext()` or `await ac.resume()` inside `ws.onmessage` / `startStream()` — on iOS/Android it suspends/hangs outside a user gesture. Reuse the unlocked global `audio` context.
  - **NEVER** connect `ScriptProcessorNode` to `GainNode(0)` (WebView optimizes out silent branches and stops firing `onaudioprocess`). Connect `proc.connect(ac.destination)` and call `e.outputBuffer.getChannelData(0).fill(0)`.
  - Keep a muted `new Audio()` (`c.micEl`) attached to `c.local` so Chromium/Android WebView always pumps mic audio even when `<video id="local">` is hidden (Chromium bug #933677).
  - Box-filter averaging downsample (48kHz → 16kHz), playback gain `1.6x`, `echoCancellation`/`noiseSuppression`/`autoGainControl`.

### 2. Call Performance & Lag Fix (`src/network.js`, `src/stream.js`)
- Separated WebSocket queues: reliable messages (`netTx`/`netRx`), ordered Opus audio (`audioTx`/`audioRx` with monotonic `seq`), and non-blocking video frames (`frame`, `280px`, JPEG `0.46`, `160ms`, `sendingFrame` guard, `64 KB` buffer cap).

### 3. Camera Flip (`src/media.js`, `src/view.js`, `src/style.css`, `src/app.js`)
- Added `flipCamera()` (`facing`: `'user'` ↔ `'environment'`), stops old track before requesting new camera, supports both Internet canvas calls and Wi-Fi WebRTC (`sender.replaceTrack`), toggles `.selfview.back { transform: none }` so rear camera isn't mirrored.

### 4. Avatars & Profile Sync (`src/network.js`, `src/link.js`, `src/app.js`, `src/view.js`)
- Replaced one-time `chats[i].length === 1` portrait send with per-session deduplicated `sendPortrait(i)` (called on message send/receive, call invite) and `syncPortraits()` on profile edit save.
- Receiving `profile` updates `p.pic`/`p.cover`/`p.name`/`p.bio` and refreshes active views (`person`, `chat`, `chats`, `calls`, `contacts`, `call`).

### 5. Android Fixes (`android/MainActivity.java`, `android/AndroidManifest.xml`)
- **Status bar overlap fixed:** Wrapped `WebView` in a `FrameLayout` (`#131416`) and applied `WindowInsets` (`systemBars | ime | displayCutout`) to the parent `FrameLayout` (since Android `WebView` ignores `web.setPadding`).
- **Android 14/15 Call Answer Crash fixed:** On SDK 34/35, `Notification.CallStyle.forOngoingCall` without a `ForegroundService` throws `IllegalArgumentException` and crashes the app immediately on "Принять". Ongoing calls now use a standard `CATEGORY_CALL` chronometer notification; incoming calls guard `CallStyle.forIncomingCall` with `canUseFullScreenIntent()` + `try/catch` fallback.
- Added `AudioManager.MODE_IN_COMMUNICATION` + real Speakerphone ↔ Earpiece switching (`audioMode`), `WakeLock`/`WifiLock`, rich message notifications (`messageNotice`), and `nativeCallAction`/`nativeOpenChat` intent handlers.

### 6. iOS Fixes (`ios/Messenger/App.swift`, `ios/project.yml`)
- **Pre-login "Сервер недоступен" fixed:** Added native Swift `URLSession` API bridge (`action == "api"` → `window._iosApi`) in `App.swift` + `src/network.js`, bypassing `WKWebView` `file://` CORS/preflight blocks completely.
- Added `requestMediaCapturePermissionFor` (grants mic/cam for local main frame), `AVAudioSession` speaker/earpiece routing (`action == "audio"`), `beginBackgroundTask` keep-alive, `UNNotificationSound.defaultRingtone` + `.timeSensitive` incoming call notifications with `Принять`/`Отклонить` actions, and rich message notifications.
- Note: Do NOT add `NSCameraUsageDescription`/`NSMicrophoneUsageDescription` to `ios/project.yml` — `ios/build.sh` injects them via `PlistBuddy Add`.
- Note: iOS CSS safe-area layout was intentionally left untouched.

### 7. Auto-Unlock Vault & Offline Messages (`src/crypto.js`, `src/app.js`, `src/network.js`, `src/view.js`, `server/main.cjs`)
- `keyIO('set'|'get'|'del')` persists the `CryptoKey` in IndexedDB (`autoKey`) so reopening the app unlocks automatically without asking for the password every time; tapping «Заблокировать» (`lock`) deletes `autoKey` and locks normally.
- Server sends `{ type: 'stored', mid }` when saving offline messages (`pending`), updating UI from `clock` → `✓` (on server) → `✓✓` (delivered to peer).
- Auto-key-refresh (`refreshMissing(dest)`) when server returns `{ type: 'missing', dest }` after a peer reinstalls the app.

### 8. Server Hardening (`server/main.cjs`)
- Widened rate limits (`api: 600/min`, `img: 60/min`, `start: 30/min`, `find: 120/min`, `ws: 240/min`, `wsmsg: 400/sec`), `maxPayload: 1 MB`, ping `35s`, auth timeout `15s`, accepts auth token via `Authorization: Bearer` or body `_t`, structured WS metadata logging, guarded against malformed JSON / unhandled rejections.

### 9. Windows Desktop EXE (`windows/Launcher.cs`, `windows/build.ps1`)
- Compiles a standalone zero-dependency WinExe (`dist/mess.exe` + `Desktop/mess.exe`) via stock `.NET Framework csc.exe` with embedded `dist/nodeshift.pw.html`, multi-size `app.ico`, deterministic `http://127.0.0.1:47831/` `HttpListener`, and Edge/Chrome `--app` mode.
- Rebuild command: `powershell -NoProfile -ExecutionPolicy Bypass -File windows\build.ps1`
