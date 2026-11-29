# PkmLens: retained recognition, Poke-Holo, center priority and UI refinement

Work started 27 November 2026 (Asia/Bangkok). Authorized scope includes the recognition-result retention request and all three tasks in the supplied brief.

## Subsequent owner-requested removal — 27 November 2026

Removed the visible preset selector, help/disclaimer and credit-link block beneath the catalog card. Automatic effects and interaction remain, with keyboard guidance retained for screen readers; the separate reference-image caption and vendor source/license notices are preserved. The manual-preview availability and 23-preset browser coverage below describe the earlier integration, superseded by this removal. The updated browser regression now verifies absence of the block, automatic variant selection, price isolation, pointer/keyboard/synthesized touch, reduced motion, cleanup, image fallback and widths 320–1440px; it passed along with typecheck/build and Holo math/source checks. No backend suite or physical-device rerun for this UI-only change. Current results: `reports/browser-poke-holo.json`.

## Implementation plan and ownership

1. Keep the last usable confirmed result independently of live tracks in `Camera.tsx` and `RecognitionPanel.tsx`. Verify expiry, replacement, correction, source provenance and capture deletion with a built-UI browser contract test.
2. Vendor actual `simeydotme/pokemon-cards-css` CSS, textures, source and license; adapt the original Svelte pointer/spring interaction to React 18. Mount it only in catalog detail `/cards/:id`, using the existing static card on `/listings/:id` and all other routes. Keep preset selection evidence-based, with explicitly labeled manual visual previews for missing metadata.
3. Change only live recognition scheduling to prefer normalized distance to frame center, retain the existing detector/tracker/consensus/crop checks, stabilize priority and prevent edge starvation. Verify the ten scenarios in the supplied brief and existing live/pose tests.
4. Refine the existing warm marketplace UI and edge states without changing its navigation, core layout or business behavior. Verify desktop/laptop/tablet/mobile, touch controls and reduced motion.
5. Run final typecheck/build, focused/full applicable tests, route/effect and browser checks, real-YOLO synthetic-camera regression, source integrity checks and visual inspection. Distinguish fixtures, synthetic inference and physical-camera evidence in the final results.

## Source and license review

- Repository: `https://github.com/simeydotme/pokemon-cards-css`.
- Pinned upstream commit: `acb1197633e749a1fba4412231db2f6581586d00`.
- Upstream code license: GPL version 3; original copyright and complete LICENSE are retained under `public/vendor/poke-holo/LICENSE`.
- Upstream README credits Galaxy Holo to aschefield101 and some backgrounds to Vecteezy. Those credits are preserved; no additional rights over Pokémon artwork or third-party assets are claimed.
- The owner has authorized a local academic demo, not publication or commercial distribution. No conflicting repository license was found. Any later distribution must preserve notices and satisfy applicable GPL source/redistribution obligations; this task does not authorize release or change ownership of the project's other code.
- Original source copies and SHA-256 manifest are included. The generated stylesheet changes only selector/variable scope and local texture URLs, preserving the original declarations, filters, gradients, blend modes, masks and preset ordering.

## Completed integration — 27 November 2026

- Confirmed results remain available when their live tracks disappear or later frames are unknown, unstable or unusable. A genuinely new confirmed printing replaces the retained result. Repeated older results do not steal focus. Simultaneous new confirmations prefer the explicitly selected track/generation, then scheduler priority, then the first eligible track. Existing stop/configuration/error paths reset the manual selection.
- Saved user corrections and user-selected variants survive a track-selection round trip. An explicit empty variant stays empty; server-default pricing variants do not become user choices. Retained results preserve source provenance, configuration/generation fences and capture deletion.
- Catalog detail lazy-loads the actual pinned Poke-Holo source/assets. Listing photos and other routes remain static. All 23 presets are available as explicitly labeled previews; automatic selection remains conservative when metadata cannot establish the foil. Preview selection does not change printing, condition, price or listing data.
- Fixed two Holo edge cases during verification: a delayed animation frame now has a bounded spring timestep, and mobile artwork fills the same bounds as the optical layers instead of inheriting the static detail image caps.
- Live recognition scheduling prefers normalized distance to frame center with hysteresis and aging. Quality/confidence/crop/generation checks remain in place; all 24 detections remain visible and eligible edge tracks receive service. Existing backend implementation required no further changes in this continuation.
- Existing warm marketplace refinements were checked across guest/member, loading, empty, failure and offline states. Fixed the detail failure path so it stops announcing loading after the request has failed. Navigation, business APIs, dependencies and React 18 were preserved.

