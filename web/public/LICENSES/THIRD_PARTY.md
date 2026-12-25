# Third-party software and files

Everything in the shipped web app that was not made for VetaOS. Paths are relative to the root of the site. Where a licence text already ships beside the files, its path is given. The MIT text for all other MIT parts is at the end.

## Code in the app bundle (MIT)

| Part | Version | Copyright |
| --- | --- | --- |
| react, react-dom | 19.3.1 | Copyright (c) Meta Platforms, Inc. and affiliates. |
| scheduler | 0.28.0 | Copyright (c) Meta Platforms, Inc. and affiliates. |
| react-router, react-router-dom | 7.18.7 | Copyright (c) React Training LLC 2015-2019. Copyright (c) Remix Software Inc. 2020-2021. Copyright (c) Shopify Inc. 2022-2023. |

## Code served as files (MIT)

| Part | Files | Copyright | Licence text |
| --- | --- | --- | --- |
| three.js | `vendor/three.module.min.js`, `vendor/three.core.min.js`, `vendor/OrbitControls.js` | Copyright © 2010-2026 three.js authors | `assets/earth/LICENSE-threejs.txt` |
| uPlot 1.6.32 | `vendor/uplot/` | Copyright (c) 2022 Leon Sorokin | `vendor/uplot/LICENSE` |
| gridstack.js | `vendor/gridstack/` | Copyright (c) 2019-2026 Alain Dumesny. v0.4.0 and older (c) 2014-2018 Pavel Reznikov, Dylan Weiss | `vendor/gridstack/LICENSE` |

## Fonts (SIL Open Font License 1.1)

- **Geist and Geist Mono**, npm package `geist` 1.9.2, reduced to the characters the app uses. Copyright (c) 2023 Vercel, in collaboration with basement.studio. Licence text: `assets/fonts/LICENSE-geist.txt`.

## @lobehub/icons-static-svg (MIT)

Source: https://github.com/lobehub/lobe-icons. Used for `assets/harness-logos/grok.svg` and `assets/harness-logos/antigravity.svg`. Copyright (c) LobeHub. Licensed under the MIT License.

## Other pictures

- **Planet, Sun and star textures** in `assets/planets/`: Solar System Scope, https://www.solarsystemscope.com/textures/, CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Resized and converted; two normal maps are derived. Details for each file: `assets/planets/LICENSES.md`.
- **Hubble image AM 0644-741**, `assets/hubble-backdrop.jpg`: credit NASA/ESA Hubble, CC BY 4.0. Notice: `assets/LICENSE-hubble.txt`.
- **Thinking Orbs**, `assets/sprites/orbs/`: Copyright (c) 2026 Jakub Antalik, MIT. Licence text: `assets/sprites/orbs/LICENSE-thinking-orbs.txt`.
- **Clawd sprites**, `assets/sprites/mascots/clawd-*.png`: Copyright (c) 2026 KebeliSamet0, MIT. Licence text: `assets/sprites/mascots/LICENSE-clawd.txt`.
- **Simple Icons**, `assets/sprites/brands/`: CC0 1.0. Notice: `assets/sprites/brands/LICENSE-simple-icons-CC0.md`.
- **Tool logos**, `assets/harness-logos/` and `assets/sprites/mascots/*.svg`: the marks belong to their owners. Known sources: `assets/harness-logos/SOURCES.md`.

## Not settled

The rights to these files are not proven. `PROVENANCE.md` in the repository says what is known.

- `assets/earth/*.jpg` and `*.png`: the same bytes are in the three.js examples, but the rights to the pictures themselves are not proven. The MIT text beside them covers three.js code.
- `assets/models/*.glb`: author and source are unknown.

## No longer shipped

- **PuruVJ/macos-web**: Dock and menu-bar port. Copyright (c) 2021 Puru Vijay. MIT License. Removed with the legacy root app on 2026-12-02; the full notice remains in git history at tag `archive/pre-react` (`vendor/macos-web/LICENSE`).
- **rdev/liquid-glass-react**: Liquid-glass port. Copyright 2025 MAX ROVENSKY. MIT License. The full notice remains in git history at tag `archive/pre-react` (`vendor/liquid-glass/LICENSE`).

## MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
