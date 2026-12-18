<?php
/* Ausbruchs-Cockpit – gemeinsame Funktionen (Datenbank, Anmeldung, Rechte, Versionen, Sicherung) */
declare(strict_types=1);
date_default_timezone_set('Europe/Berlin');
const APP_DIR = __DIR__;
const APP_VERSION = '2.0.2';

const ROLES = ['admin' => 'Administration', 'koordination' => 'Koordination', 'wohnbereich' => 'Wohnbereich',
    'arzt' => 'Arzt/Ärztin', 'ga' => 'Gesundheitsamt'];
/* treat = Behandlungen eintragen (auch für mehrere Personen auf einmal), sonst nichts ändern */
const RIGHTS = [
    'admin'        => ['read', 'write', 'treat', 'journal', 'export', 'restore', 'users'],
    'koordination' => ['read', 'write', 'treat', 'journal', 'export', 'restore'],
    'wohnbereich'  => ['read', 'treat', 'journal'],
    'arzt'         => ['read', 'treat', 'journal'],
    'ga'           => ['read', 'export'],
];

/* ---------- Einrichtung (aus config.php, mit Vorgaben) ---------- */
function einr(): array
{
    $b = cfg('bereiche');
    $b = is_array($b) && $b ? array_values(array_map('strval', $b)) : ['Wohnbereich 1', 'Wohnbereich 2', 'Pflege übergreifend'];
    $logo = (string)(cfg('kunden_logo') ?? '');
    return [
        'einrichtung'   => (string)(cfg('einrichtung') ?: 'Einrichtung'),
        'traeger'       => (string)(cfg('traeger') ?? ''),
        'vorgang'       => (string)(cfg('vorgang') ?: 'Skabies-Ausbruch'),
        'vorgangKurz'   => preg_replace('/[^A-Za-z0-9_-]+/', '-', (string)(cfg('vorgang_kurz') ?: 'Skabies')),
        'bereiche'      => $b,
        'uebergreifend' => (string)(cfg('bereich_uebergreifend') ?? 'Pflege übergreifend'),
        'kundenLogo'    => ($logo !== '' && is_file(__DIR__ . '/../public/' . $logo)) ? $logo : '',
        'app'           => (string)(cfg('app_kurz') ?: 'Ausbruchs-Cockpit'),
        // Excel-Vorlage des Gesundheitsamts, die das Cockpit im Browser befüllt (z. B. 'bergstrasse' → assets/ga-vorlage.xlsx)
        'gaListe'       => (cfg('ga_liste') && is_file(__DIR__ . '/../public/assets/ga-vorlage.xlsx')) ? (string)cfg('ga_liste') : '',
        'meldungGA'     => (string)(cfg('meldung_ga') ?? ''),
    ];
}
function e(string $s): string { return htmlspecialchars($s, ENT_QUOTES, 'UTF-8'); }
/** Logo-Zeile: Hygienesystem links, Kundenlogo rechts */
function logo_row(): string
{
    $E = einr();
    return '<div class="wrap logo"><img src="assets/logo.png" alt="Hygiene-System">' .
        ($E['kundenLogo'] ? '<img class="kunde" src="' . e($E['kundenLogo']) . '" alt="' . e($E['traeger'] ?: $E['einrichtung']) . '">' : '') . '</div>';
}

class Conflict extends Exception { public array $current = []; }

/* ---------- Konfiguration und Datenbank ---------- */
function cfg(?string $k = null)
{
    static $c = null;
    if ($c === null) {
        $f = APP_DIR . '/config.php';
        if (!is_file($f)) { http_response_code(500); exit('Konfiguration fehlt (app/config.php).'); }
        $c = require $f;
    }
    return $k === null ? $c : ($c[$k] ?? null);
}
function is_sqlite(): bool { return str_starts_with((string)cfg('db_dsn'), 'sqlite:'); }
function db(): PDO
{
    static $pdo = null;
    if ($pdo === null) {
        $pdo = new PDO(cfg('db_dsn'), (string)cfg('db_user'), (string)cfg('db_pass'), [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION, PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC]);
        if (is_sqlite()) { $pdo->exec('PRAGMA journal_mode=WAL'); $pdo->exec('PRAGMA busy_timeout=5000'); }
    }
    return $pdo;
}
function q(string $sql, array $p = []): PDOStatement { $s = db()->prepare($sql); $s->execute($p); return $s; }
function now(): string { return date('Y-m-d H:i:s'); }

