# Template Conventions

## File Naming

- **Section templates:** `{section}-section.html` (e.g., `wiki-section.html`)
- **Page templates:** `{section}-page.html` (e.g., `wiki-page.html`)
- **Partials:** `partials/{name}.html` (lowercase, hyphens)
- **Schema partials:** `partials/schema/{schema-type}.html`
- **Template components:** `macros/{feature}.html`, named `feature.part`
- **Components for Markdown:** `shortcodes/{name}.html`, named `name`

## Base Template Structure

All templates extend `base.html` which provides:

```tera
{% extends "base.html" %}

{% block content %}
<!-- Your content here -->
{% endblock content %}
```

The base template includes:
- Language detection via `detected_lang` variable
- SEO meta tags (`partials/seo.html`)
- Header and footer
- Skip link for accessibility

## Language Detection

Always use the `detected_lang` variable (set in base.html):

```tera
{{ get_url(path="wiki/", lang=detected_lang, trailing_slash=true) }}
{{ trans(key="navbarWiki", lang=detected_lang) }}
```

**Every page link passes `trailing_slash=true`.** Zola's `get_url` drops
the trailing slash even when the path literal has one, and Cloudflare
Pages answers the slash-less URL with a `308` redirect — in one week of
2026-10 that was 6,240 of 35k AI-crawler requests. Never start the path
with `/` when `lang` is passed (`/articles/` + `lang=zh` rendered
`/zh//articles`); use `path=""` for the home link. Only file paths
(`site.webmanifest`, `.xml`, images, bundles with `cachebust=true`) go
without the flag.

## Template Patterns

### Section Template Pattern

```tera
{% extends "base.html" %}
{% block content %}
<div class="section-name">
    {{ <breadcrumbs.section_name section lang={detected_lang} /> }}

    <header class="section-name__header">
        <h1 class="section-name__title">{{ section.title }}</h1>
        {% if section.description %}
        <p class="section-name__description">{{ section.description }}</p>
        {% endif %}
    </header>

    {% if section.pages %}
    <div class="section-name__grid">
        {% for page in section.pages %}
        <article class="section-name__item">
            <h2><a href="{{ page.permalink }}">{{ page.title }}</a></h2>
        </article>
        {% endfor %}
    </div>
    {% endif %}
</div>
{% endblock content %}
```

### Page Template Pattern

```tera
{% extends "base.html" %}
{% block content %}
{% include "partials/schema/specific-schema.html" %}

<div class="page-name">
    {{ <breadcrumbs.page_type page lang={detected_lang} /> }}

    <article class="page-name__article">
        <header class="page-name__header">
            <h1 class="page-name__title" id="page-title">{{ page.title }}</h1>

            {% if page.extra?.summary or page.description %}
            <div class="page-name__summary" data-ai-summary="true">
                {{ (page.extra?.summary or page.description) | markdown | safe }}
            </div>
            {% endif %}
        </header>

        {% if page.content %}
        <div class="page-name__content">
            {{ page.content | safe }}
        </div>
        {% endif %}
    </article>
</div>
{% endblock content %}
```

## Tera Syntax Conventions

### Variables and Output

```tera
{{ page.title }}                              {# Direct output #}
{{ page.title | escape }}                     {# Escape HTML #}
{{ page.title or "Untitled" }}                {# Fallback for null or empty #}
{{ page.content | safe }}                     {# Trust HTML content #}
{{ page.description | markdown | safe }}      {# Render markdown #}
```

### Conditionals

```tera
{# Single line for simple conditions #}
{% if page.title %}...{% endif %}

{# Multi-line for complex content #}
{% if page.extra.image %}
<img src="{{ get_url(path=page.extra.image) }}" alt="{{ page.title }}">
{% endif %}

{# With else #}
{% if page.date %}
    {{ page.date | date(format="%B %d, %Y") }}
{% else %}
    No date
{% endif %}
```

### Loops

```tera
{% for item in items %}
<div class="item">
    {{ item.title }}
    {% if not loop.last %}, {% endif %}
</div>
{% endfor %}

{# Loop metadata available: loop.index, loop.first, loop.last #}
```

### Components

Zola 0.23 (Tera 2) replaced macros and shortcodes with components. They are
available everywhere, so nothing is imported.

```tera
{# Call: strings in quotes, everything else in braces; `page` = page={page} #}
{{ <breadcrumbs.wiki page lang={detected_lang} /> }}

{# Definition: only the arguments are visible; @name reads from the page around it #}
{% component breadcrumbs.wiki(page, lang="en", @config) %}…{% endcomponent breadcrumbs.wiki %}
```

### Tera 2 pitfalls

- Missing `page.description`, `page.date`, `page.updated` are **null**, and
  `default` does not replace null: write `page.description or ""`. Keep
  `default` for flags and numbers, where `false` or `0` is a real value.
- Optional fields need `?` all the way: `page.extra?.image?.src`.
- `|` binds tighter than `~` and arithmetic: `(a ~ b) | slugify`.
- `/` gives a decimal number; use `//` or `| int` for whole numbers.
- Backslashes in strings are doubled, in backtick strings too: `"\\s+"`.
- A component default fixes the argument's type; use `none` when it varies.
- `get_page` / `get_section` need `lang=config.default_language`, because the
  `/de/…` folders are English pages to Zola; `allow_missing=true` returns null.
- Markdown runs over component output in content files: remove blank lines
  from block components (see `shortcodes/library.html`).

## Common Filters

| Filter | Usage |
|--------|-------|
| `default(value="x")` | Fallback for undefined values (not null) |
| `escape` | HTML escape |
| `safe` | Allow raw HTML |
| `markdown` | Render markdown |
| `truncate(length=150)` | Truncate text |
| `date(format="%Y-%m-%d")` | Format dates |
| `slugify` | URL-safe string |
| `split(pat=",")` | Split string |
| `join(sep=", ")` | Join array |
| `length` | Array/string length |

## Accessibility Requirements

1. **Skip link:** Already in base.html
2. **Landmarks:** Use `role="main"`, `role="complementary"`, `role="navigation"`
3. **Headings:** Maintain proper h1-h6 hierarchy
4. **ARIA labels:** Add `aria-label` or `aria-labelledby` to interactive elements
5. **Alt text:** Always provide for images

```tera
<nav aria-label="Breadcrumb navigation">
<section role="complementary" aria-label="Related topics">
<article role="article" aria-labelledby="page-title">
```

## Data Attributes for AI

Add these to improve AI extraction:

```html
data-ai-summary="true"     <!-- Summary/TLDR blocks -->
data-ai-definition="true"  <!-- Definition content -->
data-ai-answer="true"      <!-- Answer to a question -->
data-ai-cite="true"        <!-- Citations/references -->
data-speakable="true"      <!-- Voice assistant content -->
```
