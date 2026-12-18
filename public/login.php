<?php
/* Ausbruchs-Cockpit – Anmeldung: Passwort, Erstpasswort ändern, Zweitfaktor einrichten/prüfen, Abmelden */
declare(strict_types=1);
require __DIR__ . '/../app/lib.php';
start_session();
send_headers();

function h($s): string { return htmlspecialchars((string)$s, ENT_QUOTES, 'UTF-8'); }
function page(string $title, string $body, string $msg = '', string $cls = 'err'): void
{
    $E = einr();
    echo '<!doctype html><html lang="de"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#0091A7"><title>Anmeldung – Ausbruchs-Cockpit</title>',
    '<link rel="icon" href="assets/favicon.png"><link rel="stylesheet" href="assets/fonts.css?v=', APP_VERSION, '"><link rel="stylesheet" href="assets/app.css?v=', APP_VERSION, '"></head><body class="login">',
    logo_row(),
    '<div class="hs-band"><div class="wrap"><div><div class="sub">', h($E['einrichtung']), ' · ', h($E['vorgang']), '</div><h1>Ausbruchs-Cockpit</h1></div></div></div><div class="hs-band-edge"></div>',
    '<main class="wrap"><div class="card"><h2>', h($title), '</h2>', $msg ? '<div class="msg ' . $cls . '">' . h($msg) . '</div>' : '', $body, '</div>',
    '<p class="muted center">Zugang nur für berechtigte Personen. Alle Anmeldungen und Änderungen werden protokolliert.</p></main>',
    '<script src="assets/qrcode.min.js"></script><script src="assets/login.js"></script></body></html>';
    exit;
}
function go(string $to): void { header('Location: ' . $to); exit; }
function csrf_field(): string { return '<input type="hidden" name="csrf" value="' . h($_SESSION['csrf']) . '">'; }
function pw_rule(string $pw, string $login): ?string
{
    if (mb_strlen($pw) < 10) return 'Das Passwort muss mindestens 10 Zeichen lang sein.';
    if (stripos($pw, $login) !== false) return 'Das Passwort darf den Benutzernamen nicht enthalten.';
    if (!preg_match('/[A-Za-zÄÖÜäöüß]/u', $pw) || !preg_match('/\d/', $pw)) return 'Bitte Buchstaben und Ziffern verwenden.';
    return null;
}
function full_login(array $u): void
{
    session_regenerate_id(true);
    $_SESSION['uid'] = (int)$u['id']; $_SESSION['auth'] = 'full'; $_SESSION['t'] = time(); $_SESSION['start'] = time();
    unset($_SESSION['pre_uid'], $_SESSION['step'], $_SESSION['enroll'], $_SESSION['tries']);
    $_SESSION['csrf'] = bin2hex(random_bytes(32));
    q('UPDATE users SET failed=0, locked_until=NULL, last_login=? WHERE id=?', [now(), $u['id']]);
    auth_log($u['login'], 'angemeldet');
    go('./');
}
function fail_user(array $u): void
{
    $f = (int)$u['failed'] + 1;
    q('UPDATE users SET failed=?, locked_until=? WHERE id=?', [$f >= 5 ? 0 : $f, $f >= 5 ? date('Y-m-d H:i:s', time() + 900) : $u['locked_until'], $u['id']]);
    if ($f >= 5) auth_log($u['login'], 'gesperrt 15 min');
}

$post = $_SERVER['REQUEST_METHOD'] === 'POST';
if ($post && !csrf_ok($_POST['csrf'] ?? null)) page('Anmeldung', '<p><a class="btn" href="login.php">Neu laden</a></p>', 'Die Seite war zu lange geöffnet. Bitte neu laden.');

/* Abmelden */
if (isset($_GET['logout'])) {
    if (csrf_ok($_GET['logout'])) { if (!empty($_SESSION['uid'])) { $x = q('SELECT login FROM users WHERE id=?', [$_SESSION['uid']])->fetch(); if ($x) auth_log($x['login'], 'abgemeldet'); }
        $_SESSION = []; session_regenerate_id(true); }
    go('login.php?bye=1');
}

