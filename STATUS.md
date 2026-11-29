# YOLO precision argument migration — 2026-11-29

Bbox and Pose inference now pass `quantize=16` on GPU and `quantize=None` on CPU instead of the deprecated `half` flag. Precision, detection settings and validation remain unchanged. The pose-runtime regression asserts both device modes use the new argument. All 89 pose runtime/integration tests passed; actual local Bbox/Pose inference on CPU and CUDA confirmed FP32/FP16 respectively with no `half` deprecation warning. This is reference-image inference, not physical-camera evaluation.

# Desktop scanner gap removed — 2026-11-28

The owner screenshot showed session review pushed below the taller recognition/capture column. Session review now belongs to the desktop scanner grid directly below the camera; the right column spans both rows. The first row sizes to camera content, so a long result cannot insert a blank area before the session. Mobile fullscreen/review and tablet stacking remain intact. Build/typecheck, extended UI geometry checks at 1440/1024/768/390/320px with a genuinely taller capture panel, stack and quote-sync regressions passed. See reports/scanner-feedback.md.

# Panel-to-session quote synchronization — 2026-11-28

Fixed the actual data mismatch: RecognitionPanel previously passed fetched prices through Save only in single-card mode. All save modes now carry the validated full quote. A quote that arrives after saving backfills only the matching saved entry/card/variant, updating row and session total without another click. Request revisions fence correction/undo, and an unsaved different variant cannot overwrite a saved quote. Build/typecheck, delayed-quote/variant-clear/zero-price regression and single/retained/feedback checks passed; stack regression passed in isolation after a concurrent fixture capture timeout. See reports/scanner-feedback.md and reports/browser-session-price-sync.json. No backend or model changes.

# Compact priced session rows — 2026-11-28

Session review now gives each card a separate prominent reference-price field, with loading/missing/error states, rather than burying its amount in metadata. Rows use smaller art and inline edit/add-copy/delete controls; variant/source/date, centering and camera capture are under a native Details disclosure. Existing fetched quotes, correction, undo and capture clearing remain intact. The 320px UI regression verifies a closed row under 150px and its visible price. Build/typecheck and full scanner, stack, retained and variant UI checks passed. See reports/scanner-feedback.md. No price-source or model changes.

# Fixed fading price and addition feedback — 2026-11-28

Scanner price feedback now uses fetched session quotes instead of only the initial recognition summary. Its fixed camera-stage popup handles loading, reference price, missing data and connection failure, then fades; it no longer follows the card. Addition feedback also expires without repeated frames restarting it. Hover/focus holds its actions; undo and add-copy remain in review. Duplicate review moved into a compact count in the Review button. Full mobile camera, website colors, continuous scanning and explicit duplicate rules are preserved.

Build/typecheck, new asynchronous price/fade/motion/stale-response/error/zero-price/stop/read-only lifecycle checks, full-camera UI and single/stack/retained/variant regressions passed. Actual-YOLO procedural-camera regression passed; actual local read-only prices returned data for three Arboliva printings. No backend/model changes or physical-iPhone claim. See reports/scanner-feedback.md, reports/browser-scan-feedback.json and reports/scanner-price-read-check.json.

# Full mobile camera — 2026-11-28

The owner rejected the boxed/letterboxed camera using an iPhone screenshot. Live phone camera now covers the app area above navigation with floating controls/tray and separate review/correction views, retaining website colors. Source video and overlays share one proportionally expanded, clipped plane; off-crop centers cannot auto-add or open single review. Source clipping cannot scroll during focus, and screen-reader additions remain announced. Desktop and file-source flows are preserved.

Build/typecheck, full-area/crop-alignment/visible-card/height-resize/settings UI checks at 320/390px, desktop/tablet 1440/768px and single/stack/retained/variant regressions passed. Actual-YOLO procedural-camera Charizard and Alakazam centering/capture/mobile flows passed. Shake regression passed isolated after a concurrent-load failure; actual handheld/Safari evaluation remains outstanding. See reports/handheld-scan-workspace.md and reports/browser-scan-workspace.json.