function install_schema(): void
{
    $ai = is_sqlite() ? 'INTEGER PRIMARY KEY AUTOINCREMENT' : 'INT AUTO_INCREMENT PRIMARY KEY';
    $big = is_sqlite() ? 'TEXT' : 'MEDIUMTEXT';
    $eng = is_sqlite() ? '' : ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';
    $t = [
        "CREATE TABLE IF NOT EXISTS users (id $ai, login VARCHAR(60) NOT NULL UNIQUE, name VARCHAR(120) NOT NULL, role VARCHAR(20) NOT NULL,
          pw_hash VARCHAR(255) NOT NULL, must_change INT NOT NULL DEFAULT 1, totp_secret VARCHAR(64) NULL, totp_last INT NOT NULL DEFAULT 0,
          active INT NOT NULL DEFAULT 1, failed INT NOT NULL DEFAULT 0, locked_until VARCHAR(19) NULL, created_at VARCHAR(19) NOT NULL, last_login VARCHAR(19) NULL)$eng",
        "CREATE TABLE IF NOT EXISTS items (typ VARCHAR(20) NOT NULL, id VARCHAR(40) NOT NULL, data $big NOT NULL, version INT NOT NULL,
          updated_at VARCHAR(19) NOT NULL, updated_by VARCHAR(160) NOT NULL, PRIMARY KEY (typ, id))$eng",
        "CREATE TABLE IF NOT EXISTS history (hid $ai, typ VARCHAR(20) NOT NULL, id VARCHAR(40) NOT NULL, version INT NOT NULL, data $big NOT NULL,
          action VARCHAR(30) NOT NULL, changed_at VARCHAR(19) NOT NULL, changed_by VARCHAR(160) NOT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS journal (jid $ai, zeit VARCHAR(19) NOT NULL, wer VARCHAR(160) NOT NULL, quelle VARCHAR(60) NOT NULL,
          text TEXT NOT NULL, wichtig INT NOT NULL DEFAULT 0, user_id INT NULL)$eng",
        "CREATE TABLE IF NOT EXISTS auth_log (id $ai, zeit VARCHAR(19) NOT NULL, login VARCHAR(60) NOT NULL, ip VARCHAR(64) NOT NULL, event VARCHAR(40) NOT NULL)$eng",
    ];
    foreach ($t as $sql) db()->exec($sql);
    try { db()->exec('CREATE INDEX idx_hist ON history (typ, id)'); } catch (Throwable $e) {}
}

