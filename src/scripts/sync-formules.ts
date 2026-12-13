/*
 * Synchronisation des deux carrousels mobiles de /formules/ (cartes formules et cartes « Combien coûte… ») :
 * faire défiler l'un aligne l'autre sur la même formule, dans les deux sens.
 *
 * Principe anti-décrochage :
 *  - on ne signale la formule qu'une fois le défilement posé (scrollend, ou 120 ms sans défilement), jamais pendant :
 *    les cartes traversées au passage ne sont pas annoncées ;
 *  - le carrousel qui reçoit s'aligne instantanément (pas d'animation qui traverserait d'autres cartes) ;
 *  - chaque carrousel retient la dernière formule connue : un alignement reçu ne provoque pas de nouvel envoi.
 */
interface DetailFormuleVue {
  slug: string;
  source: string;
}

interface Options {
  piste: HTMLElement;
  cartes: HTMLElement[];
  /** Identifiant du carrousel, pour ignorer ses propres annonces. */
  source: string;
  /** Le carrousel est-il actif (mobile) ? */
  actif: () => boolean;
  /** Appelé avec l'index de la carte centrée (mise à jour des puces). */
  surChangement?: (index: number) => void;
}

export function synchroniserCarrousel({ piste, cartes, source, actif, surChangement }: Options) {
  const indexCentre = () => {
    const pr = piste.getBoundingClientRect();
    const centre = pr.left + pr.width / 2;
    let meilleur = 0;
    let ecart = Infinity;
    cartes.forEach((carte, i) => {
      const r = carte.getBoundingClientRect();
      const d = Math.abs(r.left + r.width / 2 - centre);
      if (d < ecart) {
        ecart = d;
        meilleur = i;
      }
    });
    return meilleur;
  };

  const centrer = (i: number, comportement: ScrollBehavior = "auto") => {
    const cr = cartes[i].getBoundingClientRect();
    const pr = piste.getBoundingClientRect();
    piste.scrollBy({ left: cr.left + cr.width / 2 - (pr.left + pr.width / 2), behavior: comportement });
  };

  let dernier = -1;
  let minuterie: number | undefined;

  const signaler = () => {
    if (!actif()) return;
    const i = indexCentre();
    surChangement?.(i);
    if (i === dernier) return;
    dernier = i;
    const slug = cartes[i]?.dataset.slug;
    if (slug) window.dispatchEvent(new CustomEvent<DetailFormuleVue>("formule-vue", { detail: { slug, source } }));
  };

  piste.addEventListener(
    "scroll",
    () => {
      window.clearTimeout(minuterie);
      minuterie = window.setTimeout(signaler, 120);
    },
    { passive: true },
  );
  piste.addEventListener("scrollend", () => {
    window.clearTimeout(minuterie);
    signaler();
  });

  window.addEventListener("formule-vue", (e) => {
    const detail = (e as CustomEvent<DetailFormuleVue>).detail;
    if (!detail || detail.source === source || !actif()) return;
    const i = cartes.findIndex((c) => c.dataset.slug === detail.slug);
    if (i === -1) return;
    dernier = i;
    if (indexCentre() !== i) centrer(i, "auto");
    surChangement?.(i);
  });

  return { centrer, indexCentre };
}
