// Validation partagée par les formulaires (contact, réservation).
// Chaque erreur s'affiche sous son champ, avec une phrase qui dit quoi corriger ; à l'envoi, le premier champ en
// erreur reçoit le focus. Les bulles natives du navigateur sont désactivées (elles feraient doublon), mais seulement
// quand ce script tourne : sans JavaScript, la validation native reste active.
// `selecteurChamp` cible le conteneur (label + champ) à colorer et sous lequel écrire le message.

type Controle = HTMLInputElement | HTMLTextAreaElement;

const MESSAGES_VIDE: Record<string, string> = {
  nom: "Indiquez votre nom.",
  email: "Indiquez votre adresse e-mail.",
  telephone: "Indiquez un numéro où vous joindre.",
  commune: "Indiquez votre commune.",
  sujet: "Indiquez le sujet de votre message.",
  message: "Écrivez votre message.",
  allergies: "Choisissez Oui ou Non.",
  "allergies-details": "Précisez les allergies ou intolérances.",
};

/** Phrase d'erreur du champ, ou "" s'il est valide. */
function messageErreur(champ: Controle): string {
  const valeur = champ.value.trim();
  const v = champ.validity;

  if (champ.required && (v.valueMissing || (champ.type !== "radio" && champ.type !== "checkbox" && valeur === ""))) {
    return MESSAGES_VIDE[champ.name] ?? "Ce champ est à compléter.";
  }
  if (valeur === "" && !v.badInput) return "";

  if (champ.type === "email" && (v.typeMismatch || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(valeur))) {
    return "Cette adresse e-mail semble incomplète. Exemple : prenom@exemple.fr";
  }
  if (champ.type === "tel") {
    const chiffres = valeur.replace(/\D/g, "").length;
    if (chiffres < 9 || chiffres > 15) return "Ce numéro semble incomplet. Exemple : 06 12 34 56 78";
  }
  if (champ.type === "number" && (v.badInput || v.rangeUnderflow || v.rangeOverflow || v.stepMismatch)) {
    return `Indiquez un nombre entre ${champ.min || 1} et ${champ.max || 20}.`;
  }
  if (champ.type === "date" && (v.badInput || v.rangeUnderflow)) {
    return "Choisissez une date à partir d'aujourd'hui.";
  }
  return "";
}

export interface Validation {
  /** Vérifie tout le formulaire, affiche les erreurs, place le focus sur la première. Renvoie les noms des champs en erreur. */
  valider(): string[];
  /** Efface toutes les erreurs affichées (après un envoi réussi). */
  effacer(): void;
}

export function activerValidationFormulaire(
  form: HTMLFormElement,
  selecteurChamp: string,
  statusEl?: HTMLElement | null,
): Validation {
  form.noValidate = true;

  const controles = () =>
    Array.from(form.querySelectorAll<Controle>("input:not([type=hidden]):not([type=checkbox]), textarea")).filter(
      (c) => !c.closest("[hidden]") && !c.closest(".cf-turnstile"),
    );
  const conteneurDe = (champ: Element) => champ.closest<HTMLElement>(selecteurChamp);

  function afficher(champ: Controle, message: string): void {
    const conteneur = conteneurDe(champ);
    if (!conteneur) return;
    const idMessage = `erreur-${champ.name}`;
    let ligne = conteneur.querySelector<HTMLElement>(".champ__message");
    // Groupe de boutons radio : l'état d'erreur porte sur tous les boutons du groupe.
    const cibles = champ.type === "radio" ? Array.from(form.querySelectorAll<Controle>(`input[name="${champ.name}"]`)) : [champ];

    if (!message) {
      conteneur.classList.remove("champ--erreur");
      ligne?.remove();
      cibles.forEach((c) => {
        c.removeAttribute("aria-invalid");
        c.removeAttribute("aria-describedby");
      });
      return;
    }
    if (!ligne) {
      ligne = document.createElement("p");
      ligne.className = "champ__message";
      ligne.id = idMessage;
      conteneur.appendChild(ligne);
    }
    ligne.textContent = message;
    conteneur.classList.add("champ--erreur");
    cibles.forEach((c) => {
      c.setAttribute("aria-invalid", "true");
      c.setAttribute("aria-describedby", idMessage);
    });
  }

  const resumer = (nombre: number) => {
    if (!statusEl) return;
    if (nombre === 0) {
      if (statusEl.dataset.etat === "erreur-champs") {
        statusEl.textContent = "";
        delete statusEl.dataset.etat;
      }
      return;
    }
    statusEl.dataset.etat = "erreur-champs";
    statusEl.textContent = nombre === 1 ? "Il reste 1 champ à corriger, indiqué en rouge ci-dessus." : `Il reste ${nombre} champs à corriger, indiqués en rouge ci-dessus.`;
  };

  // Pendant la saisie : une erreur déjà affichée disparaît dès que le champ est correct. En quittant un champ rempli :
  // on signale tout de suite une adresse ou un numéro incomplet, sans attendre l'envoi.
  form.addEventListener("input", (e) => {
    const champ = e.target as Controle;
    if (!conteneurDe(champ)?.classList.contains("champ--erreur")) return;
    if (!messageErreur(champ)) {
      afficher(champ, "");
      resumer(form.querySelectorAll(".champ--erreur").length);
    }
  });
  form.addEventListener("change", (e) => {
    const champ = e.target as Controle;
    if (!champ.name || champ.type === "checkbox" || !conteneurDe(champ)) return;
    if (champ.value.trim() === "" && champ.type !== "radio") return;
    afficher(champ, messageErreur(champ));
    resumer(form.querySelectorAll(".champ--erreur").length);
  });

  return {
    valider() {
      const fautifs: Controle[] = [];
      const nomsVus = new Set<string>();
      controles().forEach((champ) => {
        // Un seul passage par groupe de boutons radio.
        if (champ.type === "radio") {
          if (nomsVus.has(champ.name)) return;
          nomsVus.add(champ.name);
        }
        const message = messageErreur(champ);
        afficher(champ, message);
        if (message) fautifs.push(champ);
      });
      resumer(fautifs.length);
      fautifs[0]?.focus({ preventScroll: true });
      // Le libellé du champ reste visible sous la barre de navigation fixe (scroll-margin en CSS).
      (fautifs[0] ? conteneurDe(fautifs[0]) : null)?.scrollIntoView({ block: "start", behavior: "smooth" });
      return fautifs.map((c) => c.name);
    },
    effacer() {
      form.querySelectorAll<HTMLElement>(".champ--erreur").forEach((c) => c.classList.remove("champ--erreur"));
      form.querySelectorAll(".champ__message").forEach((l) => l.remove());
      form.querySelectorAll("[aria-invalid]").forEach((c) => {
        c.removeAttribute("aria-invalid");
        c.removeAttribute("aria-describedby");
      });
      resumer(0);
    },
  };
}
