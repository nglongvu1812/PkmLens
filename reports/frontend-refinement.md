# Frontend refinement — 27 November 2026

The existing marketplace, navigation, filter rail, two-column phone grid, compact mobile banner and scanner layout were retained. Project-local Ponytail, UI UX Pro Max and Impeccable guidance was applied directly to the supplied refinement brief. No new page, dependency, business metric or seller claim was added.

## Changes

- `frontend/pages/Market.tsx`: use the existing local image endpoints for the two real Base Set hero cards; show loading text instead of a misleading zero count; name the native filter dialog and expose its expanded state; make empty-result recovery clear filters; include the condition chip; present an accurate offline notice without hosting configuration instructions.
- `frontend/pages/Cart.tsx`: show a stable loading skeleton, cancel obsolete listing fetches, gate checkout until matching listing data is available, retain known totals and retry after checkout failure, and disable row removal during checkout.
- `frontend/pages/Account.tsx`: show logout failure and retry state; expose authentication busy state and prevent switching form mode during submission.
- `frontend/pages/Sell.tsx`: expose form busy state, distinguish a chosen image, and prevent changing image files during submission.
- `frontend/styles.css`: add restrained warm depth to existing surfaces, a toolbar divider, grouped empty/preview states, visible pressed feedback, tabular amounts, mobile form text and touch-target improvements, and a short native-dialog entrance. New motion respects reduced-motion preferences. Existing base declarations were changed where they already own the property; scanner motion and layouts were not redesigned.

## Verification

`npm run typecheck` and scoped `git diff --check` passed. The browser report `frontend-refinement-qa.json` records 40 assertions/check groups with no JavaScript page errors:

- All seven existing page surfaces at 1440, 1280, 768 and 390 pixels have no document or main-content horizontal overflow.
- Both hero card images loaded from real local catalog endpoints.
- The native filter dialog has an accessible name, contains focus, supports Escape and restores trigger focus. Its entrance is disabled for reduced motion.
- Empty results clear the query and active filters.
- Controlled UI-only responses verify delayed cart loading, checkout gating, preserved totals/retry after checkout failure, and visible/recoverable logout failure.
- The authenticated seller form works at phone width; selecting a photo shows its filename/state; its submit action stays above the mobile navigation. Additional 320px portrait and 844px landscape overflow checks passed.

Screenshots under `.impeccable/review/refine-*` were visually inspected, including desktop/tablet/phone catalog, account, populated cart, seller photo controls, idle scanner and the settled filter dialog. The mechanical Impeccable scan completed and reported advisory literal color/type/radius findings, including existing component-specific house values. Those advisory findings were not treated as authorization for global style normalization.

One initial live-catalog wait timed out. Subsequent diagnostics returned HTTP 200 for session, member, sets, catalog and both local hero images; the final complete browser run passed. Two intermediate contract assertions were adjusted to wait for React's asynchronous dialog-close and URL-query effects.

## Boundaries

Private account/cart states used isolated browser response fixtures; no listing was published and no checkout completed. These checks are frontend contracts, not backend or physical-camera evaluation. No build, full pytest suite or physical-device test was run by this frontend subagent; the coordinating agent owns the integrated build and backend checks. No server was restarted and CardLens was untouched.
