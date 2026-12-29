/**
 * Requêtes GraphQL envoyées à WordPress. Une seule liste pour deux usages :
 *  - le build (src/lib/contenu.ts) y lit les textes affichés sur le site ;
 *  - le Worker (worker/index.ts) relit les mêmes requêtes pour savoir si le contenu publié a changé,
 *    et ne relance un build que dans ce cas.
 * Toute donnée WordPress lue par le site doit passer par une requête de cette liste : un champ lu ailleurs
 * ne serait pas surveillé, et sa modification ne mettrait pas le site à jour.
 * Chaque requête a une seule racine (le Worker les regroupe en une requête, avec un alias par entrée).
 * Fichier sans import, lisible tel quel par le Worker.
 */

const PETALES = [1, 2, 3, 4, 5].map((n) => `petale${n}Titre petale${n}Contenu petale${n}Accroche`).join(" ");

export const REQUETES_WORDPRESS = {
  accueil: `{ page(id: "/accueil/", idType: URI) { accueilValeursEtOffre {
    valeursTitre valeursTitreAccent
    valeur1Titre valeur1Texte valeur2Titre valeur2Texte valeur3Titre valeur3Texte valeur4Titre valeur4Texte
    offreTitre offreTitreAccent offreAccroche offreChapeau offreListeTitre
    offrePrixLabel offrePrixValeur offrePrixUnite offrePromoAfficher offrePromoTexte
    }
    accueilHautDePage {
    heroTitreDebut heroTitreAccent heroTitreFin heroDescription heroBoutonPrincipal heroBoutonSecondaire heroZone
    presentationTitre presentationAccroche presentationTexte presentationItalique presentationBouton
    }
    accueilBasDePage {
    cmTitre cmTitreAccent cmSousTitre cmEtape1Titre cmEtape1Texte cmEtape2Titre cmEtape2Texte cmEtape3Titre cmEtape3Texte
    temoignagesTitre temoignagesTitreAccent temoignagesMessageVide
    zoneTitre zoneTexte zoneNote zoneNoteLien zoneBouton
    } } }`,
  prestations: `{ prestations(first: 50, where: { orderby: { field: MENU_ORDER, order: ASC } }) { nodes { title } } }`,
  aPropos: `{ page(id: "/le-cuistologue/", idType: URI) { pageAPropos { titre sousTitre ${PETALES} }
    aProposPresse { presseAfficher presseTitre presseJournal presseDate presseTitreArticle presseUrl presseLienTexte } } }`,
  formules: `{ formules(first: 20, where: { orderby: { field: MENU_ORDER, order: ASC } }) { nodes {
    slug title champsFormule { portions duree ponctuelPrixPlein ponctuelPrixReduit routinePrixPlein routinePrixReduit misEnAvant }
    contenuFormule { inclus }
    } } }`,
  options: `{ options(first: 20, where: { orderby: { field: MENU_ORDER, order: ASC } }) { nodes {
    slug title champsOption { labelFormulaire prix prixReduit corps precision carte }
    } } }`,
  faq: `{ questions(first: 100, where: { orderby: { field: MENU_ORDER, order: ASC } }) { nodes { title champsQuestion { reponse } } } }`,
  journal: `{ posts(first: 100, where: { status: PUBLISH, orderby: { field: DATE, order: DESC } }) { nodes {
    slug title excerpt content date modified champsArticle { seoTitre seoDescription }
    featuredImage { node { sourceUrl(size: LARGE) srcSet(size: LARGE) altText mediaDetails { width height } } }
    } } }`,
} as const;
