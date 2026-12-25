<?php
/**
 * Settings → Accessibility admin screen.
 * All styles live in assets/css/rpwa-admin.css (no inline CSS).
 */

if (!defined('ABSPATH')) {
    exit;
}

class RPWA_Settings
{
    const PAGE_SLUG = 'rpwa-settings';

    public function run()
    {
        add_action('admin_menu', [$this, 'add_menu']);
        add_action('admin_enqueue_scripts', [$this, 'enqueue_assets']);
    }

    public function add_menu()
    {
        add_options_page(
            __('Accessibility', 'website-accessibility-by-rankplus'),
            __('Accessibility', 'website-accessibility-by-rankplus'),
            'manage_options',
            self::PAGE_SLUG,
            [$this, 'render_page']
        );
    }

    public function enqueue_assets($hook)
    {
        // The rating notice shows on the Dashboard and Plugins screens.
        if (!in_array($hook, ['settings_page_' . self::PAGE_SLUG, 'index.php', 'plugins.php'], true)) {
            return;
        }
        wp_enqueue_style(
            'rpwa-admin',
            RPWA_URL . 'assets/css/rpwa-admin.css',
            [],
            RPWA_VERSION
        );
    }

    private function feature_labels()
    {
        return [
            'screen_reader'        => __('Highlight hidden elements', 'website-accessibility-by-rankplus'),
            'keyboard_nav'         => __('Keyboard navigation', 'website-accessibility-by-rankplus'),
            'smart_nav'            => __('Smart navigation (number keys)', 'website-accessibility-by-rankplus'),
            'text_reader'          => __('Text reader', 'website-accessibility-by-rankplus'),
            'voice_commands'       => __('Voice commands', 'website-accessibility-by-rankplus'),
            'contrast_high'        => __('High contrast', 'website-accessibility-by-rankplus'),
            'contrast_dark'        => __('Dark contrast', 'website-accessibility-by-rankplus'),
            'contrast_light'       => __('Light contrast', 'website-accessibility-by-rankplus'),
            'contrast_monochrome'  => __('Monochrome', 'website-accessibility-by-rankplus'),
            'contrast_low_sat'     => __('Low saturation', 'website-accessibility-by-rankplus'),
            'contrast_high_sat'    => __('High saturation', 'website-accessibility-by-rankplus'),
            'color_protanopia'     => __('Protanopia', 'website-accessibility-by-rankplus'),
            'color_deuteranopia'   => __('Deuteranopia', 'website-accessibility-by-rankplus'),
            'color_tritanopia'     => __('Tritanopia', 'website-accessibility-by-rankplus'),
            'color_achromatopsia'  => __('Achromatopsia', 'website-accessibility-by-rankplus'),
            'font_size'            => __('Text size', 'website-accessibility-by-rankplus'),
            'line_spacing'         => __('Line spacing', 'website-accessibility-by-rankplus'),
            'word_spacing'         => __('Word spacing', 'website-accessibility-by-rankplus'),
            'letter_spacing'       => __('Letter spacing', 'website-accessibility-by-rankplus'),
            'cursor_white'         => __('White cursor', 'website-accessibility-by-rankplus'),
            'cursor_black'         => __('Black cursor', 'website-accessibility-by-rankplus'),
            'stop_animations'      => __('Stop animations', 'website-accessibility-by-rankplus'),
            'page_zoom'            => __('Page zoom', 'website-accessibility-by-rankplus'),
            'readable_font'        => __('Readable font', 'website-accessibility-by-rankplus'),
            'image_descriptions'   => __('Image descriptions', 'website-accessibility-by-rankplus'),
            'highlight_links'      => __('Highlight links', 'website-accessibility-by-rankplus'),
            'highlight_headings'   => __('Highlight headings', 'website-accessibility-by-rankplus'),
            'bionic_reading'       => __('Bionic reading', 'website-accessibility-by-rankplus'),
            'magnifier'            => __('Magnifier', 'website-accessibility-by-rankplus'),
            'reading_focus'        => __('Reading focus', 'website-accessibility-by-rankplus'),
            'virtual_keyboard'     => __('Virtual keyboard', 'website-accessibility-by-rankplus'),
        ];
    }

    private function section_labels()
    {
        return [
            'navigation' => __('Navigation', 'website-accessibility-by-rankplus'),
            'contrast'   => __('Contrast & color', 'website-accessibility-by-rankplus'),
            'content'    => __('Content', 'website-accessibility-by-rankplus'),
        ];
    }

