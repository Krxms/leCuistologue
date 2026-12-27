/// <reference types="@cloudflare/workers-types" />

import { site } from "../src/lib/site-data";
import { REQUETES_WORDPRESS } from "../src/lib/requetes-wordpress";

interface Env {
  RESEND_API_KEY: string;
  TURNSTILE_SECRET_KEY: string;
  GOOGLE_PLACES_API_KEY: string;
  GOOGLE_PLACE_ID: string;
  /** URL du Deploy Hook Workers Builds (branche main) : déclenche un build sans commit. */
  DEPLOY_HOOK_URL: string;
  /** Dernier nombre d'avis connu, pour ne reconstruire que si ce nombre change. */
  AVIS_ETAT: KVNamespace;
  ASSETS: Fetcher;
}

/** Compte les avis Google (un seul appel Places, champ minimal). Null si l'appel échoue. */
async function nombreAvisGoogle(env: Env): Promise<number | null> {
  if (!env.GOOGLE_PLACES_API_KEY || !env.GOOGLE_PLACE_ID) return null;
  const res = await fetch(`https://places.googleapis.com/v1/places/${env.GOOGLE_PLACE_ID}?languageCode=fr`, {
    headers: {
      "X-Goog-Api-Key": env.GOOGLE_PLACES_API_KEY,
      "X-Goog-FieldMask": "userRatingCount",
    },
  });
  if (!res.ok) {
    console.error("[avis-cron] Places API :", res.status);
    return null;
  }
  const data = (await res.json()) as { userRatingCount?: number };
  return typeof data.userRatingCount === "number" ? data.userRatingCount : null;
}

/** Cron quotidien : relance un build seulement si le nombre d'avis a changé depuis le dernier contrôle. */
async function verifierNouveauxAvis(env: Env): Promise<void> {
  const actuel = await nombreAvisGoogle(env);
  if (actuel === null) return;

  const precedent = await env.AVIS_ETAT.get("total");
  if (precedent === null) {
    // Premier passage : on mémorise sans reconstruire (le site vient d'être construit).
    await env.AVIS_ETAT.put("total", String(actuel));
    return;
  }
  if (Number(precedent) === actuel) return;

  const res = await fetch(env.DEPLOY_HOOK_URL, { method: "POST" });
  if (!res.ok) {
    console.error("[avis-cron] Deploy hook refusé :", res.status);
    return;
  }
  await env.AVIS_ETAT.put("total", String(actuel));
  console.log(`[avis-cron] ${precedent} → ${actuel} avis : build déclenché.`);
}

/* ── Contenu WordPress : relance un build quand le propriétaire publie, modifie ou retire un contenu ── */

const WORDPRESS_GRAPHQL = "https://cms.lecuistologue.fr/graphql";
/** Doit correspondre à l'entrée de triggers.crons dans wrangler.json. */
const CRON_CONTENU = "*/15 * * * *";

/** Alerte : une liste (id + date de modification) par type de contenu. Elle change à chaque ajout, enregistrement,
    passage en brouillon ou suppression, et coûte une requête légère. Elle dit « quelque chose a été enregistré ». */
const SEGMENTS_WORDPRESS: Record<string, string> = {
  pages: `{ pages(first: 50) { nodes { id modified } } }`,
  formules: `{ formules(first: 50) { nodes { id modified } } }`,
  options: `{ options(first: 50) { nodes { id modified } } }`,
  prestations: `{ prestations(first: 100) { nodes { id modified } } }`,
  questions: `{ questions(first: 200) { nodes { id modified } } }`,
  articles: `{ posts(first: 200) { nodes { id modified } } }`,
};

/** Clés de l'état mémorisé (KV AVIS_ETAT). */
const ETAT_ALERTE = "wordpress";
const ETAT_CONTENU = "wordpress-contenu";
/** Présent quand l'alerte vient de changer : le passage suivant relit le contenu une fois de plus, même sans
    nouvelle alerte. WordPress enregistre parfois un contenu en deux temps (le texte, puis les champs ACF) dans la
    même seconde, donc sous la même date de modification : sans cette relecture, la seconde moitié passerait inaperçue. */
const ETAT_A_CONFIRMER = "wordpress-a-confirmer";

/** Lit WordPress en une requête. Null si WordPress est injoignable. */
async function lireWordPress(requete: string): Promise<{ data?: Record<string, unknown>; errors?: unknown[] } | null> {
  try {
    const res = await fetch(WORDPRESS_GRAPHQL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: requete }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    return (await res.json()) as { data?: Record<string, unknown>; errors?: unknown[] };
  } catch {
    return null;
  }
}

