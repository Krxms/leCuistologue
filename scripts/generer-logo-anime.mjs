// Génère src/assets/intro/logo-anime.svg — logo animé de l'écran d'accueil (IntroLoader.astro), à partir de
// src/assets/navbar/logo.svg. Usage : node scripts/generer-logo-anime.mjs (à relancer si le logo change : les
// index de chemins ci-dessous sont ceux du logo actuel).
//
// Motion : les trajectoires ne sont pas des courbes d'animation génériques mais simulées ici, image par image
// (pétales portés par le vent sur une courbe, balancement qui s'amortit, retournement de la feuille, arrivée sur
// ressort ; chute du texte avec gravité, rebonds et écrasement à l'impact ; couverts et traits sur ressorts
// amortis), puis échantillonnées en images clés lues en linéaire. Le navigateur n'a plus qu'à interpoler des
// transformations composées (GPU) : fluide, sans JavaScript, sans bibliothèque. Le SVG est servi comme image
// (mis en cache, rien dans le HTML des pages).
import { readFileSync, writeFileSync } from "node:fs";

const src = readFileSync("src/assets/navbar/logo.svg", "utf8");
const paths = [...src.matchAll(/<path d="([^"]*)"([^>]*)\/>/g)].map((m) => {
  // Coordonnées arrondies à l'unité : 1 unité ≈ 0,2 px à l'affichage, écart invisible, fichier bien plus léger.
  const d = m[1].replace(/-?\d+\.\d+/g, (n) => String(Math.round(Number(n)))).replace(/ -/g, "-");
  const fill = m[2].match(/fill="([^"]*)"/)?.[1];
  const op = m[2].match(/fill-opacity="([^"]*)"/)?.[1];
  return `<path d="${d}" fill="${fill}"${op ? ` fill-opacity="${op}"` : ""}/>`;
});
const P = (...idx) => idx.map((i) => paths[i]).join("");
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, k) => a + k);
const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;
const pct = (n) => `${r1(n * 100)}%`;

/** Réponse indicielle d'un ressort amorti (0 → 1). zeta < 1 : léger dépassement puis stabilisation. */
const ressort = (t, omega, zeta) => {
  if (t <= 0) return 0;
  const wd = omega * Math.sqrt(1 - zeta * zeta);
  return 1 - Math.exp(-zeta * omega * t) * (Math.cos(wd * t) + ((zeta * omega) / wd) * Math.sin(wd * t));
};
const bezier = (p0, p1, p2, p3, s) => {
  const u = 1 - s;
  return p0 * u * u * u + 3 * p1 * u * u * s + 3 * p2 * u * s * s + p3 * s * s * s;
};
const lisse = (t) => t * t * (3 - 2 * t);

/** Images clés échantillonnées : fn(t en s) → déclarations CSS. Lues en linéaire, elles reproduisent la courbe. */
const echantillonner = (nom, duree, n, fn) => {
  let k = `@keyframes ${nom}{`;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * duree;
    k += `${pct(i / n)}{${fn(t, i / n)}}`;
  }
  return k + "}\n";
};

let css = "";

