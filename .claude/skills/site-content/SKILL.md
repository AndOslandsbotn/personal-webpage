---
name: site-content
description: How to write and structure content on the personal webpage, including front matter for publications, experience entries and blog posts. Use when adding or editing text on the site.
---

# Site content

## Where text lives

| Text | File |
|---|---|
| Bio, interests, education, contact | `layouts/partials/{bio-intro,interests,education,contact}.html` |
| Name, job title, company | `layouts/partials/hero.html` |
| Social links | `content/_index.md` |
| Publications | `content/publications/<short-name>-<year>/index.md` |
| Experience | `content/experience/<place>/index.md` |
| Blog | `content/blog/` |

The current job appears in the hero, the bio and the Zivid entry. Keep all
three in step.

## Publication

Put the figure in the same folder, and a small 4:3 picture without text as `thumb.svg`
(or `.png`, `.jpg`) for the list. `tools/draw_publication_thumbs.py` draws the present
ones. The home page sorts by `year`.

```yaml
---
title: Paper title
authors: First Author, Andreas Oslandsbotn, Last Author
venue: "Journal or preprint server"
year: 2026
figure: figure.svg
summary: "What the paper achieved, in at most 15 plain words."
links:
  - name: Paper
    url: https://arxiv.org/abs/...
---
## Abstract
```

Ask for what is missing. Use the abstract as published. Write "Submitted to ..." in
`venue` only when Andreas confirms it, and "Preprint, arXiv" for preprints. For a long
author list, `authorsshort` is shown in the list instead.

## Experience

```yaml
---
title: Role
company: Company
timeline: Aug 2019 - Jan 2024
location: Norway
figure: logo.svg
weight: 8
template: default
---
### Summary
```

Higher `weight` shows first. `current: true` fills the timeline dot; only the
current job has it. `template` must be `default`, `phd` or `master`, or the entry
does not show at all. The last two are for the degree entries: they also use
`thesistype` and `thesistitle`, and `phd` uses `companylogo`, `universitylogo` and
`university` in place of `figure`.

## Project

A folder in `content/projects/` with `index.md` and `preview.png` (4:3). It becomes a
card on the home page and on `/projects/`. The card shows `title` and `description`.
Keep the description to 15 words at most: the build stops if it is longer
(`layouts/partials/project-cards.html`).

The effective resistance demo is made and tested in `demo/` in the paper's code
repository. Its files in `assets/demos/` are a copy: change the original and run
`tools/copy_resistance_demo.py`.

## Blog post

Create `content/blog/<slug>/index.md` with `title`, `date` and `draft: true`.
Andreas decides when to remove `draft`. The blog has no menu entry, and its list
page does not list posts yet; that needs `hugo-developer`.

## Voice

- First person, plain and specific. Say what was built or shown, and how.
- Start experience bullets with a past-tense verb and keep each to one idea.
- No marketing words, and no claims the linked work does not support.
- Quote front matter values that contain a colon followed by a space.
- Spell names the same way everywhere: Andreas Oslandsbotn, Alexander Cloninger,
  Yoav Freund, Zeljko Kereta.