# Scanner colors aligned with PkmLens — 2026-11-28

The owner clarified that the reference video governs scan layout/flow, while colors must follow their website. Scanner styling now inherits the global warm-paper, white-surface, dark-text and orange-accent tokens. Removed the dark header/navigation overrides, recolored review/controls/brackets, and kept dark neutral labels only over camera imagery. Layout and continuous scanning behavior remain unchanged. Build/typecheck and the scanner UI regression at 1440/768/390/320px passed; fresh desktop/mobile/empty/review/editor captures were inspected. No backend or physical-device rerun for this color-only change. See reports/handheld-scan-workspace.md.

# Video-inspired handheld scanner — 2026-11-28

The owner selected automatic addition and continued scanning to match their new reference video. Continuous mode is now the default, superseding the earlier default-single choice; single-card review remains optional. The scanner route now uses dark surfaces, mint moving corner brackets, a centered sourced reference-price pill, addition toast with undo/add-copy, a thumbnail/count/partial-price Review tray, and a compact review list. Opening review pauses active scanning and returning restores its previous pause state. Portrait rear-camera preferences and handheld guidance replace the table-only instruction; actual delivered aspect ratio and existing YOLO/motion geometry remain authoritative.

Final build/typecheck, new UI contract at 1440/768/390/320px, existing single/stack/media/retained/variant regressions and synthetic shake regression passed. Actual-YOLO procedural-camera tests passed Charizard/tilted cards/correction/cleanup, Alakazam centering/capture/session/mobile and optional single review. Two visual-review fixes (editor focus timing and label contrast) were resolved and verified. Backend/model/dependencies and marketplace design are unchanged. No new physical-camera or instant-recognition claim. See reports/handheld-scan-workspace.md and reports/browser-scan-workspace.json.

# Owner clip: Pose geometry and recognition ambiguity — 2026-11-28

The owner-supplied phone screen recording reproduced incorrect diamond-shaped Pose corners on an almost upright displayed card. Added supported image-border refinement with consistent boundary recovery, bounded forward/backward optical-flow homography assistance, current observed YOLO coordinates with stable ByteTrack IDs, and geometry retention across identity-only resets. Correct observed Pose corners retain centering eligibility; inferred geometry stays explicitly uncertain. Same-name/different-number ambiguity now retains the raw competitor margin (fusion v5), and reliable tentative names can appear without inventing a printing or auto-opening review. Live consensus also ignores weak OCR numbers consistently with ranking while retaining reliable-conflict vetoes.

The initial full backend suite passed 561 tests plus 19 subtests; 146 final focused tests and frontend build/typecheck, single-popup, variant and retained-result browser regressions passed. Final actual-YOLO procedural-camera checks passed Charizard/tilted tracks/pause/cleanup and Alakazam/centering/capture/session/mobile flows. Services were restarted locally. Final clip replay reduced sampled appearance resets from 11/40 observations to 5/39 and removed direct raw-diamond output, but did **not** confirm the exact printing within six seconds: its tiny number was unreadable and alternative printings stayed unknown. Faster exact recognition is not established. This supersedes any inference that the earlier synthetic-motion results prove the owner's phone scenario is solved. See reports/demo-clip-review.md and reports/demo-clip-replay.json. No training on the clip or model/dependency changes; fresh physical-camera validation remains outstanding.

# Tracking recovery after hand shake — 2026-11-27

Preview tracking now retries from the last good image after a transient mismatch instead of staying lost until the next YOLO anchor. A wider coarse-to-fine image search uses card-wide border context to avoid repeated-artwork matches during abrupt motion. Existing fit/consensus/scale/rotation gates, 120 ms motion-gap rejection and 500 ms anchor expiry remain unchanged. Server YOLO, IDs, recognition and centering are unchanged.

