# Official Website Implementation Approach and Local Deployment Guide

> Research target: upstream NexBox official website cluster (nexbox.cn / nexbox.top / docs.nexbox.top / df.nexbox.top)
> Research method: live page scraping + response header analysis + DNS resolution + asset fingerprinting
> Research date: 2026-12-01
> Applicable goal: build a self-hosted official website for FatFish, first validating on a small local scale, then transitioning smoothly to an official release

---

## 1. Research Conclusions at a Glance

The upstream official website is not a single unified framework, but rather **three independent sites running side by side on the same nginx instance + one form page**:

| Site | Form | Tech stack | Scale (measured) |
| --- | --- | --- | --- |
| `nexbox.cn` (including `www`, `nexbox.top`) | Hand-written static multi-page site (MPA) | Vanilla HTML + CSS + vanilla JS, no build tooling | Homepage 31.8 KB, styles 33.4 KB, inline JS ≈3 KB, 23 images, 11 sections |
| `docs.nexbox.top` | Documentation site | **VitePress v1.6.4** (Markdown-driven) | 9 documentation pages, hashed artifacts under `/assets/` |
| `df.nexbox.top` | Data platform (loadout codes) | Vanilla HTML/CSS/JS + **Express** REST API | Page 7.4 KB, `app.2.js` 14 KB, 5 groups of endpoints |
| `nexbox.top/feedback/` | Feedback form page | Vanilla HTML + inline JS → `POST /api/feedback` | 18.6 KB |

Infrastructure characteristics:

- All domains resolve to **the same A record**, no CDN, no edge functions
- `Server: nginx` (version number hidden), static files served directly + `/api` reverse-proxied to Express
- HTTP → HTTPS 301; `Strict-Transport-Security: max-age=31536000`
- gzip enabled; CSS cached for 12 hours; HTML relies on `ETag` / `Last-Modified`
- The footer carries an **ICP filing number (鲁ICP备2026027072号-2, i.e. Shandong ICP filing No. 2026027072-2)**, indicating the host is located in mainland China

---

## 2. Site Panorama

```
139.196.200.86  (Alibaba Cloud East China, single machine)
└─ nginx
   ├─ nexbox.cn / www.nexbox.cn / nexbox.top      → static directory A (marketing site)
   │   ├─ /                    homepage
   │   ├─ /download.html       download page
   │   ├─ /changelog.html      changelog (91.6 KB, 759 list items)
   │   ├─ /muliu.html          author page
   │   ├─ /feedback/           issue feedback form
   │   ├─ /sitemap.xml         4 URLs
   │   └─ /api/feedback        → reverse-proxied to Express
   ├─ docs.nexbox.top                              → static directory B (VitePress output)
   │   └─ /download|filter|music|optimize|power-plan/*.html
   └─ df.nexbox.top                                → static directory C + API
       ├─ /                    loadout code list
       ├─ /admin.html          admin console (currently directly reachable from the public internet)
       └─ /api/*              → reverse-proxied to Express (same backend process or another process on the same machine)
```

---

## 3. Site-by-Site Breakdown

### 3.1 Main site `nexbox.cn`: hand-written static MPA

**Evidence for the determination**

- The entry page references only one stylesheet, `styles.index.css?v=57`, and has **no externally linked JS files at all**
- The entire page contains only 4 inline `<script>` blocks, totaling about 2,953 characters
- No framework fingerprints such as `_next`, `/assets/`, `vite`, `react`, `vue`, `modulepreload`
- Assets use the query string `?v=57` for manual versioning, a typical "no build tooling" approach

**Page structure (homepage)**

| Section | Content |
| --- | --- |
| Animated aurora background | `.aurora` decorative layer, pure CSS animation |
| Top navigation | Home / Download / Changelog / Issue Feedback / Documentation (the latter two are cross-origin) |
| Hero | Product name, tagline, primary CTA (download) |
| Why choose FatFish | Four selling-point cards |
| Real-time hardware monitoring | Screenshot + metric descriptions |
| Deep system optimization | Overview of optimization items |
| Built-in toolset | Tool matrix |
| Display enhancement and game assistance | Filters / crosshair / overlay panel |
| Music player | Player screenshot and features |
| Steam library management | Feature description |
| Recommended third-party tools | External tool cards |
| More thoughtful features | Supplementary capability list |
| Special thanks | Partners and contributors |
| Footer | ICP filing number, copyright, external links |

