// Mesures communes à toutes les pages (chargé par BaseLayout).
// Google Analytics ne reçoit ces événements qu'après accord du visiteur (voir mesure.ts) ; les compteurs anonymes
// ne retiennent qu'un « +1 » par type de clic. Aucun numéro, aucune adresse, aucune saisie n'est transmis.

import { compter, mesurer } from "./mesure";

/** Où se trouve l'élément cliqué : barre mobile, en-tête, pied de page, ou première classe de la section. */
function emplacementDe(element: Element): string {
  const zone = element.closest(".sticky-cta, header, footer, section");
  if (!zone) return "autre";
  if (zone.matches(".sticky-cta")) return "barre_mobile";
  if (zone.matches("header")) return "entete";
  if (zone.matches("footer")) return "pied_de_page";
  return zone.className.split(" ")[0] || zone.id || "section";
}

// Clics : contacts (téléphone, e-mail, réservation, devis) et liens internes, avec la zone de la page d'où ils partent.
document.addEventListener("click", (event) => {
  const lien = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
  if (!lien) return;
  const href = lien.getAttribute("href") ?? "";
  const emplacement = emplacementDe(lien);

  let type: string | null = null;
  if (href.startsWith("tel:")) type = "telephone";
  else if (href.startsWith("mailto:")) type = "email";
  else if (href.startsWith("/reserver")) type = "reservation";
  else if (href.startsWith("/contact")) type = "devis";

  if (type) {
    const parametres: Record<string, string> = { type_contact: type, emplacement };
    if (type === "reservation") {
      const requete = new URLSearchParams(href.split("?")[1] ?? "");
      if (requete.get("formule")) parametres.formule = requete.get("formule")!;
      if (requete.get("rythme")) parametres.rythme = requete.get("rythme")!;
    }
    mesurer("contact_click", parametres);
    compter(`clic.${type === "reservation" ? "reserver" : type}`);
    return;
  }
  // Autres liens internes : quelle zone de la page mène à quelle page.
  if (href.startsWith("/")) mesurer("clic_lien", { destination: href.split("?")[0].split("#")[0] || "/", emplacement });
});

// Questions dépliées (FAQ, détail d'une formule) : lesquelles intéressent les visiteurs.
// Seulement après un geste du visiteur : un bloc déjà ouvert à l'affichage de la page ne compte pas.
let gesteFait = false;
const noterGeste = () => (gesteFait = true);
document.addEventListener("pointerdown", noterGeste, { capture: true, once: true });
document.addEventListener("keydown", noterGeste, { capture: true, once: true });
document.addEventListener(
  "toggle",
  (event) => {
    const detail = event.target as HTMLDetailsElement;
    if (!gesteFait || !(detail instanceof HTMLDetailsElement) || !detail.open) return;
    const libelle = detail.querySelector("summary")?.textContent?.replace(/\s+/g, " ").trim().slice(0, 80) ?? "";
    if (libelle) mesurer("detail_ouvert", { libelle, emplacement: emplacementDe(detail) });
  },
  true,
);

// Profondeur de lecture : 25, 50 et 75 % (Google Analytics mesure déjà 90 % de lui-même).
const seuils = [25, 50, 75];
const surDefilement = () => {
  const hauteur = document.documentElement.scrollHeight - window.innerHeight;
  if (hauteur <= 0) return;
  const atteint = ((window.scrollY + 1) / hauteur) * 100;
  while (seuils.length && atteint >= seuils[0]) mesurer("lecture", { seuil: seuils.shift()! });
  if (!seuils.length) window.removeEventListener("scroll", surDefilement);
};
window.addEventListener("scroll", surDefilement, { passive: true });

// Sections réellement vues (au moins à moitié à l'écran) : jusqu'où la page est lue, bloc par bloc.
const sections = Array.from(document.querySelectorAll<HTMLElement>("main > section, main > div > section")).filter(
  (s) => s.className,
);
if (sections.length > 1 && "IntersectionObserver" in window) {
  const vues = new IntersectionObserver(
    (entrees) => {
      entrees.forEach((entree) => {
        if (!entree.isIntersecting) return;
        vues.unobserve(entree.target);
        mesurer("section_vue", { section: entree.target.className.split(" ")[0] });
      });
    },
    // Une section plus haute que l'écran ne peut jamais y tenir « à moitié » : on la compte dès qu'elle occupe la moitié de l'écran.
    { rootMargin: "-50% 0px -50% 0px" },
  );
  sections.forEach((s) => vues.observe(s));
}

// Page des formules : rythme choisi (session unique ou routine) et formules regardées dans le carrousel.
const scene = document.getElementById("pricing-stage");
if (scene) {
  let rythme = scene.dataset.mode ?? "";
  new MutationObserver(() => {
    // L'attribut est parfois réécrit à l'identique : on ne compte que les vrais changements.
    if (scene.dataset.mode === rythme) return;
    rythme = scene.dataset.mode ?? "";
    mesurer("rythme_change", { rythme, emplacement: "formules" });
  }).observe(scene, { attributes: true, attributeFilter: ["data-mode"] });

  const formulesVues = new Set<string>();
  window.addEventListener("formule-vue", (event) => {
    const formule = (event as CustomEvent<{ slug?: string }>).detail?.slug;
    if (!formule || formulesVues.has(formule)) return;
    formulesVues.add(formule);
    mesurer("formule_vue", { formule });
  });
}