New abrupt-motion regressions reproduced an incorrect match before the fix and pass afterward. In a short synthetic 60-FPS shake test with delayed detector fixtures, visible overlay samples improved from 11.25% to 99.38%, P95 visible horizontal error was 1.07% of preview width, and recovery without a new detector reply took 67 ms. Typecheck/build, normal/shake motion, single-popup, offline media and actual-YOLO synthetic-camera Pose/tilted-card/cleanup checks passed. Desktop/mobile overlays were inspected. No physical-camera accuracy claim, full pytest or maximum-card-count profiling. See reports/tracking-shake.md and reports/browser-camera-motion-shake{,-before}.json.

# Default single-card scanning — 2026-11-27

The scanner now defaults to Quét từng lá, with Quét liên tục available in the visible mode selector. Confirmed usable results pause inference and open a frozen card/price review; save/skip resumes scanning, correction stays a draft, and unchanged cards do not reopen until removal/rearming. Read-only batch prices show variant/source/date/staleness without claiming the physical variant. Missing prices do not block continuation. Keyboard focus, Escape, short-screen scrolling and cleanup are supported; explicit second-copy saves remain separate session rows.

Typecheck/build, the new single-review contract and existing stack/retained/variant/offline-media regressions passed. Real-YOLO synthetic-camera verification confirmed Charizard ex #223 with its stored reference quote, a 16-second review pause, skip/resume/no-repeat and media cleanup, without recording a scan. Desktop/mobile layouts were inspected at 1440/768/390/320px. PkmLens services were started locally. No physical-camera accuracy claim, full pytest rerun, model/backend changes, dependencies, publication or real payments. See reports/single-card-scan.md and reports/browser-single-scan{-live,}.json.

# Deferred inverted-view retrieval — 2026-11-27

CardCorpus recognition now defers inverted-view index retrieval until needed. It preserves the existing early-exit rule, matching/conflicting OCR behavior, quality gates, two-view embedding and temporal confirmation thresholds. No approximate OCR cache or threshold reduction. A regression reproduced the redundant search before the fix; 130 focused AI tests, frontend typecheck/build, Python compilation and scoped whitespace checks passed afterward. Real matcher/OCR on three reference cards in both orientations produced identical outputs excluding timings in 24 interleaved before/after pairs; median latency was 572.49 → 518.53 ms (9.4% lower), with index searches 48 → 32. This is reference-image evidence, not physical-camera accuracy or guaranteed live latency. Services have not been restarted. See reports/lazy-retrieval.md and reports/lazy-retrieval-benchmark.json.

# Continuous side card ribbons — 2026-11-27

Added two slow, opposite-direction card ribbons to the catalog home page's unused outer gutters at widths of 1760px and above. They reuse current catalog art, preserve the 1456px main layout, loop matching groups seamlessly and include a shared keyboard-accessible pause control. Narrow screens hide the ribbons; reduced motion keeps static art; hidden tabs pause and route changes clean up. No ribbons mount on sales, saved or camera pages.

Verification passed: frontend typecheck/build, the focused ribbon browser regression, existing catalog/price/locale/sell regression, and actual local catalog checks at 1920/2560/390px. Browser checks cover seams (under 0.08px, including a 2160px-tall viewport), opposite movement, pause/resume, hidden-tab cleanup, reduced motion, gutter containment, image-error recovery and unchanged catalog/hero behavior. No additional catalog API calls or dependencies. Physical-device/GPU profiling and backend suite were not rerun for this frontend-only experiment. See reports/card-ribbons.md and reports/browser-card-ribbons.json.

# Catalog price sorting and banner leaders — 2026-11-27

Replaced the two fixed banner cards with the two highest validated canonical NM reference-price cards in the local catalog: Charizard and Pikachu ex at this stored-price snapshot. Removed the price-sort cutoff above 3000 matches and stopped online API errors from silently showing eight sample cards. Both price directions retain all results, with priced cards first and full 24-card pages; labeled offline preview remains available.

Verification passed: frontend typecheck/build, 17 focused backend tests, catalog/UI-state browser regressions, and actual local UI/API checks at 1440/390px. Live catalog returned 67,243 total, 24 cards on each of the first two pages and 48 distinct IDs, with matching banner leaders and no browser errors. Core/AI readiness, HTTP and trusted-CA LAN HTTPS returned 200 after the standard launcher restart. No full backend suite or physical-device rerun. Prices are stored reference quotes, with existing stale badges retained. See reports/catalog-price-fix.md and reports/browser-catalog-price-live.json.

