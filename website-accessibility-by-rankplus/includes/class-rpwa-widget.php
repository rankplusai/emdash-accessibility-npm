<?php
/**
 * Front-end accessibility toolbar: asset enqueueing, skip link, and the
 * widget markup rendered into wp_footer. All CSS/JS ships in separate
 * enqueued files — nothing is printed inline.
 */

if (!defined('ABSPATH')) {
    exit;
}

class RPWA_Widget
{
    const OPTION_PREFIX = 'rpwa_';

    /**
     * Master list of individually toggleable features, grouped by panel
     * section. The settings screen renders one checkbox per key; the
     * renderer below skips any feature the site owner turned off.
     */
    const FEATURE_KEYS = [
        'navigation' => [
            'screen_reader', 'keyboard_nav', 'smart_nav', 'text_reader', 'voice_commands',
        ],
        'contrast' => [
            'contrast_high', 'contrast_dark', 'contrast_light', 'contrast_monochrome',
            'contrast_low_sat', 'contrast_high_sat',
            'color_protanopia', 'color_deuteranopia', 'color_tritanopia', 'color_achromatopsia',
        ],
        'content' => [
            'font_size', 'line_spacing', 'word_spacing', 'letter_spacing',
            'cursor_white', 'cursor_black', 'stop_animations', 'page_zoom', 'readable_font',
            'image_descriptions', 'highlight_links', 'highlight_headings',
            'bionic_reading', 'magnifier', 'reading_focus', 'virtual_keyboard',
        ],
    ];

    const SPEECH_LANGS = ['auto', 'he', 'en', 'ar', 'ru', 'de'];

    /** The launcher's default colour: the Rank+ accent (white on it is 5.11:1). */
    const DEFAULT_COLOR = '#1a66e8';

    /**
     * Earlier releases' defaults. A site that saved the settings form without
     * picking a colour stored one of these; it reads as today's default, so the
     * toolbar follows the current look without overriding a colour someone chose.
     */
    const LEGACY_DEFAULT_COLORS = ['#b04e00', '#d46400'];

    /**
     * Near-black ink used wherever white would be unreadable on the chosen
     * colour (relative luminance 0.01007).
     */
    const DARK_INK = '#0e1a2b';
    const DARK_INK_LUMINANCE = 0.01007;

    /** The panel's pale surface (#f5f8fc, relative luminance 0.93576). */
    const SURFACE_LUMINANCE = 0.93576;

    /**
     * The stored main colour as the settings screen and the toolbar should
     * read it: unsanitized input is the caller's job, but an earlier release's
     * default is read as the current one.
     */
    public static function stored_color()
    {
        $hex = get_option(self::OPTION_PREFIX . 'color', self::DEFAULT_COLOR);
        $hex = is_string($hex) ? strtolower($hex) : $hex;
        return in_array($hex, self::LEGACY_DEFAULT_COLORS, true) ? self::DEFAULT_COLOR : $hex;
    }

    private $cached_options = [];

    private function get_cached_option($key, $default = '')
    {
        if (!isset($this->cached_options[$key])) {
            $this->cached_options[$key] = get_option(self::OPTION_PREFIX . $key, $default);
        }
        return $this->cached_options[$key];
    }

    public function run()
    {
        if (!$this->is_enabled()) {
            return;
        }
        // Step aside for the paid Rank+ accessibility toolbar so a site never
        // shows two floating buttons; the paid plugin wins automatically.
        if ($this->paid_toolbar_active()) {
            return;
        }
        add_action('wp_enqueue_scripts', [$this, 'enqueue_assets'], 999);
        // Render before footer scripts (priority 20) so the widget DOM
        // exists when rpwa-widget.js parses and runs.
        add_action('wp_footer', [$this, 'render_widget'], 5);
        add_action('wp_body_open', [$this, 'render_skip_link'], 1);
    }

    /**
     * Inside a page builder's own front-end editor (Divi, Beaver Builder,
     * Bricks…) the floating toolbar would overlap the builder's controls, so
     * nothing is printed there. Decided per request, at output time.
     */
    private function stands_down()
    {
        return rpwa_is_builder_preview();
    }

    private function is_enabled()
    {
        return get_option(self::OPTION_PREFIX . 'enabled', '0') === '1';
    }

