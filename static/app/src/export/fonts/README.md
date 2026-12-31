# Noto Sans (SIL Open Font License)

Bundled for review / evidence PDFs so Polish (and other Latin) letters render correctly
inside the Forge Custom UI with **zero egress** (no CDN).

- `NotoSans-Regular.ttf` / `NotoSans-Bold.ttf` — from [googlefonts/noto-fonts](https://github.com/googlefonts/noto-fonts)
- License: see `OFL.txt`

## Evidence CJK

The local PDF writer loads `EvidenceCJK.ttf` on demand for East Asian names and embeds only the used glyphs. The fallback covers the source face's character set, including names unavailable at build time. The input is [Noto Sans CJK Regular](https://github.com/notofonts/noto-cjk/tree/main/Sans/OTC) under the SIL Open Font License 1.1 in `OFL-CJK.txt`. Rebuild it with `python3 scripts/build-pdf-fallback.py /path/to/NotoSansCJK-Regular.ttc` from the repository root with fonttools installed.
