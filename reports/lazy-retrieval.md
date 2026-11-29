# Deferred inverted-view retrieval — 2026-11-27

The CardCorpus identification path embedded two orientations together, then searched the full index for both before evaluating OCR. The existing decision rule already discarded the second orientation when the first was eligible and its printed number matched. That second search was unnecessary.

`services/ai/cardlens_ai/pipeline.py` now retrieves each orientation when needed. It applies the same number-match early exit before searching the inverted orientation. The existing visual comparison still searches both when no matching number is available. OCR conflicts, unknown handling, quality gates, batch embedding, temporal confirmation, legacy retrieval and thresholds retain their existing behavior. No approximate OCR cache or weaker acceptance rule was introduced.

## Verification

- A new regression failed against the pre-change implementation: it performed two index searches instead of one with matching OCR. After the change, 130 focused tests passed in 37.94 seconds, covering CardCorpus runtime, identity fusion, gallery, live recognition, policy, Pose integration and priority scheduling.
- Added four cases covering matching/missing/conflicting OCR and recovery from an unreadable first orientation. The batch/concurrent OCR regression remains passing.
- Frontend typecheck/build, Python compilation and scoped diff whitespace checks passed. No UI changes required browser layout verification.
- Real pinned CUDA CardCorpus matcher, real OCR and real local reference images: three cards in both orientations, four interleaved before/after pairs per orientation after warmup (24 pairs). All output fields except top-level and nested OCR timings were equal in all pairs.
- Median end-to-end identification time in this run: 572.4865 ms before, 518.5345 ms after (9.4% lower). Index searches: 48 before, 32 after (33.3% fewer). Measurements and model/source fingerprints: `reports/lazy-retrieval-benchmark.json`. Original source and the local measurement driver are retained under ignored `data/verification-deps/live-check/`.

These timings describe this local reference-image run, not guaranteed live-camera latency. Other development checks were running concurrently, and the older 296–310 ms benchmark used a different run/sample arrangement. This change does not establish improved recognition accuracy. No physical-camera or open-set evaluation, detector retraining, frontend changes, new dependencies, service restart or publication was performed.
