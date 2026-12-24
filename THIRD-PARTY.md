# What El Mokh is built with

El Mokh's own code, the Mokh character and the logo: AGPL-3.0, see `LICENSE`.

**In this repository**

| What | Licence |
|---|---|
| Inter and Inter Tight fonts (`web/src/app/fonts/`) | SIL Open Font License 1.1, full text in `OFL.txt` beside them |

**Downloaded when you build it** (not in this repository; each package carries its own licence)

| What | Licence |
|---|---|
| Next.js, React, three.js, zod, pg, Anthropic SDK and most others | MIT |
| Drizzle ORM, TypeScript | Apache-2.0 |
| web-push | MPL-2.0 |
| lightningcss (only while building) | MPL-2.0 |
| caniuse-lite (browser data, only while building) | CC-BY-4.0 |
| sharp's libvips (comes with Next.js; removed from the finished app) | LGPL-3.0 |
| Node.js, Postgres, Caddy (official Docker images) | MIT, PostgreSQL License, Apache-2.0 |

For the full list: `npx license-checker --summary` after `npm install`.
