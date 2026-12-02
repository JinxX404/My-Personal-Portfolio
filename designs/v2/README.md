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

The shared `site2/img/` directory was left out of the archive. Pages still reference it:

- English pages: `img/<file>`
- Arabic pages: `../img/<file>`

Files the HTML asks for: `avatar.jpg`, `f2827b86-hero.jpg`, `2a6ea3f4-hero.jpg`, `34e9d75c-hero.jpg`, `b2ff9f67-hero.jpg`, `2d61ed77-hero.jpg`, `4009f7f9-hero.jpg`, `71d67c99-hero.jpg`, `b15d7e3b-hero.jpg`, `6fa1ad60-hero.jpg`, `1e0bbd91-hero.jpg`, `eb422442-hero.jpg`, and `mostashar-1.jpg` through `mostashar-9.jpg`. The same filenames ship inside the v1 mockup's `img/` folder. Drop them in `img/` here and the screenshots show up. The HTML does not use Supabase storage URLs.

## Source

`source/build2.py` generates these pages. `source/case2_part.py` is the Mostashar case-study fragment (the same function is also inlined in `build2.py`). Both expect a `build.py` next to them for the shared project data. That file was not in the archive, so the scripts are here for reference and will not run as-is.