/* ---------- HTTP, Sitzung, CSRF ---------- */
function is_https(): bool
{
    return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
        || (($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https') || (($_SERVER['SERVER_PORT'] ?? '') == '443');
}
function send_headers(): void
{
    header("Content-Security-Policy: default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    header('X-Frame-Options: DENY');
    header('X-Content-Type-Options: nosniff');
    header('Referrer-Policy: no-referrer');
    header('Permissions-Policy: camera=(), microphone=(), geolocation=()');
    header('Cache-Control: no-store');
    header('X-Robots-Tag: noindex, nofollow');
    if (is_https()) header('Strict-Transport-Security: max-age=31536000');
}
function start_session(bool $touch = true): void
{
    session_name(preg_replace('/[^a-z0-9]/', '', strtolower((string)(cfg('session_name') ?: 'cockpit'))) ?: 'cockpit');
    session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'secure' => is_https(), 'httponly' => true, 'samesite' => 'Strict']);
    ini_set('session.use_strict_mode', '1');
    ini_set('session.gc_maxlifetime', '43200');
    session_start();
    $idle = 60 * (int)(cfg('session_idle_min') ?: 30);
    if (!empty($_SESSION['uid']) && ((time() - ($_SESSION['t'] ?? 0)) > $idle || (time() - ($_SESSION['start'] ?? 0)) > 43200)) {
        $_SESSION = [];
        session_regenerate_id(true);
        $_SESSION['expired'] = 1;
    }
    if ($touch && !empty($_SESSION['uid'])) $_SESSION['t'] = time();
    if (empty($_SESSION['csrf'])) $_SESSION['csrf'] = bin2hex(random_bytes(32));
}
function csrf_ok(?string $token): bool { return is_string($token) && hash_equals($_SESSION['csrf'] ?? '', $token); }
function client_ip(): string { return substr((string)($_SERVER['REMOTE_ADDR'] ?? ''), 0, 64); }
function auth_log(string $login, string $event): void { q('INSERT INTO auth_log (zeit, login, ip, event) VALUES (?,?,?,?)', [now(), substr($login, 0, 60), client_ip(), $event]); }

function current_user(): ?array
{
    if (empty($_SESSION['uid']) || ($_SESSION['auth'] ?? '') !== 'full') return null;
    $u = q('SELECT * FROM users WHERE id=? AND active=1', [$_SESSION['uid']])->fetch();
    return $u ?: null;
}
function can(array $u, string $right): bool { return in_array($right, RIGHTS[$u['role']] ?? [], true); }
function who(array $u): string { return $u['name'] . ' (' . (ROLES[$u['role']] ?? $u['role']) . ')'; }

/* ---------- Zweitfaktor (TOTP, RFC 6238) ---------- */
function b32_encode(string $bin): string
{
    $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $bits = ''; $out = '';
    foreach (str_split($bin) as $c) $bits .= str_pad(decbin(ord($c)), 8, '0', STR_PAD_LEFT);
    foreach (str_split($bits, 5) as $chunk) $out .= $a[bindec(str_pad($chunk, 5, '0'))];
    return $out;
}
function b32_decode(string $s): string
{
    $a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; $bits = ''; $out = '';
    foreach (str_split(strtoupper(rtrim($s, '='))) as $c) { $p = strpos($a, $c); if ($p === false) continue; $bits .= str_pad(decbin($p), 5, '0', STR_PAD_LEFT); }
    foreach (str_split($bits, 8) as $b) if (strlen($b) === 8) $out .= chr(bindec($b));
    return $out;
}
function totp_code(string $secret, int $counter): string
{
    $h = hash_hmac('sha1', pack('N2', 0, $counter), b32_decode($secret), true);
    $o = ord($h[19]) & 0xf;
    $n = ((ord($h[$o]) & 0x7f) << 24 | ord($h[$o + 1]) << 16 | ord($h[$o + 2]) << 8 | ord($h[$o + 3])) % 1000000;
    return str_pad((string)$n, 6, '0', STR_PAD_LEFT);
}
/** liefert den verwendeten Zeitschritt oder null; $last verhindert die Wiederverwendung eines Codes */
function totp_verify(string $secret, string $code, int $last): ?int
{
    $code = preg_replace('/\D/', '', $code);
    if (strlen($code) !== 6) return null;
    $t = intdiv(time(), 30);
    for ($i = -1; $i <= 1; $i++) if ($t + $i > $last && hash_equals(totp_code($secret, $t + $i), $code)) return $t + $i;
    return null;
}

/* ---------- Datensätze mit Versionen ---------- */
const TYPES = ['person', 'massnahme', 'termin'];

function items_all(string $typ): array
{
    $out = [];
    foreach (q('SELECT id, data, version, updated_at, updated_by FROM items WHERE typ=? ORDER BY id', [$typ]) as $r) {
        $d = json_decode($r['data'], true) ?: [];
        $d['id'] = $r['id']; $d['_v'] = (int)$r['version']; $d['_at'] = $r['updated_at']; $d['_by'] = $r['updated_by'];
        $out[] = $d;
    }
    return $out;
}
function item_get(string $typ, string $id): ?array
{
    $r = q('SELECT data, version FROM items WHERE typ=? AND id=?', [$typ, $id])->fetch();
    if (!$r) return null;
    $d = json_decode($r['data'], true) ?: [];
    $d['id'] = $id; $d['_v'] = (int)$r['version'];
    return $d;
}
/** speichert neue Version; wirft Conflict, wenn inzwischen jemand anderes gespeichert hat */
function item_put(string $typ, string $id, array $data, ?int $expected, string $by, string $action): int
{
    unset($data['_v'], $data['_at'], $data['_by']);
    $data['id'] = $id;
    $json = json_encode($data, JSON_UNESCAPED_UNICODE);
    $cur = q('SELECT version FROM items WHERE typ=? AND id=?', [$typ, $id])->fetch();
    if (!$cur) {
        if ($expected) throw new Conflict('Datensatz existiert nicht mehr.');
        q('INSERT INTO items (typ, id, data, version, updated_at, updated_by) VALUES (?,?,?,?,?,?)', [$typ, $id, $json, 1, now(), $by]);
        $v = 1;
    } else {
        $v = (int)$cur['version'] + 1;
        $s = q('UPDATE items SET data=?, version=?, updated_at=?, updated_by=? WHERE typ=? AND id=? AND version=?',
            [$json, $v, now(), $by, $typ, $id, $expected ?? -1]);
        if ($s->rowCount() !== 1) { $c = new Conflict('Inzwischen geändert.'); $c->current = item_get($typ, $id) ?? []; throw $c; }
    }
    q('INSERT INTO history (typ, id, version, data, action, changed_at, changed_by) VALUES (?,?,?,?,?,?,?)', [$typ, $id, $v, $json, $action, now(), $by]);
    return $v;
}

/* ---------- Bereinigung der Eingaben ---------- */
function s($v, int $max = 2000): string { return mb_substr(trim(str_replace("\0", '', (string)($v ?? ''))), 0, $max); }
function d($v): string { $v = s($v, 10); return preg_match('/^\d{4}-\d{2}-\d{2}$/', $v) ? $v : ''; }

const PERSON_TEXT = ['rolle', 'geschlecht', 'bereichRoh', 'bereich', 'zimmer', 'symptome', 'diagnose', 'form', 'p1', 'i1', 'p2', 'i2', 'sonstMed',
    'sonstDat', 'freiheitUnt', 'fall', 'attest', 'attestFrist', 'letzterKontakt', 'massnahmeKP', 'kpTherapie', 'kpMittel', 'kpUnt', 'arzt', 'bemerkung',
    'nachmeldung', 'status', 'kpVon'];
function clean_person(array $in, array $old): array
{
    $p = $old;
    foreach (PERSON_TEXT as $k) if (array_key_exists($k, $in)) $p[$k] = s($in[$k]);
    foreach (['inFallliste', 'kp', 'aktiv'] as $k) if (array_key_exists($k, $in)) $p[$k] = (bool)$in[$k];
    if (array_key_exists('vorname', $in)) $p['vorname'] = s($in['vorname'], 8);      // nur Initialen
    if (isset($in['behandlungen']) && is_array($in['behandlungen'])) {
        $p['behandlungen'] = [];
        foreach (array_slice($in['behandlungen'], 0, 50) as $b) if (is_array($b) && d($b['datum'] ?? '')) $p['behandlungen'][] = ['datum' => d($b['datum']), 'mittel' => s($b['mittel'] ?? '', 120)];
        usort($p['behandlungen'], fn($a, $b) => strcmp($a['datum'], $b['datum']));
    }
    if (isset($in['gaRueckfrage']) && is_array($in['gaRueckfrage'])) $p['gaRueckfrage'] = array_values(array_map(fn($x) => s($x, 300), array_slice($in['gaRueckfrage'], 0, 20)));
    $p += ['behandlungen' => [], 'gaRueckfrage' => [], 'vorname' => '', 'geb' => ''];
    $p['geb'] = '';                       // Geburtsdaten werden nicht auf dem Server geführt
    return $p;
}
function clean_massnahme(array $in, array $old): array
{
    $m = $old;
    foreach (['text' => 1000, 'wer' => 120, 'fristText' => 60, 'notiz' => 1000] as $k => $max) if (array_key_exists($k, $in)) $m[$k] = s($in[$k], $max);
    if (array_key_exists('frist', $in)) $m['frist'] = d($in['frist']);
    if (isset($in['prio']) && in_array($in['prio'], ['Rot', 'Gelb', 'Grün'], true)) $m['prio'] = $in['prio'];
    if (isset($in['status']) && in_array($in['status'], ['offen', 'in Arbeit', 'erledigt'], true)) $m['status'] = $in['status'];
    return $m + ['text' => '', 'wer' => '', 'frist' => '', 'fristText' => '', 'prio' => 'Gelb', 'status' => 'offen', 'notiz' => ''];
}
function clean_termin(array $in, array $old): array
{
    $t = $old;
    if (array_key_exists('datum', $in)) $t['datum'] = d($in['datum']);
    if (array_key_exists('zeit', $in)) $t['zeit'] = preg_match('/^\d{2}:\d{2}$/', s($in['zeit'], 5)) ? s($in['zeit'], 5) : '';
    foreach (['typ' => 60, 'text' => 500, 'personId' => 10] as $k => $max) if (array_key_exists($k, $in)) $t[$k] = s($in[$k], $max);
    return $t + ['datum' => '', 'zeit' => '', 'typ' => 'Termin', 'text' => '', 'personId' => ''];
}

/* ---------- Tagebuch ---------- */
function journal_add(?array $u, string $quelle, string $text, bool $wichtig = false, ?string $wer = null): void
{
    q('INSERT INTO journal (zeit, wer, quelle, text, wichtig, user_id) VALUES (?,?,?,?,?,?)',
        [now(), $wer ?? ($u ? who($u) : 'System'), s($quelle, 60), s($text, 4000), $wichtig ? 1 : 0, $u['id'] ?? null]);
}
function plabel(array $p): string { return trim($p['id'] . ' ' . ($p['vorname'] ?? '') . (!empty($p['zimmer']) ? ' (' . $p['zimmer'] . ')' : '')); }
function fmt($v): string
{
    if ($v === true) return 'ja';
    if ($v === false) return 'nein';
    if ($v === '' || $v === null) return '–';
    $v = (string)$v;
    if (preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $m)) return "$m[3].$m[2].$m[1]";
    return mb_strlen($v) > 80 ? mb_substr($v, 0, 80) . ' …' : $v;
}
/** beschreibt die Änderungen für das Tagebuch */
function diff_text(string $typ, array $old, array $new): array
{
    $L = ['person' => ['status' => 'Status', 'fall' => 'Fallstatus', 'aktiv' => 'aktuell auffällig', 'arzt' => 'Arzt', 'attest' => 'Attest Skabiesfreiheit', 'attestFrist' => 'Attest fällig bis',
        'bemerkung' => 'Bemerkung', 'bereich' => 'Bereich', 'zimmer' => 'Zimmer', 'rolle' => 'Rolle', 'vorname' => 'Initialen', 'nachmeldung' => 'Nachmeldung GA',
        'inFallliste' => 'ans GA gemeldet', 'kp' => 'Kontaktperson', 'symptome' => 'Symptombeginn', 'diagnose' => 'Diagnose', 'letzterKontakt' => 'letzter Kontakt', 'kpVon' => 'Kontaktperson von'],
        'massnahme' => ['text' => 'Text', 'wer' => 'Verantwortlich', 'frist' => 'Frist', 'prio' => 'Priorität', 'status' => 'Status', 'notiz' => 'Notiz'],
        'termin' => ['datum' => 'Datum', 'zeit' => 'Uhrzeit', 'text' => 'Text', 'typ' => 'Art']][$typ];
    $ch = [];
    foreach ($L as $k => $label) {
        $a = $old[$k] ?? ''; $b = $new[$k] ?? '';
        if ((string)json_encode($a) !== (string)json_encode($b) && !($a === '' && $b === false) && !($a === false && $b === '')) $ch[] = $label . ': „' . fmt($a) . '“ → „' . fmt($b) . '“';
    }
    if ($typ === 'person') {
        $key = fn($x) => $x['datum'] . '|' . $x['mittel'];
        $oa = array_map($key, $old['behandlungen'] ?? []); $na = array_map($key, $new['behandlungen'] ?? []);
        foreach (array_diff($na, $oa) as $x) { [$dt, $mi] = explode('|', $x, 2); $ch[] = 'Behandlung ergänzt: ' . fmt($dt) . ' ' . $mi; }
        foreach (array_diff($oa, $na) as $x) { [$dt, $mi] = explode('|', $x, 2); $ch[] = 'Behandlung entfernt: ' . fmt($dt) . ' ' . $mi; }
    }
    return $ch;
}

