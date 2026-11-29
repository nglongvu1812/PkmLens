# Continuous side card ribbons — 27 November 2026

Owner request: try two endless card strips in the empty sides of the website. Implemented conservatively on the catalog home page, preserving the existing marketplace composition and excluding camera and transaction routes.

## Implementation

- `frontend/components/CardRibbons.tsx` reuses up to 12 images from the existing catalog page, with six cards per group and two matching groups per side. Short result sets repeat available art; empty results render no ribbons. Images are decorative, with empty alt text and hidden from assistive technology. Failed images stay out of view and changing card identity remounts the image, allowing recovery on the next page.
- `frontend/components/cardRibbons.css` places 128px rails centrally in the unused gutters at 1760px and above. The main container remains 1456px. Top/bottom fades soften clipping. Left and right run slowly in opposite directions (52/58 seconds per cycle); matching group geometry and a half-track translation join the loop. Viewport-derived group minimum heights cover tall screens without a blank end.
- One visible pause/resume button controls both strips and works by keyboard. Reduced motion shows static art without an autoplay control. Visibility changes pause motion; cleanup removes the listener. CSS hides the entire decoration/control on narrower screens. No JavaScript frame loop, new API request or dependency was introduced.
- `frontend/pages/Market.tsx` mounts the decoration only for ordinary catalog browsing. Existing hero leaders, sorting, filters, pagination and business actions are preserved.
- `scripts/browser-card-ribbons.cjs` provides the focused regression.

This extends the incumbent warm cream/orange system using existing radii, label size and shadow tokens. No existing design tokens, page geometry, navigation or `DESIGN.md` were changed. Card imagery comes from the existing local CardCorpus/TCGdex catalog; no new generated or stock art was added.

## Verification

- `npm run typecheck` and `npm run build`: passed; React stays on major 18.
- Focused ribbon browser regression: passed. Covers actual opposite movement, matching clone groups, seamless loop (under 0.08px sampled position differences at the boundary), keyboard pause/resume, hidden-page pause, listener cleanup, reduced motion, decorative semantics, no extra catalog API calls, catalog/hero preservation and route isolation. Wide checks: 1760/1920/2560px, plus a 2160px-tall viewport; hidden checks: 1440/390/320px. One-card, empty and broken-image/recovery cases passed. See `browser-card-ribbons.json`.
- Existing `browser-catalog-scale.cjs`: passed, retaining global price leaders, 3005-card price pagination, language reset, detail locale, seller variant validation, online error and offline fallback checks.
- Actual local UI checks at 1920/2560/390px: passed with real catalog art and no JavaScript errors. Main layout remained 1456px at both wide sizes; rails stayed in the outer gutters, and mobile hid them with no overflow. An independent live animation sample confirmed left moving up and right moving down. See `browser-card-ribbons-live.json`.
- Mechanical detector ran once. The initial 7px radius and 12px label advisories were resolved to the existing 8px art radius and 13px label scale; existing shadow/control radii were reused. Long linear timing is intentional for the requested continuous loop.

Fixture captures: `.impeccable/review/card-ribbons-desktop.png`, `card-ribbons-wide.png`, `card-ribbons-mobile.png`, `card-ribbons-reduced.png`. Local live captures: `card-ribbons-live-desktop.png`, `card-ribbons-live-wide.png`, `card-ribbons-live-mobile.png`. Captures were opened and checked; live wide captures intentionally use the actual pause control to settle motion for inspection. They are static placement evidence, while movement and continuity are tested separately.

No backend or real-camera suite, physical-device evaluation or GPU/FPS profiling was performed for this frontend-only experiment. No processes were restarted, CardLens modified, publication performed or payments activated.
