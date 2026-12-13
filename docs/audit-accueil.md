# Audit UX/UI, performance et SEO/GEO de la page d'accueil

Décembre 2026. Ce document décrit le lifting de la page d'accueil. Il a été implémenté en local et n'est pas commité.

## 1. Ce que disent les données

### Google Search Console (3 derniers mois)

- 221 clics pour 1 180 impressions. CTR de 18,7 %, position moyenne de 9,7.
- Les recherches sur la marque font presque tout le trafic : « le cuistologue » (47 clics, position 1,4) et « bruno pereira vaz » (14 clics).
- Les recherches hors marque ne rapportent aucun clic :
  - « chef a domicile oise » : position 8,9 ;
  - « cuisinier à domicile » : position 6,6 ;
  - « prix cuisinier a domicile » : position 50 ;
  - « cuisinier à domicile tarif » : position 31 ;
  - « avance immédiate crédit d'impôt » : position 89.
- « cuisiniste oise » génère 43 impressions en position 28. Cette requête est hors sujet ; on l'ignore.
- L'accueil fait 139 clics (position 3,2). `/cuisinier-a-domicile-oise/` fait 468 impressions pour seulement 11 clics (position 12,3). `/formules/` fait 216 impressions pour 3 clics.
- Appareils : 76 % des clics viennent du mobile.

### Google Analytics 4 (28 derniers jours)

- 129 utilisateurs, dont 90 % sur mobile. Taux d'engagement de 66 %.
- Aucun événement clé n'est déclaré : le site ne mesure aujourd'hui ni les demandes de devis, ni les appels.
- Pages les plus vues :
  - `/` : 177 vues, 30 s en moyenne ;
  - `/formules/` : 169 vues, 1 min 05 s ;
  - `/a-propos/` : 57 vues ;
  - `/zone-intervention/` : 36 vues ;
  - `/reserver/` : 35 vues.
