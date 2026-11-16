<?php
/**
 * Mail service. Flask (the backend) POSTs JSON here and PHPMailer sends it over SMTP.
 *
 *   POST /Colorways/php/mailer.php          header  X-Mail-Secret: <MAIL_SECRET from backend/.env>
 *   {"to": "...", "subject": "...", "text": "...", "html": "...",
 *    "attachments": [{"filename": "a.pdf", "mime": "application/pdf", "content": "<base64>"}]}
 *
 * Only this computer can call it (localhost) and only with the shared secret.
 * Install PHPMailer once with:  composer install   (in the Colorways folder)
 */
declare(strict_types=1);

require_once __DIR__ . '/../includes/env.php';

use PHPMailer\PHPMailer\Exception as MailException;
use PHPMailer\PHPMailer\PHPMailer;

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

function reply(int $status, array $body)
{
    http_response_code($status);
    echo json_encode($body);
    exit;
}

if (($_SERVER['REQUEST_METHOD'] ?? '') !== 'POST') {
    reply(405, ['ok' => false, 'error' => 'POST only.']);
}
if (!in_array($_SERVER['REMOTE_ADDR'] ?? '', ['127.0.0.1', '::1'], true)) {
    reply(403, ['ok' => false, 'error' => 'The mail service only answers requests from this computer.']);
}
$secret = colorways_env('MAIL_SECRET', '');
$sent = $_SERVER['HTTP_X_MAIL_SECRET'] ?? '';
if ($secret === '' || !hash_equals($secret, $sent)) {
    reply(403, ['ok' => false, 'error' => 'Wrong mail secret. MAIL_SECRET in backend/.env must be the same for Flask and PHP.']);
}

$autoload = __DIR__ . '/../vendor/autoload.php';
if (!is_readable($autoload)) {
    reply(500, ['ok' => false, 'error' => 'PHPMailer is not installed. Open a terminal in the Colorways folder and run: composer install']);
}
require $autoload;

$data = json_decode((string) file_get_contents('php://input'), true);
if (!is_array($data)) {
    reply(400, ['ok' => false, 'error' => 'Invalid request.']);
}
$to = trim((string) ($data['to'] ?? ''));
if (!filter_var($to, FILTER_VALIDATE_EMAIL)) {
    reply(400, ['ok' => false, 'error' => 'Invalid recipient address.']);
}
$subject = trim((string) ($data['subject'] ?? ''));
$text = (string) ($data['text'] ?? '');
$html = (string) ($data['html'] ?? '');

$host = colorways_env('SMTP_HOST', '');
if ($host === '') {
    reply(500, ['ok' => false, 'error' => 'SMTP is not set up. Fill in SMTP_HOST, SMTP_USER and SMTP_PASSWORD in backend/.env.']);
}

try {
    $mail = new PHPMailer(true);
    $mail->isSMTP();
    $mail->Host = $host;
    $mail->Port = (int) colorways_env('SMTP_PORT', '587');
    $user = colorways_env('SMTP_USER', '');
    $mail->SMTPAuth = $user !== '';
    $mail->Username = $user;
    $mail->Password = colorways_env('SMTP_PASSWORD', '');
    $secure = strtolower(colorways_env('SMTP_SECURE', 'tls'));
    if ($secure === 'ssl') {
        $mail->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
    } elseif ($secure === 'tls') {
        $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
    } else {
        $mail->SMTPSecure = '';
        $mail->SMTPAutoTLS = false;
    }
    $mail->Timeout = 25;
    $mail->CharSet = 'UTF-8';

    $from = colorways_env('SMTP_FROM', $user);
    $mail->setFrom($from !== '' ? $from : 'no-reply@localhost', colorways_env('SMTP_FROM_NAME', 'Colorways Office and School Supplies'));
    $mail->addAddress($to);
    $mail->Subject = $subject !== '' ? $subject : 'Message from Colorways';
    if ($html !== '') {
        $mail->isHTML(true);
        $mail->Body = $html;
        $mail->AltBody = $text;
    } else {
        $mail->isHTML(false);
        $mail->Body = $text;
    }
    foreach (($data['attachments'] ?? []) as $file) {
        $content = base64_decode((string) ($file['content'] ?? ''), true);
        if ($content === false) {
            reply(400, ['ok' => false, 'error' => 'An attachment is not valid base64.']);
        }
        $name = preg_replace('/[^A-Za-z0-9._\- ]/', '_', (string) ($file['filename'] ?? 'attachment'));
        $mail->addStringAttachment($content, $name, PHPMailer::ENCODING_BASE64, (string) ($file['mime'] ?? 'application/octet-stream'));
    }
    $mail->send();
    reply(200, ['ok' => true]);
} catch (MailException $e) {
    reply(502, ['ok' => false, 'error' => 'The e-mail could not be sent: ' . $e->getMessage()]);
} catch (Throwable $e) {
    reply(500, ['ok' => false, 'error' => 'Mail service error: ' . $e->getMessage()]);
}