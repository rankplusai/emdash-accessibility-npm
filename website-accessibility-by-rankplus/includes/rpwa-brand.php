<?php
/**
 * The brand name in right-to-left languages.
 *
 * "Rank+" ends in a plus sign, and a plus sign has no direction of its own:
 * inside Hebrew or Arabic text the browser draws it on the other side of the
 * word ("+Rank"). Wrapping the brand in <bdi dir="ltr"> keeps it whole.
 */

if (!defined('ABSPATH')) {
    exit;
}

/**
 * Escapes plain text and wraps every "Rank+" and "Accessibility+" in it. The result is HTML whose
 * only markup is that wrapper.
 */
function rpwa_brand_html($text)
{
    return str_replace(['Accessibility+', 'Rank+'], ['<bdi dir="ltr">Accessibility+</bdi>', '<bdi dir="ltr">Rank+</bdi>'], esc_html($text));
}

/** Prints plain text with the brand kept left-to-right. */
function rpwa_e_brand($text)
{
    echo wp_kses(rpwa_brand_html($text), ['bdi' => ['dir' => true]]);
}
