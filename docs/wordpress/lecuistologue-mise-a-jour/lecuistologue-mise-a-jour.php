<?php
/**
 * Plugin Name: Le Cuistologue – mise à jour du site
 * Description: Prévient le site public (lecuistologue.fr) dès qu'un contenu est enregistré, pour qu'il se mette à jour sans attendre. Aucun réglage, aucune donnée transmise.
 * Version: 1.0.0
 * Author: Antoine Bruneau
 * Requires PHP: 7.4
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/** Adresse du signal côté site public (worker/index.ts du dépôt, route /api/contenu-modifie). */
const LCMAJ_ADRESSE = 'https://lecuistologue.fr/api/contenu-modifie';

/** Types de contenu lus par le site public. Un type ajouté dans WordPress et lu par le site doit être ajouté ici. */
const LCMAJ_TYPES = array( 'page', 'post', 'formule', 'option_formule', 'prestation', 'question' );

/**
 * Retient qu'un contenu lu par le site vient d'être enregistré, mis à la corbeille, restauré ou supprimé.
 * Le signal lui-même part une seule fois, à la fin de la requête (voir lcmaj_signaler).
 *
 * @param int|string $post_id Identifiant du contenu. ACF passe aussi « options », « user_3 » ou « term_4 » : ignorés.
 */
function lcmaj_noter( $post_id ) {
	if ( ! is_numeric( $post_id ) ) {
		return;
	}
	$post_id = (int) $post_id;
	if ( wp_is_post_revision( $post_id ) || wp_is_post_autosave( $post_id ) ) {
		return;
	}
	if ( 'auto-draft' === get_post_status( $post_id ) ) {
		return;
	}
	if ( ! in_array( get_post_type( $post_id ), LCMAJ_TYPES, true ) ) {
		return;
	}
	$GLOBALS['lcmaj_a_signaler'] = true;
}
add_action( 'save_post', 'lcmaj_noter', 99 );
add_action( 'acf/save_post', 'lcmaj_noter', 20 );
add_action( 'trashed_post', 'lcmaj_noter' );
add_action( 'untrashed_post', 'lcmaj_noter' );
add_action( 'before_delete_post', 'lcmaj_noter' );

/**
 * Envoie le signal, une fois, quand tout est enregistré (titre, contenu, champs ACF).
 * Le signal ne contient rien : le site public relit lui-même WordPress et ne se reconstruit
 * que si le contenu publié a changé. S'il échoue, le contrôle automatique du site (toutes
 * les 15 minutes) prend le relais.
 */
function lcmaj_signaler() {
	if ( empty( $GLOBALS['lcmaj_a_signaler'] ) ) {
		return;
	}
	wp_remote_post(
		LCMAJ_ADRESSE,
		array(
			'timeout'  => 3,
			'blocking' => false,
			'body'     => '',
		)
	);
}
add_action( 'shutdown', 'lcmaj_signaler' );