## Verification results

All commands ran from the PkmLens project. Python tests used the local `.venv` and `WEB_ORIGIN=http://127.0.0.1:5173`; browser scripts used the bundled Playwright package and installed Chrome.

| Check | Result |
|---|---|
| `.venv/Scripts/python.exe -m pytest -q` | 538 passed and 19 subtests passed in 168.21 seconds. Tests use their own temporary PkmLens database. |
| Focused priority/live/pose/runtime/feedback tests | 111 passed in 36.75 seconds; includes 15 priority cases, latest-frame scheduling and all 24 tracks. |
| `npm run typecheck` and `npm run build` | Passed; React/react-dom remain 18.3.1. Final build entry: `index-oskQYCQD.js`. |
| `node scripts/check-poke-holo.cjs` | Passed conservative presets, pointer math, spring settling and delayed-frame regression. |
| `node scripts/check-poke-holo-source.cjs` | Passed pinned source/asset/license hashes, original CSS declaration order, selector scope and local URLs. |
| `node scripts/check-track-motion.cjs` | Passed translation, rotation, scale, composition, gaps, resize/removal and texture checks. |
| `node scripts/browser-poke-holo.cjs` | Passed 23 presets, preview/price isolation, keyboard/pointer, synthesized touch/cancel, reduced motion, visibility/unmount cleanup, static-route isolation, failed-image fallback and 320/390/768/1024/1440px checks. See `browser-poke-holo.json`. |
| `node scripts/browser-recognition-retained.cjs` | Passed replacement/expiry, unknown and quality frames, manual/priority simultaneous ties, saved variant restore/clear, provenance, privacy and stale-configuration fences at desktop/mobile sizes. See `browser-recognition-retained.json`. |
| `node scripts/browser-camera-media.cjs` | Passed bounded image frames, actual WebM/MP4 decoding (17 frames each), permission/configuration/encoding fences and media/socket cleanup at 1440/390px. HTTP/WS recognition was intercepted. |
| `node scripts/browser-variant-selection.cjs` | Passed saved variant restoration/clear, isolation across tracks/printings, quote gates, undo, CSV and seller selection. HTTP/WS fixtures only. |
| `node scripts/browser-stack-scan.cjs` | Passed session counts, duplicates, audio lifecycle, correction after stop, undo/CSV and stale quotes at desktop/mobile sizes. See `browser-stack-scan.json`. |
| `node scripts/browser-ui-states.cjs` | Passed six routes, 320/390/768/1024/1280/1440px, filter keyboard/focus/touch targets, empty/error states, detail failure, logout recovery, cart loading/failure checkout gates and labeled offline preview. No database writes. See `browser-ui-states.json`. |
| `node scripts/browser-visual.cjs` | Passed loaded real catalog imagery, five responsive widths and uncovered mobile camera controls. |
| `node scripts/browser-camera.cjs` with `CAMERA_POSE=1` and `0` | Both passed real YOLO on the fake-camera synthetic fixture, Charizard ex #223 confirmation, three tilted-card tracks/corners, correction, pause/resume and media cleanup. See `browser-camera-pose.json` and `browser-camera-bbox.json`. |
| Syntax/scoped diff checks | Changed/new browser scripts parse; scoped `git diff --check` passed. |

The existing PkmLens supervisor restarted only PkmLens-owned listeners to load the pending AI scheduling implementation. Core/AI readiness and HTTP/LAN HTTPS startup succeeded. No public tunnel was started.

## Visual finish review

Independent review disposition: **ship for this limited extension**, using incumbent `DESIGN.md`, the marketplace surface contract and the captured desktop/tablet/mobile states. Original owner reference screenshots and a separate quality-bar card were unavailable in this continuation; the review does not claim a new comparison with those images.

