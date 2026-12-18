// Mesure d'audience, en deux niveaux :
//  - mesurer()  : événement Google Analytics. N'envoie rien tant que le visiteur n'a pas accepté la mesure d'audience
//                 (gtag n'existe qu'après consentement, voir CookieConsent.astro).
//  - compter()  : compteur anonyme du Worker (/api/compte). Un simple « +1 » sur un nom d'étape : ni cookie, ni
//                 identifiant, ni donnée saisie. Donne le vrai nombre de formulaires commencés et envoyés.
// Règle commune : on n'envoie jamais ce que le visiteur a saisi, seulement des noms de champs ou d'étapes.

type Parametres = Record<string, string | number | boolean | undefined>;

export function mesurer(evenement: string, parametres: Parametres = {}): void {
  (window as any).gtag?.("event", evenement, parametres);
}

const dejaComptes = new Set<string>();

/** Compte une étape une seule fois par page affichée. */
export function compter(etape: string): void {
  if (dejaComptes.has(etape)) return;
  dejaComptes.add(etape);
  // Pas de comptage hors du site en ligne (aperçu local, préversion) : les compteurs restent propres.
  if (!/(^|\.)lecuistologue\.fr$/.test(location.hostname) && !(window as any).__compteursActifs) return;
  try {
    fetch("/api/compte", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ e: etape }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* Un compteur ne doit jamais gêner la page. */
  }
}
