<p align="center">
  <a href="https://www.wheelofheaven.world">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset=".github/assets/banner-dark.png">
      <img alt="Wheel of Heaven: read the library, the wiki and the twelve ages" src=".github/assets/banner-light.png" width="100%">
    </picture>
  </a>
</p>

# Wheel of Heaven | Website

Wheel of Heaven independently investigates the hypothesis that life on Earth, including humanity, was engineered by a technologically advanced, human-like parent civilization. The investigation asks whether that civilization helped originate religions, prophetic traditions and mythology, still exists, and evaluates humanity's readiness to receive its scientific and technological inheritance. These are connected propositions with separate evidential burdens.

The methods, sources and data must remain useful even if Raëlism or a contact report proves unreliable. Claims that lose support must be reconsidered. Independence does not guarantee that the hypothesis survives a failed test; it makes that test possible without requiring a religious commitment.

The site uses Zola. See the [research charter](https://github.com/wheelofheaven/core/blob/main/docs/foundations/independent-inquiry.md) for the governing stance.

## Project structure

[Meridian](themes/meridian/README.md) is the active Zola theme in this checkout. Its templates, Sass, JavaScript and design resources live under `themes/meridian/`. The separately pinned `themes/bifrost/` remains available for the previous site.

- `content/` contains the Markdown publications and translated page definitions.
- `data/library/` supplies the catalog, metadata, texts and manuscript records.
- `data/` holds the site’s indexes, localized interface labels and research relationships.
- `static/` holds site assets, response headers, redirects, the offline worker and installation metadata.
- `config.toml` selects the theme, languages, publishing policy and shared translations.
- `scripts/` contains the build and validation programs. [Browser checks](tools/meridian/README.md) live under `tools/meridian/`.

<p align="center">
  <a href="https://www.wheelofheaven.world/library/genesis-woh/lenses/1/?view=verse#v26"><img src=".github/assets/book.png" alt="Genesis 1:26 in Meridian with pointed Hebrew, word-by-word transliteration and the literal translation" width="820"></a>
</p>

## Contributing

We welcome contributions to the Wheel of Heaven project! Whether it's adding content, improving the design, or fixing bugs, your input is valuable.

Start with the [developer documentation](https://docs.wheelofheaven.world/), the [quickstart](https://docs.wheelofheaven.world/getting-started/quickstart/) and the [project map](https://docs.wheelofheaven.world/getting-started/project-map/). Follow the contributor guides for [wiki entries](https://docs.wheelofheaven.world/contributing/content/wiki-entry/), [articles](https://docs.wheelofheaven.world/contributing/content/article/) or [dispatches](https://docs.wheelofheaven.world/contributing/content/newsroom-dispatch/).

## Run Meridian locally

Use [mise](https://mise.jdx.dev/) and a checkout with its pinned submodules. The preview compiles the complete site, including every available language. Run these commands from the site root.

```sh
git submodule update --init --recursive
mise install
mise run meridian
mise run preview-meridian
```

Open [the local site](http://127.0.0.1:18348/) or [the A–Z index](http://127.0.0.1:18348/read/#index). The loopback preview includes response headers and passage rewrites. Repeat `mise run meridian` to replace it with a successful build. In another terminal run `mise run review-meridian` for a [local guide to all page types and languages](http://127.0.0.1:18349/). The guide stays outside the public site.

For a release build use `mise run build-prod`. The command writes `public/` and validates references. It leaves editorial sources alone. `mise run check-meridian` checks references, local links and script behavior. See the [test guide](tools/meridian/README.md) for a complete rendered crawl, interaction checks and performance measurements.

### Updating the publication data

The build uses the pinned content and library revisions. When adding routes, publish the content revision containing those pages first, then update its pointer in the website. A new Markdown page joins the manifest when tracked by Git. Generated source and topic pages can be discovered during the same refresh that creates them. This keeps private editorial drafts out of the directory.

For a deliberate editorial refresh, make the matching research checkout available at `../core` or set `WOH_CORE_DIR`. Run `mise exec -- python scripts/build_graph.py --check-core` to verify the claim records before generation. Both `mise run graph` and `mise run refresh` require that complete catalogue. Review the resulting data and content changes before release.

## Translation Tools

The project includes a CLI utility for managing translations of library texts.

### Setup

```bash
# Install Python dependencies (requires Python 3.12+ and uv)
mise run setup-tools
```

### Basic Commands

```bash
# Show translation status for all books
mise run translate status

# Show detailed status for a specific book
mise run translate status the-book-which-tells-the-truth -l de

# Show paragraphs missing translation
mise run translate missing the-book-which-tells-the-truth de

# Edit a specific paragraph translation
mise run translate edit the-book-which-tells-the-truth 1:5 -l de

# Export translations for external editing
mise run translate export the-book-which-tells-the-truth de -f json

# Import translations from export file
mise run translate import translations.json
```

### LLM-Assisted Translation

The CLI supports automatic translation using multiple LLM providers:

| Provider | API Key Environment Variable | Notes |
|----------|------------------------------|-------|
| Claude | `ANTHROPIC_API_KEY` | Default provider, excellent for nuanced religious texts |
| OpenAI | `OPENAI_API_KEY` | GPT-4o default model |
| Ollama | N/A | Local models, no API key needed |
| DeepL | `DEEPL_API_KEY` | Fast, no context support |

```bash
# Check available providers
mise run translate providers

# Translate a single paragraph
mise run translate auto the-book-which-tells-the-truth -l de --ref 1:5

# Translate an entire chapter
mise run translate auto the-book-which-tells-the-truth -l de --chapter 3

# Batch translate missing paragraphs with review
mise run translate auto the-book-which-tells-the-truth -l de --batch --review

# Use a specific provider and model
mise run translate auto the-book-which-tells-the-truth -l de -p openai -m gpt-4-turbo

# Dry run (preview without saving)
mise run translate auto the-book-which-tells-the-truth -l de --batch --dry-run
```

### Installing Provider Dependencies

```bash
# Install all LLM providers
uv pip install -e ".[all-llm]"

# Or install specific providers
uv pip install -e ".[claude]"
uv pip install -e ".[openai]"
uv pip install -e ".[ollama]"
uv pip install -e ".[deepl]"
```

## Reporting Issues

If you encounter any issues or have suggestions for improvements, please file an issue in this repository's Issue Tracker.

## Stay Connected

Keep up with the latest developments in our project:

- [Telegram | t.me/wheelofheaven](https://t.me/wheelofheaven)
- [X | @wheelofheaven](https://x.com/wheelofheaven)
- [GitHub | wheelofheaven](https://github.com/wheelofheaven)


## Typography

Latin and Cyrillic body text uses [Firmament Sans](https://firmament.wheelofheaven.world/),
the project's scholarly extension of Jost, in regular, italic, bold, and bold italic.
Versioned WOFF2 files, provenance, checksums, and the OFL license live in
[`static/fonts/vendor/firmament-sans/`](static/fonts/vendor/firmament-sans/).
Meridian pairs Firmament Sans with Space Grotesk for Latin headings, IBM Plex
Serif for quotations and iA Writer Quattro for labels. Script-specific faces
cover source texts and the Hebrew, Japanese, Korean and Chinese editions.
See the [typography guide](https://docs.wheelofheaven.world/components/tokens/typography/).

## Attribution

This website is powered by [Zola](https://www.getzola.org/), a static site generator written in Rust.

## License

The project’s original work is released under [CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/).
Individual library editions, recordings, fonts and third-party assets retain
their own rights notices.