**Interaction implementation (all vanilla JS)**

1. Theme switching: `localStorage['nexbox-theme']` + `prefers-color-scheme`, adding `.dark` to `<html>` before the first frame
2. `history.scrollRestoration = 'manual'` + forced scroll to top, preventing nav state corruption after refresh
3. Scroll reveal: `html.js` class + IntersectionObserver controlling entrance animations
4. Mobile drawer menu (`#drawer`)
5. Navigation "full-width / pill" form switching (based on scroll position)

**The cost of a multi-page site**: `download.html`, `changelog.html`, and `muliu.html` each duplicate a copy of `<head>`, navigation, and footer. The changelog is a 72 KB static HTML file (759 `<li>` elements), which must be edited by hand or generated by a script on every release.

### 3.2 Documentation site `docs.nexbox.top`: VitePress

**Evidence for the determination**

- `<meta name="generator" content="VitePress v1.6.4">`
- `/assets/app.*.js`, `/assets/chunks/{theme,framework}.*.js`, `/assets/index.md.*.lean.js`
- `vitepress-theme-appearance`, `vp-icons.css`, Inter font preloading

**Page inventory (measured as reachable)**

```
/download/how-to-download.html
/download/faq.html
/download/antivirus.html
/filter/faq.html
/music/faq.html
/optimize/guide.html
/optimize/faq.html
/power-plan/guide.html
/power-plan/faq.html
```

The structure is "one directory per feature, with guide / faq under each directory". The build output is static files with hashes, which can be served directly by nginx.

**Missing items**: both `/robots.txt` and `/sitemap.xml` return 404, so SEO is incomplete.

### 3.3 Data platform `df.nexbox.top`: static frontend + Express API

**Frontend**: `style.2.css` + `app.2.js?v=2` (14 KB, vanilla JS), left sidebar navigation + search box + card list, with `/admin.html` as the admin page.

**API (measured)**

| Method | Path | Purpose | Response shape |
| --- | --- | --- | --- |
| GET | `/api/categories` | Weapon categories | `[{id,name,icon,sort_order,loadout_count}]` |
| GET | `/api/loadouts?page&pageSize&...` | Paginated loadout code list | `{data:[],total,page,totalPages}` |
| GET | `/api/weapons/{categoryId}` | Weapons under a category | Array |
| POST | `/api/loadouts/{id}/like` | Like | JSON |
| POST | `/api/loadouts/{id}/report` | Report | JSON |
| POST | `/api/feedback` | Feedback submission (main site form) | JSON |

Record fields include `id / category_id / weapon_name / code / description / cost / author / likes / status / created_at / reported`; `status: "approved"` indicates there is a **review workflow**.

**Backend determination**: the response header `X-Powered-By: Express`, `Content-Type: application/json; charset=utf-8`, and snake_case fields suggest Express + MySQL (needs to be confirmed by logging into the backend; this is a high-confidence inference).

**Risk points**: `/admin.html` returns 200 directly from the public internet (8.9 KB), so the admin entry point has no access control; `X-Powered-By` exposes the framework.

### 3.4 Feedback page `nexbox.top/feedback/`

A standalone static page (18.6 KB); the form has `onsubmit="return false"` and submits via inline JS `fetch('/api/feedback')`, sharing the same nginx and backend as the main site.

---

## 4. Tech Stack Determination Summary

| Layer | Upstream choice | Evidence for determination |
| --- | --- | --- |
| Static site | Vanilla HTML/CSS/JS, no build | No external JS, single CSS, `?v=57` |
| Documentation | VitePress 1.6.4 | generator meta + artifact fingerprints |
| API | Express (Node.js) | `X-Powered-By: Express` |
| Database | Inferred MySQL/MariaDB | Pagination + snake_case + review fields; not directly exposed |
| Web server | nginx | `Server: nginx`, HTTP/1.1, direct static serving |
| Process management | Inferred systemd / pm2 | Common practice for single-machine deployment, not verified |
| Certificate | Standard DV certificate (issuer not obtained) | TLS working normally, HSTS 1 year |
| Build pipeline | No CI artifact fingerprints observed; inferred "local build + manual upload" | Static filenames have no content hash (main site); documentation site has hashes |
| CDN | None | No `CF-RAY` / `X-Cache` / `X-Vercel-Id` or similar headers |