    /**
     * True when the paid Rank+ site-management plugin is present with its own
     * accessibility toolbar switched on. The settings screen also surfaces this
     * as an admin notice; this is the front-end enforcement so visitors never
     * see two stacked toolbars.
     */
    private function paid_toolbar_active()
    {
        return class_exists('RankPlus_Accessibility')
            && get_option('rankplus_accessibility_enabled', '0') === '1';
    }

    /**
     * WCAG relative luminance of a hex color, or null when the value is not a
     * parseable 3- or 6-digit hex. Every brand-derived token below is computed
     * from this one helper so they can never disagree with each other.
     */
    private static function relative_luminance($hex)
    {
        $hex = ltrim((string) $hex, '#');
        if (strlen($hex) === 3) {
            $hex = $hex[0] . $hex[0] . $hex[1] . $hex[1] . $hex[2] . $hex[2];
        }
        if (strlen($hex) !== 6 || !ctype_xdigit($hex)) {
            return null;
        }
        $channel = function ($c) {
            $c = hexdec($c) / 255;
            return $c <= 0.03928 ? $c / 12.92 : pow(($c + 0.055) / 1.055, 2.4);
        };
        return 0.2126 * $channel(substr($hex, 0, 2))
            + 0.7152 * $channel(substr($hex, 2, 2))
            + 0.0722 * $channel(substr($hex, 4, 2));
    }

    /**
     * Pick #ffffff or a near-black ink for text/icons drawn ON the chosen brand
     * color, whichever has the higher WCAG contrast. Keeps the toolbar header,
     * the "Reset all" button, and the launcher icon legible for ANY color the
     * owner picks — including a light brand color that would make white text
     * unreadable.
     */
    private function on_color_ink($hex)
    {
        $lum = self::relative_luminance($hex);
        if ($lum === null) {
            return '#ffffff';
        }
        // Contrast of the color vs white and vs the near-black ink; use
        // whichever ink reads better.
        $vs_white = 1.05 / ($lum + 0.05);
        $vs_dark  = ($lum + 0.05) / (self::DARK_INK_LUMINANCE + 0.05);
        return $vs_dark > $vs_white ? self::DARK_INK : '#ffffff';
    }

    /**
     * True when at least one of the two inks (#ffffff / DARK_INK) reaches the
     * 4.5:1 body-text ratio on the given color. Mid-tones in the narrow band
     * between the two thresholds fail BOTH, which is why the settings screen
     * rejects them instead of shipping an unreadable toolbar header.
     */
    public static function color_has_legible_ink($hex)
    {
        $lum = self::relative_luminance($hex);
        if ($lum === null) {
            return false;
        }
        // The exact luminance of the ink matters: a rounded value once
        // overstated the dark ink's ratio by ~4% and let a color through at
        // 4.31:1 while claiming 4.5:1.
        $vs_white = 1.05 / ($lum + 0.05);
        $vs_dark  = ($lum + 0.05) / (self::DARK_INK_LUMINANCE + 0.05);
        return $vs_white >= 4.5 || $vs_dark >= 4.5;
    }

    /**
     * The brand color used AS TEXT on the panel's pale surfaces (links, active
     * labels). A brand color that works as a fill can still fail 4.5:1 as text
     * on white, so fall back to the near-black ink when it does.
     */
    private function brand_ink($hex)
    {
        $lum = self::relative_luminance($hex);
        if ($lum === null) {
            return self::DARK_INK;
        }
        $vs_white = 1.05 / ($lum + 0.05);
        return $vs_white >= 4.5 ? (string) $hex : self::DARK_INK;
    }

    /**
     * Focus-ring color. A focus indicator is a non-text element, so it needs
     * 3:1 against the surface it sits on — the panel's pale surface #f5f8fc.
     */
    private function focus_color($hex)
    {
        $lum = self::relative_luminance($hex);
        if ($lum === null) {
            return self::DARK_INK;
        }
        $vs_surface = (self::SURFACE_LUMINANCE + 0.05) / ($lum + 0.05);
        return $vs_surface >= 3 ? (string) $hex : self::DARK_INK;
    }

    /**
     * The stored brand color, sanitized and checked for legible ink. The guard
     * on the settings save only protects values a human types into that form —
     * a color stored before this release, or a direct DB edit, can still hold a
     * mid-tone that clears NEITHER ink. Re-check at read time and fall back
     * rather than render an unreadable launcher.
     */
    private function widget_color()
    {
        if (!isset($this->cached_options['color'])) {
            $this->cached_options['color'] = self::stored_color();
        }
        $color = sanitize_hex_color($this->cached_options['color']);
        if (!$color || !self::color_has_legible_ink($color)) {
            return self::DEFAULT_COLOR;
        }
        return $color;
    }