// ——— Pétales ———
// Un même tourbillon les amène tous (courbure dans le même sens de rotation) : ils viennent de loin (plus petits,
// effet de profondeur), décrivent une courbe, se balancent comme une feuille qui tombe (pendule amorti), se
// retournent sur leur nervure (rotation 3D simulée : largeur en cosinus + léger cisaillement de perspective),
// s'inclinent dans le sens de leur vitesse, puis se posent avec un petit frémissement.
// [classe, chemins, départ dx, dy, rotation de départ, amplitude du balancement, délai]
const petales = [
  ["p-centre", [19, 23], 120, -300, 30, 20, 0],
  ["p-bleu", [18, 25], -260, -250, -50, 24, 0.05],
  ["p-orange", [15, 24], 330, -170, 46, 22, 0.09],
  ["p-vert", [17, 22], -360, -40, -40, 26, 0.13],
  ["p-jaune", [20, 21], 380, 10, 34, 24, 0.17],
  ["p-petit", [16, 42], -320, -170, -62, 22, 0.21],
  ["p-rose", [14, 38, ...range(26, 37), 39, 40, 41], 300, -240, 56, 20, 0.24],
];
const DUREE_PETALE = 1.05;
const TOURBILLON = 0.42; // courbure commune (sens horaire)
for (const [cls, , dx, dy, rot, balance, delai] of petales) {
  const L = Math.hypot(dx, dy);
  const nx = -dy / L, ny = dx / L;
  const c1 = [dx * 0.5 + nx * L * TOURBILLON, dy * 0.5 + ny * L * TOURBILLON];
  const c2 = [dx * 0.1 + nx * L * TOURBILLON * 0.25, dy * 0.1 + ny * L * TOURBILLON * 0.25];
  const phase = (delai * 7.3) % 1;
  const pos = (t) => {
    const s = ressort(t, 7.4, 0.86);
    const sc = Math.min(s, 1), reste = 1 - sc;
    let x = bezier(dx, c1[0], c2[0], 0, sc), y = bezier(dy, c1[1], c2[1], 0, sc);
    const vent = Math.sin((t * 1.8 + phase) * Math.PI * 2) * balance * Math.pow(reste, 1.2);
    x += nx * vent; y += ny * vent;
    if (s > 1) { x -= dx * 0.05 * (s - 1) * 4; y -= dy * 0.05 * (s - 1) * 4; }
    return { x, y, s, reste };
  };
  css += `.${cls}{animation:${cls} ${DUREE_PETALE}s ${delai}s linear both}\n`;
  css += echantillonner(cls, DUREE_PETALE, 52, (t) => {
    const { x, y, s, reste } = pos(t);
    const p2 = pos(t + 0.01);
    const vx = (p2.x - x) / 0.01;
    // Inclinaison dans le sens du mouvement + pivot de départ qui se résorbe + frémissement à l'arrivée.
    const banc = Math.max(-22, Math.min(22, vx * 0.018)) * Math.pow(reste, 0.8);
    const fremit = s > 0.9 ? Math.exp(-(t - 0.55) * 7) * Math.sin((t - 0.55) * 22) * 3 * Math.sign(rot) : 0;
    const r = rot * Math.pow(reste, 1.2) + banc + fremit;
    // Retournement sur la nervure : angle qui décroît, rendu par la largeur (cosinus) et un cisaillement.
    const phi = (Math.PI * 1.15) * Math.pow(reste, 1.1) * Math.cos((t * 1.4 + phase) * Math.PI);
    const largeur = 0.18 + 0.82 * Math.abs(Math.cos(phi));
    const cis = Math.sin(phi) * 14 * reste;
    const profondeur = 0.72 + 0.28 * Math.min(1, s);
    const o = lisse(Math.min(1, t / 0.2));
    return `opacity:${r3(o)};translate:${r1(x)}px ${r1(y)}px;rotate:${r1(r)}deg;scale:${r3(profondeur * largeur)} ${r3(profondeur)};transform:skewY(${r1(cis)}deg)`;
  });
}

// ——— Assiette : les bords se dessinent du bas vers le sommet, en même temps que la fleur se forme. ———
css += `.assiette{animation:assiette .7s .22s cubic-bezier(.6,0,.2,1) both}
@keyframes assiette{from{clip-path:inset(100% 0 0 0)}to{clip-path:inset(0 0 0 0)}}\n`;
css += echantillonner("trait", 0.55, 20, (t) => {
  const s = ressort(t, 13, 0.62);
  return `opacity:${r3(lisse(Math.min(1, t / 0.18)))};scale:${r3(0.6 + 0.4 * s)}`;
});
css += `.traits path{transform-box:fill-box;transform-origin:center;animation:trait .55s linear both}\n`;