async function sha256(texte: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texte));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** « { racine(...) { ... } } » → « racine(...) { ... } », pour regrouper plusieurs requêtes en une. */
const sansAccolades = (requete: string) => requete.trim().slice(1, -1).trim();

const racine = (requete: string, defaut: string) => /^\{\s*(\w+)/.exec(requete)?.[1] ?? defaut;

/** Empreinte d'alerte, calculée depuis une réponse qui contient les segments. */
function empreinteAlerte(data: Record<string, unknown>): Promise<string> {
  const morceaux = Object.entries(SEGMENTS_WORDPRESS).map(([nom, requete]) => {
    const r = racine(requete, nom);
    return `${nom}:${JSON.stringify({ [r]: data[r] })}`;
  });
  return sha256(morceaux.join("|"));
}

/** Empreinte d'alerte seule (une requête légère). Null si WordPress est injoignable. */
async function empreinteWordPress(): Promise<string | null> {
  const segments = Object.entries(SEGMENTS_WORDPRESS);
  const tout = await lireWordPress(`{ ${segments.map(([, requete]) => sansAccolades(requete)).join(" ")} }`);
  if (tout === null) return null;
  if (!tout.errors?.length && tout.data) return empreinteAlerte(tout.data);

  // Un type de contenu manque dans WordPress : la requête groupée est refusée en bloc, on lit segment par segment.
  const morceaux: string[] = [];
  for (const [nom, requete] of segments) {
    const json = await lireWordPress(requete);
    if (json === null) return null;
    // Type de contenu pas encore créé dans WordPress : segment constant, sans effet.
    morceaux.push(`${nom}:${json.errors?.length ? "absent" : JSON.stringify(json.data)}`);
  }
  return sha256(morceaux.join("|"));
}

/**
 * Alerte + contenu, lus dans la même requête pour décrire le même instant.
 * Le contenu est celui que le build lit (mêmes requêtes, src/lib/requetes-wordpress.ts) : son empreinte ne change
 * que si quelque chose d'affiché sur le site a changé. Null si WordPress est injoignable ou si la requête est
 * refusée (champ absent de WordPress) : on s'en tient alors à l'alerte.
 */
async function instantaneWordPress(): Promise<{ alerte: string; contenu: string } | null> {
  const contenus = Object.entries(REQUETES_WORDPRESS);
  const requete = [
    ...Object.values(SEGMENTS_WORDPRESS).map(sansAccolades),
    ...contenus.map(([nom, r]) => `c_${nom}: ${sansAccolades(r)}`),
  ].join(" ");
  const tout = await lireWordPress(`{ ${requete} }`);
  if (!tout || tout.errors?.length || !tout.data) return null;
  const data = tout.data;
  return {
    alerte: await empreinteAlerte(data),
    contenu: await sha256(contenus.map(([nom]) => `${nom}:${JSON.stringify(data[`c_${nom}`])}`).join("|")),
  };
}

/** Lance le build. Faux si le déclencheur est absent ou refuse l'appel (rien n'est alors mémorisé : on réessaiera). */
async function lancerBuild(env: Env): Promise<boolean> {
  if (!env.DEPLOY_HOOK_URL) {
    console.error("[wp-cron] DEPLOY_HOOK_URL absent : build non déclenché.");
    return false;
  }
  const res = await fetch(env.DEPLOY_HOOK_URL, { method: "POST" });
  if (!res.ok) {
    console.error("[wp-cron] Deploy hook refusé :", res.status);
    return false;
  }
  return true;
}

/**
 * Vérification du contenu (gratuite). Appelée par le signal de WordPress à chaque enregistrement, et par le cron en
 * filet de sécurité. Deux temps :
 *  1. l'alerte (une requête légère) : rien n'a été enregistré depuis le dernier passage → on s'arrête là ;
 *  2. sinon le contenu : un build n'est lancé que si ce que le site affiche a changé. Un enregistrement sans
 *     changement (« Mettre à jour » cliqué pour rien) ne relance donc pas de build.
 */
async function verifierContenuWordPress(env: Env): Promise<void> {
  const alerte = await empreinteWordPress();
  if (alerte === null) return;

  const [alertePrecedente, contenuPrecedent, aConfirmer] = await Promise.all([
    env.AVIS_ETAT.get(ETAT_ALERTE),
    env.AVIS_ETAT.get(ETAT_CONTENU),
    env.AVIS_ETAT.get(ETAT_A_CONFIRMER),
  ]);
  // Rien d'enregistré dans WordPress depuis le dernier passage, et rien à confirmer.
  if (alertePrecedente === alerte && contenuPrecedent !== null && aConfirmer === null) return;

  const instantane = await instantaneWordPress();

  // Premier passage (ou état vidé) : on mémorise sans reconstruire, le site vient d'être déployé.
  if (alertePrecedente === null) {
    await env.AVIS_ETAT.put(ETAT_ALERTE, instantane?.alerte ?? alerte);
    if (instantane) await env.AVIS_ETAT.put(ETAT_CONTENU, instantane.contenu);
    return;
  }

  if (instantane === null) {
    // Contenu illisible (WordPress a flanché entre les deux lectures, ou un champ lu par le site n'existe pas
    // dans WordPress) : on s'en tient à l'alerte, comme avant. Mieux vaut un build de trop qu'un site pas à jour.
    if (alertePrecedente === alerte) return;
    if (!(await lancerBuild(env))) return;
    await env.AVIS_ETAT.put(ETAT_ALERTE, alerte);
    console.log("[wp-cron] contenu WordPress modifié (alerte seule) : build déclenché.");
    return;
  }

  // Empreinte du contenu pas encore mémorisée (première vérification après cette mise à jour du Worker).
  if (contenuPrecedent === null && alertePrecedente === instantane.alerte) {
    await env.AVIS_ETAT.put(ETAT_CONTENU, instantane.contenu);
    return;
  }

  // L'alerte vient de changer : le passage suivant confirmera. Sinon, c'était la confirmation : elle est faite.
  const alerteChangee = alertePrecedente !== instantane.alerte;
  const noterConfirmation = () =>
    alerteChangee ? env.AVIS_ETAT.put(ETAT_A_CONFIRMER, "1") : env.AVIS_ETAT.delete(ETAT_A_CONFIRMER);

  // Enregistré dans WordPress, mais rien de ce que le site affiche n'a changé : pas de build.
  if (contenuPrecedent === instantane.contenu) {
    await noterConfirmation();
    if (alerteChangee) {
      await env.AVIS_ETAT.put(ETAT_ALERTE, instantane.alerte);
      console.log("[wp-cron] enregistrement sans changement de contenu : pas de build.");
    }
    return;
  }

  if (!(await lancerBuild(env))) return;
  // Le contenu d'abord : si une écriture suivante échoue, le passage suivant constate « sans changement » et termine.
  await env.AVIS_ETAT.put(ETAT_CONTENU, instantane.contenu);
  await env.AVIS_ETAT.put(ETAT_ALERTE, instantane.alerte);
  await noterConfirmation();
  console.log("[wp-cron] contenu WordPress modifié : build déclenché.");
}

/** Deux vérifications par signal, espacées de ce délai ; un nouveau signal reçu entre-temps est couvert par la seconde. */
const DELAI_SIGNAL_S = 15;

/** /api/contenu-modifie : signal envoyé par WordPress dès qu'un contenu est enregistré (extension décrite dans
    docs/wordpress/README.md). Sans secret, volontairement : l'appel ne transmet rien et ne décide de rien, il demande
    seulement la vérification que le cron fait déjà. Un build ne part que si le contenu publié a réellement changé. */
async function handleContenuModifie(env: Env, ctx: ExecutionContext): Promise<Response> {
  // Au plus une série de vérifications par fenêtre : protège WordPress et les quotas contre des appels répétés.
  const verrou = new Request(`${site.url}/__signal-contenu`);
  if (await caches.default.match(verrou)) return reponseJson({ ok: true, verification: "deja-prevue" }, 202);
  ctx.waitUntil(
    (async () => {
      await caches.default.put(verrou, new Response("1", { headers: { "Cache-Control": `max-age=${DELAI_SIGNAL_S}` } }));
      await verifierContenuWordPress(env);
      // Seconde lecture : couvre un enregistrement pas encore visible à la première, ou arrivé pendant la fenêtre.
      await new Promise((resolve) => setTimeout(resolve, DELAI_SIGNAL_S * 1000));
      await verifierContenuWordPress(env);
    })(),
  );
  return reponseJson({ ok: true, verification: "lancee" }, 202);
}

/* ── Compteurs anonymes : combien de demandes et d'étapes de formulaire, jour par jour ──
   Aucun cookie, aucune adresse IP, aucun identifiant : seulement « nom du compteur → nombre » rangé par date dans le
   KV AVIS_ETAT (clé « compteurs:AAAA-MM-JJ »). Sert à connaître le vrai nombre de demandes, y compris pour les
   visiteurs qui refusent Google Analytics. Lecture : tableau de bord Cloudflare › Workers KV, ou
   `npx wrangler kv key get --binding AVIS_ETAT "compteurs:2026-12-18"`. */

/** Compteurs acceptés depuis le navigateur (/api/compte). Tout autre nom est ignoré. */
const COMPTEURS_NAVIGATEUR = new Set([
  "reservation.vue",
  "reservation.debut",
  "reservation.tentative",
  "reservation.erreur_champs",
  "reservation.attente_antispam",
  "contact.vue",
  "contact.debut",
  "contact.tentative",
  "contact.erreur_champs",
  "contact.attente_antispam",
  "clic.telephone",
  "clic.email",
  "clic.reserver",
  "clic.devis",
]);

/** Plafond quotidien d'écritures venant du navigateur : protège le quota KV (partagé avec les crons) contre un abus. */
const PLAFOND_COMPTEURS_JOUR = 400;

/** Date du jour à Paris (AAAA-MM-JJ) : les compteurs suivent la journée française, pas l'heure UTC. */
function jourParis(): string {
  return new Intl.DateTimeFormat("fr-CA", { timeZone: "Europe/Paris" }).format(new Date());
}

/** Ajoute 1 à un compteur du jour. Ne lève jamais d'erreur : un compteur en panne ne doit bloquer ni un envoi ni une page. */
async function incrementerCompteur(env: Env, nom: string, plafonne = false): Promise<void> {
  try {
    const cle = `compteurs:${jourParis()}`;
    const actuel = ((await env.AVIS_ETAT.get(cle, "json")) as Record<string, number> | null) ?? {};
    if (plafonne) {
      const dejaEcrits = actuel["_navigateur"] ?? 0;
      if (dejaEcrits >= PLAFOND_COMPTEURS_JOUR) return;
      actuel["_navigateur"] = dejaEcrits + 1;
    }
    actuel[nom] = (actuel[nom] ?? 0) + 1;
    // Conservés 395 jours (13 mois) : de quoi comparer une année sur l'autre, puis effacés automatiquement.
    await env.AVIS_ETAT.put(cle, JSON.stringify(actuel), { expirationTtl: 395 * 24 * 3600 });
  } catch (err) {
    console.error("[compteurs]", err);
  }
}

/** /api/compte : une étape de formulaire ou un clic de contact, sans aucune donnée sur le visiteur. */
async function handleCompte(request: Request, env: Env): Promise<Response> {
  if (!origineAutorisee(request)) return new Response(null, { status: 403 });
  let nom = "";
  try {
    nom = texteBorne(((await request.json()) as { e?: unknown })?.e, 40);
  } catch {
    return new Response(null, { status: 400 });
  }
  if (!COMPTEURS_NAVIGATEUR.has(nom)) return new Response(null, { status: 400 });
  await incrementerCompteur(env, nom, true);
  return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
}

const EMAIL_CUISTOLOGUE = "contact@lecuistologue.fr";
const EMAIL_EXPEDITEUR = "Le Cuistologue <contact@lecuistologue.fr>";
const ORIGINES_AUTORISEES = ["https://lecuistologue.fr", "https://www.lecuistologue.fr"];

const reponseJson = (corps: object, status: number) =>
  new Response(JSON.stringify(corps), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });

