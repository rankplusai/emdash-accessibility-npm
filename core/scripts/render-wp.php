<?php
/**
 * Prints core/wp-render.json: the WordPress plugin's toolbar markup, constants
 * and test fixtures, produced by the plugin's own classes with the WordPress
 * functions they call replaced by the stand-ins below.
 *
 *   npm run wp     (render-wp.mjs, which passes the WordPress plugin's folder)
 *
 * PHP 7.4 or later, no extensions beyond the default ones. A notice, warning
 * or deprecation stops the run, and nothing is printed unless all of it worked.
 */

error_reporting(E_ALL);
ini_set('display_errors', 'stderr');
set_error_handler(function ($severity, $message, $file, $line) {
    throw new ErrorException($message, 0, $severity, $file, $line);
});
set_exception_handler(function ($e) {
    while (ob_get_level() > 0) {
        ob_end_clean();
    }
    fwrite(STDERR, 'render-wp: ' . $e->getMessage() . ' (' . $e->getFile() . ':' . $e->getLine() . ")\n");
    exit(1);
});

define('ABSPATH', __DIR__ . '/');
if (!is_dir($argv[1] ?? '')) {
    throw new RuntimeException('run it with npm run wp');
}
define('PLUGIN_DIR', $argv[1] . '/');

/** What the stand-ins answer; each render sets its own. */
final class Wp
{
    /** @var array<string, mixed> Stored options, by full name. */
    public static $options = [];
    /** @var callable(string): string */
    public static $translate;
    /** @var string */
    public static $permalink = '';
}

/** Numbered texts; a text keeps its number. */
final class Texts
{
    /** @var string[] */
    public $list = [];

    public function number($text)
    {
        $n = array_search($text, $this->list, true);
        if ($n === false) {
            $n = count($this->list);
            $this->list[] = $text;
        }
        return $n;
    }

    /**
     * The text's token. A text holding %s is a printf format, so its token
     * keeps the %s after it and has its own percent signs doubled: once the
     * plugin has formatted it, the token is followed by what filled the %s.
     */
    public function token($text)
    {
        $token = '%%s' . $this->number($text) . '%%';
        $slots = substr_count($text, '%s');
        if ($slots === 0) {
            return $token;
        }
        if ($slots !== 1 || substr_count($text, '%') !== 1) {
            throw new RuntimeException('Format not supported: ' . $text);
        }
        return str_replace('%', '%%', $token) . '%s';
    }
}

// ─── WordPress stand-ins ────────────────────────────────────────────────

function __($text, $domain = 'default')
{
    if ($domain !== 'website-accessibility-by-rankplus') {
        throw new RuntimeException('Unexpected text domain: ' . $domain);
    }
    return call_user_func(Wp::$translate, $text);
}
function esc_html($text)
{
    return htmlspecialchars((string) $text, ENT_QUOTES, 'UTF-8', false);
}
function esc_attr($text)
{
    return esc_html($text);
}
function esc_html__($text, $domain = 'default')
{
    return esc_html(__($text, $domain));
}
function esc_attr__($text, $domain = 'default')
{
    return esc_attr(__($text, $domain));
}
function esc_html_e($text, $domain = 'default')
{
    echo esc_html__($text, $domain);
}
function esc_attr_e($text, $domain = 'default')
{
    echo esc_attr__($text, $domain);
}
/** Only addresses WordPress would return unchanged are let through. */
function esc_url($url)
{
    if ($url !== '%%statementUrl%%' && !preg_match('~^https://[a-z0-9./-]+$~', $url)) {
        throw new RuntimeException('esc_url() stand-in cannot judge: ' . $url);
    }
    return $url;
}
/** Only markup WordPress would return unchanged is let through. */
function wp_kses($html, $allowed)
{
    preg_match_all('~<(/?)([a-z0-9]+)([^<>]*)>~i', $html, $tags, PREG_SET_ORDER);
    if (count($tags) !== substr_count($html, '<')) {
        throw new RuntimeException('wp_kses() stand-in cannot read: ' . $html);
    }
    foreach ($tags as $tag) {
        $name = strtolower($tag[2]);
        preg_match_all('~([a-z-]+)="[^"]*"~i', $tag[3], $attributes);
        foreach ($attributes[1] as $attribute) {
            if (empty($allowed[$name][strtolower($attribute)])) {
                throw new RuntimeException("wp_kses() would drop $attribute from <$name>");
            }
        }
        if (!isset($allowed[$name])) {
            throw new RuntimeException("wp_kses() would drop <$name>");
        }
    }
    return $html;
}
function sanitize_hex_color($color)
{
    return preg_match('/^#([a-f0-9]{3}){1,2}$/i', $color) ? $color : null;
}
function get_option($name, $default = false)
{
    return array_key_exists($name, Wp::$options) ? Wp::$options[$name] : $default;
}
function apply_filters($hook, $value)
{
    return $value;
}
function add_action()
{
}
function get_locale()
{
    return 'en_US';
}
function get_post_status()
{
    return 'publish';
}
function get_permalink()
{
    return Wp::$permalink;
}
function get_bloginfo()
{
    return '';
}
function date_i18n()
{
    return '%%date%%';
}
function rpwa_is_builder_preview()
{
    return false;
}
// The settings screen only.
function current_user_can()
{
    return true;
}
function get_current_user_id()
{
    return 1;
}
function get_transient()
{
    return false;
}
function get_pages()
{
    return [];
}
function admin_url($path)
{
    return 'https://example.com/wp-admin/' . $path;
}
function wp_nonce_field()
{
}
function checked()
{
}
function selected()
{
}
/** The settings screen prints its card with the request to rate the plugin on WordPress.org. */
final class RPWA_Review
{
    public static function render_card()
    {
    }
}

