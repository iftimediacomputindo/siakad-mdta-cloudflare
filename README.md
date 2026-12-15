# SIAKAD MDTA — Cloudflare Edition

Baca `CLOUDFLARE-DEPLOY.md` sebelum deployment.

**Konfigurasi Cloudflare Pages:**
- Framework: None
- Root directory: `/`
- Build command: `npm run build`
- Build output: `dist`
- Production branch: `main`

**Bindings Production:**
- `GAS_WEB_APP_URL` (Variable)
- `NETLIFY_API_SECRET` (Secret; nama kompatibilitas backend GAS)

Pages Functions berada di folder root `functions/`. Jangan memindahkan folder ini ke `site/` atau `dist/`.