async function envoyerEmail(env: Env, payload: {
  to: string;
  subject: string;
  html: string;
}) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: EMAIL_EXPEDITEUR,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
    }),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Resend a refusé l'envoi : ${res.status} — ${detail}`);
  }
}

function echapper(texte: string) {
  return texte
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Valeur du corps JSON : chaîne bornée, ou "" si ce n'est pas une chaîne (tableau, objet…). Le multiligne n'est gardé que pour `multiligne`. */
function texteBorne(valeur: unknown, max: number, multiligne = false): string {
  if (typeof valeur !== "string") return "";
  const nettoye = multiligne ? valeur : valeur.replace(/[\r\n\t]+/g, " ");
  return nettoye.trim().slice(0, max);
}

/** Vérifie le jeton Turnstile auprès de Cloudflare. Sans clé secrète configurée, tout est refusé (jamais d'envoi non protégé). */
async function turnstileValide(env: Env, jeton: string, ip: string | null): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) {
    console.error("[api/send] TURNSTILE_SECRET_KEY absent : envoi refusé.");
    return false;
  }
  if (!jeton) return false;
  const corps = new FormData();
  corps.append("secret", env.TURNSTILE_SECRET_KEY);
  corps.append("response", jeton);
  if (ip) corps.append("remoteip", ip);
  const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: corps });
  const resultat = (await res.json()) as { success?: boolean };
  return resultat.success === true;
}

