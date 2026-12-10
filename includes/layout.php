<?php
/**
 * Page framework. Every page calls:
 *
 *   page_start([...]);   head, sidebar, top bar          (logged-in pages)
 *   ... the page's own <main> ...
 *   page_shell_end();    closes the content column
 *   ... dialogs ...
 *   page_end();          page scripts
 *
 * and login-type pages call public_start([...]) / public_end().
 * The HTML lives in includes/partials/*.phtml so it can be read like a normal template.
 */
require_once __DIR__ . '/env.php';

const COLORWAYS_ASSET_VERSION = '52';

function h($value): string
{
    return htmlspecialchars((string) $value, ENT_QUOTES, 'UTF-8');
}

function partial(string $name, array $vars = []): string
{
    $html = file_get_contents(__DIR__ . '/partials/' . $name . '.phtml');
    foreach ($vars as $key => $value) {
        $html = str_replace('{{' . $key . '}}', $value, $html);
    }
    return $html;
}

function csv_list($value): array
{
    return array_values(array_filter(array_map('trim', explode(',', (string) $value))));
}

function css_tags(array $files): string
{
    $out = '';
    foreach ($files as $file) {
        $out .= '  <link rel="stylesheet" href="css/' . h($file) . '?v=' . COLORWAYS_ASSET_VERSION . '">' . "\n";
    }
    return $out;
}

function js_tags(array $files): string
{
    $out = '';
    foreach ($files as $file) {
        $out .= '  <script src="js/' . h($file) . '?v=' . COLORWAYS_ASSET_VERSION . '" defer></script>' . "\n";
    }
    return $out;
}

/** Tells the browser scripts where the Flask API is. Empty = same host, port 5001. */
function api_config_tag(): string
{
    $api = colorways_env('API_URL', '');
    return $api === '' ? '' : '<script>window.COLORWAYS_API = ' . json_encode($api) . ';</script>';
}

function page_options(?array $set = null): array
{
    static $options = [];
    if ($set !== null) {
        $options = $set;
    }
    return $options;
}

function page_start(array $o): void
{
    page_options($o);
    $guard = ' data-protected';
    if (!empty($o['role'])) {
        $guard .= ' data-role="' . h($o['role']) . '"';
    }
    if (!empty($o['access'])) {
        $guard .= ' data-access="' . h($o['access']) . '"';
    }
    if (!empty($o['mustchange'])) {
        $guard .= ' data-must-change-page';
    }
    echo partial('shell_open', [
        'guard' => $guard,
        'title' => h($o['title'] ?? ''),
        'css' => css_tags(csv_list($o['css'] ?? '')),
        'apiconfig' => api_config_tag(),
        'v' => COLORWAYS_ASSET_VERSION,
        'page' => h($o['page'] ?? ''),
        'crumb' => h($o['crumb'] ?? ($o['title'] ?? '')),
    ]);
}

function page_shell_end(): void
{
    echo partial('shell_close');
}

function page_end(): void
{
    $o = page_options();
    echo js_tags(csv_list($o['js'] ?? ''));
    echo partial('page_close');
}

function public_start(array $o): void
{
    page_options($o);
    echo partial('public_open', [
        'title' => h($o['title'] ?? ''),
        'css' => css_tags(csv_list($o['css'] ?? '')),
        'apiconfig' => api_config_tag(),
        'v' => COLORWAYS_ASSET_VERSION,
        'bodyclass' => h($o['bodyclass'] ?? ''),
        'guard' => !empty($o['mustchange']) ? ' data-protected data-must-change-page' : '',
        'authjs' => '<script src="js/auth.js?v=' . COLORWAYS_ASSET_VERSION . '"></script>',
        'themejs' => !empty($o['mustchange']) ? '<script src="js/theme.js?v=' . COLORWAYS_ASSET_VERSION . '"></script>' : '',
    ]);
}

function public_end(): void
{
    $o = page_options();
    echo js_tags(csv_list($o['js'] ?? ''));
    echo partial('page_close');
}