The initial filter/offline captures were rejected as transient evidence (an unfinished entrance animation and undecoded lazy images). The script now waits for the dialog animation and image decode; the same paths were recaptured and accepted. The final review found no material fixes within its scope. `reports/ui-polish-detect.json` contains only two advisory 11/12px supporting-label size findings consistent with neighboring UI. The existing design-system files were compared and preserved.

Evidence is under `.impeccable/review/`: `desktop-viewport.png`, `mobile.png`, `poke-holo-1440.png`, `poke-holo-768.png`, `poke-holo-390.png`, `poke-holo-effect.png`, `ui-filters-mobile.png` and `ui-offline-desktop.png`.

## Files changed in this continuation

- Product fixes: `frontend/pages/Camera.tsx`, `frontend/components/RecognitionPanel.tsx`, `frontend/pages/Detail.tsx`, `frontend/components/pokeHoloMath.ts`, `frontend/components/pokeHolo.css`.
- Regression coverage: `scripts/browser-recognition-retained.cjs`, `scripts/browser-camera-media.cjs`, `scripts/browser-variant-selection.cjs`, `scripts/check-poke-holo.cjs`; new `scripts/browser-poke-holo.cjs` and `scripts/browser-ui-states.cjs`.
- Verification records: this report, `STATUS.md`, browser JSON reports, detector findings and local review captures. All other pre-existing working-tree changes were preserved; no commit/reset was performed.

## Remaining limits

Physical-camera/open-set accuracy, physical touch devices, audible speaker quality and actual foil appearance remain unevaluated. Synthetic YOLO inference, stub scheduling and intercepted browser contracts are separate evidence types. This continuation did not recalibrate recognition thresholds or physical centering, change model training, modify CardLens, deploy publicly or activate real payments.

## Follow-up: full-art Holo layout correction — 27 November 2026

The owner reported full-art cards receiving the ordinary Holo artwork window. A new unit regression reproduced this: `Illustration Rare` plus a generic `holo` variant returned the ordinary `holo` preset. Unsupported rarity labels fell through to that preset, whose original CSS intentionally clips shine to `inset(9.85% 8% 52.85% 8%)`. The previous verification covered preset wiring but missed this automatic metadata combination.

The corrected mapper recognizes Illustration Rare / Art Rare (AR) / Character Rare (CHR) with the existing whole-card gallery visual, and Special Illustration Rare / Special Art Rare (SAR) / explicitly named Full Art with the existing full-art or trainer visual. Card summaries now expose optional source category metadata to distinguish Trainer from Pokémon. Unknown or ambiguous rarity plus generic Holo remains neutral instead of inventing a regular artwork window. Explicit non-holo, reverse, Cosmos and Gold variants retain precedence; ordinary Holo keeps its original artwork clip. No vendor CSS was modified.

Verification: the new unit regression failed before the fix and passes afterward; source/provenance check, frontend typecheck/build and 23 focused shop/live-scan/CardCorpus tests passed. The automatic-only browser contract passed 16 computed-geometry cases plus its existing interaction, route, price, cleanup and responsive checks. Concurrent removal of manual preview controls was preserved. See `reports/browser-poke-holo.json`.

A separate live local API/browser check loaded actual cached AZ's Tranquility #120 (Trainer SIR) and Bulbasaur #166 (Illustration Rare), verified full-card shine rather than the ordinary artwork window, and captured 1440/390px without browser errors. See `reports/browser-full-art-live.json` and `.impeccable/review/full-art-live-{trainer,gallery-holo}-{1440,390}.png`. The rendered Trainer mobile and Bulbasaur desktop captures were visually inspected.

Changed product files in this follow-up: `frontend/components/pokeHoloMath.ts`, `frontend/types.ts`, `services/core-api/cardlens_core/shop.py`; regression coverage in `scripts/check-poke-holo.cjs`, `scripts/browser-poke-holo.cjs` and `tests/test_shop.py`. No schema migration, payment, AI inference or CardLens change. Generic Ultra Rare/Secret Rare metadata still cannot establish an exact full-art foil treatment; such ambiguous cards stay neutral. Physical foil fidelity was not evaluated, and the full pytest suite was not rerun for this focused correction.