require PLUGIN_DIR . 'includes/rpwa-brand.php';
foreach (['widget', 'statement', 'settings'] as $class) {
    require PLUGIN_DIR . 'includes/class-rpwa-' . $class . '.php';
}

// ─── Helpers ────────────────────────────────────────────────────────────

/** Calls a method of the plugin, private ones included. */
function call_method($object, $name, array $args = [])
{
    $method = new ReflectionMethod($object, $name);
    if (PHP_VERSION_ID < 80100) {
        $method->setAccessible(true);
    }
    return $method->invokeArgs($object, $args);
}

function capture($object, $name)
{
    ob_start();
    call_method($object, $name);
    return ob_get_clean();
}

/** preg_replace() that must match exactly once. */
function replace_once($pattern, $replacement, $subject)
{
    $result = preg_replace($pattern, $replacement, $subject, -1, $count);
    if ($count !== 1) {
        throw new RuntimeException("$count matches, not 1, for $pattern");
    }
    return $result;
}

function plain_text($html)
{
    return html_entity_decode(trim(strip_tags($html)), ENT_QUOTES, 'UTF-8');
}

/** The translations of one .po file: msgid => msgstr. */
function read_po($locale)
{
    $file    = PLUGIN_DIR . "languages/website-accessibility-by-rankplus-$locale.po";
    $entries = [];
    $entry   = [];
    $field   = null;
    foreach (array_merge(file($file, FILE_IGNORE_NEW_LINES), ['']) as $line) {
        if (preg_match('/^(?:(msgid|msgstr) )?"(.*)"$/', $line, $m)) {
            if ($m[1] !== '') {
                $field         = $m[1];
                $entry[$field] = '';
            }
            $entry[$field] .= strtr($m[2], ['\\\\' => '\\', '\\"' => '"', '\\n' => "\n", '\\t' => "\t"]);
        } elseif ($line === '') {
            if ($entry !== []) {
                $entries[$entry['msgid']] = $entry['msgstr'];
            }
            $entry = [];
        } elseif ($line[0] !== '#' || strpos($line, '#~') === 0 || preg_match('/^#,.*fuzzy/', $line)) {
            throw new RuntimeException("$file: cannot read: $line");
        }
    }
    return $entries;
}

$english = function ($text) {
    return $text;
};

// ─── Toolbar ────────────────────────────────────────────────────────────

const STATEMENT_URL = 'https://example.com/accessibility-statement/';

$feature_keys = array_merge(...array_values(RPWA_Widget::FEATURE_KEYS));
$all_on       = array_fill_keys($feature_keys, '1');

/** render_widget() with everything on, except what $options changes. */
$render = function (array $options = []) use ($all_on) {
    Wp::$options = $options + [
        'rpwa_color'       => RPWA_Widget::DEFAULT_COLOR,
        'rpwa_position'    => 'left',
        'rpwa_page'        => 7,
        'rpwa_attribution' => '1',
        'rpwa_features'    => $all_on,
    ];
    return capture(new RPWA_Widget(), 'render_widget');
};

$texts         = new Texts();
Wp::$translate = [$texts, 'token'];
Wp::$permalink = '%%statementUrl%%';

$template = $render(['rpwa_position' => '%%position%%']);
$template = replace_once('/(<div id="rpwa-widget" dir=")ltr"/', '$1%%dir%%"', $template);
$template = replace_once(
    '/style="--rpwa-color: #\w+; --rpwa-on-color: #\w+; --rpwa-brand-ink: #\w+; --rpwa-focus-color: #\w+;"/',
    'style="--rpwa-color: %%color%%; --rpwa-on-color: %%onColor%%; --rpwa-brand-ink: %%brandInk%%; --rpwa-focus-color: %%focusColor%%;"',
    $template
);
$skip_link = capture(new RPWA_Widget(), 'render_skip_link');

