# PkmLens working rules

- Read PRODUCT.md, SPEC.md and STATUS.md before continuing.
- Stack: FastAPI + React 18 + TypeScript + Vite. Keep React on major 18.
- Work only in PkmLens. CardLens is a read-only source of reusable code/assets; do not stop its processes or reuse its user database.
- Preserve existing validation, permissions and error handling when reusing backend modules.
- UI reference: PokéBooth marketplace screenshots supplied by the owner. Warm light surfaces, orange accent, real card images, desktop filtering and usable mobile layouts.
- Live camera must use actual YOLO. Distinguish synthetic validation from real-camera evaluation.
- Use project-local Ponytail, UI UX Pro Max and Impeccable skills. Keep changes small and verified.
- Do not publish the site or activate real payments.

## Shared engineering rules

- Inspect the existing project before modifying anything.
- Preserve existing architecture, working features, validation and error handling.
- Reuse existing utilities, services and APIs before adding dependencies.
- Keep AI inference separate from frontend logic.
- Use type hints and clear function names.
- Handle errors and resource cleanup properly.
- Never use mock data in production recognition pipelines.
- Never claim a feature works without testing it.

## Real-time recognition

- Detection must operate continuously and tracking must keep stable track IDs.
- Run embedding extraction only when necessary.
- Avoid repeated OCR on identical frames.
- Use temporal smoothing, confidence thresholds and explicit unknown-card handling.
- Prevent duplicate recognition events and keep camera preview responsive.

## Development workflow

- Inspect relevant files and briefly explain the existing implementation before changes.
- Identify the minimum required changes and implement incrementally.
- Run relevant tests and report modified files and results.

## Git safety

- Do not delete existing features or overwrite user changes.
- Do not reset branches or force-push.
- Keep changes small and reviewable.

## Performance priorities

1. Recognition accuracy.
2. Stable tracking.
3. Low latency.
4. Efficient GPU memory usage.
5. Maintainable code.