/* Passwort ändern (angemeldet) */
$me = current_user();
if ($me && ($_GET['a'] ?? '') === 'pw') {
    $form = '<form method="post" action="login.php?a=pw">' . csrf_field() .
        '<label>Bisheriges Passwort<input type="password" name="alt" autocomplete="current-password" required></label>' .
        '<label>Neues Passwort<input type="password" name="neu" autocomplete="new-password" required minlength="10"></label>' .
        '<label>Neues Passwort wiederholen<input type="password" name="neu2" autocomplete="new-password" required minlength="10"></label>' .
        '<div class="row"><a class="btn ghost" href="./">Abbrechen</a><button class="btn cta">Passwort ändern</button></div></form>';
    if ($post) {
        if (!password_verify((string)($_POST['alt'] ?? ''), $me['pw_hash'])) page('Passwort ändern', $form, 'Das bisherige Passwort stimmt nicht.');
        if (($_POST['neu'] ?? '') !== ($_POST['neu2'] ?? '')) page('Passwort ändern', $form, 'Die beiden neuen Passwörter stimmen nicht überein.');
        if ($e = pw_rule((string)$_POST['neu'], $me['login'])) page('Passwort ändern', $form, $e);
        q('UPDATE users SET pw_hash=? WHERE id=?', [password_hash((string)$_POST['neu'], PASSWORD_DEFAULT), $me['id']]);
        auth_log($me['login'], 'Passwort geändert');
        page('Passwort ändern', '<p><a class="btn" href="./">Zurück zum Cockpit</a></p>', 'Das Passwort wurde geändert.', 'ok');
    }
    page('Passwort ändern', $form);
}
if ($me) go('./');

$step = $_SESSION['step'] ?? 'login';
$pre = !empty($_SESSION['pre_uid']) ? q('SELECT * FROM users WHERE id=? AND active=1', [$_SESSION['pre_uid']])->fetch() : null;
if ($step !== 'login' && !$pre) { $step = 'login'; unset($_SESSION['step'], $_SESSION['pre_uid']); }
if (isset($_GET['neu'])) { $_SESSION = ['csrf' => $_SESSION['csrf']]; go('login.php'); }
$back = '<p class="muted"><a href="login.php?neu=1">Abbrechen und neu anmelden</a></p>';

/* Schritt 1: Benutzername und Passwort */
if ($step === 'login') {
    $form = '<form method="post" action="login.php">' . csrf_field() .
        '<label>Benutzername<input name="login" autocomplete="username" required autofocus></label>' .
        '<label>Passwort<input type="password" name="pw" autocomplete="current-password" required></label>' .
        '<div class="row"><button class="btn cta">Weiter</button></div></form>';
    if (!$post) {
        $m = isset($_SESSION['expired']) ? 'Die Sitzung ist wegen Inaktivität abgelaufen. Bitte neu anmelden.' : (isset($_GET['bye']) ? 'Sie wurden abgemeldet.' : '');
        unset($_SESSION['expired']);
        page('Anmeldung', $form, $m, 'ok');
    }
    $login = strtolower(s($_POST['login'] ?? '', 60));
    $ipFails = (int)q("SELECT COUNT(*) c FROM auth_log WHERE ip=? AND event='fehlgeschlagen' AND zeit>?", [client_ip(), date('Y-m-d H:i:s', time() - 900)])->fetch()['c'];
    if ($ipFails >= 20) page('Anmeldung', $form, 'Zu viele Fehlversuche. Bitte in 15 Minuten erneut versuchen.');
    $u = q('SELECT * FROM users WHERE login=? AND active=1', [$login])->fetch();
    if ($u && $u['locked_until'] && $u['locked_until'] > now()) { auth_log($login, 'fehlgeschlagen'); page('Anmeldung', $form, 'Zugang vorübergehend gesperrt. Bitte in 15 Minuten erneut versuchen.'); }
    if (!$u || !password_verify((string)($_POST['pw'] ?? ''), $u['pw_hash'])) {
        if ($u) fail_user($u);
        auth_log($login, 'fehlgeschlagen');
        page('Anmeldung', $form, 'Benutzername oder Passwort ist falsch.');
    }
    session_regenerate_id(true);
    $_SESSION['pre_uid'] = (int)$u['id']; $_SESSION['tries'] = 0;
    $_SESSION['step'] = $u['must_change'] ? 'pw' : ($u['totp_secret'] ? 'totp' : 'enroll');
    go('login.php');
}

