<?php
/* Ausbruchs-Cockpit – einmalige Einrichtung. Nach erfolgreicher Einrichtung diese Datei vom Server löschen. */
declare(strict_types=1);
require __DIR__ . '/../app/lib.php';
send_headers();
header('Content-Type: text/html; charset=utf-8');
function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function page(string $body): void
{
    echo '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Einrichtung – Ausbruchs-Cockpit</title>',
    '<link rel="stylesheet" href="assets/fonts.css"><link rel="stylesheet" href="assets/app.css"></head><body class="login">',
    logo_row(), '<div class="hs-band"><div class="wrap"><div><div class="sub">', h(einr()['einrichtung']), '</div><h1>Einrichtung Ausbruchs-Cockpit</h1></div></div></div><div class="hs-band-edge"></div>',
    '<main class="wrap"><div class="card">', $body, '</div></main></body></html>';
    exit;
}

$token = (string)cfg('setup_token');
if (strlen($token) < 20 || !hash_equals($token, (string)($_GET['token'] ?? ''))) { http_response_code(403); page('<h2>Kein Zugriff</h2><p>Aufruf nur mit gültigem Einrichtungsschlüssel.</p>'); }

try {
    install_schema();
} catch (Throwable $e) {
    page('<h2>Datenbank nicht erreichbar</h2><p>Bitte die Zugangsdaten in <code>app/config.php</code> prüfen.</p><p class="muted">' . h($e->getMessage()) . '</p>');
}
if ((int)q('SELECT COUNT(*) c FROM users')->fetch()['c'] > 0) {
    page('<h2>Einrichtung bereits abgeschlossen</h2><p>Bitte <b>setup.php</b> jetzt vom Server löschen.</p><p><a class="btn" href="./">Zum Cockpit</a></p>');
}

$err = '';
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $login = strtolower(s($_POST['login'] ?? '', 60)); $name = s($_POST['name'] ?? '', 120); $pw = (string)($_POST['pw'] ?? '');
    if (!preg_match('/^[a-z0-9._-]{3,60}$/', $login)) $err = 'Benutzername: 3–60 Zeichen, nur a–z, 0–9, Punkt, Strich.';
    elseif ($name === '') $err = 'Bitte einen Namen angeben.';
    elseif (mb_strlen($pw) < 12 || !preg_match('/\d/', $pw)) $err = 'Admin-Passwort: mindestens 12 Zeichen mit Ziffern.';
    elseif ($pw !== ($_POST['pw2'] ?? '')) $err = 'Die Passwörter stimmen nicht überein.';
    else {
        $seed = APP_DIR . '/seed.json';                       // optional: Startdaten (pseudonymisiert); ohne Datei startet das Cockpit leer
        if (is_file($seed)) { $n = import_seed($seed, $name . ' (Administration)'); @unlink($seed);
            $info = 'Übernommen: ' . $n['personen'] . ' Personen, ' . $n['massnahmen'] . ' Maßnahmen, ' . $n['termine'] . ' Termine, ' . $n['tagebuch'] . ' Tagebucheinträge.'; }
        else { journal_add(null, 'System', 'Cockpit eingerichtet (ohne Startdaten).', false, $name . ' (Administration)'); $info = 'Das Cockpit startet leer – Personen und Maßnahmen werden im Cockpit erfasst.'; }
        q('INSERT INTO users (login, name, role, pw_hash, must_change, created_at) VALUES (?,?,?,?,0,?)', [$login, $name, 'admin', password_hash($pw, PASSWORD_DEFAULT), now()]);
        auth_log($login, 'Admin bei Einrichtung angelegt');
        daily_backup(true);
        page('<h2>Einrichtung abgeschlossen</h2><div class="msg ok">' . h($info) . '</div>' .
            '<ol><li>Jetzt <b>setup.php</b> vom Server löschen.</li><li>Im Cockpit anmelden und den Zweitfaktor einrichten.</li><li>Unter „Verwaltung“ die Zugänge für das Team anlegen.</li></ol>' .
            '<p><a class="btn cta" href="login.php">Zur Anmeldung</a></p>');
    }
}
page('<h2>Admin-Zugang anlegen</h2>' . ($err ? '<div class="msg err">' . h($err) . '</div>' : '') .
    '<p>Die Datenbank ist bereit für <b>' . h(einr()['einrichtung']) . '</b>. Liegt <code>app/seed.json</code> vor, werden die Startdaten (pseudonymisiert) übernommen, sonst startet das Cockpit leer.</p>' .
    '<form method="post" action="setup.php?token=' . h($_GET['token']) . '">' .
    '<label>Benutzername<input name="login" value="' . h($_POST['login'] ?? '') . '" required></label>' .
    '<label>Name (wird im Tagebuch angezeigt)<input name="name" value="' . h($_POST['name'] ?? '') . '" required></label>' .
    '<label>Passwort (mind. 12 Zeichen)<input type="password" name="pw" required minlength="12" autocomplete="new-password"></label>' .
    '<label>Passwort wiederholen<input type="password" name="pw2" required minlength="12" autocomplete="new-password"></label>' .
    '<div class="row"><button class="btn cta">Einrichten</button></div></form>');