# Full-art Holo mapping correction — 2026-11-27

Fixed the owner-reported ordinary Holo rectangle on full-art cards. Generic holo no longer forces an ordinary artwork-window preset when rarity/layout is unknown. Illustration Rare/AR/CHR use a whole-card visual; SIR/SAR/explicit Full Art use full-art or trainer visual. Shop summaries expose optional source category metadata, with safe fallback for legacy data. Explicit variants and correct ordinary Holo clips remain intact; vendor CSS and concurrent automatic-only Holo UI edits were preserved.

Regression reproduced before the fix. Verification passed: math/source checks, typecheck/build, 23 focused backend tests, 16 browser geometry cases plus existing Holo interaction/route/price/responsive checks, and live local catalog/API checks of AZ's Tranquility #120 and Bulbasaur #166 at1440/390px. No browser errors. Unknown Ultra/Secret/Hyper rarity remains neutral; physical foil fidelity and full-pytest rerun remain outside this focused correction. See reports/poke-holo-integration.md, reports/browser-poke-holo.json and reports/browser-full-art-live.json.

# Preview controls removed — 2026-11-27

At the owner's request, removed the visible Holo preset selector, instructions, disclaimer and credit links below the catalog card. Automatic effects, pointer/touch/keyboard support, screen-reader instructions and the separate reference-image caption remain. Source notices and the vendor license are preserved. This supersedes the manual-preview availability described in the earlier integration entry below.

Verification: frontend typecheck/build, Holo math/source checks and the updated browser regression passed, including removal assertions and responsive widths 320–1440px. No backend suite or physical-device rerun for this UI-only removal. See reports/browser-poke-holo.json.

# Retained recognition, Poke-Holo and center priority — 2026-11-27

Completed the pending integration recorded in reports/poke-holo-integration.md. Confirmed recognition survives track expiry and unusable frames; new confirmations replace it with deterministic manual-selection/priority ties. Saved user-selected variants survive returning to a track, while explicit clearing and source/configuration/capture fences remain intact. Catalog-only Poke-Holo uses the pinned original CSS/assets with 23 labeled preview presets, conservative automatic selection, keyboard/touch/reduced-motion support and cleanup. Fixed delayed-frame spring overshoot and mobile image/layer sizing. Center scheduling retains all detections, hysteresis, aging and existing quality/generation checks. The detail error path no longer keeps showing loading.

Verification: full pytest 538 passed plus 19 subtests (168.21 s); focused priority/live/pose/runtime/feedback 111 passed; frontend typecheck/build and source/math/motion checks passed. Retained/media/variant/stack/Holo/UI-state/visual browser checks passed, including responsive widths 320–1440px. Real-YOLO synthetic-camera regression passed Pose and Bbox, single-card plus three tilted-card tracking/corners and media cleanup. Independent UI finish review: ship for the limited extension against incumbent DESIGN.md; two transient captures were recaptured after settling. Two detector supporting-font advisories remain intentional. Existing PkmLens services were restarted to load the AI source, with HTTP/LAN HTTPS readiness confirmed.

Physical camera/open-set accuracy, physical touch devices, audible sound and real foil appearance remain unverified. Browser fixtures and synthetic inference are not physical-camera evidence. No new dependencies, React upgrade, CardLens edits, public deployment, real payments or commits. See reports/poke-holo-integration.md, reports/browser-poke-holo.json, reports/browser-ui-states.json and reports/browser-recognition-retained.json.

# HTTPS BAT launcher - 2026-11-26

Both start-pkmlens.bat and start-all.bat now start LAN HTTPS by default. The shared launcher detects the current default-route IPv4 at each start (localhost fallback offline), prepares/reuses the IP certificate with the existing local CA, configures exact HTTP/HTTPS Origins, and prints/opens https://<current-ip>:5443 with camera and public CA download links. HTTP 5173 remains available for CA bootstrap; Core/AI remain loopback-only. Rerun the BAT after changing network/IP. start-all no longer starts a public tunnel.

