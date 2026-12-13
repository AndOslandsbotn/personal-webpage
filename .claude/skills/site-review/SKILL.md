---
name: site-review
description: Review checklist for the personal webpage covering function, accessibility, metadata, page weight, responsive layout and content. Use when auditing the site or reviewing a change before merge.
---

# Site review checklist

Start with the hugo-check script. It covers what a machine can see. Then read for
the rest.

**Works**
- Every link and button does something, including email, social and menu links.
- Experience cards open by keyboard as well as by mouse, and announce their state.
- The menu opens, closes and takes focus by keyboard.

**Accessible**
- One `main` per page, no repeated `id`, headings in order.
- Attribute names are spelled correctly (`aria-label`, `href`). Browsers ignore
  misspelled ones without an error.
- Image alt text describes the image. Decorative images have `alt=""`.
- Contrast meets WCAG AA, and focus is visible.

**Found and shared**
- Each page has its own title and description, and the home page title has the name.
- Open Graph tags and a canonical link are present.
- Pages that visitors should not land on are not built or listed in the sitemap.

**Fast**
- Images are sized for how they are shown. An SVG can hide a large embedded
  bitmap, so check file size and not only the extension.
- Files that no page uses are not published.

**Responsive**
- Read the CSS at 360, 850 and 1300px: no overflow, and no hidden content without
  a reason. Say that this was read and not seen, unless you used a browser.

**True and consistent**
- The same job title, dates and names appear everywhere.
- No placeholder text, spelling mistakes or outdated "present" entries.

## Severity

- **Broken**: a visitor cannot do or read something.
- **Should fix**: it hurts access, search, speed or credibility.
- **Nice to have**: tidying. Keep this list short.