---

## 5. Reconstruction of the Deployment and Release Process

### 5.1 Domains and Resolution

| Record | Value | Description |
| --- | --- | --- |
| `nexbox.cn` A | 139.196.200.86 | Main site |
| `www.nexbox.cn` | Same as above | Same content as the main domain |
| `nexbox.top` A | Same as above | Backup main domain, `/feedback` lives here |
| `docs.nexbox.top` A | Same as above | Documentation site |
| `df.nexbox.top` A | Same as above | Data platform |

A single IP hosts all sites, with nginx routing by `server_name`. **No CDN, no load balancing, no disaster recovery**.

### 5.2 HTTPS and Response Strategy (measured headers)

```
HTTP/1.1 200 OK
Server: nginx
Strict-Transport-Security: max-age=31536000
ETag / Last-Modified
Vary: Accept-Encoding
Content-Encoding: gzip
```

- `http://` → `301 https://`
- CSS: `Cache-Control: max-age=43200` (12 hours)
- HTML: no explicit `Cache-Control`, relies on `ETag` conditional caching
- Compression: gzip (brotli not confirmed)
- No evidence of HTTP/2 observed (the local curl does not support h2, needs re-verification with a browser)

### 5.3 Release Process (inferred)

```
Write HTML/Markdown locally
  → Main site: edit static files directly (bump the ?v= version number)
  → Documentation: vitepress build generates dist
  → Upload to the corresponding server directory (scp / SFTP / control panel)
  → nginx needs no reload (static files)
  → After release, manually update changelog.html and download.html
```

**Problems**: no versioned directories, no atomic switch, no rollback mechanism; main-site assets have no content hash, so cache invalidation depends on manually changing `?v=`.

---

## 6. Replication Plan for FatFish

> **Compliance prerequisite**: replicate only the **structure and interaction patterns**; do not copy upstream copy text, screenshots, logos, ICP filing numbers, or color assets. All content must be written independently or licensed.

### 6.1 Technology Selection Recommendations

| Module | Upstream approach | Recommended approach | Rationale |
| --- | --- | --- | --- |
| Marketing site | Hand-written MPA | **Astro** (recommended) or keep the vanilla MPA | Astro outputs pure static with no runtime JS, and reuses components to avoid four copies of head/footer; vanilla can also be kept to lower the learning curve |
| Documentation site | VitePress | **VitePress** (same) | Lowest migration cost, Markdown can be reused directly |
| API | Express | **Express + SQLite (local) / PostgreSQL (production)** | Zero dependencies locally, smooth database swap in production |
| Reverse proxy | nginx | nginx (Caddy can substitute locally) | Consistent with production, reusable configuration |
| Local orchestration | — | Docker Compose (optional) | Start the full stack with one command, convenient for small-scale testing |

**Minimal viable combination (recommended)**: `Astro static site + VitePress docs + Express API + SQLite + nginx`.

### 6.2 Recommended Directory Structure

```
website/
├── marketing/                 # Marketing site (Astro or vanilla)
│   ├── src/pages/
│   │   ├── index.astro
│   │   ├── download.astro
│   │   ├── changelog.astro
│   │   └── feedback.astro
│   ├── src/components/        # Header / Footer / Section / Card
│   ├── src/styles/
│   └── public/                # favicon, screenshots, robots.txt, sitemap.xml
├── docs/                      # VitePress
│   ├── .vitepress/config.mts
│   └── guide/ faq/ ...
├── server/                    # Express API
│   ├── src/index.js
│   ├── src/db.js              # SQLite (local)
│   ├── src/routes/*.js
│   └── data/app.db
├── deploy/
│   ├── nginx.local.conf
│   ├── nginx.prod.conf
│   ├── docker-compose.yml
│   └── release.sh
└── package.json               # workspaces unified scripts
```