Windows startup isolates the certificate subprocess from inherited PowerShell 7 module paths and runs local Vite directly through Node. Restart/stop/status include port 5443 and protect the current launcher's venv redirector/ancestors and foreign processes. BAT failures return nonzero.

Verification: 14 focused launcher/warmup tests passed; Python compilation and scoped diff checks passed. Actual start-pkmlens.bat --no-browser startup and start-all.bat --status confirmed all four services; trusted-CA HTTPS and API/AI readiness returned 200 at 192.168.1.119. Browser HTTPS regression passed CA/IP SAN, public CA download, private-file denial, foreign-Origin rejection, Secure/HttpOnly cookies, WSS, real-YOLO synthetic-camera confirmation and media cleanup. No full pytest rerun or physical-phone test. Devices still need to trust the local CA once. See reports/lan-https-guide.md and reports/lan-https.json.

# LAN HTTPS - 2026-11-26

LAN web now serves HTTP 192.168.1.119:5173 and HTTPS 192.168.1.119:5443. Core/AI remain loopback-only. Vite conditionally loads a private PFX, denies private TLS files, exposes only the public CA download and forwards HTTPS scheme for Secure cookies. Windows-native setup creates a private local test CA and IP SAN leaf without installing trusted roots. Phones need to install/trust the public CA once.

Typecheck/build and LAN HTTPS browser verification passed, including CA/IP verification, private-file denial, rejected foreign Origin, secure cookies, WSS and real-YOLO synthetic-camera confirmation/cleanup. No physical-phone test or full pytest rerun. Existing standard launcher remains HTTP localhost. See reports/lan-https-guide.md and reports/lan-https.json.

# Continuous stack scanning - 2026-11-26

Completed enhancement 4. Confirmed usable tracks add one session row and notify with a light optional sound. Frame repeats do not recount. New tracks matching an existing printing enter a skip/add-another queue, including simultaneous duplicates. The camera shows accepted count and a direct link to pending duplicates. Session editing reuses printing/catalog/variant controls after stopping, with per-entry correction, undo, CSV and late-price fences. Clearing images includes pending duplicate evidence. Audio and media close on stop/unmount.

Verification passed, frontend typecheck/build, new stack-scan browser contract test at 1440/390px, existing offline media/variant tests, real-YOLO Pose fake-camera Charizard/three-tilted-card regression and Alakazam centering/capture regression. Physical-camera stack validation and audible speaker checks remain outstanding. No new backend/full-pytest run in this frontend-only change. Counts are page-session state, not durable physical-copy inventory. See reports/live-camera-stack-scan.md and reports/browser-stack-scan.json.

# Camera guidance and capture review - 2026-11-26

Completed the two prioritized enhancements. Selected tracks show actionable quality/geometry feedback and projected bright-region overlays. Confirmed identity events can carry a bounded 576px memory-only snapshot from the sharpest agreeing recognition frame, with its own corners and single-frame border overlay. Snapshot overlays carry no stabilized centering score. Review opens in the panel and remains available in the session after stopping the camera.

Clear session images removes client track/session/undo references and clears AI evidence. Generation/configuration fences reject stale images. Clearing during an encoding worker cannot republish the image. A capture-only error preserves confirmed identity. Media/capture lifecycle is described in the UI.

Verification passed with local WEB_ORIGIN configuration, 492 pytest tests plus 19 subtests in 142.35 seconds, frontend typecheck/build, browser media/variant fixtures, real-YOLO fake-camera Alakazam capture review and Pose/bbox Charizard/tilted-card regressions on desktop/mobile. Physical-camera validation remains outstanding. See reports/live-camera-guidance-capture.md.

# Live camera stage 4 - 2026-11-26

