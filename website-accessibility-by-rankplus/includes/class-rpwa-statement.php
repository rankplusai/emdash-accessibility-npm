<?php
/**
 * Accessibility statement generator.
 *
 * Builds a localized statement from the site owner's details, referencing
 * the standard relevant to the selected region. The owner can create a
 * draft page on the site or download the statement as an HTML file — both
 * via admin-post handlers guarded by nonce + capability checks.
 */

if (!defined('ABSPATH')) {
    exit;
}

class RPWA_Statement
{
    const JURISDICTIONS = ['generic', 'us', 'eu', 'de', 'uk', 'au', 'il'];

    public function run()
    {
        add_action('admin_post_rpwa_statement', [$this, 'handle_action']);
    }

    public static function jurisdiction_labels()
    {
        return [
            'generic' => __('General (WCAG 2.1 AA)', 'website-accessibility-by-rankplus'),
            'us'      => __('United States (ADA / Section 508)', 'website-accessibility-by-rankplus'),
            'eu'      => __('European Union (EN 301 549 / Web Accessibility Directive)', 'website-accessibility-by-rankplus'),
            'de'      => __('Germany (BITV 2.0 / BFSG)', 'website-accessibility-by-rankplus'),
            'uk'      => __('United Kingdom (Equality Act 2010)', 'website-accessibility-by-rankplus'),
            'au'      => __('Australia (Disability Discrimination Act)', 'website-accessibility-by-rankplus'),
            'il'      => __('Israel (IS 5568)', 'website-accessibility-by-rankplus'),
        ];
    }

    private function jurisdiction_sentence($jurisdiction)
    {
        $map = [
            'generic' => __('This is the conformance level referenced by most website accessibility regulations worldwide.', 'website-accessibility-by-rankplus'),
            'us'      => __('WCAG 2.1 AA is the standard commonly used to assess website accessibility under the Americans with Disabilities Act (ADA) and Section 508 of the Rehabilitation Act in the United States.', 'website-accessibility-by-rankplus'),
            'eu'      => __('WCAG 2.1 AA is the basis of EN 301 549, the standard referenced by the European Web Accessibility Directive and the European Accessibility Act.', 'website-accessibility-by-rankplus'),
            'de'      => __('WCAG 2.1 AA is the basis of BITV 2.0 and of the accessibility requirements of the Barrierefreiheitsstärkungsgesetz (BFSG) in Germany.', 'website-accessibility-by-rankplus'),
            'uk'      => __('WCAG 2.1 AA is the standard used to assess website accessibility under the Equality Act 2010 in the United Kingdom.', 'website-accessibility-by-rankplus'),
            'au'      => __('WCAG 2.1 AA is the standard referenced under the Disability Discrimination Act 1992 in Australia.', 'website-accessibility-by-rankplus'),
            'il'      => __('WCAG 2.1 AA is the basis of the Israeli Standard (IS) 5568 for internet content accessibility.', 'website-accessibility-by-rankplus'),
        ];
        return isset($map[$jurisdiction]) ? $map[$jurisdiction] : $map['generic'];
    }