Wp::$translate = $english;
Wp::$permalink = STATEMENT_URL;

$js_strings = array_map([$texts, 'number'], call_method(new RPWA_Widget(), 'js_strings'));

$markup = ['all' => $render()];
foreach ($feature_keys as $key) {
    $markup["off:$key"] = $render(['rpwa_features' => [$key => '0'] + $all_on]);
}
$markup['nocredit']    = $render(['rpwa_attribution' => '0']);
$markup['nostatement'] = $render(['rpwa_page' => 0]);
$markup['right']       = $render(['rpwa_position' => 'right']);

$inks = [];
foreach (['#1a66e8', '#000000', '#ffffff', '#777777', '#b04e00', '#ffd400'] as $hex) {
    $widget     = new RPWA_Widget();
    $inks[$hex] = [
        'legible'    => RPWA_Widget::color_has_legible_ink($hex),
        'onColor'    => call_method($widget, 'on_color_ink', [$hex]),
        'brandInk'   => call_method($widget, 'brand_ink', [$hex]),
        'focusColor' => call_method($widget, 'focus_color', [$hex]),
    ];
}

// ─── Statement ──────────────────────────────────────────────────────────

$regions = [];
foreach (RPWA_Statement::jurisdiction_labels() as $region => $label) {
    $regions[$region] = [
        'label'    => $label,
        'sentence' => call_method(new RPWA_Statement(), 'jurisdiction_sentence', [$region]),
    ];
}

/** The statement's blocks in order: [tag, text]. */
$statement_blocks = function ($org, $email, $phone, $region) {
    Wp::$options = [
        'rpwa_statement_org'          => $org,
        'rpwa_statement_email'        => $email,
        'rpwa_statement_phone'        => $phone,
        'rpwa_statement_jurisdiction' => $region,
    ];
    $html = call_method(new RPWA_Statement(), 'statement_body_html');
    preg_match_all('~<(p|h2|li)>(.*?)</\1>~s', $html, $found, PREG_SET_ORDER);
    if (trim(preg_replace(['~<(p|h2|li)>.*?</\1>~s', '~</?ul>~'], '', $html)) !== '') {
        throw new RuntimeException('Statement text outside <p>, <h2> and <li>');
    }
    return array_map(function ($block) {
        return [$block[1], plain_text($block[2])];
    }, $found);
};

// The structure is read off the plugin's output: once for each combination of
// "has an email" and "has a phone", with tokens for the texts.
$statement_texts = new Texts();
Wp::$translate   = [$statement_texts, 'token'];

$conditions = [
    'always'         => ['both', 'email', 'phone', 'none'],
    'emailOrPhone'   => ['both', 'email', 'phone'],
    'email'          => ['both', 'email'],
    'phone'          => ['both', 'phone'],
    'noEmailOrPhone' => ['none'],
];
$runs = [
    'both'  => $statement_blocks('%%org%%', '%%email%%', '%%phone%%', 'generic'),
    'email' => $statement_blocks('%%org%%', '%%email%%', '', 'generic'),
    'phone' => $statement_blocks('%%org%%', '', '%%phone%%', 'generic'),
    'none'  => $statement_blocks('%%org%%', '', '', 'generic'),
];
// Every block of the full run, with the blocks only the bare run has put after
// the block they follow there.
$ordered = $runs['both'];
foreach ($runs['none'] as $i => $block) {
    if (!in_array($block, $ordered, true)) {
        array_splice($ordered, array_search($runs['none'][$i - 1], $ordered, true) + 1, 0, [$block]);
    }
}
$structure = [];
$when_of   = [];
foreach ($ordered as $block) {
    $present = [];
    foreach ($runs as $run => $blocks) {
        if (in_array($block, $blocks, true)) {
            $present[] = $run;
        }
    }
    $when = array_search($present, $conditions, true);
    if ($when === false || !preg_match('/^%%s(\d+)%%((?: ?%%\w+%%)*)$/', $block[1], $m)) {
        throw new RuntimeException('Statement block not understood: ' . $block[1]);
    }
    preg_match_all('/%%(\w+)%%/', $m[2], $args);
    $structure[] = [
        'type'  => $block[0] === 'h2' ? 'h' : $block[0],
        'msgid' => $statement_texts->list[(int) $m[1]],
        'args'  => array_map(function ($arg) use ($statement_texts, $regions) {
            if (!preg_match('/^s(\d+)$/', $arg, $m)) {
                return $arg;
            }
            if ($statement_texts->list[(int) $m[1]] !== $regions['generic']['sentence']) {
                throw new RuntimeException('Unexpected text inside a statement block');
            }
            return 'regionSentence';
        }, $args[1]),
        'when'  => $when,
    ];
    $when_of[] = $when;
}
foreach ($runs as $run => $blocks) {
    $expected = [];
    foreach ($ordered as $i => $block) {
        if (in_array($run, $conditions[$when_of[$i]], true)) {
            $expected[] = $block;
        }
    }
    if ($expected !== $blocks) {
        throw new RuntimeException("The statement structure does not give the '$run' statement");
    }
}

