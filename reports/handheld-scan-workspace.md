# Video-inspired handheld scanner — 2026-11-28

## Full mobile camera correction — 2026-11-28

The owner's iPhone screenshot demonstrated that the preview still occupied a small letterboxed region below a heading. Live camera now fills the app's available height above bottom navigation on phones. Heading/status, stop/pause/settings, session tray, search and mode controls float over the source; correction and session review have explicit return paths. Cream/orange site colors remain. Image/video-file and desktop layouts retain their normal review surfaces.

The source plane expands proportionally to cover the camera area, and video, polygons, price labels and image-motion transforms remain in that same plane. Centered clipping uses `overflow: clip` so focusing a clipped element cannot scroll the source sideways. Inference and motion sampling still use the original complete frame. Automatic addition and single review reject card centers outside the visible crop; explicit manual selections remain available. A persistent screen-reader status remains outside the hidden review list.

A mobile-first actual-YOLO/matcher/OCR check also passed at 390×844: the fake device delivered 720×720 video, displayed as a 769×769 source plane covering the 390×769 app camera area. Alakazam reached temporal confirmation and one automatic session entry, followed by review/resume and media cleanup. Scan recording was intercepted to avoid creating verification records. See `reports/browser-fullscreen-camera.json` and `.impeccable/review/fullscreen-real-yolo-390.png`. This is a procedural fixture, not a physical iPhone test. A fresh independent visual review returned `ship` for the fullscreen correction after inspecting the owner screenshot, reference video and final mobile/desktop/review/settings captures.

Final build/typecheck and UI contract passed: 320/390px camera bounds reach from the app top to navigation, landscape camera sources leave no letterbox gap, tracking coordinates match the displayed source, cropped-out cards do not add and can add after entering view, viewport-height changes fill correctly, settings remain accessible, and review/duplicates/undo/optional-single/cleanup still work. Desktop/tablet remain covered at 1440/768px. Actual-YOLO procedural-camera Charizard/tilted-track/correction/cleanup and Alakazam/centering/capture/mobile review regressions passed. Single, stack, retained and variant UI regressions passed. The synthetic shake test failed its visibility threshold under concurrent browser/YOLO load, then passed in isolation; no inference-contention or handheld accuracy claim is made. Physical iPhone/Safari validation remains outstanding. Safari's native bars are outside the web viewport and are not hidden by this change.

The owner supplied `snaptik.vn_7707776147869814049_wm.mp4` and requested its scan flow and interface, adapted for holding cards in a hand. They explicitly selected **Tự thêm và quét tiếp như video**. Continuous scanning is now the default; the earlier default-single decision is superseded. Single-card pause/review remains available.

## Result

- Scanner-only dark green/black interface, mint card-corner brackets, centered reference-price pill, addition notification with undo/add-copy, and a thumbnail/count/partial-price tray leading to review. Other marketplace routes retain their existing design.
- Confirmed usable tracks reuse the existing automatic-add, recognition and duplicate fences. Unknown/blurred frames cannot produce a price/automatic entry. Repeated frames do not count again. A suspected repeat asks for an explicit decision; the add-copy action is an explicit additional copy.
- Review pauses an actively scanning source, presents thumbnails, available prices, printing/language details, correction, duplicates, undo, capture review and CSV. Returning resumes only a source that review paused. Correction focus/scroll waits for the editor to be visible.
- Existing YOLO inference, planar image tracking and browser motion tracking remain in use. Price and corner overlays share the moving track geometry. There is no fixed guide that requires a card to stay on a table. Phone capture requests portrait 720×1280 and the rear camera as preferences; actual device capabilities determine the delivered stream. Preview geometry uses the actual source aspect ratio.
- Reference prices show NM assumption, source/date and stored-price status. Missing prices stay missing, and the session total identifies how many entries have prices. Physical variant/condition are not claimed as verified.

## Files

Implementation: `frontend/pages/Camera.tsx`, `frontend/components/scanWorkspace.css`, and the scanner route class in `frontend/App.tsx`. The existing single review, recognition panel and backend APIs are reused. No backend/model/dependency changes in this revision; React stays 18.3.1.

Verification: new `scripts/browser-scan-workspace.cjs`; existing single-scan, single-scan-live, stack and media scripts updated for the explicit mode choice, scoped duplicate actions and debug-only FPS text. The scanner direction is recorded in `.impeccable/surfaces/scanner.md`; global design files are preserved.

## Checks

- Final production build/typecheck passed. Scoped whitespace checks passed.
- New UI regression passed: continuous default, unknown rejection, automatic addition without popup, no repeat per frame, duplicate decisions, explicit copy, undo, available/missing prices, review pause/resume, editor focus, optional single mode, portrait capture preferences and cleanup at 1440/768/390/320px. Label contrast measured 10.63:1. See `reports/browser-scan-workspace.json`.
- Existing single-card, stack/audio/CSV/correction, retained-result, variant-selection and image/WebM/MP4/media-lifecycle browser regressions passed.
- Actual YOLO Pose on procedural fake-camera fixtures passed Charizard #223 confirmation, three tilted-card tracks, correction, pause/resume and cleanup; Alakazam centering, session capture/review/clear and mobile layout; and optional single-card review with a 16-second pause and resume. These fixtures do not establish handheld-camera accuracy or recognition speed.
- Synthetic moving-video shake regression passed after the overlay changes, including recovery between detector replies and hiding stale/lost geometry. Its detector messages are fixtures, so it is a frontend motion test, not YOLO accuracy evidence.
- Visual states inspected at 1440/768/390/320px, plus mobile empty, review and editor states. A fresh Impeccable review identified editor-focus timing and inherited label contrast; both were corrected and scored resolved in its subsequent `ship` verdict. That verdict covers the two scored fixes, not physical-camera behavior.
- Mechanical detector ran once. Its only warning is the existing imperative local-image element with a runtime-assigned source, validated by image-file lifecycle tests. Palette/type/radius advisories reflect the explicitly requested scanner-only dark route and are documented in its surface brief.

## Limits

This redesign does not train the model or establish “instant” exact-printing recognition. Actual handheld/Safari testing with fingers, glare, occlusion and motion remains outstanding; the earlier owner clip's unreadable-number/printing ambiguity remains a known accuracy limit. No training on either supplied video, public deployment, real payments, CardLens modifications or user-database reuse occurred.

## Owner palette correction — 2026-11-28

The owner clarified that the video governs layout/flow, while colors must match PkmLens. Replaced the scanner's dark/yellow/mint theme with inherited global paper, white surface, dark text, muted, orange accent and border tokens. Restored normal header/mobile-navigation colors, themed review/dialog/controls consistently and retained dark neutral overlays only over live imagery. The camera empty state uses warm paper. No layout, recognition or scanning behavior changes.

Production build/typecheck and the scanner UI regression passed again at 1440/768/390/320px, including automatic-add, duplicates, review pause/resume, editor focus, contrast and optional single mode. Screenshots were recaptured and inspected. No backend suite or physical-device rerun for this CSS-only correction.