### 6.3 Page and Module Inventory (replicated version)

| Page | Required modules | Acceptance criteria |
| --- | --- | --- |
| Homepage | Hero, selling-point cards, feature sections (monitoring/optimization/tools/display/music), third-party recommendations, footer | Mobile drawer, theme switching, scroll entrance, Lighthouse ≥ 90 |
| Download page | Version number, system requirements, download button, checksum, link to release notes | Button points to your own release channel; no upstream links |
| Changelog | Version grouping, dates, item list | Generated from Markdown/JSON, not hand-written HTML |
| Feedback page | Type selection, description, contact info, submission state | Frontend validation + backend rate limiting + duplicate-submission prevention |
| Documentation site | Quick start, download and install, feature guide, FAQ | Sidebar grouping, site search, `sitemap.xml` |
| Data platform (optional) | Categories, list, detail, like, report, admin review | Admin must be authenticated; endpoint rate limiting |

### 6.4 Data Model (local SQLite version)

```sql
CREATE TABLE categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  sort_order INTEGER DEFAULT 0
);

CREATE TABLE items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id INTEGER NOT NULL REFERENCES categories(id),
  title TEXT NOT NULL,
  code TEXT NOT NULL,
  description TEXT DEFAULT '',
  author TEXT DEFAULT '',
  likes INTEGER DEFAULT 0,
  status TEXT DEFAULT 'pending',      -- pending / approved / rejected
  reported INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE feedback (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  type TEXT NOT NULL,
  content TEXT NOT NULL,
  contact TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
```

### 6.5 API Contract (same shape as upstream, for easy client reuse)

| Method | Path | Description |
| --- | --- | --- |
| GET | `/api/categories` | Category list |
| GET | `/api/items?page=1&pageSize=20&category=&q=` | Paginated list, returns `{data,total,page,totalPages}` |
| GET | `/api/items/:id` | Detail |
| POST | `/api/items/:id/like` | Like (deduplicated by IP/fingerprint) |
| POST | `/api/items/:id/report` | Report |
| POST | `/api/feedback` | Feedback submission |
| POST | `/api/admin/items/:id/review` | Review (requires authentication) |

---

## 7. Implementation Steps for Small-Scale Local Testing

The three modes are ordered from simple to complex; it is recommended to do A first, then B, and use C for delivery demos.

### 7.1 Mode A: Direct port access (fastest, up and running within 30 minutes)

```bash
# 1. Marketing site (the vanilla solution can use any static server directly)
npx serve website/marketing/dist -l 8080

# 2. Documentation site
cd website/docs && npm install && npx vitepress dev --port 5173

# 3. API
cd website/server && npm install && node src/index.js   # http://127.0.0.1:3000

# 4. Frontend integration: point the API in marketing/docs requests to http://127.0.0.1:3000
```

Acceptance: homepage opens, theme switching works, feedback can be written into SQLite, no dead links in the documentation sidebar.

### 7.2 Mode B: Domain-level integration (closer to production, recommended for small-scale testing)

Goal: access via `fatfish.local` and verify production behaviors such as cookies, cross-subdomain, 301, HSTS, and path proxying.

**1) Bind hosts**

```powershell
# Run as administrator
Add-Content C:\Windows\System32\drivers\etc\hosts "127.0.0.1 fatfish.local"
Add-Content C:\Windows\System32\drivers\etc\hosts "127.0.0.1 docs.fatfish.local"
Add-Content C:\Windows\System32\drivers\etc\hosts "127.0.0.1 api.fatfish.local"
```

**2) Local HTTPS certificate (to avoid browser "not secure" interference)**

```powershell
choco install mkcert -y        # or scoop install mkcert
mkcert -install
mkcert fatfish.local docs.fatfish.local api.fatfish.local
# Generates *.pem files; place them in deploy/certs/
```

**3) Local nginx configuration (`deploy/nginx.local.conf`)**

