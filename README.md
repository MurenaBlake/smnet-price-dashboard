# SMNET Price Monitor - the screens (React source)

The screens inside WordPress - **SMNET theo dõi giá**: Tổng quan, Thay đổi, Duyệt ghép cặp, Danh mục, Tự động and the
product page - are built from this folder. The plugin itself (PHP, REST API, automatic runs) is in `..\smnet-wp-local`;
the weekly price job is in `..\smnet-price-probe`.

```
frontend\
  src\main.jsx, App.jsx     start, menu, routes
  src\pages\*.jsx           one file per screen (Dashboard = Tổng quan, Auto = Tự động, ...)
  src\i18n.jsx              ALL on-screen text, Vietnamese and English (VI | EN switch)
  src\styles.css            SMNET's look: Inter font (bundled), navy #061629 / cyan #00AEEF, price blue #007EB8
  src\api.js, cache.js      talking to the plugin's REST API; the browser-side cache
  tests\cache.test.mjs      the cache's tests (node --test)
  vite.config.js            "npm run build:wp" writes into the plugin
```

## Change a screen

```bat
cd frontend
npm ci                      :: first time on a computer (fills node_modules, ~57 MB; not in git)
npm run build:wp            :: -> ..\..\smnet-wp-local\plugins\smnet-price-monitor\app\assets\app.js + app.css
node --test tests\cache.test.mjs
```

The Docker test shop mounts the plugin folder, so refresh the page and the new screens are there. For staging / live,
make the plugin zip (smnet-wp-local\README.md). `app.css` only changes when `styles.css` does - check its md5 after a
build that should not touch the look.

## History

Until 12 Nov 2026 this was a separate dashboard with a Spring Boot backend (Java) over prices.db. The screens and their
design moved into the WordPress plugin; the backend and its SQL tests were retired to `HELL\_archive\2026-11-12\` (the
SQL lives on in `smnet-price-probe\reference_sql\`, used by `tools\check_wp_api.py`).
