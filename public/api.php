<?php
/* Ausbruchs-Cockpit – JSON-Schnittstelle. Alle Rechte werden hier serverseitig geprüft. */
declare(strict_types=1);
require __DIR__ . '/../app/lib.php';

$a = (string)($_GET['a'] ?? '');
start_session($a !== 'rev');                 // die automatische Abfrage verlängert die Sitzung nicht
send_headers();
header('Content-Type: application/json; charset=utf-8');

function out($data, int $code = 200) { http_response_code($code); echo json_encode($data, JSON_UNESCAPED_UNICODE); exit; }
function need(array $u, string $right): void { if (!can($u, $right)) out(['fehler' => 'Keine Berechtigung für diese Aktion.'], 403); }

$u = current_user();
if (!$u) out(['fehler' => 'Nicht angemeldet oder Sitzung abgelaufen.', 'login' => true], 401);

$post = $_SERVER['REQUEST_METHOD'] === 'POST';
$in = [];
if ($post) {
    if (!csrf_ok($_SERVER['HTTP_X_CSRF_TOKEN'] ?? null)) out(['fehler' => 'Sicherheitsprüfung fehlgeschlagen. Bitte Seite neu laden.'], 403);
    $raw = file_get_contents('php://input');
    if (strlen($raw) > 512000) out(['fehler' => 'Anfrage zu groß.'], 413);
    $in = json_decode($raw, true) ?: [];
}
$by = who($u);

