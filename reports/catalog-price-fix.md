# Catalog price sorting and banner cards — 27 November 2026

Owner request: replace the two banner cards with the two most expensive cards and fix descending-price browsing showing only eight cards. Scope is the existing local catalog and its stored reference prices, not a worldwide market ranking.

## Cause and changes

The catalog API rejected price sorting above 3000 matches with HTTP 422. The frontend caught that error and silently substituted the eight sample cards. The actual catalog contains 67,243 printings.

- `frontend/pages/Market.tsx` independently requests `/shop/catalog?sort=price-down&limit=2` for the banner, using the returned card images, names and detail links. Filtering, sorting or paging the results does not change the global banner leaders. The existing composition is preserved. A banner-only failure leaves catalog browsing usable; missing prices are not represented as leaders.
- `services/core-api/cardlens_core/shop.py` removes the cutoff. Existing canonical-variant NM quote validation runs on cards holding stored price snapshots; valid prices sort first, followed by unpriced cards in stable name/ID order. Pagination includes all matching cards and preserves the total. Existing source, mapping, FX and variant rules are retained.
- Online catalog errors now show the existing error/retry state. The eight-card fallback remains available only with the labeled offline preview.
- `tests/test_shop.py` and `scripts/browser-catalog-scale.cjs` cover the regression. `DESIGN.md` records the updated behavior without changing the visual system.

## Verification

- Frontend typecheck/build passed; React remains on major 18.
- Focused backend suite: 17 passed (`tests/test_shop.py` and `tests/test_pkmlens.py`). A 3005-card fixture covers both price directions, full and partial pages, pagination across priced/unpriced boundaries, no duplicates, filters, unmatched mappings, noncanonical variants, missing FX and empty results.
- Updated catalog browser regression and existing UI-state regression passed. Coverage includes 24-card pages with 3005 total, global banner links/images, price sort reset, independent banner data, online errors, isolated banner errors and labeled offline fallback. UI-state checks include widths 320–1440px.
- Read-only actual local HTTP API checks returned two banner leaders and full 24-card first/second pages, with 67,243 total and no duplicate page IDs. Measured requests took 0.157–0.224 seconds during this check; these are local observations, not a performance guarantee. See `catalog-price-live-api.json`.
- Actual local browser verification passed at 1440/390px: Charizard and Pikachu ex images decoded in the banner, matched the first two descending result cards, and kept the existing composition. Both first pages contained 24 cards with 48 distinct IDs; ascending sort reset to page one. No JavaScript errors. Normal anonymous session initialization occurred; no save, sell or cart actions. See `browser-catalog-price-live.json`, `.impeccable/review/catalog-price-live-desktop.png` and `catalog-price-live-mobile.png`. Stored quote source dates are 15 and 19 November 2026; the existing stale-price badges remain visible on result cards.
- Mechanical UI detector returned no findings. Existing warm colors, typography, layout and responsive rules are unchanged.
- Independent finish review: **ship** for this scoped correction after reviewing the code, tests, documentation and fixture/live desktop/mobile captures. No required fixes remained.
- Standard PkmLens launcher restored Core, AI, HTTP and trusted-CA LAN HTTPS after the attempted individual Core restart triggered the supervisor's group cleanup. Core/AI health, AI readiness, HTTP and HTTPS all returned 200. See `catalog-price-service-health.json`.

Current top canonical NM reference quotes in the stored database: Charizard (`base1:4:en`) 25,484,368 VND, then Pikachu ex (`cc-international-ascended-heroes:276:en`) 13,748,903 VND. Both use TCGdex/tcgplayer provenance. These are stored reference quotes with the existing staleness rules, not seller asking prices or newly fetched worldwide valuations.

Fixture evidence: `browser-catalog-price.json`; `.impeccable/review/catalog-price-desktop.png` and `catalog-price-mobile.png` use intercepted HTTP data and local reference art. They do not establish actual price leaders.

No full backend suite, physical-device or real-camera rerun for this catalog-only correction. No dependencies, CardLens changes, publication, real payments or commits. Sorting work still grows with the number of cards holding stored price snapshots.