    public function handle_action()
    {
        if (!current_user_can('manage_options')) {
            wp_die(esc_html__('You are not allowed to do that.', 'website-accessibility-by-rankplus'));
        }
        check_admin_referer('rpwa_statement');

        // The form always carries the four detail fields — persist them for
        // every action so "Create page" / "Download" never lose edits. The
        // contact email is the one exception: it is only stored once it has
        // survived validation intact (see below).
        $org   = isset($_POST['rpwa_statement_org']) ? sanitize_text_field(wp_unslash($_POST['rpwa_statement_org'])) : '';
        $phone = isset($_POST['rpwa_statement_phone']) ? sanitize_text_field(wp_unslash($_POST['rpwa_statement_phone'])) : '';
        $jurisdiction = isset($_POST['rpwa_statement_jurisdiction']) ? sanitize_key(wp_unslash($_POST['rpwa_statement_jurisdiction'])) : 'generic';
        if (!in_array($jurisdiction, self::JURISDICTIONS, true)) {
            $jurisdiction = 'generic';
        }

        // sanitize_email() silently empties or trims down anything it does not
        // like. Storing that result unannounced used to leave the owner with a
        // green "saved" notice and a statement that tells disabled visitors
        // nothing about how to report a barrier — so compare it against what
        // was actually typed and stop on any difference.
        $raw_email     = isset($_POST['rpwa_statement_email']) ? sanitize_text_field(wp_unslash($_POST['rpwa_statement_email'])) : '';
        $email         = sanitize_email($raw_email);
        $email_invalid = ($email !== $raw_email);

        update_option('rpwa_statement_org', $org);
        update_option('rpwa_statement_phone', $phone);
        update_option('rpwa_statement_jurisdiction', $jurisdiction);

        $do = isset($_POST['rpwa_do']) ? sanitize_key(wp_unslash($_POST['rpwa_do'])) : 'save';

        $redirect = admin_url('options-general.php?page=' . RPWA_Settings::PAGE_SLUG);

        if ($email_invalid) {
            // Park the rejected entry so the settings screen can re-show it
            // beside the error. Per user, since two admins can be editing.
            set_transient(
                'rpwa_statement_email_rejected_' . get_current_user_id(),
                $raw_email,
                5 * MINUTE_IN_SECONDS
            );
            wp_safe_redirect(add_query_arg('rpwa-msg', 'email_invalid', $redirect));
            exit;
        }

        update_option('rpwa_statement_email', $email);

        if ($do === 'download') {
            $this->send_download();
        }

        if ($do === 'create_page') {
            // In wp-admin __() resolves against the LOGGED-IN USER's profile
            // locale, but this content is stored once and then served to every
            // visitor inside the site locale's <html lang>/dir. Generate it in
            // the site locale so the markup and the text agree (WCAG 3.1.1) —
            // the download path does the equivalent via determine_locale().
            $switched = switch_to_locale(get_locale());
            $title    = __('Accessibility Statement', 'website-accessibility-by-rankplus');
            $content  = $this->statement_body_html();
            if ($switched) {
                restore_previous_locale();
            }

            $page_id = wp_insert_post([
                'post_type'    => 'page',
                'post_status'  => 'draft',
                'post_title'   => $title,
                'post_content' => $content,
            ], true);

            if (is_wp_error($page_id) || !$page_id) {
                wp_safe_redirect(add_query_arg('rpwa-msg', 'page_failed', $redirect));
                exit;
            }

            // Point the toolbar's statement link at the new page if none is set.
            if ((int) get_option('rpwa_page', 0) === 0) {
                update_option('rpwa_page', (int) $page_id);
            }

            wp_safe_redirect(add_query_arg([
                'rpwa-msg'     => 'page_created',
                'rpwa-page-id' => (int) $page_id,
            ], $redirect));
            exit;
        }

        wp_safe_redirect(add_query_arg('rpwa-msg', 'statement_saved', $redirect));
        exit;
    }

