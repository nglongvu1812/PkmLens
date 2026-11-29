# Recovering the overlay after hand shake — 2026-11-27

The existing scanner uses real server-side YOLO detections/track IDs and a small image-motion helper to align their geometry with newer preview frames. Two issues made the overlay disappear during hand shake:

1. A single unmatched preview frame permanently marked the current motion track lost until a new server anchor arrived. Clear frames immediately afterward were never tried.
2. The wider translation search only covered ±12 small-frame pixels. Small interior artwork patches could match the wrong repeated feature after an abrupt movement.

## Change

- `frontend/components/useMotionTracking.ts` retries against the most recent successfully matched image after a transient mismatch, restoring visibility only after a valid match. The existing 120 ms frame-gap and 500 ms detector-anchor expiry limits remain unchanged. The unmatched interval stays hidden; no velocity-only guess or stale outline is displayed.
- `frontend/components/trackMotion.ts` retains the small local search for easy frames. When it cannot find a near-exact match, a sparse search over ±24 pixels uses larger patch support plus a card-wide context sample around the artwork and border, followed by full-resolution refinement. Context outside the image is omitted so a partially visible card is not forced toward an incorrect in-frame match. Patch-fit, agreement, scale and rotation rejection thresholds retain their previous values.
- Neither helper changes identities, confidence, quality, centering scores or server track IDs. Actual YOLO and recognition remain independent of frontend motion.

## Verification

`scripts/check-track-motion.cjs` adds abrupt translations of (20, -12), (-24, 16) and (17, 9) small-frame pixels, requiring the predicted corner within two pixels. The previous code failed by following a different artwork patch. All new and existing stationary/translation/rotation/scale/composition/gap/resize/removal/texture checks pass after the change.

`scripts/browser-camera-motion.cjs` adds `MOTION_SHAKE=1`. A 60-FPS synthetic canvas moves a real reference card, with alternating 40×20 source-pixel jumps six times per second and 180 ms fixture detector replies. The test measures card bounds from the actual uploaded/preview pixels, rather than the newer source-canvas animation state. Measurement starts after the first track is attached and covers 3.2 seconds. A brief unmatched preview interval is then introduced with detector responses held, testing recovery independently of YOLO.

| Synthetic shake check | Before | After |
|---|---:|---:|
| Overlay visible samples | 36 / 320 (11.25%) | 320 / 322 (99.38%) |
| Image-driven motion steps between detector replies | 16 | 161 |
| P95 horizontal error among visible samples | 2.83% preview width | 1.07% preview width |
| Recover without another detector reply | No, within the 180 ms test timeout | Yes, 67 ms in this run |
| Presented preview frames during measurement | 188 | 190 |

The previous source was built separately under ignored `data/verification-deps/live-check/motion-before-dist` using saved copies of the two pre-change helpers; no production source was swapped. Both builds used the same corrected fixture and reference measurement. Raw results are `reports/browser-camera-motion-shake-before.json` and `reports/browser-camera-motion-shake.json`. These are short local synthetic runs, not population statistics, detector accuracy or physical-camera performance.

Additional verification passed:

- Frontend typecheck/build and focused whitespace checks.
- Normal-motion browser regression: overlay remains visible, follows image motion between delayed detections, and hides when the card disappears or the anchor expires. Desktop/mobile screenshots were inspected.
- Default single-card popup contract.
- Offline camera/media regression, including image/MP4/WebM, source/permission/configuration/encoding fences, save/undo and cleanup.
- Actual local YOLO Pose camera regression with the synthetic Y4M camera: Charizard ex #223, three tilted-card tracks, pause/resume, media cleanup and no browser errors. This integration check is separate from the mocked-detector shake measurements.

No backend/model/threshold changes, new dependencies, public deployment, real payments or CardLens edits. Full pytest, physical hand-shake/blur evaluation and maximum-24-card device profiling were not run. Persistent blur, rapid perspective deformation and movement beyond the bounded search still require a fresh YOLO observation; the overlay continues to abstain when evidence is insufficient.
