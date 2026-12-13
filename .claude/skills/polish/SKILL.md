---
name: polish
description: Run a full polish round on the personal webpage with the agent team. The reviewer audits, the specialists fix, and the reviewer checks again. Use when Andreas asks for a polish round or types /polish, optionally with a focus area.
argument-hint: "[focus area, e.g. accessibility]"
---

# Polish round

Focus: $ARGUMENTS (if empty, the whole site)

You are the lead. Running this skill is Andreas's go-ahead to use the team.

1. **Audit.** Note `git status` so existing changes are not confused with yours.
   Have `site-reviewer` audit the site within the focus.
2. **Choose.** Take everything marked Broken and the Should fix items that are
   clear and contained, about ten at most. Set aside anything that needs a fact, a
   matter of taste, a deletion or a replaced original file, and ask Andreas about
   those together.
3. **Fix.** Give each agent its findings, its exact files and what "done" means.
   Run agents in parallel only when their files do not overlap. Partials are
   shared: let `content-editor` change wording after `hugo-developer` has finished
   with the markup.
4. **Re-check.** Have `site-reviewer` review the diff against the chosen findings.
   Send real problems back once. Report what is still open instead of looping.
5. **Report.** Say what was fixed and in which files, what was not verified, what
   Andreas should look at in the browser, and the open questions.

Leave the changes uncommitted.