    /**
     * Statement link is only offered to visitors once the page is actually
     * published — the generator creates a draft first, and linking a draft
     * would 404 for everyone but the owner. The home page is not a statement:
     * picked by mistake in the settings, it would send visitors who look for
     * the statement back to where they started.
     */
    private function statement_url()
    {
        $page_id = (int) $this->get_cached_option('page', 0);
        if (!$page_id || get_post_status($page_id) !== 'publish' || self::is_home_page($page_id)) {
            return '';
        }
        return (string) get_permalink($page_id);
    }

    /** True for the pages set as the site's front page or posts page. */
    public static function is_home_page($page_id)
    {
        return get_option('show_on_front') === 'page'
            && in_array((int) $page_id, [(int) get_option('page_on_front'), (int) get_option('page_for_posts')], true);
    }

    public function enqueue_assets()
    {
        if ($this->stands_down()) {
            return;
        }
        $color    = $this->widget_color();
        $position = $this->get_cached_option('position', 'left');

        $speech_lang = $this->get_cached_option('speech_lang', 'auto');
        if (!in_array($speech_lang, self::SPEECH_LANGS, true)) {
            $speech_lang = 'auto';
        }

        wp_enqueue_style(
            'rpwa-widget',
            RPWA_URL . 'assets/css/rpwa-widget.css',
            [],
            RPWA_VERSION
        );
        // The same brand tokens the widget root carries, repeated on :root.
        // The landmark chips, image-description labels and the magnifier are
        // appended to <body> — OUTSIDE #rpwa-widget — so they never inherit
        // custom properties declared on the widget root, and their ink would
        // silently fall back to the shipped default instead of tracking the
        // owner's colour. $color is sanitized hex and the other three are that
        // value or one of two literals, so nothing unsanitized lands here.
        wp_add_inline_style(
            'rpwa-widget',
            ':root{--rpwa-color:' . $color
                . ';--rpwa-on-color:' . $this->on_color_ink($color)
                . ';--rpwa-brand-ink:' . $this->brand_ink($color)
                . ';--rpwa-focus-color:' . $this->focus_color($color) . ';}'
        );
        wp_enqueue_script(
            'rpwa-widget',
            RPWA_URL . 'assets/js/rpwa-widget.js',
            [],
            RPWA_VERSION,
            true
        );
        wp_localize_script('rpwa-widget', 'RPWACfg', [
            'color'          => $color,
            'position'       => $position,
            'speechLang'     => $speech_lang,
            // In an editing canvas (Elementor, the Customizer) the toolbar is
            // shown but remembers nothing, and the visitor's saved settings
            // are not applied.
            'builderPreview' => rpwa_is_editing_canvas(),
            'i18n'           => $this->js_strings(),
        ]);
    }

    private function js_strings()
    {
        return [
            'altMissing'        => __('Image has no description', 'website-accessibility-by-rankplus'),
            'virtualKeyboard'   => __('Virtual keyboard', 'website-accessibility-by-rankplus'),
            'on'                => __('On', 'website-accessibility-by-rankplus'),
            'off'               => __('Off', 'website-accessibility-by-rankplus'),
            'readerHint'        => __('Click any text to hear it read aloud', 'website-accessibility-by-rankplus'),
            'pause'             => __('Pause', 'website-accessibility-by-rankplus'),
            'stop'              => __('Stop', 'website-accessibility-by-rankplus'),
            'resume'            => __('Resume', 'website-accessibility-by-rankplus'),
            'voiceMissing'      => __('This device has no voice for this language, so the text cannot be read aloud.', 'website-accessibility-by-rankplus'),
            'speechUnsupported' => __('Text-to-speech is not supported in this browser', 'website-accessibility-by-rankplus'),
            'voiceUnsupported'  => __('Voice commands are not supported in this browser', 'website-accessibility-by-rankplus'),
            'micOn'             => __('Voice commands are listening', 'website-accessibility-by-rankplus'),
            'micOff'            => __('Voice commands stopped', 'website-accessibility-by-rankplus'),
            'reenable'          => __('Re-enable accessibility', 'website-accessibility-by-rankplus'),
            'disableConfirm'    => __('Turn off the accessibility toolbar on this site?', 'website-accessibility-by-rankplus'),
            // Virtual-keyboard accessible names (glyph keys have no readable label).
            'close'             => __('Close', 'website-accessibility-by-rankplus'),
            'switchKeyboardLanguage' => __('Switch keyboard language', 'website-accessibility-by-rankplus'),
            'shift'             => __('Capital letters', 'website-accessibility-by-rankplus'),
            'space'             => __('Space', 'website-accessibility-by-rankplus'),
            'backspace'         => __('Backspace', 'website-accessibility-by-rankplus'),
            'enter'             => __('Enter', 'website-accessibility-by-rankplus'),
        ];
    }