    private function speech_lang_labels()
    {
        return [
            'auto' => __('Automatic (page language)', 'website-accessibility-by-rankplus'),
            'he'   => __('Hebrew', 'website-accessibility-by-rankplus'),
            'en'   => __('English', 'website-accessibility-by-rankplus'),
            'ar'   => __('Arabic', 'website-accessibility-by-rankplus'),
            'ru'   => __('Russian', 'website-accessibility-by-rankplus'),
            'de'   => __('German', 'website-accessibility-by-rankplus'),
        ];
    }

    /**
     * Persist the settings form.
     *
     * Fields that cannot be stored as submitted are reported back instead of
     * being silently replaced by a default — the caller renders the message as
     * a notice-error and re-shows the rejected entry (WCAG 3.3.1).
     *
     * @return array{errors: array<string,string>, sticky: array<string,string>}
     */
    private function save_settings()
    {
        check_admin_referer('rpwa_settings');

        $errors = [];
        $sticky = [];

        update_option('rpwa_enabled', isset($_POST['rpwa_enabled']) ? '1' : '0');
        update_option('rpwa_attribution', isset($_POST['rpwa_attribution']) ? '1' : '0');
        update_option('rpwa_form_labels_autofix', isset($_POST['rpwa_form_labels_autofix']) ? '1' : '0');
        update_option('rpwa_page', isset($_POST['rpwa_page']) ? absint($_POST['rpwa_page']) : 0);

        // Main color: sanitize_hex_color() only checks the syntax, so a valid
        // but mid-toned pick could still leave the toolbar unreadable. Colors
        // where NEITHER #ffffff nor the near-black ink reaches 4.5:1 are rejected — the
        // widget has no third ink to fall back to — and the previous color is
        // kept rather than quietly swapped for the default. An absent field
        // (older browser, disabled input) leaves the stored color alone.
        $raw_color = isset($_POST['rpwa_color']) ? sanitize_text_field(wp_unslash($_POST['rpwa_color'])) : '';
        if ($raw_color !== '') {
            $clean_color = sanitize_hex_color($raw_color);
            if (!$clean_color) {
                $errors['rpwa_color'] = __('Main color: that is not a valid color value, so it was not saved and the previous color was kept.', 'website-accessibility-by-rankplus');
            } elseif (!RPWA_Widget::color_has_legible_ink($clean_color)) {
                $errors['rpwa_color'] = __('Main color: that color is too light for white text and too dark for black text, so the toolbar text could not stay readable on it. Choose a darker or a lighter color. The previous color was kept.', 'website-accessibility-by-rankplus');
                $sticky['rpwa_color'] = $clean_color;
            } else {
                update_option('rpwa_color', $clean_color);
            }
        }

        $position = (isset($_POST['rpwa_position']) && $_POST['rpwa_position'] === 'right') ? 'right' : 'left';
        update_option('rpwa_position', $position);

        $speech_lang = isset($_POST['rpwa_speech_lang']) ? sanitize_key(wp_unslash($_POST['rpwa_speech_lang'])) : 'auto';
        if (!in_array($speech_lang, RPWA_Widget::SPEECH_LANGS, true)) {
            $speech_lang = 'auto';
        }
        update_option('rpwa_speech_lang', $speech_lang);

        $features = [];
        $posted   = isset($_POST['rpwa_features']) && is_array($_POST['rpwa_features'])
            ? array_map('sanitize_text_field', wp_unslash($_POST['rpwa_features']))
            : [];
        foreach (RPWA_Widget::FEATURE_KEYS as $keys) {
            foreach ($keys as $k) {
                $features[$k] = (isset($posted[$k]) && $posted[$k] === '1') ? '1' : '0';
            }
        }
        update_option('rpwa_features', $features);

        return ['errors' => $errors, 'sticky' => $sticky];
    }

    /**
     * The whitelisted notice code carried in the URL, if any. Read both to
     * render the notice and to mark the field that notice names as invalid.
     */
    private function notice_code()
    {
        // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only whitelisted notice code set by our own wp_safe_redirect after the nonce-verified admin-post handler; no state change here.
        return isset($_GET['rpwa-msg']) ? sanitize_key(wp_unslash($_GET['rpwa-msg'])) : '';
    }

