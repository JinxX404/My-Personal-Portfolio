# Style D — A, B, and C together

Combination of A, B, and C, with motion. The name arrives in big type, then a sticky side column stays put while the work scrolls beside it. Projects are a numbered list, with a filmstrip of further work and a draggable stack map in Skills. Accent is orange (`#E4471B`, `#FF6A3D` in the dark theme). CSS and motion are inline. English and Arabic are each a single `index.html`.

Static design reference. These files sit outside `src/` and `public/`, so the Vite build leaves them alone.

## Open it

From this folder, open `index.html` for English and `ar/index.html` for Arabic.

```bash
python3 -m http.server 8080
```

It is also live at [https://mockup.moatazz.site/style-d/](https://mockup.moatazz.site/style-d/) (Arabic: [https://mockup.moatazz.site/ar/style-d/](https://mockup.moatazz.site/ar/style-d/)).

The language switch stays inside this folder. "All options" opens the published picker at [https://mockup.moatazz.site/styles/](https://mockup.moatazz.site/styles/). Project rows and the Mostashar case study open the published v2 pages at [https://mockup.moatazz.site/projects.html](https://mockup.moatazz.site/projects.html) and [https://mockup.moatazz.site/case-mostashar.html](https://mockup.moatazz.site/case-mostashar.html). Those pages belong to the v2 mockup.

## Images

The shared `site2/img/` directory was left out of the archive. Screenshot paths are rewritten so they are relative to this folder (`img/...` on the English page, `../img/...` on the Arabic page). Place the files there and they load. The HTML does not use Supabase storage URLs. The same filenames ship inside the v1 mockup's `img/` folder.

## Source

`source/style_d_part.py` writes this page. It loads motion CSS and JS from `source/d_motion.py`, and pulls the stack-map script out of `source/build3.py`. `build3.py` execs `style_d_part.py` after it builds A, B, and C, and execs `source/build2.py` for shared data. `source/patch_d.py` is the one-off edit that turned an earlier `style_d_part.v1.py` into `style_d_part.py`; that earlier file was not in the archive. `build.py` (project data) was not included either, so these scripts are here for reference and will not run as-is.
