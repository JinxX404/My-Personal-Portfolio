# Style B — Big type

Big type with an orange accent (`#E8471C`, `#FF6A3D` in the dark theme). The name fills the first screen in a heavy condensed face. Projects are a numbered list of large titles, and a screenshot follows the cursor on hover. CSS is inline. English and Arabic are each a single `index.html`.

Static design reference. These files sit outside `src/` and `public/`, so the Vite build leaves them alone.

## Open it

From this folder, open `index.html` for English and `ar/index.html` for Arabic.

```bash
python3 -m http.server 8080
```

It is also live at [https://mockup.moatazz.site/style-b/](https://mockup.moatazz.site/style-b/) (Arabic: [https://mockup.moatazz.site/ar/style-b/](https://mockup.moatazz.site/ar/style-b/)).

The language switch stays inside this folder. "All options" opens the published picker at [https://mockup.moatazz.site/styles/](https://mockup.moatazz.site/styles/). Project rows and the Mostashar case study open the published v2 pages at [https://mockup.moatazz.site/projects.html](https://mockup.moatazz.site/projects.html) and [https://mockup.moatazz.site/case-mostashar.html](https://mockup.moatazz.site/case-mostashar.html). Those pages belong to the v2 mockup.

## Images

The shared `site2/img/` directory was left out of the archive. Screenshot paths are rewritten so they are relative to this folder (`img/...` on the English page, `../img/...` on the Arabic page). Place the files there and they load. The HTML does not use Supabase storage URLs. The same filenames ship inside the v1 mockup's `img/` folder.

## Source

`source/build3.py` writes this page (`style_b`). It execs the top of `source/build2.py` for shared copy and project data, and that file in turn execs `build.py`, which was not in the archive. The scripts are here for reference and will not run as-is.