```nginx
worker_processes 1;
events { worker_connections 1024; }

http {
  include       mime.types;
  default_type  application/octet-stream;
  sendfile      on;
  gzip          on;
  gzip_types    text/css application/javascript application/json image/svg+xml;

  # Main site
  server {
    listen 443 ssl;
    server_name fatfish.local;
    ssl_certificate     certs/fatfish.local.pem;
    ssl_certificate_key certs/fatfish.local-key.pem;

    root  ../marketing/dist;
    index index.html;

    location / { try_files $uri $uri/ /index.html; }

    location /api/ {
      proxy_pass http://127.0.0.1:3000;
      proxy_set_header Host $host;
      proxy_set_header X-Real-IP $remote_addr;
    }
  }

  # Documentation site
  server {
    listen 443 ssl;
    server_name docs.fatfish.local;
    ssl_certificate     certs/fatfish.local.pem;
    ssl_certificate_key certs/fatfish.local-key.pem;
    root  ../docs/.vitepress/dist;
    index index.html;
    location / { try_files $uri $uri/ /index.html; }
  }

  # HTTP redirect
  server {
    listen 80;
    server_name fatfish.local docs.fatfish.local;
    return 301 https://$host$request_uri;
  }
}
```

```bash
nginx -p $(pwd)/deploy -c nginx.local.conf -t   # validate
nginx -p $(pwd)/deploy -c nginx.local.conf        # start
```

> If you do not want to install nginx, Caddy can substitute: `caddy file-server --root website/marketing/dist --domain fatfish.local`, which issues a local certificate automatically.

**4) Verification checklist**

- [ ] `https://fatfish.local` opens normally, with no certificate warning
- [ ] `http://fatfish.local` 301-redirects to https
- [ ] `https://docs.fatfish.local` documentation is readable, sidebar/search working
- [ ] `POST /api/feedback` returns 200, and SQLite has the record
- [ ] Static pages remain accessible after disconnecting the network (local-first)
- [ ] No horizontal scrolling on narrow mobile screens

### 7.3 Mode C: One-command Docker Compose (delivery/demo)

```yaml
# deploy/docker-compose.yml
services:
  api:
    build: ../server
    environment:
      - PORT=3000
      - DB_PATH=/data/app.db
    volumes:
      - ../server/data:/data
    expose: ["3000"]

  web:
    image: nginx:alpine
    ports: ["8080:80"]
    volumes:
      - ../marketing/dist:/usr/share/nginx/html:ro
      - ../docs/.vitepress/dist:/usr/share/nginx/docs:ro
      - ./nginx.docker.conf:/etc/nginx/conf.d/default.conf:ro
    depends_on: [api]
```

```bash
cd deploy && docker compose up -d --build
# Visit http://127.0.0.1:8080
```

### 7.4 Minimal Dataset for Local Testing

| Table | Recommended row count | Description |
| --- | --- | --- |
| categories | 4–6 | Cover empty icons and differing sort orders |
| items | 20–50 | Include all three states: approved / pending / reported |
| feedback | 5 | Include overly long text, special characters, and empty contact info |

---

## 8. Transition to Official Release

### 8.1 Domain and ICP Filing

| Step | Description |
| --- | --- |
| Register domain | Consistent with the brand; recommend also protecting `.cn` / `.com` |
| ICP filing | **Mandatory** when the host is in mainland China; the filing entity must match the website content; the cycle is usually 1–3 weeks |
| Public security filing | Complete within 30 days after the ICP filing is approved (for interactive sites) |
| DNS | A record for the main site, CNAME/A for docs, API subdomain; use a short TTL first (600s) to ease switching |
| Footer | The filing number must link to `https://beian.miit.gov.cn/` |

> If you skip ICP filing: the host must be placed outside mainland China (e.g. Cloudflare Pages + overseas VPS), but domestic access quality will degrade.

### 8.2 Server and nginx

- A single-machine setup consistent with upstream is enough to start: 1 × 2C4G cloud server + nginx + Node process
- Separate directories per site: `/srv/www/marketing`, `/srv/www/docs`, `/srv/api`
- Run Express under `pm2` or `systemd`, listening only on `127.0.0.1:3000`
- nginx exposes only 80/443; `/api` is reverse-proxied; the static directory `root` points to the versioned directory
- Security baseline:
  - `server_tokens off;` to hide the nginx version
  - Disable `X-Powered-By` in Express (`app.disable('x-powered-by')`)
  - Add Basic Auth or an IP allowlist to `/admin`, **do not leave it exposed on the public internet like upstream**
  - Endpoint rate limiting (`express-rate-limit`) + input length validation
  - Escape uploaded/feedback content to avoid XSS

