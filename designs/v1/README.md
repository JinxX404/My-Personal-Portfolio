# v1 — Editorial redesign

First editorial redesign of the portfolio. Violet accent (`#4B3BDB`, `#8B7BFF` in the dark theme). English and Arabic pages: home, about, projects, and the Mostashar case study.

Static design reference. These files sit outside `src/` and `public/`, so the Vite build leaves them alone.

## Open it

From this folder, open `index.html` in a browser. Other English pages are `about.html`, `projects.html`, and `case-mostashar.html`. Arabic pages are in `ar/` (`ar/index.html` and the same set of pages).

A small static server works too:

```bash
python3 -m http.server 8080
```

Then visit `http://localhost:8080/`.

It is also live at [https://mockup.moatazz.site/v1/](https://mockup.moatazz.site/v1/) (Arabic: [https://mockup.moatazz.site/v1/ar/](https://mockup.moatazz.site/v1/ar/)).

Screenshots are in `img/` and the pages already point at them.

## Source

`source/` explains where this mockup came from. The generator that built these pages was not in the archive.
