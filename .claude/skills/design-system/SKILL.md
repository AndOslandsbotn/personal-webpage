---
name: design-system
description: The personal webpage's CSS tokens, breakpoints, stylesheet layout and known traps. Use when changing anything in assets/css or judging the site's visual design.
---

# Design system

## Tokens

They are defined in `:root` in `assets/css/base.css`. Read that file for values.

- Page insets: `--page-gutter` (sides) and `--section-space` (top and bottom).
  `.page-section` is the only element that applies them on the home page. Do not
  add side padding to the containers inside it.
- Widths: `--section-width` (every home section), `--reading-width` (About text
  and publication pages), `--content-width` (plain text pages). Andreas wants
  running text kept narrow, about 80 characters per line at most.
- Type: `--fs-section` for the four section headings, then `--fs-sm`, `--fs-md`,
  `--fs-lg`, `--fs-xl`, `--fs-xxl`, and fluid `--fs-base`.
- Space: `--space-01`, then `--space-1` to `--space-6`.
- `--header-height`: the sticky header's real height, used for sticky and anchor
  offsets. Update it if the header's size changes.

There are no colour tokens. Greys are hard-coded in every file. When you change
colours in more than one place, add tokens in `base.css` and use those.

## Layout

- Viewport breakpoints: 700, 850, 1050, 1300 and 2000px, written mobile
  first. From 700px the photo sits beside the About text.
  From 1300px the hero moves to a sticky sidebar (`.hero--sidebar`); below that
  `.hero--inline` shows. Both are in the HTML, so style both.
- `.publications` and `.experience` are size containers with `@container` rules.
  A container query cannot style the container itself, only what is inside it.
- Sections alternate between white and `#f0f0f0` backgrounds.

## Traps

- Files are joined alphabetically: base, bio, contact, experience, header, hero,
  layout, menu, publications. With equal specificity, the later file wins.
- CSS errors fail silently: the browser drops the rule, and the build still
  passes. Check for missing colons and for missing commas in selector lists.
- `.exp-content` is collapsed with `height: 0` and opened by
  `assets/js/experience-cards.js`, which waits for the `height` transition to
  end. Keep that transition, or change the script in the same piece of work.
- The header is sticky, so anchor targets need `scroll-margin-top`.

## Accessibility floor

- Contrast of at least 4.5:1 for text, and 3:1 for large text and icons.
- A visible `:focus-visible` style on everything interactive.
- Touch targets of about 44px on small screens.
- Respect `prefers-reduced-motion` for every transition you add.
