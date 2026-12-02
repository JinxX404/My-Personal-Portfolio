# v2 — Personal portfolio

Plain personal portfolio. English and Arabic pages: home, about, projects, contact, and the Mostashar case study. Layout is calmer than v1. Pages load `styles.css`, `v2.css`, and `app.js` from this folder.

Static design reference. These files sit outside `src/` and `public/`, so the Vite build leaves them alone.

## Open it

From this folder, open `index.html`. The other English pages sit next to it. Arabic pages are in `ar/` (start at `ar/index.html`).

```bash
python3 -m http.server 8080
```

It is also live at [https://mockup.moatazz.site/](https://mockup.moatazz.site/) (Arabic: [https://mockup.moatazz.site/ar/](https://mockup.moatazz.site/ar/)). The same paths exist for `about.html`, `projects.html`, `contact.html`, and `case-mostashar.html`.

The draft banner links to v1 at [https://mockup.moatazz.site/v1/](https://mockup.moatazz.site/v1/), so that link still resolves when this folder is opened on its own.

## Images

Screenshots for this mockup are in `img/`. English pages load `img/<file>`. Arabic pages load `../img/<file>`.


## Source

`source/build2.py` generates these pages. `source/case2_part.py` is the Mostashar case-study fragment (the same function is also inlined in `build2.py`). Both expect a `build.py` next to them for the shared project data. That file was not in the archive, so the scripts are here for reference and will not run as-is.
