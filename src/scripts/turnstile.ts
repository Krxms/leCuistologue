// Anti-spam Cloudflare Turnstile, chargé à la demande.
// Le script de Cloudflare (lourd) n'est plus téléchargé à l'ouverture de la page : il l'est au premier contact avec le
// formulaire (clic, focus ou touche). À l'envoi, on attend le jeton s'il n'est pas encore prêt au lieu de refuser.

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__cuistoTurnstilePret";
/** Délai avant d'abandonner quand Turnstile ne répond pas du tout (réseau coupé, script bloqué). */
const DELAI_SANS_REPONSE = 25_000;

let scriptDemande: Promise<void> | null = null;

function chargerScript(): Promise<void> {
  if (scriptDemande) return scriptDemande;
  scriptDemande = new Promise<void>((resoudre, rejeter) => {
    (window as any).__cuistoTurnstilePret = () => resoudre();
    const script = document.createElement("script");
    script.src = SCRIPT;
    script.async = true;
    script.onerror = () => {
      scriptDemande = null; // un nouvel essai reste possible
      script.remove();
      rejeter(new Error("Turnstile injoignable"));
    };
    document.head.appendChild(script);
  });
  return scriptDemande;
}

export interface AntiSpam {
  /** Vrai si un jeton est déjà disponible (l'envoi peut partir tout de suite). */
  pret(): boolean;
  /** Jeton à joindre à l'envoi. Attend la fin de la vérification ; null si elle n'aboutit pas. */
  obtenirJeton(): Promise<string | null>;
  /** Prévient quand Cloudflare demande au visiteur de cocher une case (tout de suite si c'est déjà le cas). */
  siCaseACocher(rappel: () => void): void;
  /** Un jeton ne sert qu'une fois : en redemande un pour un éventuel nouvel essai. */
  reinitialiser(): void;
}

export function preparerAntiSpam(form: HTMLFormElement): AntiSpam {
  const conteneur = form.querySelector<HTMLElement>(".cf-turnstile");
  let jeton = "";
  let widget: string | undefined;
  let interactionDemandee = false;
  let attentes: Array<(jeton: string | null) => void> = [];
  let rendu: Promise<void> | null = null;
  let rappelsCase: Array<() => void> = [];

  const repondre = (valeur: string | null) => {
    const enAttente = attentes;
    attentes = [];
    enAttente.forEach((resoudre) => resoudre(valeur));
  };

  function demarrer(): Promise<void> {
    if (!conteneur) return Promise.reject(new Error("Clé Turnstile absente"));
    if (rendu) return rendu;
    rendu = chargerScript()
      .then(() => {
        widget = (window as any).turnstile.render(conteneur, {
          sitekey: conteneur.dataset.sitekey,
          language: "fr",
          appearance: "interaction-only",
          callback: (valeur: string) => {
            jeton = valeur;
            interactionDemandee = false;
            repondre(valeur);
          },
          "expired-callback": () => {
            jeton = "";
          },
          "error-callback": () => {
            jeton = "";
            repondre(null);
          },
          // Cloudflare demande parfois de cocher une case : la case s'affiche, on attend alors sans limite de temps.
          "before-interactive-callback": () => {
            interactionDemandee = true;
            const rappels = rappelsCase;
            rappelsCase = [];
            rappels.forEach((rappel) => rappel());
          },
        });
      })
      .catch((err) => {
        rendu = null;
        throw err;
      });
    return rendu;
  }

  // Premier contact avec le formulaire : le jeton a le temps d'arriver pendant la saisie.
  if (conteneur) {
    const amorcer = () => {
      demarrer().catch(() => {});
    };
    form.addEventListener("focusin", amorcer, { once: true });
    form.addEventListener("pointerdown", amorcer, { once: true });
    form.addEventListener("input", amorcer, { once: true });
  }

  return {
    pret: () => jeton !== "",
    obtenirJeton() {
      if (jeton) return Promise.resolve(jeton);
      return new Promise<string | null>((resoudre) => {
        attentes.push(resoudre);
        const surveiller = () =>
          window.setTimeout(() => {
            if (!attentes.includes(resoudre)) return;
            if (interactionDemandee) {
              surveiller(); // le visiteur a une case à cocher : on lui laisse le temps
              return;
            }
            attentes = attentes.filter((a) => a !== resoudre);
            resoudre(null);
          }, DELAI_SANS_REPONSE);
        surveiller();
        demarrer().catch(() => {
          attentes = attentes.filter((a) => a !== resoudre);
          resoudre(null);
        });
      });
    },
    siCaseACocher(rappel) {
      if (interactionDemandee) rappel();
      else rappelsCase.push(rappel);
    },
    reinitialiser() {
      jeton = "";
      interactionDemandee = false;
      rappelsCase = [];
      if (widget !== undefined) (window as any).turnstile?.reset(widget);
    },
  };
}
