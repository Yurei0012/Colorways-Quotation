<?php
/**
 * Reads backend/.env so PHP and Flask share one configuration file (SMTP login, mail secret, API address...).
 * Real environment variables win over the file.
 */
function colorways_env(string $key, string $default = ''): string
{
    static $values = null;
    if ($values === null) {
        $values = [];
        $file = __DIR__ . '/../backend/.env';
        if (is_readable($file)) {
            foreach (file($file, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
                $line = trim($line);
                if ($line === '' || $line[0] === '#' || strpos($line, '=') === false) {
                    continue;
                }
                [$k, $v] = explode('=', $line, 2);
                $values[trim($k)] = trim(trim($v), "\"'");
            }
        }
    }
    $fromEnv = getenv($key);
    if ($fromEnv !== false && $fromEnv !== '') {
        return $fromEnv;
    }
    return $values[$key] ?? $default;
}