Stage 4 completed. Confirmed tracks support confidence-gated border centering, three-sample smoothing, normalized-pixel/relative measurements, current-frame projected guides and SessionCard snapshots. Pose-guided visible-edge verification compensates small corner offsets. Missing/estimated corners, uncertain inner borders and excessive projective distortion abstain without scores.

Default CenteringPolicy selected from 18 configurations on 60 procedural fit scenes, with frozen 60-scene check and 60-scene test. Defaults are confidence .90, edge support .85, Lab band standard deviation 10, with fixed skew-ratio cap .12. Check measured 20/20 valid cases, test 19/20, with no false measurements in these synthetic splits. Test mean per-sample ratio error .263 percentage points. These results do not establish physical-camera accuracy or physical-mm calibration. Existing recognition thresholds and YOLO training loss retain their stage-3 values because no independent webcam/open-set validation set is available.

Verification passed, 481 pytest tests plus 19 subtests in 152.15 seconds with local WEB_ORIGIN configuration, typecheck/build, offline media/variant browser tests, real-YOLO synthetic-camera Pose/bbox regression and Alakazam centering desktop/mobile checks. See reports/live-camera-stage-4.md, reports/centering-thresholds.json and reports/browser-centering.json.

# Live camera stage 3 - 2026-11-26

Stage 3 completed. Live tracks now report confirmed with default two-frame agreement on the exact printing. A strong first frame can confirm with similarity >= .92, fused margin >= .08 and reliable matching number/total, or similarity >= .97, margin >= .12 and a reliable matching name. Existing conflict vetoes and image-quality checks still apply. Camera and video auto-save one session entry per track. Printing correction updates that entry and stays selected through later AI frames. Alternate printings/search use a collapsed disclosure.

Verification passed with local WEB_ORIGIN configuration, 463 pytest tests plus 19 subtests, typecheck/build, real-YOLO fake-camera Pose/bbox checks and offline media/variant browser checks at desktop/mobile sizes. Bbox confirmed Charizard ex #223 in one vote, about 3.3 seconds including startup. Physical-camera accuracy remains unevaluated. See reports/live-camera-stage-3.md. Stage 4 is pending.

# Live camera update - 2026-11-26

Stages 1 and 2 completed. Pause requested after stage 2. Tracking now carries per-corner provenance/confidence, short-lived prediction and adaptive smoothing, with Pose default when available. Identification uses true two-view batching, parallel OCR, independent collector-number retrieval, bounded auxiliary local-reference signals and expiring track caches.

Verification passed with local WEB_ORIGIN configuration, 461 pytest tests plus 19 subtests, frontend typecheck/build and Playwright Pose/bbox synthetic camera checks on desktop/mobile. Real matcher instrumentation recorded a single backbone call with tensor [2,3,224,224]. Warm one-shot latency on the measured reference stayed about 296-310 ms. Physical-camera accuracy remains unevaluated. Artwork/PCA and pHash auxiliary coverage uses available local references. See reports/live-camera-stages-1-2.md and reports/live-recognition-latency.json.

# PkmLens status - 2026-11-19

FastAPI + React 18.3.1 local marketplace; simulated payments only. Scanner supports camera and local image/video sources. Studio retains bbox and has a separate Pose four-corner train/evaluate workflow.

Catalog & paired CardCorpus gallery: SQLite `data/pkmlens.db` holds 67,243 cards (67,243 linked CardCorpus printings, 104,103 source variant options, 67,085 front images, 158 missing images; snapshot SHA-256 `0203e5097e020129ab76e398f5c800e2f58c1536e246b455b2a375468f43b51b`), 8 users, 3 listings, 1 order, 210 price snapshots (`quick_check=ok`, 0 FK violations; backup `data/backups/pkmlens-pre-source-variants-20261119-115257.db`). Paired gallery bundle `data/models/cardcorpus-scanner` (`mapping.json` SHA-256 `43c31696e18dbe08f5dac35540ad3dbe51bd462478c9c7fc9eaee3a69005eed1`) maps 67,243 printings and 104,519 local + source-only variant options (464 source-only IDs); direct code readiness reports `active=cardcorpus`, `large_index_loaded=true`, 102,185 reference images, 99,173 mapped reference images, 65,297 indexed printings, and 101,902 / 104,519 indexed catalog variants. Legacy 127-card DINOv2 gallery remains available for explicit `legacy` benchmark/mode.

