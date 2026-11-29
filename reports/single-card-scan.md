# Default single-card scanning — 2026-11-27

The scanner now starts in **Quét từng lá**. The visible **Cách quét** selector offers **Quét liên tục**, retaining the previous automatic session/duplicate workflow. The choice lasts for the mounted scanner page; a new visit defaults to single-card mode. Camera, image and video sources use the selected workflow.

In single-card mode, only a confirmed, usable, catalog-backed track opens review. The scanner pauses inference through its existing pause/resume protocol and retains the camera stream for quick continuation. Local video playback also pauses through the existing media path. The popup freezes that track, shows card art/name/set/number, and offers **Lưu & quét tiếp**, **Bỏ qua** and printing correction. Closing with X or Escape skips and resumes. Choosing a correction only edits the draft; saving is explicit. No automatic session entry, saved-card update or scan record is created by merely opening review or fetching its quote.

Scanner WebSocket catalog summaries deliberately omit prices. Review therefore reads the existing authenticated `/prices/batch` API for the catalog reference variant, without selecting/claiming the physical card variant. It shows source/date/staleness and the NM assumption, uses an available matching catalog quote as fallback, and displays loading or missing price when appropriate. Selecting another variant fetches that variant's quote. Requests abort on close/change, and fetched quotes are bound to both card ID and variant to avoid showing a previous card's price. Missing quotes do not block saving or skipping. Existing online quote fetching/scan recording happens after explicit save when enabled.

Reviewed track/printing guards prevent the stationary card from reopening review, including track-ID churn. After continuation, a fresh frame is required before opening another popup. An empty detection scene for at least 750 ms rearms the same printing; another printing can be scanned immediately. Explicitly saving a second copy after removal creates a separate session key even if YOLO reuses its track. The original source track key is retained for correction and capture privacy. This remains a user-confirmed count, not physical-copy identification.

Review uses a native modal dialog with keyboard wrapping, Escape behavior, focus return and body-scroll cleanup. The header and action row remain visible while the result/correction body scrolls on short screens. Source/socket failure and stopping release review/media through the existing lifecycle. Unknown/poor-quality tracks retain the existing sidebar/OCR correction path.

## Changed areas

- `frontend/pages/Camera.tsx`: workflow selector, review lifecycle, pause/rearm guards and explicit session saving.
- `frontend/components/RecognitionPanel.tsx`: draft correction, read-only reference quotes, card-bound quote state and shared confirmation form.
- `frontend/components/scanReview.css`: responsive modal layout.
- `frontend/types.ts`: optional source-track identity for single-review session snapshots.
- `scripts/browser-single-scan.cjs`, `scripts/browser-single-scan-live.cjs`: UI contract and real-YOLO synthetic-camera regression.
- Existing camera/media/motion/variant/centering/retained/stack/LAN browser scripts explicitly select continuous mode for their original contracts. Stack restart scenes are cleared before the delayed-price case to avoid accepting stale fixture cards during startup; count failures now report useful scene diagnostics.

## Verification

- Frontend typecheck/build passed; React remains 18.
- Single-review browser contract passed: default mode, unknown/quality abstention, no automatic save, reference and independently fetched prices, unverified variants, missing quotes, frozen late results, keyboard/focus/Enter behavior, skip/Escape, stationary/track-churn suppression, same-track second-copy saving, correction drafts, continuous duplicates and socket/media cleanup.
- Visually inspected 1440/768/390/320px layouts. Header and actions stay accessible; no horizontal overflow. Screenshots are under `.impeccable/review/single-scan-*.png`.
- Existing continuous stack, retained-result, variant-selection and offline camera/media regressions passed. They cover session correction/undo/CSV, duplicate handling, audio cleanup, local image/MP4/WebM, configuration/encoding/permission fences and capture clearing.
- Real local YOLO + CardCorpus matcher/OCR through Chrome's synthetic Y4M camera confirmed Charizard ex #223, opened review with an actual stored TCGdex/TCGplayer quote, paused for 16 seconds without ongoing AI frames, resumed after skipping without reopening the same card, and released media on stop. No `/scan/record` call was made by this live check. See `reports/browser-single-scan-live.json`; this is **not physical-camera accuracy evidence**.
- One mechanical Impeccable pass flagged the incumbent runtime-assigned local-image element and type/radius advisories. The modal radius now uses the existing panel token; its 24px heading and 12px supporting copy deliberately preserve the established dialog hierarchy. Loaded images and responsive rendering were verified visually.

PkmLens was started locally through its standard launcher (services were previously off), without opening a browser or publishing. No backend/model/threshold changes, new dependencies, CardLens changes, real payments or commits. Full pytest and physical camera/touch-device checks were not rerun for this frontend workflow change.