    /**
     * One-time notices from the statement admin-post handlers (whitelisted
     * message codes only — never echoes request values).
     */
    private function statement_notice($msg)
    {
        // phpcs:disable WordPress.Security.NonceVerification.Recommended -- read-only whitelisted notice codes set by our own wp_safe_redirect after the nonce-verified admin-post handler; no state change here.
        if ($msg === '') {
            return;
        }
        $text = '';
        $type = 'success';
        // Set for field-level errors: the id of the paragraph that the offending
        // input points at with aria-describedby.
        $id   = '';
        if ($msg === 'statement_saved') {
            $text = __('Statement details saved.', 'website-accessibility-by-rankplus');
        } elseif ($msg === 'page_created') {
            $text = __('A draft accessibility statement page was created. Review it, adjust the wording to match your website, and publish it.', 'website-accessibility-by-rankplus');
            $page_id = isset($_GET['rpwa-page-id']) ? absint($_GET['rpwa-page-id']) : 0;
            if ($page_id && current_user_can('edit_page', $page_id)) {
                $edit_link = get_edit_post_link($page_id);
                if ($edit_link) {
                    $text .= ' <a href="' . esc_url($edit_link) . '">' . esc_html__('Edit the draft page', 'website-accessibility-by-rankplus') . '</a>';
                }
            }
        } elseif ($msg === 'page_failed') {
            $text = __('The statement page could not be created. Please try again.', 'website-accessibility-by-rankplus');
            $type = 'error';
        } elseif ($msg === 'email_invalid') {
            $text = __('Contact email: that is not a valid email address, so nothing was generated and the previously saved address was kept. Correct the address and submit again.', 'website-accessibility-by-rankplus');
            $type = 'error';
            $id   = 'rpwa-statement-email-error';
        }
        if ($text !== '') {
            // Field errors are deliberately NOT dismissible: the paragraph is
            // the aria-describedby target of the input it names, so dismissing
            // it would strip that input's error text from the a11y tree.
            $classes = 'notice notice-' . $type . ($id === '' ? ' is-dismissible' : '');
            echo '<div class="' . esc_attr($classes) . '"><p'
                . ($id === '' ? '' : ' id="' . esc_attr($id) . '"')
                . '>' . wp_kses_post($text) . '</p></div>';
        }
        // phpcs:enable WordPress.Security.NonceVerification.Recommended
    }