    /**
     * Statement paragraphs, built exclusively from translated literals and
     * escaped option values.
     *
     * @return string HTML fragment (headings + paragraphs), safe for post_content.
     */
    private function statement_body_html()
    {
        $org   = get_option('rpwa_statement_org', '');
        $email = get_option('rpwa_statement_email', '');
        $phone = get_option('rpwa_statement_phone', '');
        $jurisdiction = get_option('rpwa_statement_jurisdiction', 'generic');

        if ($org === '') {
            $org = get_bloginfo('name');
        }

        $html  = '<p>' . sprintf(
            /* translators: %s: organization or website name. */
            esc_html__('%s is committed to making its website accessible to as many people as possible, including people with disabilities, and to providing an equal and dignified browsing experience for all visitors.', 'website-accessibility-by-rankplus'),
            esc_html($org)
        ) . '</p>';

        $html .= '<h2>' . esc_html__('Conformance standard', 'website-accessibility-by-rankplus') . '</h2>';
        $html .= '<p>' . esc_html__('We aim for this website to conform to the Web Content Accessibility Guidelines (WCAG) 2.1 at Level AA.', 'website-accessibility-by-rankplus')
            . ' ' . esc_html($this->jurisdiction_sentence($jurisdiction)) . '</p>';

        $html .= '<h2>' . esc_html__('Accessibility features on this website', 'website-accessibility-by-rankplus') . '</h2>';
        $html .= '<p>' . esc_html__('The website offers an accessibility toolbar that lets visitors adjust the presentation to their needs, including:', 'website-accessibility-by-rankplus') . '</p>';
        $html .= '<ul>';
        $bullets = [
            __('Enlarging text and zooming the page', 'website-accessibility-by-rankplus'),
            __('High-contrast, dark, light, and monochrome color modes, plus color-blindness filters', 'website-accessibility-by-rankplus'),
            __('Adjustable line, word, and letter spacing and a readable font', 'website-accessibility-by-rankplus'),
            __('Enhanced keyboard navigation, a skip-to-content link, and screen-reader support', 'website-accessibility-by-rankplus'),
            __('Reading aloud of page text and voice commands (in supported browsers)', 'website-accessibility-by-rankplus'),
            __('Stopping animations, highlighting links and headings, a reading mask, and a screen magnifier', 'website-accessibility-by-rankplus'),
        ];
        foreach ($bullets as $bullet) {
            $html .= '<li>' . esc_html($bullet) . '</li>';
        }
        $html .= '</ul>';

        $html .= '<h2>' . esc_html__('Limitations', 'website-accessibility-by-rankplus') . '</h2>';
        $html .= '<p>' . esc_html__('Despite our efforts, some parts of the website may not yet be fully accessible. We keep working to improve accessibility on an ongoing basis.', 'website-accessibility-by-rankplus') . '</p>';

        $html .= '<h2>' . esc_html__('Feedback and contact', 'website-accessibility-by-rankplus') . '</h2>';
        if ($email !== '' || $phone !== '') {
            $html .= '<p>' . esc_html__('If you encounter an accessibility barrier on this website, or need information in an accessible format, please contact us and we will make every effort to help:', 'website-accessibility-by-rankplus') . '</p>';
            $html .= '<ul>';
            if ($email !== '') {
                $html .= '<li>' . esc_html__('Email:', 'website-accessibility-by-rankplus') . ' <a href="mailto:' . esc_attr($email) . '">' . esc_html($email) . '</a></li>';
            }
            if ($phone !== '') {
                $html .= '<li>' . esc_html__('Phone:', 'website-accessibility-by-rankplus') . ' ' . esc_html($phone) . '</li>';
            }
            $html .= '</ul>';
        } else {
            $html .= '<p>' . esc_html__('If you encounter an accessibility barrier on this website, or need information in an accessible format, you can reach us through the contact options published on this website and we will make every effort to help.', 'website-accessibility-by-rankplus') . '</p>';
        }

        $html .= '<p>' . sprintf(
            /* translators: %s: localized date. */
            esc_html__('This statement was last updated on %s.', 'website-accessibility-by-rankplus'),
            esc_html(date_i18n(get_option('date_format')))
        ) . '</p>';

        return $html;
    }

    /**
     * Stream the statement as a standalone HTML document download.
     */
    private function send_download()
    {
        // determine_locale() reflects the locale the translations actually
        // loaded with (user locale in admin) — get_locale() alone could stamp
        // a lang/dir that contradicts the language of the generated text.
        $locale  = function_exists('determine_locale') ? determine_locale() : get_locale();
        $lang    = str_replace('_', '-', $locale);
        $is_rtl  = in_array(substr($locale, 0, 2), ['ar', 'he', 'fa', 'ur', 'yi'], true);
        $dir     = $is_rtl ? 'rtl' : 'ltr';
        $title   = __('Accessibility Statement', 'website-accessibility-by-rankplus');

        nocache_headers();
        header('Content-Type: text/html; charset=utf-8');
        header('Content-Disposition: attachment; filename="accessibility-statement.html"');
        header('X-Content-Type-Options: nosniff');

        echo '<!DOCTYPE html>' . "\n";
        echo '<html lang="' . esc_attr($lang) . '" dir="' . esc_attr($dir) . '">' . "\n";
        echo '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">';
        echo '<title>' . esc_html($title) . '</title></head>' . "\n";
        echo '<body>' . "\n";
        echo '<h1>' . esc_html($title) . '</h1>' . "\n";
        // Built from translated literals + escaped values only; wp_kses_post
        // makes the escaping explicit at the echo (headings/paragraphs/lists/
        // mailto links are all in its allowlist).
        echo wp_kses_post($this->statement_body_html());
        echo "\n</body>\n</html>";
        exit;
    }
}