/* Schritt 2a: Startpasswort ersetzen */
if ($step === 'pw') {
    $form = '<p>Bitte ersetzen Sie das Startpasswort durch ein eigenes Passwort (mindestens 10 Zeichen, Buchstaben und Ziffern).</p>' .
        '<form method="post" action="login.php">' . csrf_field() .
        '<label>Neues Passwort<input type="password" name="neu" autocomplete="new-password" required minlength="10" autofocus></label>' .
        '<label>Neues Passwort wiederholen<input type="password" name="neu2" autocomplete="new-password" required minlength="10"></label>' .
        '<div class="row"><button class="btn cta">Passwort speichern</button></div></form>' . $back;
    if (!$post) page('Eigenes Passwort festlegen', $form);
    if (($_POST['neu'] ?? '') !== ($_POST['neu2'] ?? '')) page('Eigenes Passwort festlegen', $form, 'Die beiden Passwörter stimmen nicht überein.');
    if ($e = pw_rule((string)$_POST['neu'], $pre['login'])) page('Eigenes Passwort festlegen', $form, $e);
    if (password_verify((string)$_POST['neu'], $pre['pw_hash'])) page('Eigenes Passwort festlegen', $form, 'Bitte ein anderes Passwort als das Startpasswort wählen.');
    q('UPDATE users SET pw_hash=?, must_change=0 WHERE id=?', [password_hash((string)$_POST['neu'], PASSWORD_DEFAULT), $pre['id']]);
    auth_log($pre['login'], 'Startpasswort ersetzt');
    $_SESSION['step'] = $pre['totp_secret'] ? 'totp' : 'enroll';
    go('login.php');
}

/* Schritt 2b: Zweitfaktor einrichten */
if ($step === 'enroll') {
    if (empty($_SESSION['enroll'])) $_SESSION['enroll'] = b32_encode(random_bytes(20));
    $sec = $_SESSION['enroll'];
    $iss = str_replace(':', ' ', einr()['app']);          // Name, unter dem der Zugang in der Authenticator-App erscheint
    $uri = 'otpauth://totp/' . rawurlencode($iss . ':' . $pre['login']) . '?secret=' . $sec . '&issuer=' . rawurlencode($iss) . '&digits=6&period=30';
    $form = '<p>Zum Schutz der Gesundheitsdaten ist ein zweiter Faktor Pflicht. Installieren Sie auf Ihrem Diensthandy eine Authenticator-App ' .
        '(z. B. Microsoft Authenticator, Google Authenticator oder FreeOTP) und scannen Sie den Code.</p>' .
        '<div id="qr" data-uri="' . h($uri) . '"></div>' .
        '<p class="muted">Kein Scan möglich? Schlüssel von Hand eingeben: <code class="secret">' . h(trim(chunk_split($sec, 4, ' '))) . '</code></p>' .
        '<form method="post" action="login.php">' . csrf_field() .
        '<label>6-stelliger Code aus der App<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required autofocus></label>' .
        '<div class="row"><button class="btn cta">Einrichtung abschließen</button></div></form>' . $back;
    if (!$post) page('Zweitfaktor einrichten', $form);
    $c = totp_verify($sec, (string)($_POST['code'] ?? ''), 0);
    if ($c === null) page('Zweitfaktor einrichten', $form, 'Der Code stimmt nicht. Bitte prüfen, ob die Uhrzeit des Handys stimmt, und den aktuellen Code eingeben.');
    q('UPDATE users SET totp_secret=?, totp_last=? WHERE id=?', [$sec, $c, $pre['id']]);
    auth_log($pre['login'], 'Zweitfaktor eingerichtet');
    full_login(q('SELECT * FROM users WHERE id=?', [$pre['id']])->fetch());
}

/* Schritt 3: Code prüfen */
$form = '<form method="post" action="login.php">' . csrf_field() .
    '<label>6-stelliger Code aus der Authenticator-App<input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,7}" required autofocus></label>' .
    '<div class="row"><button class="btn cta">Anmelden</button></div></form>' . $back;
if (!$post) page('Bestätigungscode', $form);
$c = totp_verify((string)$pre['totp_secret'], (string)($_POST['code'] ?? ''), (int)$pre['totp_last']);
if ($c === null) {
    $_SESSION['tries'] = ($_SESSION['tries'] ?? 0) + 1;
    auth_log($pre['login'], 'fehlgeschlagen');
    if ($_SESSION['tries'] >= 5) { fail_user($pre); $_SESSION = ['csrf' => $_SESSION['csrf']]; page('Anmeldung', '<p><a class="btn" href="login.php">Neu anmelden</a></p>', 'Zu viele falsche Codes.'); }
    page('Bestätigungscode', $form, 'Der Code stimmt nicht.');
}
q('UPDATE users SET totp_last=? WHERE id=?', [$c, $pre['id']]);
full_login($pre);