Pose model pose-yolo26n-synthetic-v1: 800 synthetic images, 1,748 objects; GPU 25-epoch run validation P/R/mAP50/mAP50-95 .9954/.9956/.9937/.9937; frozen synthetic test .9998/1.0/.995/.9947. Experimental opt-in only; bbox remains default; no real-photo validation.

Synthetic AI evidence: Single-batch 10-strip `TextRecognizer` OCR (`rec_batch_num=10`, `det_limit_side_len=224`, `use_cls=False`, gated footer detection fallback, Trainer/Energy banner filtering, and joined set-code collector-number parser) reads 127/127 gallery collector numbers without footer DBNet fallback and cut median one-shot `identify()` latency from 5,321.6 ms to 449.0 ms (~11.8x faster). Live camera recognition pins CUDA inference (`detect`, `detect_pose`, `large_gallery.embed`) to one persistent GPU worker thread (`run_on_gpu`), pre-warms models on `scripts/serve.py` startup, skips unused live PNG encoding (`encode_images=False`), supports up to 24 tracks per frame (`max_det=24`, Bbox `640px` / Pose `480px`, client frame cap `1280px`, default conf `0.30`, `min_similarity=0.68`, `min_sharpness=12.0`, `min_brightness=22.0`, `max_glare=0.55`), same-name reprint margin, 180-degree ranking, border keypoint clamping, auto pose-assisted 4-corner rectification for tilted cards in Bbox mode, automatic scan recording (`POST /api/v1/scan/record`), and on-demand live online price lookup (`live_price.py`: TCGdex -> TCGplayer USD / Cardmarket EUR -> VND cached in SQLite `price_snapshots` when `PKMLENS_LIVE_PRICE_FETCH=1`). In real Chrome verification: single-card fake-camera (`scripts/browser-camera.cjs`) confirmed Charizard ex #223 3/3 in **4.80–5.34 s** (Bbox 10-FPS, AI 10.2 updates/s, p50/p95 55.64/182.2 ms) and **2.76 s** (Pose 30-FPS, preview 30.0 FPS, AI **13.1 updates/s**, p50/p95 48.96/75.96 ms). Multi-card tilted synthetic scene (`test-00002.jpg`, 3 tilted/upside-down cards in one frame) confirmed 3/3 cards simultaneously (`Ivysaur #30`, `Pokémon Flute #86`, `Charmander #168`) in **6.24 s** (Pose mode with 3 rotated polygons) and saved all 3 in one click; 11/11 usable tilted cards across `test-00001..00005.jpg` reached `needs_confirmation` in both Pose and Bbox modes. Not physical-camera performance.

ONNX export/CPU parity and held-out synthetic evaluation passed; TensorRT unavailable. Learned projection and threshold calibration remain inactive. `ml/benchmark.py` keeps `legacy` default (`identify(..., cardcorpus=None)`) and supports `--backend cardcorpus` with consistent matcher/index/model fingerprints on usable and quality-rejected samples.

Checks: full pytest 454 passed + 19 subtests; frontend typecheck/build, compileall, and all 7 Playwright browser checks (`browser-camera.cjs` bbox/pose-30fps, multi-card tilted pose, `browser-visual.cjs`, `browser-camera-media.cjs`, `browser-variant-selection.cjs`, `browser-catalog-scale.cjs`) passed. Ports 5173/8100/8101 respond 200 via `scripts/serve.py` (`start-all.bat` / `start-pkmlens.bat` / `stop-pkmlens.bat`). See reports/verification.md and reports/browser-ai-media-verification.json for limitations and method.

No independent webcam/open-set dataset; reference index coverage does not prove physical-camera accuracy or KPIs. Source-only variants without sourced price feeds remain unpriced. No clean-machine install, real payments, publication, CardLens edits or commits.