/** Champs facultatifs de la réservation laissés vides : le rappel sous 24 h les fixe avec le client. */
const NON_PRECISE = "Non précisé (à voir au téléphone)";

/** « 2026-12-24 » → « 24/12/2026 » ; toute autre valeur est rendue telle quelle. */
function dateLisible(valeur: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valeur);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : valeur;
}

const FORMAT_EMAIL = /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/;

/** Les navigateurs envoient toujours Origin sur un POST fetch : seul le site lui-même (ou son domaine officiel) est accepté. */
function origineAutorisee(request: Request): boolean {
  const origine = request.headers.get("Origin");
  if (!origine) return false;
  return origine === new URL(request.url).origin || ORIGINES_AUTORISEES.includes(origine);
}

function habillerEmail(titre: string, contenuHtml: string): string {
  return `
<!DOCTYPE html>
<html lang="fr">
<body style="margin:0; padding:0; background-color:#f4f1ec; font-family:Arial, sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f1ec; padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px; background-color:#ffffff; border-radius:12px; overflow:hidden;">

          <!-- En-tête -->
          <tr>
            <td align="center" style="background-color:#253d4a; padding:28px 24px;">
              <img src="https://lecuistologue.fr/images/logo-email.png" alt="Le Cuistologue" width="140" style="display:block; margin-bottom:12px;" />
              <p style="margin:0; color:#fdfbfa; font-size:18px; font-weight:600;">${echapper(titre)}</p>
            </td>
          </tr>

          <!-- Contenu -->
          <tr>
            <td style="padding:28px 24px; color:#2c2c2c; font-size:15px; line-height:1.6;">
              ${contenuHtml}
            </td>
          </tr>

          <!-- Pied de page -->
          <tr>
            <td align="center" style="background-color:#f8f4ef; padding:20px 24px; font-size:12px; color:#6b6b6b;">
              <p style="margin:0 0 4px;">Le Cuistologue — Cuisine à domicile</p>
              <p style="margin:0;">
                <a href="mailto:contact@lecuistologue.fr" style="color:#bc843c; text-decoration:none;">contact@lecuistologue.fr</a>
                &nbsp;·&nbsp; ${site.phone.display}
              </p>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function handleSend(request: Request, env: Env): Promise<Response> {
  if (!origineAutorisee(request)) {
    return reponseJson({ ok: false, erreur: "Origine non autorisée." }, 403);
  }

  let data: any;
  try {
    data = await request.json();
  } catch {
    return reponseJson({ ok: false, erreur: "Corps de requête invalide." }, 400);
  }
  if (!data || typeof data !== "object") {
    return reponseJson({ ok: false, erreur: "Corps de requête invalide." }, 400);
  }

  const jeton = texteBorne(data.turnstileToken, 2048);
  if (!(await turnstileValide(env, jeton, request.headers.get("CF-Connecting-IP")))) {
    await incrementerCompteur(env, "envoi.refus_antispam");
    return reponseJson({ ok: false, erreur: "Vérification anti-spam échouée." }, 403);
  }

  // Tout ce qui vient du corps est borné et forcé en chaîne : `email` est le destinataire de la confirmation, il ne doit jamais être un tableau ni une valeur libre.
  const type = texteBorne(data.type, 20);
  const nom = texteBorne(data.nom, 100);
  const email = texteBorne(data.email, 254);
  const telephone = texteBorne(data.telephone, 30);
  const message = texteBorne(data.message, 5000, true);
  const formuleTitre = texteBorne(data.formuleTitre, 100);
  const formule = texteBorne(data.formule, 100);

  if (!nom || !email || !type) {
    return reponseJson({ ok: false, erreur: "Champs obligatoires manquants." }, 400);
  }
  if (!FORMAT_EMAIL.test(email)) {
    return reponseJson({ ok: false, erreur: "Adresse e-mail invalide." }, 400);
  }

  const estReservation = type === "reservation";
  if (estReservation && data.allergies === "oui" && !texteBorne(data.allergiesDetails, 500, true)) {
    return reponseJson({ ok: false, erreur: "Merci de préciser les allergies." }, 400);
  }
  const objet = estReservation
    ? `Demande de prestation — ${formuleTitre || formule}`
    : "Demande libre — formulaire de contact";

  let detailsHtml = `
    <p><strong>Nom :</strong> ${echapper(nom)}</p>
    <p><strong>E-mail :</strong> ${echapper(email)}</p>
    <p><strong>Téléphone :</strong> ${echapper(telephone)}</p>
  `;

  if (estReservation) {
    const libellesOptions: Record<string, string> = {
      courses: "Courses réalisées pour vous",
      popotes: "Popotes à emporter",
      "reserve-gourmande": "Réserve gourmande",
    };
    const optionsChoisies = (Array.isArray(data.options) ? data.options : [])
      .slice(0, 10)
      .map((o: unknown) => texteBorne(o, 50))
      .filter(Boolean);
    const optionsTexte = optionsChoisies.length
      ? optionsChoisies.map((o: string) => libellesOptions[o] || o).join(", ")
      : "Aucune";

    detailsHtml += `
      <hr />
      <p><strong>Formule :</strong> ${echapper(formuleTitre || formule)}</p>
      <p><strong>Nombre de personnes :</strong> ${echapper(texteBorne(String(data.personnes ?? ""), 10) || NON_PRECISE)}</p>
      <p><strong>Date souhaitée :</strong> ${echapper(dateLisible(texteBorne(data.dateSouhaitee, 20)) || NON_PRECISE)}</p>
      <p><strong>Commune / zone :</strong> ${echapper(texteBorne(data.commune, 100))}</p>
      <p><strong>Options souhaitées :</strong> ${echapper(optionsTexte)}</p>
      <p><strong>Allergies :</strong> ${data.allergies === "oui" ? "Oui — " + echapper(texteBorne(data.allergiesDetails, 500, true)) : "Non"}</p>
    `;
  } else {
    detailsHtml += `<p><strong>Sujet :</strong> ${echapper(texteBorne(data.sujet, 150))}</p>`;
  }

  detailsHtml += `<hr /><p><strong>Message :</strong><br>${echapper(message).replace(/\n/g, "<br>")}</p>`;

  await envoyerEmail(env, {
    to: EMAIL_CUISTOLOGUE,
    subject: objet,
    html: habillerEmail(objet, detailsHtml),
  });

  const confirmationHtml = `
    <p>Bonjour ${echapper(nom)},</p>
    <p>Votre demande a bien été reçue${estReservation ? ` pour la formule <strong>${echapper(formuleTitre)}</strong>` : ""}.</p>
    <p>Le Cuistologue vous recontacte personnellement sous 24h (jours ouvrés) pour affiner votre besoin.</p>
    <p>À très vite,<br>Le Cuistologue</p>
  `;

  await envoyerEmail(env, {
    to: email,
    subject: "Votre demande a bien été reçue — Le Cuistologue",
    html: habillerEmail("Votre demande a bien été reçue", confirmationHtml),
  });

  // Vrai nombre de demandes envoyées (les deux e-mails sont partis), indépendant du consentement Google Analytics.
  await incrementerCompteur(env, estReservation ? "reservation.envoi" : "contact.envoi");

  return reponseJson({ ok: true }, 200);
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    if (url.pathname === "/api/send" && request.method === "POST") {
      try {
        return await handleSend(request, env);
      } catch (err) {
        // Le détail (réponse brute de Resend) reste dans les logs Cloudflare, jamais renvoyé au navigateur.
        console.error("[api/send]", err);
        return reponseJson({ ok: false, erreur: "Envoi impossible pour le moment." }, 500);
      }
    }

    if (url.pathname === "/api/compte" && request.method === "POST") {
      return handleCompte(request, env);
    }

    if (url.pathname === "/api/contenu-modifie" && request.method === "POST") {
      return handleContenuModifie(env, ctx);
    }

    return env.ASSETS.fetch(request);
  },

  async scheduled(controller: ScheduledController, env: Env): Promise<void> {
    // Deux crons (wrangler.json) : quotidien = avis Google (API payante), fréquent = contenu WordPress (filet de
    // sécurité du signal /api/contenu-modifie : enregistrement manqué, article programmé qui passe en ligne).
    if (controller.cron === CRON_CONTENU) {
      await verifierContenuWordPress(env);
    } else {
      await verifierNouveauxAvis(env);
    }
  },
};