    public function render_page()
    {
        if (!current_user_can('manage_options')) {
            return;
        }

        $saved       = false;
        $save_errors = [];
        $sticky      = [];
        if (isset($_POST['rpwa_save']) && check_admin_referer('rpwa_settings')) {
            $result      = $this->save_settings();
            $save_errors = $result['errors'];
            $sticky      = $result['sticky'];
            // Never show the green "saved" line next to a rejected field — that
            // is exactly the contradiction that hides the failure from the user.
            $saved       = empty($save_errors);
        }

        $enabled             = get_option('rpwa_enabled', '0');
        $page_id             = (int) get_option('rpwa_page', 0);
        $color               = isset($sticky['rpwa_color']) ? $sticky['rpwa_color'] : RPWA_Widget::stored_color();
        $position            = get_option('rpwa_position', 'left');
        $features            = get_option('rpwa_features', []);
        $speech_lang         = get_option('rpwa_speech_lang', 'auto');
        $form_labels_autofix = get_option('rpwa_form_labels_autofix', '1');
        $attribution         = get_option('rpwa_attribution', '1');

        $statement_org          = get_option('rpwa_statement_org', get_bloginfo('name'));
        $statement_email        = get_option('rpwa_statement_email', get_bloginfo('admin_email'));
        $statement_phone        = get_option('rpwa_statement_phone', '');
        $statement_jurisdiction = get_option('rpwa_statement_jurisdiction', 'generic');

        // A contact email the statement handler refused is parked in a
        // per-user transient so the field comes back with what was typed
        // instead of making the admin reconstruct it from memory.
        $notice_code    = $this->notice_code();
        $rejected_email = get_transient('rpwa_statement_email_rejected_' . get_current_user_id());
        if ($rejected_email !== false) {
            delete_transient('rpwa_statement_email_rejected_' . get_current_user_id());
            if ($notice_code === 'email_invalid') {
                $statement_email = $rejected_email;
            }
        }

        $pages          = get_pages(['post_status' => 'publish,draft']);
        $feature_labels = $this->feature_labels();
        $section_labels = $this->section_labels();
        ?>
        <div class="wrap rpwa-wrap">
            <h1><?php rpwa_e_brand(__('Accessibility+ - Accessibility toolbar by Rank+', 'website-accessibility-by-rankplus')); ?></h1>

            <?php if ($saved): ?>
                <div class="notice notice-success is-dismissible"><p><?php esc_html_e('Settings saved.', 'website-accessibility-by-rankplus'); ?></p></div>
            <?php endif; ?>

            <?php foreach ($save_errors as $field => $message): ?>
                <?php
                // Not dismissible on purpose — the paragraph is the field's
                // aria-describedby target (see statement_notice()).
                ?>
                <div class="notice notice-error"><p id="<?php echo esc_attr($field); ?>_error"><?php echo esc_html($message); ?></p></div>
            <?php endforeach; ?>

            <?php $this->statement_notice($notice_code); ?>

            <?php if (class_exists('RankPlus_Accessibility') && get_option('rankplus_accessibility_enabled', '0') === '1'): ?>
                <div class="notice notice-warning">
                    <p><?php rpwa_e_brand(__('Another Rank+ accessibility toolbar is already active on this site. Two floating toolbars will confuse visitors — please keep only one of them enabled.', 'website-accessibility-by-rankplus')); ?></p>
                </div>
            <?php endif; ?>

            <?php RPWA_Review::render_card(); ?>

            <form method="post">
                <?php wp_nonce_field('rpwa_settings'); ?>

                <div class="rpwa-card">
                    <h2><?php esc_html_e('Accessibility toolbar', 'website-accessibility-by-rankplus'); ?></h2>
                    <table class="form-table" role="presentation">
                        <tr>
                            <th scope="row"><?php esc_html_e('Enable toolbar', 'website-accessibility-by-rankplus'); ?></th>
                            <td>
                                <label for="rpwa_enabled">
                                    <input type="checkbox" id="rpwa_enabled" name="rpwa_enabled" value="1" <?php checked($enabled, '1'); ?>>
                                    <?php esc_html_e('Show the floating accessibility button on the website', 'website-accessibility-by-rankplus'); ?>
                                </label>
                                <p class="description"><?php esc_html_e('Visitors can open the toolbar on any page and adapt the website to their needs.', 'website-accessibility-by-rankplus'); ?></p>
                            </td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="rpwa_color"><?php esc_html_e('Main color', 'website-accessibility-by-rankplus'); ?></label></th>
                            <td>
                                <input type="color" id="rpwa_color" name="rpwa_color" value="<?php echo esc_attr($color); ?>" class="rpwa-color-input"
                                    <?php if (isset($save_errors['rpwa_color'])): ?>aria-invalid="true" aria-describedby="rpwa_color_error"<?php endif; ?>>
                                <p class="description"><?php esc_html_e('The toolbar automatically switches its header and button text to white or black to stay legible on the color you pick. A mid-toned color that is readable with neither is not accepted — choose a clearly darker or clearly lighter one.', 'website-accessibility-by-rankplus'); ?></p>
                            </td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="rpwa_position"><?php esc_html_e('Button position', 'website-accessibility-by-rankplus'); ?></label></th>
                            <td>
                                <select id="rpwa_position" name="rpwa_position">
                                    <option value="left" <?php selected($position, 'left'); ?>><?php esc_html_e('Left', 'website-accessibility-by-rankplus'); ?></option>
                                    <option value="right" <?php selected($position, 'right'); ?>><?php esc_html_e('Right', 'website-accessibility-by-rankplus'); ?></option>
                                </select>
                                <p class="description"><?php esc_html_e('Pick the side that does not cover a chat or cart button. A menu link, a Gutenberg button or a page-builder button that links to #rpwa-accessibility opens the toolbar too.', 'website-accessibility-by-rankplus'); ?></p>
                            </td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="rpwa_page"><?php esc_html_e('Accessibility statement page', 'website-accessibility-by-rankplus'); ?></label></th>
                            <td>
                                <select id="rpwa_page" name="rpwa_page">
                                    <option value="0"><?php esc_html_e('— None —', 'website-accessibility-by-rankplus'); ?></option>
                                    <?php foreach ($pages as $page): ?>
                                        <?php
                                        // The home page is never the statement, and an
                                        // untitled page would be a blank line in this list.
                                        if (RPWA_Widget::is_home_page($page->ID)) {
                                            continue;
                                        }
                                        $page_label = trim($page->post_title) !== '' ? $page->post_title : '#' . $page->ID . ' (' . $page->post_name . ')';
                                        ?>
                                        <option value="<?php echo esc_attr($page->ID); ?>" <?php selected($page_id, $page->ID); ?>>
                                            <?php echo esc_html($page_label); ?>
                                        </option>
                                    <?php endforeach; ?>
                                </select>
                                <p class="description"><?php esc_html_e('The page opened by the "Accessibility statement" link in the toolbar. You can generate one below. The link is shown to visitors only after the page is published.', 'website-accessibility-by-rankplus'); ?></p>
                            </td>
                        </tr>
                    </table>
                </div>

                <div class="rpwa-card">
                    <h2><?php esc_html_e('Toolbar features', 'website-accessibility-by-rankplus'); ?></h2>
                    <p class="description"><?php esc_html_e('You can hide individual features from the toolbar. By default all features are available.', 'website-accessibility-by-rankplus'); ?></p>
                    <?php foreach (RPWA_Widget::FEATURE_KEYS as $section => $keys): ?>
                        <h3><?php echo esc_html($section_labels[$section]); ?></h3>
                        <div class="rpwa-features-grid">
                            <?php foreach ($keys as $k):
                                $checked = !isset($features[$k]) || $features[$k] === '1'; ?>
                                <label class="rpwa-feature-row">
                                    <input type="checkbox" name="rpwa_features[<?php echo esc_attr($k); ?>]" value="1" <?php checked($checked); ?>>
                                    <span><?php echo esc_html($feature_labels[$k] ?? $k); ?></span>
                                </label>
                            <?php endforeach; ?>
                        </div>
                    <?php endforeach; ?>
                </div>

                <div class="rpwa-card">
                    <h2><?php esc_html_e('Language & behavior', 'website-accessibility-by-rankplus'); ?></h2>
                    <table class="form-table" role="presentation">
                        <tr>
                            <th scope="row"><label for="rpwa_speech_lang"><?php esc_html_e('Reading & voice-command language', 'website-accessibility-by-rankplus'); ?></label></th>
                            <td>
                                <select id="rpwa_speech_lang" name="rpwa_speech_lang">
                                    <?php foreach ($this->speech_lang_labels() as $value => $label): ?>
                                        <option value="<?php echo esc_attr($value); ?>" <?php selected($speech_lang, $value); ?>><?php echo esc_html($label); ?></option>
                                    <?php endforeach; ?>
                                </select>
                            </td>
                        </tr>
                        <tr>
                            <th scope="row"><?php esc_html_e('Automatic form-field labels', 'website-accessibility-by-rankplus'); ?></th>
                            <td>
                                <label for="rpwa_form_labels_autofix">
                                    <input type="checkbox" id="rpwa_form_labels_autofix" name="rpwa_form_labels_autofix" value="1" <?php checked($form_labels_autofix, '1'); ?>>
                                    <?php esc_html_e('Automatically add an aria-label to unlabeled form fields', 'website-accessibility-by-rankplus'); ?>
                                </label>
                                <p class="description"><?php esc_html_e('Any input, select, or textarea without a label or aria-label gets one automatically — derived from its linked label text, placeholder, title, or field name. Fields that are already labeled are never touched.', 'website-accessibility-by-rankplus'); ?></p>
                            </td>
                        </tr>
                        <tr>
                            <th scope="row"><?php rpwa_e_brand(__('Rank+ credit', 'website-accessibility-by-rankplus')); ?></th>
                            <td>
                                <label for="rpwa_attribution">
                                    <input type="checkbox" id="rpwa_attribution" name="rpwa_attribution" value="1" <?php checked($attribution, '1'); ?>>
                                    <?php rpwa_e_brand(__('Show a small "Powered by Rank+" link in the toolbar footer', 'website-accessibility-by-rankplus')); ?>
                                </label>
                                <p class="description"><?php esc_html_e('This is a per-site choice — keep it on if you would like to support the plugin.', 'website-accessibility-by-rankplus'); ?></p>
                            </td>
                        </tr>
                    </table>
                </div>

                <p class="submit">
                    <button type="submit" name="rpwa_save" value="1" class="button button-primary"><?php esc_html_e('Save settings', 'website-accessibility-by-rankplus'); ?></button>
                </p>
            </form>

            <div class="rpwa-card">
                <h2><?php esc_html_e('Accessibility statement generator', 'website-accessibility-by-rankplus'); ?></h2>
                <p class="description"><?php esc_html_e('Many accessibility regulations expect websites to publish an accessibility statement. Fill in your details, then create a draft page on this site or download the statement as an HTML file.', 'website-accessibility-by-rankplus'); ?></p>
                <form method="post" action="<?php echo esc_url(admin_url('admin-post.php')); ?>">
                    <input type="hidden" name="action" value="rpwa_statement">
                    <?php wp_nonce_field('rpwa_statement'); ?>
                    <table class="form-table" role="presentation">
                        <tr>
                            <th scope="row"><label for="rpwa_statement_org"><?php esc_html_e('Organization / website name', 'website-accessibility-by-rankplus'); ?></label></th>
                            <td><input type="text" class="regular-text" id="rpwa_statement_org" name="rpwa_statement_org" value="<?php echo esc_attr($statement_org); ?>"></td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="rpwa_statement_email"><?php esc_html_e('Contact email', 'website-accessibility-by-rankplus'); ?></label></th>
                            <td><input type="email" class="regular-text" id="rpwa_statement_email" name="rpwa_statement_email" value="<?php echo esc_attr($statement_email); ?>"
                                <?php if ($notice_code === 'email_invalid'): ?>aria-invalid="true" aria-describedby="rpwa-statement-email-error"<?php endif; ?>></td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="rpwa_statement_phone"><?php esc_html_e('Contact phone (optional)', 'website-accessibility-by-rankplus'); ?></label></th>
                            <td><input type="text" class="regular-text" id="rpwa_statement_phone" name="rpwa_statement_phone" value="<?php echo esc_attr($statement_phone); ?>"></td>
                        </tr>
                        <tr>
                            <th scope="row"><label for="rpwa_statement_jurisdiction"><?php esc_html_e('Applicable standard', 'website-accessibility-by-rankplus'); ?></label></th>
                            <td>
                                <select id="rpwa_statement_jurisdiction" name="rpwa_statement_jurisdiction">
                                    <?php foreach (RPWA_Statement::jurisdiction_labels() as $value => $label): ?>
                                        <option value="<?php echo esc_attr($value); ?>" <?php selected($statement_jurisdiction, $value); ?>><?php echo esc_html($label); ?></option>
                                    <?php endforeach; ?>
                                </select>
                                <p class="description"><?php esc_html_e('Pick the regulation that applies to your region; the statement will reference the matching standard.', 'website-accessibility-by-rankplus'); ?></p>
                            </td>
                        </tr>
                    </table>
                    <p class="rpwa-statement-actions">
                        <button type="submit" name="rpwa_do" value="save" class="button"><?php esc_html_e('Save details', 'website-accessibility-by-rankplus'); ?></button>
                        <button type="submit" name="rpwa_do" value="create_page" class="button button-secondary"><?php esc_html_e('Create draft statement page', 'website-accessibility-by-rankplus'); ?></button>
                        <button type="submit" name="rpwa_do" value="download" class="button button-secondary"><?php esc_html_e('Download statement (HTML)', 'website-accessibility-by-rankplus'); ?></button>
                    </p>
                    <p class="description"><?php esc_html_e('The generated text is a starting point, not legal advice — review it and adapt it to your website before publishing.', 'website-accessibility-by-rankplus'); ?></p>
                </form>
            </div>

            <div class="rpwa-card rpwa-promo">
                <h2><?php rpwa_e_brand(__('From the makers of Rank+', 'website-accessibility-by-rankplus')); ?></h2>
                <p><?php rpwa_e_brand(__('This free plugin is built by the team behind Rank+ — the smart organic SEO platform. Rank+ runs your SEO for you: site audits, content, and ongoing optimization, all from one dashboard.', 'website-accessibility-by-rankplus')); ?></p>
                <p>
                    <a class="button button-secondary" href="https://www.rankplus.io/" target="_blank" rel="noopener">
                        <?php rpwa_e_brand(__('Discover Rank+', 'website-accessibility-by-rankplus')); ?>
                    </a>
                </p>
            </div>
        </div>
        <?php
    }
}