// ——— Couverts : pivotent sur eux-mêmes pour se mettre de face (3D simulée) en montant sur un ressort souple. ———
for (const [cls, sens, delai] of [["fourchette", -1, 0.4], ["couteau", 1, 0.48]]) {
  css += `.${cls}{animation:${cls} .85s ${delai}s linear both}\n`;
  css += echantillonner(cls, 0.85, 34, (t) => {
    const s = ressort(t, 9.5, 0.68);
    const tour = ressort(t, 8, 0.55); // rotation 3D autour de l'axe vertical : de profil à de face
    const largeur = Math.max(0.08, Math.cos((1 - tour) * Math.PI * 0.5));
    return `opacity:${r3(lisse(Math.min(1, t / 0.22)))};translate:0 ${r1(70 * (1 - s))}px;rotate:${r1(sens * 6 * (1 - s))}deg;scale:${r3(largeur)} 1`;
  });
}

// ——— Texte : apparaît juste sous la fleur (fondu bref), tombe de très peu et se pose — boum — avec un rebond
// amorti, étiré pendant la chute et écrasé à l'impact. ———
const chute = (hauteur, g, restitution, duree) => {
  const pas = 1 / 600, pts = [];
  let y = -hauteur, v = 0, t = 0, impact = -1, vImpact = 0;
  while (t <= duree + 1e-9) {
    const apres = impact >= 0 ? t - impact : -1;
    const ecrase = apres >= 0 ? Math.exp(-apres * 18) * Math.sin(Math.min(Math.PI, apres * 30)) * Math.min(0.08, vImpact / 9000) : 0;
    const etire = impact < 0 ? Math.min(0.035, v / 30000) : 0;
    pts.push({ t, y, d: ecrase - etire });
    v += g * pas; y += v * pas;
    if (y >= 0 && v > 0) { y = 0; vImpact = v; v = -v * restitution; impact = t; if (Math.abs(v) < 40) v = 0; }
    t += pas;
  }
  return (tt) => pts[Math.min(pts.length - 1, Math.round(tt / pas))];
};
for (const [cls, hauteur, delai, duree] of [["mot", 34, 0.92, 0.6], ["article", 26, 1.02, 0.55]]) {
  const f = chute(hauteur, 3000, 0.36, duree);
  css += `.${cls}{transform-box:fill-box;transform-origin:50% 100%;animation:${cls} ${duree}s ${delai}s linear both}\n`;
  css += echantillonner(cls, duree, 48, (t) => {
    const { y, d } = f(t);
    return `opacity:${r3(lisse(Math.min(1, t / 0.1)))};translate:0 ${r1(y)}px;scale:${r3(1 + d * 0.7)} ${r3(1 - d)}`;
  });
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-200 -260 1410 870" width="1410" height="870">
<style>
.petale,.fourchette,.couteau{transform-box:fill-box;transform-origin:50% 90%}
.fourchette,.couteau{transform-origin:50% 100%}
${css}</style>
<defs><clipPath id="sous-le-texte"><rect x="-400" y="-500" width="1810" height="890"/></clipPath></defs>
<g class="fourchette">${P(1, 3, 4, 5, 6, 7)}</g>
<g class="couteau">${P(2, 8, 9, 10, 11, 12)}</g>
<g clip-path="url(#sous-le-texte)">
<g class="assiette">${P(43, 44)}</g>
<g class="traits">${range(45, 63)
  .map((i, k) => paths[i].replace("<path ", `<path style="animation-delay:${r3(0.7 + k * 0.022)}s" `))
  .join("")}</g>
${petales.map(([cls, idx]) => `<g class="petale ${cls}">${P(...idx)}</g>`).join("\n")}
</g>
<g class="mot">${P(64)}</g>
<g class="article">${P(65)}</g>
</svg>
`;
writeFileSync("src/assets/intro/logo-anime.svg", svg);
console.log("logo-anime.svg :", (svg.length / 1024).toFixed(1), "Ko");