    /**
     * Skip-to-content link for keyboard / screen-reader users (WCAG 2.4.1).
     * Visible only when focused. The static href="#content" is a no-JS
     * baseline; a delegated handler in rpwa-widget.js resolves the first
     * present content landmark, so the link works on themes without an
     * element with id="content".
     */
    public function render_skip_link()
    {
        if ($this->stands_down()) {
            return;
        }
        echo '<a class="rpwa-skip-link" href="#content">'
            . esc_html__('Skip to content', 'website-accessibility-by-rankplus') . '</a>';
    }

    private function feature_enabled($key)
    {
        $features = get_option(self::OPTION_PREFIX . 'features', []);
        if (!is_array($features) || empty($features)) {
            return true;
        }
        return !isset($features[$key]) || $features[$key] === '1';
    }

    /**
     * Allowlist for the hardcoded SVG icons. Used with wp_kses() directly at
     * each echo so static analysis (Plugin Check / PHPCS) can see the
     * escaping at the sink. The whole <svg> goes through wp_kses(), never
     * the shapes alone: WordPress 7.2's HTML-API sanitizer reads a bare
     * <path/> as an HTML element, drops its self-closing slash, and the
     * browser then nests every later shape inside the first one, so only
     * the first shape of each icon is drawn.
     */
    const ICON_KSES = [
        'svg' => [
            'viewbox' => true, 'fill' => true, 'stroke' => true, 'stroke-width' => true,
            'stroke-linecap' => true, 'stroke-linejoin' => true, 'aria-hidden' => true,
        ],
        'path' => [
            'd' => true, 'x' => true, 'y' => true, 'width' => true, 'height' => true,
            'rx' => true, 'cx' => true, 'cy' => true, 'r' => true,
            'fill' => true, 'stroke' => true, 'stroke-width' => true,
        ],
        'rect' => [
            'd' => true, 'x' => true, 'y' => true, 'width' => true, 'height' => true,
            'rx' => true, 'cx' => true, 'cy' => true, 'r' => true,
            'fill' => true, 'stroke' => true, 'stroke-width' => true,
        ],
        'circle' => [
            'd' => true, 'x' => true, 'y' => true, 'width' => true, 'height' => true,
            'rx' => true, 'cx' => true, 'cy' => true, 'r' => true,
            'fill' => true, 'stroke' => true, 'stroke-width' => true,
        ],
    ];

    const ICON_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="#364356" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';

    private function render_toggle($feature, $label, $svg_path)
    {
        // $feature is camelCase (matches JS state.flags keys). Convert to
        // snake_case to look up the admin setting in FEATURE_KEYS.
        $enabled_key = strtolower(preg_replace('/([a-z])([A-Z])/', '$1_$2', $feature));
        if (!$this->feature_enabled($enabled_key)) {
            return;
        }
        echo '<button type="button" class="rpwa-toggle" data-feature="' . esc_attr($feature) . '" aria-pressed="false">';
        echo wp_kses(self::ICON_OPEN . $svg_path . '</svg>', self::ICON_KSES);
        echo '<span>' . esc_html($label) . '</span>';
        echo '</button>';
    }

    private function render_radio($group, $value, $label, $svg_path)
    {
        if (!$this->feature_enabled($group . '_' . str_replace('-', '_', $value))) {
            return;
        }
        echo '<button type="button" class="rpwa-radio" data-group="' . esc_attr($group) . '" data-value="' . esc_attr($value) . '" aria-pressed="false">';
        echo wp_kses(self::ICON_OPEN . $svg_path . '</svg>', self::ICON_KSES);
        echo '<span>' . esc_html($label) . '</span>';
        echo '</button>';
    }