/* ---------- Kennung für neue Personen ---------- */
function next_person_id(string $rolle): string
{
    $pre = ['Bewohner' => 'B', 'Mitarbeitende' => 'M', 'Angehörige' => 'A'][$rolle] ?? 'X';
    $max = 0;
    foreach (q("SELECT id FROM items WHERE typ='person'") as $r) if ($r['id'][0] === $pre) $max = max($max, (int)substr($r['id'], 1));
    return $pre . str_pad((string)($max + 1), 2, '0', STR_PAD_LEFT);
}

/* ---------- Stand-Kennung (für die automatische Aktualisierung) ---------- */
function rev(): string
{
    $h = q('SELECT MAX(hid) m FROM history')->fetch()['m'] ?? 0;
    $j = q('SELECT MAX(jid) m FROM journal')->fetch()['m'] ?? 0;
    return $h . ':' . $j;
}

/* ---------- Sicherung ---------- */
function backup_dir(): string { $d = APP_DIR . '/backup'; if (!is_dir($d)) mkdir($d, 0700, true); return $d; }
function backup_data(): array
{
    return ['app' => 'ausbruchs-cockpit', 'einrichtung' => einr()['einrichtung'], 'version' => APP_VERSION, 'erstellt' => now(),
        'items' => q('SELECT typ, id, data, version, updated_at, updated_by FROM items')->fetchAll(),
        'journal' => q('SELECT * FROM journal ORDER BY jid')->fetchAll(),
        'history' => q('SELECT * FROM history ORDER BY hid')->fetchAll()];
}
/** einmal pro Tag beim ersten Zugriff (zusätzlich per Cronjob möglich) */
function daily_backup(bool $force = false): ?string
{
    $f = backup_dir() . '/' . date('Y-m-d') . ($force ? '_' . date('Hi') : '') . '.json.gz';
    if (!$force && is_file($f)) return null;
    file_put_contents($f, gzencode(json_encode(backup_data(), JSON_UNESCAPED_UNICODE), 9), LOCK_EX);
    chmod($f, 0600);
    $keep = (int)(cfg('backup_days') ?: 30);
    foreach (glob(backup_dir() . '/*.json.gz') as $old) if (filemtime($old) < time() - $keep * 86400) unlink($old);
    return basename($f);
}
function backups_list(): array
{
    $out = [];
    foreach (glob(backup_dir() . '/*.json.gz') as $f) $out[] = ['datei' => basename($f), 'groesse' => filesize($f), 'zeit' => date('Y-m-d H:i', filemtime($f))];
    usort($out, fn($a, $b) => strcmp($b['datei'], $a['datei']));
    return $out;
}

