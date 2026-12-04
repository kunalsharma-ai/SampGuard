// Assembles the single-file preview: node build.mjs → SampGuard-Preview-v2.html
import fs from 'node:fs';
const rd = f => fs.readFileSync(new URL(f, import.meta.url), 'utf8');
const A = JSON.parse(rd('assets.json'));
const p3 = rd('part3.js');

// Evaluate only the pure helpers (icons + shield) to pre-render static markup.
const icons = p3.match(/const ICONS\s*=\s*\{[\s\S]*?\n\};/)[0];
const icFn = p3.match(/const ic = [^\n]*\n/)[0];
const shieldFn = p3.slice(p3.indexOf('let sgId'), p3.indexOf('\n}\n', p3.indexOf('function shield')) + 3);
const helpers = new Function(`${icons}\n${icFn}\n${shieldFn.replace('let sgId = 0', 'let sgId = 900')}\nreturn { ic, shield };`)();

let css = rd('part1.css').replace('__FONT_MANROPE__', A.fonts.manrope).replace('__FONT_BRICOLAGE__', A.fonts.bricolage);
let body = rd('part2.html')
  .replace(/__SHIELD_BIG__/g, () => helpers.shield(true))
  .replace(/__SHIELD_SMALL__/g, () => helpers.shield(false))
  .replace(/__I_(\w+)__/g, (_, n) => helpers.ic(n));

const favicon = 'data:image/svg+xml,' + encodeURIComponent(helpers.shield(false).replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));
const p5 = rd('part5.js'), cut = p5.indexOf('/* ═══════════ Router & start-up');
const js = `const ASSETS = ${JSON.stringify(A)};\n${p3}\n${rd('part4.js')}\n${p5.slice(0, cut)}\n${rd('part6.js')}\n${rd('part7.js')}\n${p5.slice(cut)}`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SampGuard — One login for every Sampledge tool | Interactive preview</title>
<meta name="description" content="Interactive preview of SampGuard by Sampledge: single sign-on, dynamic sign-up forms, flexible login methods, multi super-admin console and Super Workspace for every Frequent Research application.">
<meta name="robots" content="noindex, nofollow">
<meta name="theme-color" content="#060814">
<meta property="og:title" content="SampGuard — One login. Every tool.">
<meta property="og:description" content="Identity, SSO & access control for the Sampledge suite.">
<meta property="og:type" content="website">
<link rel="icon" href="${favicon}">
<style>${css}</style>
</head>
<body>
${body}
<script>
${js}
</script>
</body>
</html>`;
fs.writeFileSync(new URL('SampGuard-Preview-v2.html', import.meta.url), html);
console.log('built', (html.length / 1024).toFixed(0) + ' KB');