- Canaux : recherche organique 48 %, réseaux sociaux 27 % (84 % d'engagement), accès direct 20 %, assistants IA 1 %.

### Conclusions

1. Le visiteur type arrive sur mobile et connaît déjà la marque. L'accueil doit donc le faire passer vite au devis ou à l'appel.
2. Le site ne capte presque pas les recherches génériques (« chef / cuisinier à domicile », « prix », « tarif »). L'accueil doit porter plus clairement le métier, la zone et le prix.
3. Les visiteurs s'intéressent surtout au prix et au fonctionnement : `/formules/` a le meilleur temps de lecture. L'accueil doit répondre à ces questions sans exiger de clic.

## 2. Constat sur l'ancienne version (mobile 375 px)

- Images : 27 images (662 Ko) téléchargées dès l'ouverture, sans chargement différé. Le logo seul était un SVG de 118 Ko (50 Ko compressé).
- Le H1 ne contenait ni « cuisinier à domicile » ni la zone.
- Valeurs : 4 cartes empilées, soit un long défilement. Le bandeau était une grande image recadrée, et la passoire et le poivron disparaissaient entre 800 et 1 024 px.
- Comment ça marche : 3 grandes illustrations empilées, à peu près un écran chacune.
- Avis : des cartes de hauteur égale avec beaucoup de vide, aucun lien vers Google, et 4 + 1 carte orpheline sur desktop.
- Il n'y avait pas d'appel à l'action persistant sur mobile, pas de FAQ sur l'accueil et pas de rappel du crédit d'impôt à côté du prix.
- CLS à 0 et HTML de 20 Ko : cette base était saine.

## 3. Ce qui a été fait

### Performance

| Mesure (mobile 375 px, chargement initial) | Avant | Après |
|---|---|---|
| Images téléchargées | 27 | 20 |
| Poids des images | 662 Ko | 141 Ko |
| LCP (élément) | 328 ms (bandeau cookies) | 380 ms (titre H1) |
| CLS | 0 | 0 |

Ces mesures sont faites en local, sans throttling réseau. Elles servent à comparer les deux versions entre elles, pas à prévoir les valeurs du terrain.

- Logo : le SVG de 118 Ko est remplacé par une image matricielle responsive (`logo-raster.png`), servie en WebP d'environ 24 Ko et chargée en priorité dans l'en-tête.
- Toutes les illustrations décoratives passent par `<Image>` avec `widths` et `sizes`, et leur chargement est différé. Les décors masqués en mobile ne sont plus téléchargés.
- Bandeau Valeurs : l'image pleine largeur est remplacée par un fond en CSS, une forme `clip-path` à l'identique. La passoire et le poivron sont deux petits détourages WebP (8 Ko et 14 Ko), positionnés en pourcentage : ils restent visibles à toutes les largeurs.
- La police Poppins 900 (le H1, élément LCP en mobile) est préchargée sur l'accueil seulement.

### UX/UI, par section

- Hero : une ligne d'accroche SEO est intégrée au H1 : « Cuisinier à domicile dans l'Oise, le Val-d'Oise, les Yvelines et l'Eure ». Les boutons se soulèvent au survol et répondent à la pression.
- Valeurs (mobile) : un carrousel horizontal aimanté, où la carte suivante dépasse pour inviter au geste. La section passe de 4 écrans à environ 1.
- Comment ça marche (mobile) : 3 lignes compactes (vignette + texte) reliées par un fil pointillé, comme une timeline. La section se lit en un seul écran.
- Offre : le prix est suivi de « après 50 % de crédit d'impôt, déduits immédiatement », avec un lien vers `/avanceimmediate/`.
- Avis : les textes longs sont coupés à 7 lignes avec un bouton « Lire la suite ». Un lien « Voir tous les avis sur Google » est ajouté. Sur desktop, 5 avis s'affichent en 3 + 2 au lieu de 4 + 1. Les points du carrousel mobile ont une zone tactile de 24 px.
- Nouveau module FAQ courte : 4 questions (fonctionnement, prix, courses, batch cooking), reprises de WordPress, puis un lien vers `/faq/`. Elles se déplient en accordéon natif (`<details>`), sans JavaScript.
- Zone d'intervention : les pastilles de départements renvoient maintenant vers les pages locales (`/cuisinier-a-domicile-oise/`…). La section se termine par un double appel à l'action : « Demander un devis » et le numéro de téléphone cliquable.
- Barre d'action collante en mobile (« Demander un devis » + « Appeler ») :
  - elle apparaît une fois le hero dépassé ;
  - elle disparaît quand l'appel à l'action de fin de page ou le pied de page est visible ;
  - elle reste masquée tant que le bandeau cookies est ouvert.

### Micro-interactions et dynamique de défilement

- Les titres, cartes, étapes, le bloc prix et les questions apparaissent en fondu et glissement léger au défilement. Les éléments d'un même groupe apparaissent en léger décalé.
- Ces apparitions sont faites 100 % en CSS (`animation-timeline: view()`) :
  - aucun JavaScript, aucun impact sur le LCP ;
  - désactivées si l'utilisateur a demandé à réduire les animations ;
  - le contenu reste affiché normalement sur les navigateurs non compatibles.
- Les apparitions utilisent la propriété `translate` (et non `transform`), pour ne pas casser les rotations et retournements existants.

### SEO et GEO

- H1 : le métier et la zone sont maintenant dans le titre principal.
- Meta description : réécrite, elle met en avant le métier, la zone, le bénéfice et le crédit d'impôt de 50 % (moins de 160 caractères).
- Données structurées : un schéma `WebSite` est ajouté sur l'accueil et relié au `LocalBusiness` existant.
- Maillage interne : liens ajoutés vers les 4 pages départementales, la page crédit d'impôt, la FAQ et le contact.
- `/llms.txt` : nouvelle fiche factuelle destinée aux assistants IA (ChatGPT, Perplexity, Gemini…). Elle contient l'identité, la zone, les formules et prix, les options, les pages clés et la FAQ complète. Elle est générée au build à partir des mêmes données que le site : elle reste donc toujours à jour. Elle est signalée dans le `<head>` par un `<link rel="alternate">`.

## 4. Recommandations (hors code de l'accueil)

Points 1 à 3 traités le 12 décembre 2026 :

- **1.** `generate_lead` et `contact_click` sont déclarés comme événements clés dans GA4. Trois dimensions personnalisées sont créées : `type_contact`, `emplacement` et `form_name`. `contact_click` envoie maintenant aussi l'emplacement du clic.
- **2.** La section « Combien coûte un cuisinier à domicile ? » est ajoutée sur `/formules/`. La meta description est corrigée : elle annonçait « 149 à 259 € », la vraie fourchette est 149 à 199 €.
- **3.** `/cuisinier-a-domicile-oise/` : le title, la meta description et l'intro ciblent « chef à domicile ». Les avis Google sont ajoutés sur les 4 pages départementales.

Ces changements de code ne sont pas encore commités.

1. **Déclarer des événements clés dans GA4** : `generate_lead` (envoi du formulaire), clic sur `tel:` et clic sur « Demander un devis ». Sans eux, on ne peut pas mesurer l'effet du lifting. C'est la priorité.
2. **Page `/formules/`** : ajouter une section « Combien coûte un cuisinier à domicile ? », avec un tableau des prix avant et après crédit d'impôt et un exemple chiffré. Elle vise les requêtes « prix » et « tarif » (positions 31 à 50 aujourd'hui).
3. **Page `/cuisinier-a-domicile-oise/`** : 468 impressions pour 11 clics. Retravailler le title et la meta description autour de « chef à domicile Oise » et ajouter des avis locaux.
4. **Article de journal « Avance immédiate : payer 50 % tout de suite »** : la requête est en position 89 aujourd'hui. Il faut un contenu de fond, relié depuis l'accueil et les formules.
5. **Fiche Google Business Profile** : demander des avis après chaque prestation. Il n'y en a que 6 aujourd'hui, alors que c'est le premier signal local.
6. **Réseaux sociaux** (27 % du trafic, 84 % d'engagement) : utiliser des liens avec paramètres UTM pour mesurer ce trafic, et faire pointer les liens directement vers `/formules/`.
7. Plus tard, quand le rythme de publication le justifiera : un webhook WordPress vers Cloudflare, pour reconstruire le site à chaque publication.