/* ---------- Seed-Import (nur bei der Einrichtung) ---------- */
function import_seed(string $file, string $by): array
{
    $seed = json_decode((string)file_get_contents($file), true);
    if (!is_array($seed) || empty($seed['persons'])) throw new RuntimeException('seed.json ungültig');
    db()->beginTransaction();
    foreach ($seed['persons'] as $p) item_put('person', $p['id'], clean_person($p, ['id' => $p['id'], 'name' => $p['id']]) + ['name' => $p['id']], null, $by, 'Import');
    foreach ($seed['massnahmen'] ?? [] as $m) item_put('massnahme', $m['id'], clean_massnahme($m, []), null, $by, 'Import');
    foreach ($seed['termine'] ?? [] as $t) item_put('termin', $t['id'], clean_termin($t, []), null, $by, 'Import');
    foreach ($seed['journal'] ?? [] as $j)
        q('INSERT INTO journal (zeit, wer, quelle, text, wichtig, user_id) VALUES (?,?,?,?,?,NULL)', [$j['zeit'], $j['wer'], $j['quelle'], $j['text'], $j['wichtig'] ? 1 : 0]);
    journal_add(null, 'System', 'Cockpit eingerichtet. Startdaten übernommen (pseudonymisiert).', false, $by);
    db()->commit();
    return ['personen' => count($seed['persons']), 'massnahmen' => count($seed['massnahmen'] ?? []), 'termine' => count($seed['termine'] ?? []), 'tagebuch' => count($seed['journal'] ?? [])];
}