### 8.3 Versioned Releases and Rollback (closing upstream gaps)

```bash
# Server directories
/srv/www/marketing/releases/2026-12-01-1/
/srv/www/marketing/current -> releases/2026-12-01-1   # symlink

# Release script (run locally)
npm run build:all
rsync -az --delete marketing/dist/ server:/srv/www/marketing/releases/$TS/
ssh server "ln -sfn /srv/www/marketing/releases/$TS /srv/www/marketing/current"

# Rollback
ssh server "ln -sfn /srv/www/marketing/releases/<previous> /srv/www/marketing/current"
```

Static asset filenames carry a content hash (Astro/Vite default), and set:

```nginx
location ~* \.(js|css|woff2|png|webp|svg)$ {
  expires 1y;
  add_header Cache-Control "public, immutable";
}
location = /index.html { add_header Cache-Control "no-cache"; }
```

### 8.4 CI/CD (optional, but recommended)

```yaml
# .github/workflows/site.yml (or the equivalent on GitCode/Gitee)
name: Deploy Site
on:
  push:
    branches: [main]
    paths: ["website/**"]
jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: "22" }
      - run: npm ci
      - run: npm run build:all
      - name: Upload
        run: rsync -az --delete website/marketing/dist/ "${{ secrets.SSH_USER }}@${{ secrets.SSH_HOST }}:/srv/www/marketing/releases/${{ github.sha }}/"
      - name: Switch
        run: ssh "${{ secrets.SSH_USER }}@${{ secrets.SSH_HOST }}" "ln -sfn /srv/www/marketing/releases/${{ github.sha }} /srv/www/marketing/current"
```

### 8.5 Monitoring and Acceptance

- Availability: Uptime Kuma / Alibaba Cloud site monitoring, 1-minute granularity
- Errors: nginx `error.log` + Express structured logging
- Performance: Lighthouse mobile ≥ 90; first screen < 2s (domestic)
- Backup: daily backup of SQLite/MySQL and static versioned directories, retained for 7 days

---

## 9. Compliance and Security Considerations

| # | Item | Description |
| --- | --- | --- |
| 1 | **Do not copy upstream content** | Copy text, screenshots, logos, color schemes, and ICP filing numbers are all protected by copyright/trademark; only borrow the structure |
| 2 | **Independent filing entity** | Cannot reuse `鲁ICP备2026027072号-2`; file under your own entity |
| 3 | **Admin must be authenticated** | Upstream's publicly reachable `/admin.html` is a counter-example |
| 4 | **Hide framework fingerprints** | Disable `X-Powered-By` and `server_tokens` |
| 5 | **Endpoint rate limiting and validation** | Like/report/feedback are typical abuse entry points |
| 6 | **Data compliance** | If contact information is collected in feedback, declare its purpose and retention period on the page |
| 7 | **Third-party links** | Downloads, docs, and feedback should point to your own domain, avoiding channeling traffic to upstream |
| 8 | **License consistency** | If the website code is open-sourced with the main repository, it must be AGPL-3.0 compatible; a standalone repository may choose its own license |

---

## 10. Appendix: Key Measured Upstream Data

| Item | Value |
| --- | --- |
| Homepage HTML | 31,778 bytes; 10 `<h2>` content sections; 23 images; 4 inline JS blocks |
| Homepage CSS | 33,388 bytes, `styles.index.css?v=57` |
| Changelog | 91,599 bytes; 759 `<li>` elements; no `h2/h3` |
| Download page | 9,703 bytes |
| Author page | 11,129 bytes; 9 images |
| Documentation site | VitePress v1.6.4; 9 content pages; no robots/sitemap |
| Data platform | Page 7,351 bytes; `app.2.js` 14,094 characters; 5 groups of APIs |
| Feedback page | 18,643 bytes; `POST /api/feedback` |
| Server | nginx; HTTP/1.1; gzip; HSTS 31536000 |
| Resolution | All domains → 139.196.200.86 (single machine, no CDN) |
