# Mise à jour du site après une modification dans WordPress

Le site public est statique : il se reconstruit quand le contenu publié dans WordPress change.
Deux mécanismes lancent la même vérification, écrite dans `worker/index.ts` (`verifierContenuWordPress`).

| Déclencheur | Quand | Rôle |
| --- | --- | --- |
| Signal de WordPress (`POST /api/contenu-modifie`) | à chaque enregistrement d'un contenu | mise à jour immédiate |
| Contrôle programmé (`*/15 * * * *` dans `wrangler.json`) | toutes les 15 minutes | filet de sécurité |

La vérification se fait en deux temps :

1. **L'alerte** (une requête légère) : la liste des contenus publiés, identifiant + date de modification. Si elle
   est identique à celle mémorisée (KV `AVIS_ETAT`, clé `wordpress`), rien n'a été enregistré : on s'arrête là.
2. **Le contenu** (seulement si l'alerte a changé) : le Worker relit exactement ce que le build lit, avec les mêmes
   requêtes (`src/lib/requetes-wordpress.ts`), et compare à l'empreinte mémorisée (clé `wordpress-contenu`).
   Le déclencheur de build (`DEPLOY_HOOK_URL`) n'est appelé que si ce que le site affiche a changé.

Après chaque changement d'alerte, le passage suivant relit le contenu une fois de plus, même sans nouvelle alerte
(clé `wordpress-a-confirmer`) : WordPress enregistre parfois le texte puis les champs ACF en deux temps dans la même
seconde, donc sous la même date de modification.

Règle à respecter : toute donnée WordPress lue par le site passe par `src/lib/requetes-wordpress.ts`. Un champ lu
ailleurs ne serait pas comparé, et sa modification ne mettrait pas le site à jour.

## Le signal

- Envoyé par l'extension `lecuistologue-mise-a-jour` (dossier voisin), sans réglage.
- Il part à la fin de la requête d'enregistrement, donc après la sauvegarde du titre, du contenu et des champs ACF.
- Types suivis : pages, articles, formules, options, prestations, questions. Un nouveau type lu par le site
  s'ajoute à trois endroits : `LCMAJ_TYPES` dans l'extension, `SEGMENTS_WORDPRESS` dans le Worker et la requête
  correspondante dans `src/lib/requetes-wordpress.ts`.
- Il ne contient aucune donnée et aucun secret : il demande seulement une vérification. Un appel venu d'ailleurs
  ne peut donc pas forcer un build, et les vérifications sont limitées à une série par tranche de 15 secondes.
- À chaque signal, le Worker vérifie tout de suite, puis une seconde fois 15 secondes plus tard (enregistrement
  pas encore visible, ou second enregistrement arrivé entre-temps).

Délai observé le 27/12/2026 avec le seul contrôle programmé : site à jour 2 min 30 après l'enregistrement
(enregistrement fait juste avant un passage ; jusqu'à 17 minutes dans le pire cas). Avec le signal, le délai
attendu est celui du build seul, environ 2 minutes.

## Ce qui ne déclenche rien, volontairement

- Un brouillon enregistré, un contenu privé : rien de publié n'a changé.
- « Mettre à jour » cliqué sans rien changer, ou la modification d'un champ que le site n'affiche pas : la date
  change dans WordPress, pas le contenu lu par le site.
- Une page publiée que le site ne lit pas.
- Une modification de la médiathèque seule (texte alternatif d'une image) : enregistrer le contenu qui utilise
  l'image pour la répercuter.

Exception : pour un article du journal, la date de modification fait partie de ce que le site lit. Un article
ré-enregistré sans changement relance donc un build.

Si le contenu ne peut pas être relu (WordPress indisponible un instant, champ demandé par le site absent de
WordPress), le Worker s'en tient à l'alerte : il préfère un build de trop à un site pas à jour.

## Installer ou mettre à jour l'extension

1. Compresser le dossier `lecuistologue-mise-a-jour` en `.zip`.
2. Dans WordPress : Extensions → Ajouter → Téléverser une extension, puis Activer.

Pour la retirer : la désactiver puis la supprimer. Le contrôle programmé continue de fonctionner seul.

## Vérifier la chaîne

1. Modifier un champ d'un contenu publié et enregistrer.
2. Suivre : `npx wrangler deployments list` (un nouveau déploiement apparaît), puis la page concernée en ligne.
3. Remettre le texte d'origine et enregistrer : un second build rétablit le site.

Les essais locaux du Worker (faux WordPress, faux déclencheur) couvrent : rien d'enregistré, champ modifié,
enregistrement sans changement, contenu publié ou retiré, type de contenu ou champ manquant, WordPress en panne
ou limité (429), déclencheur refusé, signaux rapprochés, enregistrement pendant une vérification, premier passage.