// The title is printed by the page and download actions, which cannot run here.
$title = 'Accessibility Statement';
if (substr_count(file_get_contents(PLUGIN_DIR . 'includes/class-rpwa-statement.php'), "__('$title',") !== 2) {
    throw new RuntimeException('The statement title changed');
}
$statement_msgids = array_values(array_unique(array_merge(
    [$title],
    array_column($structure, 'msgid'),
    array_column($regions, 'sentence')
)));

$statements = [];
foreach (
    [
        ['en', 'generic', 'a11y@example.com', '+1 555 0100'],
        ['he', 'il', 'a11y@example.com', '+1 555 0100'],
        ['de', 'de', 'a11y@example.com', '+1 555 0100'],
        ['en', 'us', '', ''],
    ] as [$lang, $region, $email, $phone]
) {
    if ($lang === 'en') {
        Wp::$translate = $english;
    } else {
        $catalogue     = read_po(['he' => 'he_IL', 'de' => 'de_DE'][$lang]);
        Wp::$translate = function ($text) use ($catalogue, $lang) {
            if (empty($catalogue[$text])) {
                throw new RuntimeException("No $lang translation: $text");
            }
            return $catalogue[$text];
        };
    }
    $statements[] = [
        'lang'   => $lang,
        'region' => $region,
        'org'    => 'Example Org',
        'email'  => $email,
        'phone'  => $phone,
        'text'   => implode("\n", array_column($statement_blocks('Example Org', $email, $phone, $region), 1)),
    ];
}

// ─── Settings screen ────────────────────────────────────────────────────

Wp::$translate = $english;
Wp::$options   = [];
$settings      = new RPWA_Settings();
$screen        = capture($settings, 'render_page');

// A field's label is its row's heading.
$fields = [];
preg_match_all('~<tr>(.*?)</tr>~s', $screen, $rows);
foreach ($rows[1] as $row) {
    if (!preg_match('~<th scope="row">(.*?)</th>.*? name="rpwa_(\w+)"~s', $row, $m)) {
        throw new RuntimeException('Settings row not understood: ' . $row);
    }
    $fields[$m[2]] = plain_text($m[1]);
}
$positions = [];
preg_match('~<select id="rpwa_position".*?</select>~s', $screen, $select);
preg_match_all('~<option value="(\w+)"[^>]*>(.*?)</option>~s', $select[0], $options, PREG_SET_ORDER);
foreach ($options as $option) {
    $positions[$option[1]] = plain_text($option[2]);
}

// ─── Output ─────────────────────────────────────────────────────────────

// The same list, in the same order, is in core/tests/stale.test.ts.
$sources = '';
foreach (
    [
        'includes/rpwa-brand.php',
        'includes/class-rpwa-widget.php',
        'includes/class-rpwa-statement.php',
        'includes/class-rpwa-settings.php',
        'assets/js/rpwa-widget.js',
        'assets/js/rpwa-form-labels.js',
        'assets/css/rpwa-widget.css',
        'assets/images/cursor-black.svg',
        'assets/images/cursor-white.svg',
        'languages/website-accessibility-by-rankplus-he_IL.po',
        'languages/website-accessibility-by-rankplus-ar.po',
        'languages/website-accessibility-by-rankplus-ru_RU.po',
        'languages/website-accessibility-by-rankplus-de_DE.po',
    ] as $file
) {
    $sources .= file_get_contents(PLUGIN_DIR . $file);
}

echo json_encode(
    [
        'sourceHash'         => hash('sha256', $sources),
        'template'           => $template,
        'skipLink'           => $skip_link,
        'msgids'             => $texts->list,
        'jsStrings'          => $js_strings,
        'featureKeys'        => RPWA_Widget::FEATURE_KEYS,
        'speechLangs'        => RPWA_Widget::SPEECH_LANGS,
        'defaultColor'       => RPWA_Widget::DEFAULT_COLOR,
        'regions'            => $regions,
        'statementMsgids'    => $statement_msgids,
        'statementStructure' => $structure,
        'settingsMsgids'     => [
            'features'    => call_method($settings, 'feature_labels'),
            'sections'    => call_method($settings, 'section_labels'),
            'fields'      => $fields,
            'speechLangs' => call_method($settings, 'speech_lang_labels'),
            'positions'   => $positions,
        ],
        'fixtures'           => [
            'markup'    => $markup,
            'inks'      => $inks,
            'statement' => $statements,
        ],
    ],
    JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_PRETTY_PRINT | JSON_THROW_ON_ERROR
), "\n";