try {
    switch ($a) {
        case 'state':
            need($u, 'read');
            daily_backup();
            out(['me' => ['name' => $u['name'], 'login' => $u['login'], 'role' => $u['role'], 'roleLabel' => ROLES[$u['role']], 'rights' => RIGHTS[$u['role']]],
                'persons' => items_all('person'), 'massnahmen' => items_all('massnahme'), 'termine' => items_all('termin'),
                'journal' => q('SELECT jid, zeit, wer, quelle, text, wichtig FROM journal ORDER BY zeit DESC, jid DESC')->fetchAll(),
                'rev' => rev(), 'version' => APP_VERSION, 'idleMin' => (int)(cfg('session_idle_min') ?: 30), 'einr' => einr()]);

        case 'rev':
            out(['rev' => rev()]);

        case 'save':
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'write');
            $typ = (string)($in['typ'] ?? '');
            if (!in_array($typ, TYPES, true)) out(['fehler' => 'Unbekannter Typ'], 400);
            $data = is_array($in['data'] ?? null) ? $in['data'] : [];
            $id = s($in['id'] ?? '', 40);
            $version = isset($in['version']) ? (int)$in['version'] : null;
            db()->beginTransaction();
            $old = $id !== '' ? item_get($typ, $id) : null;
            if ($id !== '' && !$old) { db()->rollBack(); out(['fehler' => 'Datensatz nicht gefunden'], 404); }
            $neu = !$old;
            if ($typ === 'person') {
                if ($neu) $id = next_person_id((string)($data['rolle'] ?? ''));
                $clean = clean_person($data, $old ?? ['id' => $id]);
                $clean['name'] = $id;                         // Klarnamen werden nie auf dem Server gespeichert
                $label = 'Person ' . plabel($clean + ['id' => $id]);
            } elseif ($typ === 'massnahme') {
                if ($neu) { $n = 0; foreach (q("SELECT id FROM items WHERE typ='massnahme'") as $r) $n = max($n, (int)substr($r['id'], 1)); $id = 'M' . str_pad((string)($n + 1), 2, '0', STR_PAD_LEFT); }
                $clean = clean_massnahme($data, $old ?? []);
                if ($clean['text'] === '') { db()->rollBack(); out(['fehler' => 'Bitte die Maßnahme beschreiben.'], 400); }
                $label = 'Maßnahme ' . $id . ' „' . mb_substr($clean['text'], 0, 60) . '“';
            } else {
                if ($neu) $id = 'T' . date('ymdHis') . random_int(10, 99);
                $clean = clean_termin($data, $old ?? []);
                if ($clean['datum'] === '' || $clean['text'] === '') { db()->rollBack(); out(['fehler' => 'Datum und Text angeben.'], 400); }
                $label = 'Termin ' . fmt($clean['datum']) . ' „' . mb_substr($clean['text'], 0, 60) . '“';
            }
            $clean['id'] = $id;
            if ($neu) {
                item_put($typ, $id, $clean, null, $by, 'neu');
                if ($typ === 'person') $txt = 'Neue Person angelegt: ' . plabel($clean) . ' – ' . ($clean['rolle'] ?? '') . ', ' . ($clean['bereich'] ?? '') . ', Status: ' . ($clean['status'] ?? '');
                elseif ($typ === 'massnahme') $txt = 'Neue Maßnahme ' . $id . ': ' . $clean['text'] . ($clean['wer'] ? ' (verantwortlich: ' . $clean['wer'] . ')' : '') . ($clean['frist'] ? ', Frist ' . fmt($clean['frist']) : '');
                else $txt = 'Termin angelegt: ' . fmt($clean['datum']) . ($clean['zeit'] ? ' ' . $clean['zeit'] : '') . ' – ' . $clean['text'];
                journal_add($u, ['person' => 'Personen', 'massnahme' => 'Maßnahmen', 'termin' => 'Termine'][$typ], $txt, $typ === 'person');
            } else {
                $ch = diff_text($typ, $old, $clean);
                if (!$ch) { db()->rollBack(); out(['ok' => true, 'unveraendert' => true, 'item' => $old]); }
                item_put($typ, $id, $clean, $version, $by, 'geändert');
                $wichtig = $typ === 'person' && (($old['fall'] ?? '') !== ($clean['fall'] ?? '') || (!($old['aktiv'] ?? false) && ($clean['aktiv'] ?? false)));
                journal_add($u, ['person' => 'Personen', 'massnahme' => 'Maßnahmen', 'termin' => 'Termine'][$typ], $label . ' geändert – ' . implode('; ', $ch), $wichtig);
            }
            db()->commit();
            out(['ok' => true, 'id' => $id, 'item' => item_get($typ, $id)]);

        case 'behandlung':                                   // eine Behandlung für mehrere Personen auf einmal (z. B. gemeinsamer Behandlungstag)
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'treat');
            $datum = d($in['datum'] ?? '');
            $mittel = s($in['mittel'] ?? '', 120);
            $ids = array_values(array_unique(array_map(fn($x) => s($x, 40), is_array($in['ids'] ?? null) ? array_slice($in['ids'], 0, 300) : [])));
            if ($datum === '' || !$ids) out(['fehler' => 'Bitte Datum und mindestens eine Person wählen.'], 400);
            db()->beginTransaction();
            $neu = []; $schon = [];
            foreach ($ids as $id) {
                $p = item_get('person', $id);
                if (!$p) continue;
                foreach ($p['behandlungen'] ?? [] as $b) if (($b['datum'] ?? '') === $datum && ($b['mittel'] ?? '') === $mittel) { $schon[] = $id; continue 2; }
                $data = $p; $data['behandlungen'][] = ['datum' => $datum, 'mittel' => $mittel];
                item_put('person', $id, clean_person($data, $p), $p['_v'], $by, 'Behandlung');
                $neu[] = plabel($p);
            }
            if ($neu) journal_add($u, 'Behandlung', 'Behandlung am ' . fmt($datum) . ($mittel !== '' ? ' (' . $mittel . ')' : '') . ' eingetragen für ' . count($neu) . ' Person(en): ' . implode(', ', $neu));
            db()->commit();
            out(['ok' => true, 'eingetragen' => count($neu), 'schonVorhanden' => count($schon)]);

        case 'journal':
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'journal');
            $t = s($in['text'] ?? '', 4000);
            if ($t === '') out(['fehler' => 'Bitte einen Text eingeben.'], 400);
            journal_add($u, s($in['quelle'] ?? '', 60) ?: 'manuell', $t, !empty($in['wichtig']));
            out(['ok' => true]);

        case 'export_log':
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'export');
            $art = s($in['art'] ?? '', 60);
            if (strpos($art, 'Bericht für die Geschäftsleitung') === 0) journal_add($u, 'Bericht', $art . ' erstellt');   // Zählung und Stichtag für „Neu seit dem letzten Bericht“
            else journal_add($u, 'Export', 'GA-Export ' . $art . ' erstellt (' . (int)($in['anzahl'] ?? 0) . ' Einträge)');
            out(['ok' => true]);

        case 'history':
            need($u, 'restore');
            $rows = q('SELECT hid, version, action, changed_at, changed_by, data FROM history WHERE typ=? AND id=? ORDER BY hid DESC LIMIT 100',
                [s($_GET['typ'] ?? '', 20), s($_GET['id'] ?? '', 40)])->fetchAll();
            foreach ($rows as &$r) $r['data'] = json_decode($r['data'], true);
            out(['versionen' => $rows]);

        case 'restore':
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'restore');
            $h = q('SELECT * FROM history WHERE hid=?', [(int)($in['hid'] ?? 0)])->fetch();
            if (!$h) out(['fehler' => 'Version nicht gefunden'], 404);
            db()->beginTransaction();
            $cur = item_get($h['typ'], $h['id']);
            $data = json_decode($h['data'], true);
            item_put($h['typ'], $h['id'], $data, $cur['_v'] ?? null, $by, 'wiederhergestellt');
            $ch = $cur ? diff_text($h['typ'], $cur, $data) : [];
            journal_add($u, 'Wiederherstellung', ($h['typ'] === 'person' ? 'Person ' . plabel($data) : ucfirst($h['typ']) . ' ' . $h['id']) .
                ': Stand vom ' . fmt(substr($h['changed_at'], 0, 10)) . ' ' . substr($h['changed_at'], 11, 5) . ' (Version ' . $h['version'] . ') wiederhergestellt' . ($ch ? ' – ' . implode('; ', $ch) : ''), true);
            db()->commit();
            out(['ok' => true]);

        /* ---------- Verwaltung (nur Administration) ---------- */
        case 'users':
            need($u, 'users');
            out(['users' => q('SELECT id, login, name, role, active, must_change, (totp_secret IS NOT NULL) AS totp, last_login, created_at, locked_until FROM users ORDER BY active DESC, role, name')->fetchAll(),
                'roles' => ROLES, 'backups' => backups_list(),
                'log' => q('SELECT zeit, login, ip, event FROM auth_log ORDER BY id DESC LIMIT 40')->fetchAll()]);

        case 'user_save':
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'users');
            $role = (string)($in['role'] ?? '');
            if (!isset(ROLES[$role])) out(['fehler' => 'Unbekannte Rolle'], 400);
            $name = s($in['name'] ?? '', 120);
            if ($name === '') out(['fehler' => 'Bitte einen Namen angeben.'], 400);
            if (empty($in['id'])) {
                $login = strtolower(s($in['login'] ?? '', 60));
                if (!preg_match('/^[a-z0-9._-]{3,60}$/', $login)) out(['fehler' => 'Benutzername: 3–60 Zeichen, nur a–z, 0–9, Punkt, Strich.'], 400);
                if (q('SELECT id FROM users WHERE login=?', [$login])->fetch()) out(['fehler' => 'Benutzername ist bereits vergeben.'], 400);
                $pw = rtrim(strtr(base64_encode(random_bytes(9)), '+/', 'kx'), '=');
                q('INSERT INTO users (login, name, role, pw_hash, must_change, created_at) VALUES (?,?,?,?,1,?)', [$login, $name, $role, password_hash($pw, PASSWORD_DEFAULT), now()]);
                journal_add($u, 'Verwaltung', 'Zugang angelegt: ' . $name . ' (' . ROLES[$role] . ')');
                auth_log($login, 'angelegt durch ' . $u['login']);
                out(['ok' => true, 'login' => $login, 'startpasswort' => $pw]);
            }
            $id = (int)$in['id'];
            if ($id === (int)$u['id'] && ($role !== 'admin' || empty($in['active']))) out(['fehler' => 'Den eigenen Admin-Zugang nicht herabstufen oder sperren.'], 400);
            q('UPDATE users SET name=?, role=?, active=? WHERE id=?', [$name, $role, empty($in['active']) ? 0 : 1, $id]);
            journal_add($u, 'Verwaltung', 'Zugang geändert: ' . $name . ' (' . ROLES[$role] . ', ' . (empty($in['active']) ? 'gesperrt' : 'aktiv') . ')');
            out(['ok' => true]);

        case 'user_reset':
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'users');
            $t = q('SELECT * FROM users WHERE id=?', [(int)($in['id'] ?? 0)])->fetch();
            if (!$t) out(['fehler' => 'Zugang nicht gefunden'], 404);
            $pw = rtrim(strtr(base64_encode(random_bytes(9)), '+/', 'kx'), '=');
            q('UPDATE users SET pw_hash=?, must_change=1, totp_secret=NULL, totp_last=0, failed=0, locked_until=NULL WHERE id=?', [password_hash($pw, PASSWORD_DEFAULT), $t['id']]);
            auth_log($t['login'], 'zurückgesetzt durch ' . $u['login']);
            journal_add($u, 'Verwaltung', 'Zugang zurückgesetzt (neues Startpasswort, Zweitfaktor neu einrichten): ' . $t['name']);
            out(['ok' => true, 'login' => $t['login'], 'startpasswort' => $pw]);

        case 'backup_now':
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'users');
            out(['ok' => true, 'datei' => daily_backup(true)]);

        case 'backup_download':
            need($u, 'users');
            $f = basename((string)($_GET['datei'] ?? ''));
            $p = backup_dir() . '/' . $f;
            if (!preg_match('/^[0-9_-]+\.json\.gz$/', $f) || !is_file($p)) out(['fehler' => 'Datei nicht gefunden'], 404);
            auth_log($u['login'], 'Sicherung heruntergeladen ' . $f);
            header('Content-Type: application/gzip');
            header('Content-Disposition: attachment; filename="cockpit_' . einr()['vorgangKurz'] . '_' . $f . '"');
            readfile($p);
            exit;

        case 'backup_restore':
            if (!$post) out(['fehler' => 'POST erforderlich'], 405);
            need($u, 'users');
            $f = basename((string)($in['datei'] ?? ''));
            $p = backup_dir() . '/' . $f;
            if (!preg_match('/^[0-9_-]+\.json\.gz$/', $f) || !is_file($p)) out(['fehler' => 'Datei nicht gefunden'], 404);
            daily_backup(true);                                   // vorher den aktuellen Stand sichern
            $b = json_decode(gzdecode((string)file_get_contents($p)), true);
            db()->beginTransaction();
            $n = 0;
            foreach ($b['items'] as $it) {
                $cur = item_get($it['typ'], $it['id']);
                $data = json_decode($it['data'], true);
                $cmp = $cur; if ($cmp) unset($cmp['_v']);
                if ($cur && json_encode($cmp, JSON_UNESCAPED_UNICODE) === json_encode($data, JSON_UNESCAPED_UNICODE)) continue;
                item_put($it['typ'], $it['id'], $data, $cur['_v'] ?? null, $by, 'Sicherung ' . substr($f, 0, 10));
                $n++;
            }
            journal_add($u, 'Wiederherstellung', 'Datenstand aus der Sicherung ' . $f . ' wiederhergestellt (' . $n . ' Datensätze zurückgesetzt, alle Zwischenstände bleiben im Verlauf erhalten).', true);
            db()->commit();
            out(['ok' => true, 'zurueckgesetzt' => $n]);
    }
    out(['fehler' => 'Unbekannte Aktion'], 400);
} catch (Conflict $e) {
    if (db()->inTransaction()) db()->rollBack();
    out(['fehler' => 'Dieser Datensatz wurde inzwischen von jemand anderem geändert. Die Ansicht wird aktualisiert – bitte die Änderung erneut eintragen.', 'konflikt' => true], 409);
} catch (Throwable $e) {
    if (db()->inTransaction()) db()->rollBack();
    error_log('ausbruchs-cockpit: ' . $e->getMessage());
    out(['fehler' => 'Interner Fehler. Bitte erneut versuchen.'], 500);
}
