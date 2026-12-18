// Envoi commun aux deux formulaires (contact, réservation) : validation champ par champ, attente de l'anti-spam sans
// jamais refuser le visiteur, envoi à /api/send, puis écran de confirmation. Les mesures n'emportent que des noms
// d'étapes et de champs, jamais ce qui a été saisi.

import { activerValidationFormulaire } from "./form-validation";
import { preparerAntiSpam } from "./turnstile";
import { compter, mesurer } from "./mesure";

interface Options {
  form: HTMLFormElement;
  /** « contact » ou « reservation » : nom du formulaire dans les mesures et type envoyé au Worker. */
  nom: "contact" | "reservation";
  selecteurChamp: string;
  statusEl: HTMLElement | null;
  /** Bloc de confirmation affiché à la place du formulaire après un envoi réussi. */
  succesEl: HTMLElement | null;
  /** Données propres au formulaire (le jeton anti-spam et le type sont ajoutés ici). */
  donnees(formData: FormData): Record<string, unknown>;
  /** Paramètres ajoutés à l'événement de conversion (ex. formule choisie). */
  parametresMesure?(): Record<string, string>;
}

export function brancherEnvoi({ form, nom, selecteurChamp, statusEl, succesEl, donnees, parametresMesure }: Options): void {
  const validation = activerValidationFormulaire(form, selecteurChamp, statusEl);
  const antiSpam = preparerAntiSpam(form);
  const bouton = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const libelleBouton = bouton?.textContent ?? "";
  let envoiEnCours = false;

  const dire = (texte: string, etat: "attente" | "erreur" | "" = "") => {
    if (!statusEl) return;
    statusEl.textContent = texte;
    if (etat) statusEl.dataset.etat = etat;
    else delete statusEl.dataset.etat;
  };
  const occuper = (libelle: string | null) => {
    if (!bouton) return;
    bouton.disabled = libelle !== null;
    bouton.textContent = libelle ?? libelleBouton;
    if (libelle) bouton.setAttribute("aria-busy", "true");
    else bouton.removeAttribute("aria-busy");
  };
  // Numéro affiché en secours quand l'envoi échoue : posé sur le formulaire (data-telephone) par la page.
  const telephone = form.dataset.telephone || "";
  const secours = telephone ? ` Vous pouvez aussi appeler le ${telephone}.` : "";

  // Entonnoir : page vue, premier contact avec le formulaire, puis chaque champ rempli (nom du champ seulement).
  compter(`${nom}.vue`);
  const champsRemplis = new Set<string>();
  form.addEventListener(
    "focusin",
    // Côté Google Analytics, « form_start » est déjà envoyé automatiquement (mesure améliorée).
    () => compter(`${nom}.debut`),
    { once: true },
  );
  form.addEventListener("change", (e) => {
    const champ = e.target as HTMLInputElement;
    if (!champ.name || champsRemplis.has(champ.name)) return;
    champsRemplis.add(champ.name);
    mesurer("form_champ", { form_name: nom, champ: champ.name });
  });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (envoiEnCours) return;

    compter(`${nom}.tentative`);
    mesurer("form_envoi_tente", { form_name: nom });

    const fautifs = validation.valider();
    if (fautifs.length) {
      compter(`${nom}.erreur_champs`);
      mesurer("form_erreur", { form_name: nom, champ: fautifs.join(",") });
      return;
    }

    envoiEnCours = true;
    // Le jeton anti-spam arrive pendant la saisie. S'il n'est pas encore là, on patiente et l'envoi part tout seul.
    if (!antiSpam.pret()) {
      occuper("Vérification en cours…");
      dire("Vérification anti-spam en cours, votre demande part juste après.", "attente");
      compter(`${nom}.attente_antispam`);
      // Cloudflare demande parfois de cocher une case : on le dit, sinon le visiteur attend sans savoir quoi faire.
      antiSpam.siCaseACocher(() => {
        if (!envoiEnCours || antiSpam.pret()) return;
        dire("Cochez la case « Vérifiez que vous êtes humain » au-dessus du bouton : votre demande part juste après.", "attente");
      });
    }
    const jeton = await antiSpam.obtenirJeton();
    if (!jeton) {
      envoiEnCours = false;
      occuper(null);
      dire(`La vérification anti-spam n'a pas abouti. Vérifiez votre connexion puis réessayez.${secours}`, "erreur");
      mesurer("form_envoi_echec", { form_name: nom, motif: "antispam" });
      return;
    }

    occuper("Envoi en cours…");
    dire("Envoi en cours…", "attente");

    let motif = "";
    try {
      const res = await fetch("/api/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: nom, turnstileToken: jeton, ...donnees(new FormData(form)) }),
      });
      const resultat = (await res.json()) as { ok: boolean };
      if (!resultat.ok) motif = res.status === 403 ? "antispam" : "serveur";
    } catch {
      motif = "reseau";
    }

    envoiEnCours = false;
    if (!motif) {
      mesurer("generate_lead", { form_name: nom, ...(parametresMesure?.() ?? {}) });
      dire("");
      validation.effacer();
      form.reset();
      form.dispatchEvent(new CustomEvent("envoi-reussi"));
      occuper(null);
      if (succesEl) {
        form.hidden = true;
        succesEl.hidden = false;
        succesEl.focus();
        succesEl.scrollIntoView({ block: "start", behavior: "smooth" });
      } else {
        dire("Votre demande a bien été envoyée. Vous recevrez une confirmation par e-mail.");
      }
      return;
    }

    occuper(null);
    // Un jeton ne sert qu'une fois : on en redemande un pour le nouvel essai. La saisie est conservée.
    antiSpam.reinitialiser();
    mesurer("form_envoi_echec", { form_name: nom, motif });
    dire(
      motif === "reseau"
        ? `La connexion a été interrompue, votre demande n'est pas partie. Réessayez dans un instant.${secours}`
        : `Votre demande n'a pas pu être envoyée. Réessayez dans un instant.${secours}`,
      "erreur",
    );
  });
}
