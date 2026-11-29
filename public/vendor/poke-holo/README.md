# Poke-Holo in PkmLens

Original project: https://github.com/simeydotme/pokemon-cards-css

Original author: Simon Goellner (@simeydotme). Copyright (C) 2022.
Pinned upstream commit: acb1197633e749a1fba4412231db2f6581586d00.
License: GNU General Public License version 3, reproduced verbatim in LICENSE.

The upstream README additionally credits Galaxy Holo to aschefield101 and some backgrounds to Vecteezy. Its complete original README is preserved under upstream/README.md. Pokémon artwork and trademarks belong to their respective owners; this adaptation makes no claim of ownership or independent relicensing of third-party artwork.

## Original files

- 24 CSS files in their original load order, including base.css, cards.css and the original basic/reverse/holo/cosmos/amazing/radiant/V/full-art/VMAX/VSTAR/rainbow/secret/shiny/trainer-gallery/Pikachu presets. Complete unmodified copies are under upstream/css/.
- The 11 original texture assets actually referenced by these styles are under img/. Their bytes are unchanged.
- Card.svelte, CardProxy.svelte and Math.js are preserved under upstream/ as the source for the React adaptation.
- manifest.json records the upstream paths, exact source commit and SHA-256 of every copied file and the derived stylesheet.

## Adaptation changes

The generated poke-holo.css changes only root/child selector scope, scopes :root variables to .poke-holo, and rebases original /img/ URLs to this local directory. Original gradients, layers, blend modes, masks, filter values, clipping, preset parameters and load order are retained.

The React 18 component and interaction adaptation live in frontend/components/PokeHolo.tsx and its related local helper/styles. Only /cards/:id mounts this component; the shared CardArt remains unchanged elsewhere. The adapter does not add upstream analytics, global popover behavior or automatic showcase/orientation loops.

Catalog metadata does not supply artwork-specific foil masks. The adapter uses upstream's own unmasked fallbacks and conservative automatic mapping. The effect is a visual preview, not a claim about a card's printing, rarity, condition, authenticity or price. The manual preset control and visible preview caption were removed at the owner's request; source notices and the original license remain preserved here and in the adapter.

## Verification and redistribution

Run node scripts/check-poke-holo-source.cjs from the project root. It checks hashes, every original declaration, selector isolation, local texture existence and copyright preservation.

Local adaptation date: 27 November 2026. No publication is authorized by this work. If a combined derivative is distributed later, preserve notices and comply with applicable GPLv3 corresponding-source and redistribution obligations; retain this source information and the original license. This README records provenance and is not a legal determination about a future distribution arrangement.
