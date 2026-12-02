# Style A — Split index

Split index with a sticky side column. The column holds the name, a short intro, section links, and contact links. Work scrolls beside it as rows with a small screenshot. Accent is blue (`#2F55D4`, `#8EA6FF` in the dark theme). CSS is inline in the page. English and Arabic are each a single `index.html`.

Static design reference. These files sit outside `src/` and `public/`, so the Vite build leaves them alone.

## Open it

From this folder, open `index.html` for English and `ar/index.html` for Arabic.

```bash
python3 -m http.server 8080
```

It is also live at [https://mockup.moatazz.site/style-a/](https://mockup.moatazz.site/style-a/) (Arabic: [https://mockup.moatazz.site/ar/style-a/](https://mockup.moatazz.site/ar/style-a/)).

The language switch stays inside this folder. "All options" opens the published picker at [https://mockup.moatazz.site/styles/](https://mockup.moatazz.site/styles/). Project rows and the Mostashar case study open the published v2 pages at [https://mockup.moatazz.site/projects.html](https://mockup.moatazz.site/projects.html) and [https://mockup.moatazz.site/case-mostashar.html](https://mockup.moatazz.site/case-mostashar.html). Those pages belong to the v2 mockup.

## Images

Screenshots for this mockup are in `img/`. English pages load `img/<file>`. Arabic pages load `../img/<file>`.


## Source

`source/build3.py` writes this page (`style_a`). It execs the top of `source/build2.py` for shared copy and project data, and that file in turn execs `build.py`, which was not in the archive. The scripts are here for reference and will not run as-is.
