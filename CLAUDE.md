# Personal webpage

Andreas Oslandsbotn's personal site: a Hugo site with hand-written CSS, no theme
and no JavaScript framework. Live at https://andreas.oslandsbotn.com/.

## How it fits together

- `content/`: page text and figures. Publications and experience entries are page
  bundles (a folder with `index.md` plus its images or PDFs).
- `layouts/`: templates. The home page is `layouts/index.html`, built from
  `layouts/partials/`. The bio, interests, education and contact text live in
  those partials, not in `content/`.
- `assets/css/*.css`: joined alphabetically into one stylesheet. `assets/js/`:
  the menu and the expanding experience cards.
- `docs/`: build output, ignored by git. `public/` is old build output that is
  still tracked; nothing deploys from it. Never edit either by hand.
- `.github/workflows/`: pull requests to `main` run a build. A push to `main`
  builds and deploys to GitHub Pages, so merging to `main` publishes the site.

Hugo is pinned to 0.119.0 in CI. Do not use template features from later versions.
Preview with `./build-local.sh` (http://localhost:1313). Check a build with
`python3 .claude/skills/hugo-check/scripts/check_site.py`.

## The team

The main session leads: it splits up the work, hands it out and reports back.

| Agent | Owns | Does not touch |
|---|---|---|
| `designer` | `assets/css/`, visual and accessibility decisions | templates, text |
| `hugo-developer` | `layouts/`, `assets/js/`, `hugo.toml`, `.github/`, `static/`, image size | CSS, wording |
| `demo-developer` | the calculation, tests and own files of the interactive research demos | templates, site CSS, page text |
| `content-editor` | `content/**/*.md`, and the wording inside partials | markup, CSS |
| `site-reviewer` | nothing; it checks and reports | all files |

- Give each agent its exact files and what "done" means. It starts without the
  conversation's context.
- Run agents in parallel only when their files do not overlap. A new CSS class
  goes to `hugo-developer` first (markup), then `designer` (style).
- Finish any change that affects the site with `site-reviewer`.
- Small, single-file edits do not need the team. Do them directly.
- `/polish` runs a full round: audit, fix, re-check.

## Rules for everyone

- Edit files only. Do not commit, push, switch branches or open pull requests
  unless Andreas asks for it in the current conversation.
- Never invent facts about Andreas: jobs, dates, results, co-authors, venues or
  links. Ask when something is missing.
- Keep it plain Hugo, CSS and small vanilla JavaScript. Ask before adding a
  dependency, theme, tracker or external script.
