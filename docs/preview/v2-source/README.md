# SampGuard Preview v2 — source

Single-file interactive preview (demo data only, nothing is sent anywhere).

| File | What it is |
|---|---|
| part1.css | Styles: SampGuard gold/obsidian brand, 6 colour themes × dark/light, all components |
| part2.html | Page skeleton: animated logo loader, header, 5 views |
| part3.js | Icons, official social logos, SampGuard shield, theme system, toasts, modal, confetti |
| part4.js | Demo data (apps, field library, forms, login methods, roles, admins, users) + Home, Sign up, Sign in, Welcome, Super Workspace |
| part5.js | Admin Console modules, approvals, router |
| part7.js | Companies: per-company people, every sign-in (IP, location, device), sessions, app access, security rules, audit trail, reports; per-person manage menu |
| part6.js | Application Connections & Integration Manager: registry, 9-step wizard (Basic/Advanced/Developer), per-app config (13 sections), tests, monitoring & logs, integration plan, developer kit |
| assets.json | Embedded original app logos (from the Frequent Research site), Fluent 3D emoji (MIT), Manrope + Bricolage Grotesque fonts |
| build.mjs | `node build.mjs` → SampGuard-Preview-v2.html |

Build: Node 18+, no npm packages needed: `node build.mjs`
