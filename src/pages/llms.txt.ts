/*
 * /llms.txt : présentation factuelle du Cuistologue pour les assistants IA (ChatGPT, Perplexity, Gemini, Claude…).
 * Générée au build à partir des mêmes données que le site (site-data + WordPress) : prix, formules et FAQ restent
 * toujours alignés sur les pages. Aucune information qui ne figure pas déjà sur le site.
 */
import type { APIRoute } from "astro";
import { site } from "../lib/site-data";
import { getFormules, getOptions, getFaq } from "../lib/contenu";
import { routineAbonnement } from "../lib/formules-data";

export const GET: APIRoute = async () => {
  const [formules, options, faq] = await Promise.all([getFormules(), getOptions(), getFaq()]);
  const u = (chemin: string) => `${site.url}${chemin}`;

  const lignes = [
    `# ${site.name}`,
    "",
    `> ${site.name} est un cuisinier à domicile (chef à domicile) spécialiste de la cuisine du quotidien. ` +
      `${site.founder} prépare chez ses clients, en une seule session, les repas de leur semaine, ` +
      `dans l'Oise, le Val-d'Oise, les Yvelines et l'Eure (Vexin). Prestation de services à la personne : ` +
      `50 % de crédit d'impôt, avec l'avance immédiate de l'URSSAF.`,
    "",
    "## Faits clés",
    `- Fondateur : ${site.founder}`,
    `- Basé à : ${site.location.city} (${site.location.region})`,
    `- Zone d'intervention : ${site.areas.map((a) => `${a.name} (${a.code})`).join(", ")}`,
    `- Téléphone : ${site.phone.display}`,
    `- E-mail : ${site.email}`,
    `- Déclaré organisme de services à la personne (SIREN ${site.siren}) : crédit d'impôt de 50 %, avance immédiate possible`,
    `- Déroulé : échange sur les habitudes et les envies, menus personnalisés, courses possibles, cuisine sur place, réfrigérateur organisé, cuisine rendue propre`,
    "",
    "## Formules (prix par session)",
    ...formules.map(
      (f) =>
        `- ${f.titre} (${f.portions}, ${f.duree.toLowerCase()}) : session unique ${f.ponctuelle.prixPlein} ` +
        `(${f.ponctuelle.prixReduit} après crédit d'impôt) ; routine de ${routineAbonnement.semaines} semaines ` +
        `${f.routine.prixPlein} par session (${f.routine.prixReduit} après crédit d'impôt)`,
    ),
    "",
    "## Options",
    ...options.map(
      (o) =>
        `- ${o.titre} : ${o.prix.replace(/\s*\*$/, "")} (${o.prixReduit} après crédit d'impôt)` +
        (o.precision ? `. ${o.precision.replace(/^\*/, "").replace(/\s+/g, " ").trim()}` : ""),
    ),
    "",
    "## Pages",
    `- [Accueil](${u("/")}) : présentation, déroulé, avis clients`,
    `- [Formules et tarifs](${u("/formules/")}) : formules, prix, options`,
    `- [Crédit d'impôt et avance immédiate](${u("/avanceimmediate/")}) : fonctionnement du crédit d'impôt de 50 %`,
    `- [Zone d'intervention](${u("/zone-intervention/")}) : départements et communes desservis`,
    ...site.areas.map((a) => `- [Cuisinier à domicile dans ${a.prep}](${u(`/cuisinier-a-domicile-${a.slug}/`)})`),
    `- [À propos](${u("/a-propos/")}) : parcours et valeurs de ${site.founder}`,
    `- [FAQ](${u("/faq/")}) : questions fréquentes`,
    `- [Journal](${u("/journal/")}) : articles`,
    `- [Contact et devis](${u("/contact/")})`,
    "",
    "## Questions fréquentes",
    ...faq
      .filter((q) => !/construit ce site/i.test(q.q))
      .flatMap((q) => [`### ${q.q}`, q.texte, ""]),
  ];

  return new Response(lignes.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
