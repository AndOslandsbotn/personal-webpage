---
name: hugo-check
description: Build the personal webpage and scan the result for broken links, missing titles, unlabelled images, placeholder text and heavy files. Use after changing the site or when a build fails.
---

# Build and check the site

From the repository root:

```bash
python3 .claude/skills/hugo-check/scripts/check_site.py
```

It builds into a temporary folder, so it leaves the repository alone. Exit codes:
0 no errors, 1 errors found, 2 the build could not run. Warnings do not fail it.

- It finds Hugo on `PATH`, or at the path in `HUGO_BIN`. CI uses 0.119.0; the
  script warns when the local version differs.
- If Hugo is missing, do not install it yourself. Report that the build was not
  run, and carry on with checks that only need the source.
- It does not open external links, run JavaScript or render CSS. A clean result
  does not mean the page looks right.

To look at the site, Andreas runs `./build-local.sh` and opens
http://localhost:1313. It keeps running, so do not start it as a check.

## When the build fails

Read the first error; later ones often follow from it. Common causes here: a front
matter value containing `: ` without quotes, a partial that uses `.` but was called
without a context, and template functions newer than 0.119.0.