    public function render_widget()
    {
        if ($this->stands_down()) {
            return;
        }
        $color         = $this->widget_color();
        $position      = $this->get_cached_option('position', 'left');
        $statement_url = $this->statement_url();
        $attribution   = get_option(self::OPTION_PREFIX . 'attribution', '1') === '1';

        // Brand-derived color tokens, all computed from the same luminance
        // helper. The *-uri variant is the on-color with "#" percent-encoded so
        // the stylesheet can drop it straight into a data: URI SVG (an unescaped
        // "#" there truncates the URI at the fragment separator).
        $on_color     = $this->on_color_ink($color);
        $brand_ink    = $this->brand_ink($color);
        $focus_color  = $this->focus_color($color);

        // Direction follows the plugin's own loaded locale, NOT the site
        // locale (is_rtl()). On multilingual setups the plugin's strings can
        // render in one language while the site locale differs — mirroring
        // the locale WordPress actually used for this plugin's translations
        // keeps the toolbar text and its direction consistent.
        // phpcs:ignore WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedHooknameFound -- invoking WordPress core's own 'plugin_locale' filter (the same one load_plugin_textdomain applies), not defining a plugin hook.
        $plugin_locale = apply_filters('plugin_locale', get_locale(), 'website-accessibility-by-rankplus');
        $is_rtl_lang   = in_array(substr($plugin_locale, 0, 2), ['ar', 'he', 'fa', 'ur', 'yi'], true);
        $dir_attr      = $is_rtl_lang ? 'rtl' : 'ltr';
        ?>
<?php
// The color-blindness filter <defs> live OUTSIDE the widget container on
// purpose: the visitor can remove the widget ("turn off toolbar") while a
// body.rpwa-cb-* class is still applied for one frame, and a filter whose
// defs vanished makes Firefox stop painting the filtered elements. The id
// starts with "rpwa-" so the body-children filter selectors skip it.
//
// These are DALTONIZATION (correction) matrices, not simulation matrices: for
// each deficiency they redistribute the color information the viewer cannot
// perceive into channels they can, so enabling "Deuteranopia" actually AIDS a
// deuteranope. They are computed with the standard daltonize algorithm
// M = I + C·(I − S), where S is the deficiency simulation matrix and C is the
// error-redistribution matrix [[0,0,0],[0.7,1,0],[0.7,0,1]]. (Applying the raw
// simulation matrix — the previous behavior — would instead make the page
// HARDER to read for exactly the users who enable the filter.)
?>
    <svg id="rpwa-filter-defs" xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">
        <defs>
            <filter id="rpwa-cb-protanopia" color-interpolation-filters="linearRGB">
                <feColorMatrix type="matrix" values="1 0 0 0 0  -0.2549 1.2549 0 0 0  0.3031 -0.5451 1.242 0 0  0 0 0 1 0"/>
            </filter>
            <filter id="rpwa-cb-deuteranopia" color-interpolation-filters="linearRGB">
                <feColorMatrix type="matrix" values="1 0 0 0 0  -0.4375 1.4375 0 0 0  0.2625 -0.5625 1.3 0 0  0 0 0 1 0"/>
            </filter>
            <filter id="rpwa-cb-tritanopia" color-interpolation-filters="linearRGB">
                <feColorMatrix type="matrix" values="1 0 0 0 0  0.035 1.532 -0.567 0 0  0.035 -0.51 1.475 0 0  0 0 0 1 0"/>
            </filter>
            <filter id="rpwa-cb-achromatopsia" color-interpolation-filters="linearRGB">
                <feColorMatrix type="matrix" values="1 0 0 0 0  0.1917 1.0021 -0.1938 0 0  0.1917 -0.9979 1.8062 0 0  0 0 0 1 0"/>
            </filter>
        </defs>
    </svg>

<div id="rpwa-widget" dir="<?php echo esc_attr($dir_attr); ?>"
     class="rpwa-pos-<?php echo esc_attr($position); ?>"
     style="--rpwa-color: <?php echo esc_attr($color); ?>; --rpwa-on-color: <?php echo esc_attr($on_color); ?>; --rpwa-brand-ink: <?php echo esc_attr($brand_ink); ?>; --rpwa-focus-color: <?php echo esc_attr($focus_color); ?>;">

    <button id="rpwaToggleBtn" type="button"
            aria-label="<?php esc_attr_e('Open accessibility menu', 'website-accessibility-by-rankplus'); ?>"
            aria-expanded="false" aria-controls="rpwaPanel"
            title="<?php esc_attr_e('Accessibility', 'website-accessibility-by-rankplus'); ?>">
        <svg width="28" height="28" viewBox="0 0 24 24"
             fill="none" stroke="#ffffff" stroke-width="2"
             stroke-linecap="round" stroke-linejoin="round"
             aria-hidden="true">
            <circle cx="12" cy="4" r="2"></circle>
            <path d="M12 6v6"></path>
            <path d="M8 10l4 2 4-2"></path>
            <path d="M8 22l4-10 4 10"></path>
        </svg>
    </button>

    <div id="rpwaPanel" role="dialog" aria-modal="false" aria-labelledby="rpwaPanelTitle" inert>
        <header class="rpwa-panel-header">
            <h2 id="rpwaPanelTitle"><?php esc_html_e('Accessibility settings', 'website-accessibility-by-rankplus'); ?></h2>
            <button id="rpwaCloseBtn" type="button"
                    aria-label="<?php esc_attr_e('Close accessibility menu', 'website-accessibility-by-rankplus'); ?>">
                <svg viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M6 18L18 6"/></svg>
            </button>
        </header>

        <div class="rpwa-panel-body">

            <details class="rpwa-section" open>
                <summary><?php esc_html_e('Navigation', 'website-accessibility-by-rankplus'); ?></summary>
                <div class="rpwa-section-body" id="rpwaSectionNavigation">
                    <?php
                    $this->render_toggle('keyboardNav', __('Keyboard navigation', 'website-accessibility-by-rankplus'),
                        '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 14h12"/>');
                    $this->render_toggle('screenReader', __('Highlight hidden elements', 'website-accessibility-by-rankplus'),
                        '<path d="M11 5l-7 7 7 7M22 12H4"/>');
                    $this->render_toggle('smartNav', __('Smart navigation', 'website-accessibility-by-rankplus'),
                        '<path d="M12 2L2 12l10 10 10-10z"/><path d="M12 7v10M7 12h10"/>');
                    $this->render_toggle('textReader', __('Text reader', 'website-accessibility-by-rankplus'),
                        '<path d="M11 5L6 9H2v6h4l5 4V5z"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14"/>');
                    $this->render_toggle('voiceCommands', __('Voice commands', 'website-accessibility-by-rankplus'),
                        '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2M12 19v3M8 22h8"/>');
                    ?>
                </div>
            </details>

            <details class="rpwa-section" open>
                <summary><?php esc_html_e('Contrast & color', 'website-accessibility-by-rankplus'); ?></summary>
                <div class="rpwa-section-body" id="rpwaSectionContrast">
                    <?php
                    $contrasts = [
                        'high'       => [__('High contrast', 'website-accessibility-by-rankplus'), '<path d="M12 2a10 10 0 1 0 0 20V2z" fill="currentColor"/><circle cx="12" cy="12" r="10"/>'],
                        'dark'       => [__('Dark contrast', 'website-accessibility-by-rankplus'), '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'],
                        'light'      => [__('Light contrast', 'website-accessibility-by-rankplus'), '<circle cx="12" cy="12" r="5"/><path d="M12 1v4M12 19v4M4.22 4.22l2.83 2.83M16.95 16.95l2.83 2.83M1 12h4M19 12h4M4.22 19.78l2.83-2.83M16.95 7.05l2.83-2.83"/>'],
                        'monochrome' => [__('Monochrome', 'website-accessibility-by-rankplus'), '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 12h18"/>'],
                        'low-sat'    => [__('Low saturation', 'website-accessibility-by-rankplus'), '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/>'],
                        'high-sat'   => [__('High saturation', 'website-accessibility-by-rankplus'), '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/>'],
                    ];
                    foreach ($contrasts as $value => [$label, $svg]) {
                        $this->render_radio('contrast', $value, $label, $svg);
                    }

                    $color_modes = [
                        'protanopia'    => [__('Protanopia', 'website-accessibility-by-rankplus'), '<circle cx="12" cy="12" r="9"/>'],
                        'deuteranopia'  => [__('Deuteranopia', 'website-accessibility-by-rankplus'), '<circle cx="12" cy="12" r="9"/><path d="M5 12h14"/>'],
                        'tritanopia'    => [__('Tritanopia', 'website-accessibility-by-rankplus'), '<circle cx="12" cy="12" r="9"/><path d="M12 3v18"/>'],
                        'achromatopsia' => [__('Achromatopsia', 'website-accessibility-by-rankplus'), '<circle cx="12" cy="12" r="9"/><path d="M3 3l18 18"/>'],
                    ];
                    foreach ($color_modes as $value => [$label, $svg]) {
                        $this->render_radio('color', $value, $label, $svg);
                    }
                    ?>
                </div>
            </details>

            <details class="rpwa-section" open>
                <summary><?php esc_html_e('Content', 'website-accessibility-by-rankplus'); ?></summary>
                <div class="rpwa-section-body" id="rpwaSectionContent">
                    <?php if ($this->feature_enabled('font_size')): ?>
                    <div class="rpwa-scale-row">
                        <span class="rpwa-scale-label"><?php esc_html_e('Text size', 'website-accessibility-by-rankplus'); ?></span>
                        <div class="rpwa-scale-controls">
                            <button type="button" class="rpwa-btn" data-action="fontSize" data-value="decrease"
                                aria-label="<?php esc_attr_e('Decrease text size', 'website-accessibility-by-rankplus'); ?>"><?php esc_html_e('A-', 'website-accessibility-by-rankplus'); ?></button>
                            <button type="button" class="rpwa-btn" data-action="fontSize" data-value="reset"
                                aria-label="<?php esc_attr_e('Reset text size', 'website-accessibility-by-rankplus'); ?>">100%</button>
                            <button type="button" class="rpwa-btn" data-action="fontSize" data-value="increase"
                                aria-label="<?php esc_attr_e('Increase text size', 'website-accessibility-by-rankplus'); ?>"><?php esc_html_e('A+', 'website-accessibility-by-rankplus'); ?></button>
                        </div>
                    </div>
                    <?php endif; ?>
                    <?php
                    $scales = [
                        'lineSpacing'   => __('Line spacing', 'website-accessibility-by-rankplus'),
                        'wordSpacing'   => __('Word spacing', 'website-accessibility-by-rankplus'),
                        'letterSpacing' => __('Letter spacing', 'website-accessibility-by-rankplus'),
                    ];
                    $feature_keys_map = [
                        'lineSpacing'   => 'line_spacing',
                        'wordSpacing'   => 'word_spacing',
                        'letterSpacing' => 'letter_spacing',
                    ];
                    foreach ($scales as $key => $label):
                        $feature_key = $feature_keys_map[$key];
                        if (!$this->feature_enabled($feature_key)) {
                            continue;
                        }
                    ?>
                        <div class="rpwa-scale-row">
                            <span class="rpwa-scale-label"><?php echo esc_html($label); ?></span>
                            <div class="rpwa-scale-controls">
                                <?php
                                // The three spacing rows repeat the same trio of
                                // controls, so the row label has to be part of
                                // each accessible name — otherwise a screen
                                // reader announces nine identical "Decrease" /
                                // "Reset" / "Increase" buttons (WCAG 1.3.1).
                                ?>
                                <button type="button" class="rpwa-btn" data-action="scale" data-scale="<?php echo esc_attr($key); ?>" data-value="decrease" aria-label="<?php
                                    /* translators: %s: name of the spacing setting, e.g. "Line spacing". */
                                    echo esc_attr(sprintf(__('Decrease %s', 'website-accessibility-by-rankplus'), $label)); ?>">−</button>
                                <button type="button" class="rpwa-btn" data-action="scale" data-scale="<?php echo esc_attr($key); ?>" data-value="reset" aria-label="<?php
                                    /* translators: %s: name of the spacing setting, e.g. "Line spacing". */
                                    echo esc_attr(sprintf(__('Reset %s', 'website-accessibility-by-rankplus'), $label)); ?>">0</button>
                                <button type="button" class="rpwa-btn" data-action="scale" data-scale="<?php echo esc_attr($key); ?>" data-value="increase" aria-label="<?php
                                    /* translators: %s: name of the spacing setting, e.g. "Line spacing". */
                                    echo esc_attr(sprintf(__('Increase %s', 'website-accessibility-by-rankplus'), $label)); ?>">+</button>
                            </div>
                        </div>
                    <?php endforeach; ?>
                    <?php
                    $cursors = [
                        'black' => [__('Black cursor', 'website-accessibility-by-rankplus'), '<path d="M4 4l7.07 17 2.51-7.39L21 11.07z" fill="currentColor"/>'],
                        'white' => [__('White cursor', 'website-accessibility-by-rankplus'), '<path d="M4 4l7.07 17 2.51-7.39L21 11.07z" stroke="currentColor" fill="none" stroke-width="2"/>'],
                    ];
                    foreach ($cursors as $value => [$label, $svg]) {
                        $this->render_radio('cursor', $value, $label, $svg);
                    }
                    ?>
                    <?php if ($this->feature_enabled('page_zoom')): ?>
                    <div class="rpwa-scale-row">
                        <span class="rpwa-scale-label"><?php esc_html_e('Page zoom', 'website-accessibility-by-rankplus'); ?></span>
                        <div class="rpwa-scale-controls">
                            <button type="button" class="rpwa-btn" data-action="scale" data-scale="pageZoom" data-value="decrease" aria-label="<?php esc_attr_e('Decrease zoom', 'website-accessibility-by-rankplus'); ?>">−</button>
                            <button type="button" class="rpwa-btn" data-action="scale" data-scale="pageZoom" data-value="reset" aria-label="<?php esc_attr_e('Reset zoom', 'website-accessibility-by-rankplus'); ?>">100%</button>
                            <button type="button" class="rpwa-btn" data-action="scale" data-scale="pageZoom" data-value="increase" aria-label="<?php esc_attr_e('Increase zoom', 'website-accessibility-by-rankplus'); ?>">+</button>
                        </div>
                    </div>
                    <?php endif; ?>
                    <?php
                    $this->render_toggle('readableFont', __('Readable font', 'website-accessibility-by-rankplus'),
                        '<path d="M4 7V4h16v3"/><path d="M9 20h6"/><path d="M12 4v16"/>');
                    $this->render_toggle('stopAnimations', __('Stop animations', 'website-accessibility-by-rankplus'),
                        '<rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/>');
                    $this->render_toggle('highlightLinks', __('Highlight links', 'website-accessibility-by-rankplus'),
                        '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>');
                    $this->render_toggle('highlightHeadings', __('Highlight headings', 'website-accessibility-by-rankplus'),
                        '<path d="M6 4v16"/><path d="M18 4v16"/><path d="M6 12h12"/>');
                    $this->render_toggle('imageDescriptions', __('Image descriptions', 'website-accessibility-by-rankplus'),
                        '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="M21 15l-5-5L5 21"/>');
                    $this->render_toggle('bionicReading', __('Bionic reading', 'website-accessibility-by-rankplus'),
                        '<path d="M4 6h16M4 12h10M4 18h16"/>');
                    $this->render_toggle('magnifier', __('Magnifier', 'website-accessibility-by-rankplus'),
                        '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.35-4.35"/>');
                    $this->render_toggle('readingFocus', __('Reading focus', 'website-accessibility-by-rankplus'),
                        '<rect x="2" y="10" width="20" height="4" rx="1"/>');
                    $this->render_toggle('virtualKeyboard', __('Virtual keyboard', 'website-accessibility-by-rankplus'),
                        '<rect x="2" y="6" width="20" height="12" rx="2"/><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M6 14h12"/>');
                    ?>
                </div>
            </details>
        </div>

        <footer class="rpwa-panel-footer">
            <button id="rpwaResetAll" type="button"><?php esc_html_e('Reset all settings', 'website-accessibility-by-rankplus'); ?></button>
            <div class="rpwa-footer-links">
                <button type="button" id="rpwaDisableBtn"><?php esc_html_e('Turn off accessibility toolbar', 'website-accessibility-by-rankplus'); ?></button>
                <?php if ($statement_url): ?>
                    <a href="<?php echo esc_url($statement_url); ?>"><?php esc_html_e('Accessibility statement', 'website-accessibility-by-rankplus'); ?></a>
                <?php endif; ?>
            </div>
            <?php if ($attribution): ?>
            <a class="rpwa-attribution" href="https://www.rankplus.io/" target="_blank" rel="noopener">
                <?php
                printf(
                    /* translators: %s: the Rank+ brand name (do not translate it). */
                    wp_kses(__('Powered by %s — smart organic SEO', 'website-accessibility-by-rankplus'), ['strong' => []]),
                    '<strong><bdi dir="ltr">Rank+</bdi></strong>'
                );
                ?>
            </a>
            <?php endif; ?>
        </footer>
    </div>
</div>
        <?php
    }
}
