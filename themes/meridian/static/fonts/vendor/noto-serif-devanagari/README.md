# Noto Serif Devanagari web font (Vedic reading face)

Devanāgarī face for the Vedic books in the library interlinear (Rig Veda 1.164 from Müller 1854, the Śatapatha Brāhmaṇa from Weber 1855), reached through the citation layer
(`--font-family-citation`). System Devanāgarī fonts lack the Vedic signs these prints use (the nasal ꣳ U+A8F3, the three-dot sign U+1CDF), which then render as empty boxes.

- Family: Noto Serif Devanagari, regular, by Google / the Noto project.
- Source: `NotoSerifDevanagari-Regular.ttf` (unhinted) from notofonts.github.io, downloaded 2026-12-01,
  subset with fontTools `pyftsubset` to U+0900–097F, U+1CD0–1CFF, U+A8E0–A8FF, U+200C–200D and U+25CC, all layout features kept, woff2.
- The `@font-face` in `sass/base/_fonts.scss` is bounded to those ranges, so the file
  loads only on pages that contain Devanāgarī text.
- License: SIL Open Font License 1.1, preserved in `OFL.txt`.
- Checksum of the deployed file: `SHA256SUMS`.
