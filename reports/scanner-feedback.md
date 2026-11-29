# Fixed, transient scanner feedback — 2026-11-28

## Desktop column gap — 2026-11-28

Session review previously sat after the complete two-column scanner, so an expanded capture in the right column left a large unused region below the shorter camera column. `Camera.tsx` now places session review inside the scanner grid. `scanWorkspace.css` assigns camera and session to consecutive left rows and lets the recognition column span both, with a content-sized first row. No inference, pricing or result-detail behavior changed.

Build/typecheck and whitespace checks passed. The scanner UI fixture now opens a portrait capture and asserts its right column is taller than the camera; at 1440/1024px, session x/width must match the camera and its top must be within 28px of the camera section's bottom. Responsive checks at 768/390/320px preserve full mobile camera and review/editor controls. Stack and price-sync browser regressions passed. Final full-page captures at 1440/1024px were inspected. No backend or physical-device run for this layout-only correction.

## Panel/session quote mismatch — 2026-11-28

The next owner screenshot exposed a separate data bug: the panel displayed a quote while the saved row/total did not. `RecognitionPanel.saveSelection` had forwarded quote amounts only for `singleScan`. All save modes now forward the matching full quote. Successful later panel lookups can backfill a saved row only when entry key, printing, variant and NM condition match; request revisions fence correction/undo and invalidate stale lookup results. Draft variant changes do not alter saved values. `Camera.tsx` retains the supplied full quote and updates the row and totals through a stable callback, without an additional scan-record request.

Build/typecheck passed. The extended built-UI variant regression saves before a delayed 772,352 VND fixture quote arrives, then asserts identical panel, saved-row and total amounts without a second Save; clearing the variant clears its amount and zero remains a valid priced value. See `reports/browser-session-price-sync.json` and `.impeccable/review/session-price-sync.png`. These are synthetic UI prices, not market evidence. Single, retained-result and asynchronous feedback regressions passed. Stack/undo/correction/CSV checks passed isolated; a first concurrent run timed out waiting for its fixture capture-clear button. No backend changes or physical-device verification were needed or claimed.

## Compact session review — 2026-11-28

The owner's next screenshot already contained fetched amounts, but they were buried in long metadata and the rows were too tall. `Camera.tsx` now renders a separate orange reference-price field, including pending/missing/error states. `scanWorkspace.css` reduces artwork and row spacing and puts edit, add-copy, details and delete controls on one line. The native Details disclosure retains variant/source/date/stored-price information, centering and captured-camera review without occupying space by default. Existing quote fetching and amount values are unchanged.

The scanner UI test verifies a visible reference amount and a closed row no taller than 150px at 320px. Stack, retained-result and variant tests open Details before checking variant information; correction, undo, copy and export remain verified. The centering/capture regression opens the disclosure to access the preserved evidence. Final build/typecheck and scoped whitespace checks passed; compact mobile captures were inspected. Actual physical-phone layout remains unverified.

The owner reported a permanent moving “Chưa có giá” label despite priced session entries, and obstructing addition/duplicate notices. The price label previously read the detector's initial `card.reference_price`; asynchronous `/scan/record` quotes updated session amounts only.

## Changes

- `frontend/components/ScanFeedback.tsx` provides a camera-stage-relative price popup, independent of all motion-tracked DOM. It shows price loading, a sourced NM reference quote, missing data or a connection failure. A settled result remains for four seconds and fades over 500ms; pending lookup feedback has an eight-second display limit. A later matching quote can update the popup without replacing a newer card's result. Manual printing correction updates its target. Reference variant/source/date/staleness remain explicit.
- `frontend/pages/Camera.tsx` and `frontend/types.ts` retain the complete fetched quote and price state on each session entry, reusing the existing record request and stale-response fences. Automatic additions do not issue a second lookup. With automatic addition disabled, the popup may use the existing read-only batch endpoint for a catalog reference variant without selecting a physical variant or recording a scan.
- Addition feedback is triggered by an actual new entry, remains for four seconds, then fades. Pointer hover or keyboard focus holds its actions; repeated recognition frames and price/capture refreshes do not restart it. Stop/configuration changes clear notifications. Undo clears its addition notice. Undo and explicit add-copy remain available in session review after the notification expires.
- Duplicate review is retained, with only a compact count inside “Xem lại” on the camera. The obstructing duplicate ribbon was removed. Continuous scanning, full mobile camera, website palette, correction, unknown handling and duplicate acceptance rules remain intact.
- `frontend/components/scanWorkspace.css` adds the fixed feedback layer, timed fading, reduced-motion handling and compact count. No backend, model, dependency, React-major or payment changes.

## Verification

- Production build/typecheck and scoped whitespace checks passed.
- New `scripts/browser-scan-feedback.cjs` passed delayed quote propagation to popup/session, fixed position while a card moves, no extra automatic price request, timed removal despite repeated frames, no replay after review, compact duplicate review, old-card quote rejection, valid zero price, error feedback, read-only lookup with automatic addition disabled and stop fences. It uses labeled HTTP/WS fixtures, not AI accuracy or market-price evidence. See `reports/browser-scan-feedback.json`.
- Existing full-mobile-camera/geometry/settings UI checks at 1440/768/390/320px, single-card, stack/undo/CSV/audio/correction, retained-result and variant-selection browser checks passed. Variant tests now distinguish the popup's read-only catalog reference lookup from the user's physical-variant selection; ineligible frames still request no prices.
- Actual YOLO Pose procedural-camera regression passed recognition, tilted tracks, correction, pause/resume and media cleanup. This is not a physical-phone recognition benchmark.
- Actual local catalog and read-only batch-price API returned quotes for three Arboliva printings. See `reports/scanner-price-read-check.json`. No test scan or collection entry was needed for this API check.
- Mobile captures were inspected with fixed price/addition feedback and after both faded: `.impeccable/review/scan-feedback-price-390.png` and `scan-feedback-clear-390.png`. Mechanical detector ran once; its existing runtime-assigned local-image warning is covered by prior image lifecycle checks; remaining palette/type/radius advisories are not runtime failures.

Physical iPhone/Safari checks remain outstanding. A missing or unavailable source quote still displays an honest missing/error state; this change cannot provide prices absent from the configured sources. The popup shows a reference quote, not a verified physical condition/variant or a guaranteed sale price.
