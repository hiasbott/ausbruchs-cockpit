<?php
/* Ausbruchs-Cockpit – Kurz-Einweisung (nur nach Anmeldung) */
declare(strict_types=1);
require __DIR__ . '/../app/lib.php';
start_session();
send_headers();
$u = current_user();
if (!$u) { header('Location: login.php'); exit; }
$csrf = htmlspecialchars($_SESSION['csrf'], ENT_QUOTES, 'UTF-8');
$v = APP_VERSION;
$r = $u['role'];
$on = fn(array $roles) => in_array($r, $roles, true) ? ' me' : '';
$E = einr();
$adresse = (is_https() ? 'https://' : 'http://') . preg_replace('/[^A-Za-z0-9.:-]/', '', (string)($_SERVER['HTTP_HOST'] ?? '')) . rtrim(dirname((string)($_SERVER['SCRIPT_NAME'] ?? '/')), '/\\');
?><!doctype html>
<html lang="de">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Hilfe – Ausbruchs-Cockpit</title>
<link rel="icon" href="assets/favicon.png">
<link rel="stylesheet" href="assets/fonts.css?v=<?= $v ?>">
<link rel="stylesheet" href="assets/app.css?v=<?= $v ?>">
</head>
<body class="hilfe">
<?= logo_row() ?>
<div class="hs-band"><div class="wrap">
  <div>
    <div class="sub"><?= e($E['einrichtung']) ?> · Kurz-Einweisung · Version <?= $v ?></div>
    <h1>So arbeiten Sie mit dem Ausbruchs-Cockpit</h1>
  </div>
  <div class="ctrl">
    <span class="hint"><?= htmlspecialchars(who($u), ENT_QUOTES, 'UTF-8') ?></span>
    <a class="btn cta sm" href="index.php">Zurück zum Cockpit</a>
    <a class="hl" href="login.php?logout=<?= $csrf ?>">Abmelden</a>
  </div>
</div></div>
<div class="hs-band-edge"></div>

<main class="wrap">

<div class="regeln">
  <div class="regel"><span class="nr">1</span><b>Kennungen statt Namen</b><span>Im Cockpit stehen nur Kennungen wie <code>B07</code>, <code>M18</code>, <code>A03</code> – auch in allen Freitexten und im Tagebuch. Nie Namen, nie Geburtsdaten.</span></div>
  <div class="regel"><span class="nr">2</span><b>Zugang ist persönlich</b><span>Passwort und Handy-Code nicht weitergeben. Jede Änderung wird mit Ihrem Namen gespeichert.</span></div>
  <div class="regel"><span class="nr">3</span><b>Abmelden</b><span>Am gemeinsamen Rechner nach der Arbeit immer „Abmelden“. Nach 30 Minuten ohne Aktivität meldet das Cockpit automatisch ab.</span></div>
</div>

<h2>Anmelden</h2>
<ol class="steps">
  <li><b>Adresse:</b> <code><?= e($adresse) ?></code> – geht am PC, Tablet und Handy. Tipp fürs Handy: im Browser „Zum Startbildschirm hinzufügen“.</li>
  <li><b>Benutzername und Passwort</b> eingeben. Beim ersten Mal ein eigenes Passwort festlegen (mindestens 12 Zeichen).</li>
  <li><b>Zweitfaktor:</b> Beim ersten Mal den QR-Code mit einer Authenticator-App auf dem Handy scannen (Microsoft Authenticator, Google Authenticator oder FreeOTP). Danach bei jeder Anmeldung den 6-stelligen Code aus der App eingeben.</li>
  <li><b>Handy verloren oder neu?</b> Die Administration setzt den Zugang zurück – dann QR-Code neu scannen.</li>
</ol>

<h2>Wer darf was</h2>
<div class="rollen">
  <div class="rolle<?= $on(['koordination', 'admin']) ?>"><h3>Koordination</h3><p>EL und Vertretung</p><ul><li>Personen, Maßnahmen, Termine bearbeiten</li><li>Tagebuch schreiben</li><li>GA-Export</li><li>alte Stände wiederherstellen</li></ul></div>
  <div class="rolle<?= $on(['wohnbereich']) ?>"><h3>Wohnbereich</h3><p>Wohnbereichsleitungen</p><ul><li>alles lesen</li><li>Auffälligkeiten melden, Hautkontrollen vermerken</li><li>Behandlungen eintragen</li></ul></div>
  <div class="rolle<?= $on(['arzt']) ?>"><h3>Arzt/Ärztin</h3><p>koordinierende Ärzte</p><ul><li>alles lesen</li><li>Befunde melden, Behandlungen eintragen</li></ul></div>
  <div class="rolle<?= $on(['ga']) ?>"><h3>Gesundheitsamt</h3><p>zuständige Stelle</p><ul><li>alles lesen</li><li>Fall- und Kontaktliste exportieren</li></ul></div>
</div>
<p class="muted">Ihre Rolle ist farbig hervorgehoben. Die Rechte prüft der Server – was Sie nicht dürfen, wird auch nicht gespeichert.</p>

<h2>Die drei Knöpfe auf der Startseite „Lage“</h2>
<div class="reiter">
  <div><b>Auffälligkeit melden</b><span>Juckreiz, Hautveränderung, neuer Verdacht: Bereich, Person (oder „neue Person“) und kurz beschreiben. Die Koordination sieht es sofort rot markiert.</span></div>
  <div><b>Hautkontrolle erledigt</b><span>Bereich und Datum – „alle unauffällig“ oder die Auffälligkeiten kurz notieren.</span></div>
  <div><b>Behandlung eintragen</b><span>Datum und Mittel wählen, alle behandelten Personen ankreuzen, „Speichern“. Ideal für den gemeinsamen Behandlungstag.</span></div>
</div>

<h2>Status einer Person – nur ein Feld</h2>
<div class="reiter">
  <div><b>Kontaktperson</b><span>enger Kontakt zu einem Fall, keine Symptome</span></div>
  <div><b>Verdacht</b><span>Symptome, ärztlich noch nicht bestätigt</span></div>
  <div><b>Fall bestätigt</b><span>ärztlich bestätigte Skabies</span></div>
  <div><b>Verdacht ausgeschlossen</b><span>ärztlich abgeklärt, keine Skabies</span></div>
  <div><b>Skabiesfrei (Attest)</b><span>Attest auf Skabiesfreiheit liegt vor – Datum eintragen</span></div>
</div>
<p class="muted">Ob noch etwas ans Gesundheitsamt gemeldet werden muss, zeigt das Cockpit selbst an („noch ans GA melden“). Die Koordination hakt nach der Meldung bei der Person unter „Weitere Angaben“ an: „ans Gesundheitsamt gemeldet“.</p>

<h2>Die Reiter</h2>
<div class="reiter">
  <div><b>Lage</b><span>Startseite: die drei Knöpfe, Meldungen der letzten Tage, Ampel je Bereich, offene Maßnahmen.</span></div>
  <div><b>Personen</b><span>Alle Fälle und Kontaktpersonen. Antippen öffnet die Person. Koordination: „+ Neue Person“, Status ändern, Behandlungen eintragen – zum Schluss immer „Speichern“. Ungespeichertes zeigt das Fenster gelb an.</span></div>
  <div><b>Maßnahmen</b><span>Was ist zu tun, wer, bis wann. Status direkt in der Liste ändern.</span></div>
  <div><b>Termine</b><span>Behandlungstermine (aus den Personen) und weitere Termine, z. B. Begehungen.</span></div>
  <div><b>Tagebuch</b><span>Chronik des Ausbruchs. Änderungen trägt das Cockpit selbst ein. Eigene Beobachtungen unten mit „Eintragen“.</span></div>
  <div><b>GA-Export</b><span>Fallliste und Kontaktpersonen als Datei für das Gesundheitsamt.</span></div>
</div>

<div class="grid2">
  <div class="box">
    <h3>Das Tagebuch schreibt sich selbst</h3>
    <p>Jede Änderung an Personen, Maßnahmen und Terminen erscheint automatisch im Tagebuch – mit Name, Uhrzeit, altem und neuem Wert. Diese Änderungen also <b>nicht noch einmal</b> von Hand eintragen.</p>
    <p>Von Hand gehört ins Tagebuch nur, was nirgends sonst steht: Beobachtungen, Telefonate, Absprachen, Hinweise vom Arzt.</p>
    <p class="muted">Häkchen „wichtig“ beim Eintragen markiert den Eintrag rot. „Nur wichtige“ zeigt nur diese.</p>
  </div>
  <div class="box">
    <h3>Mehrere arbeiten gleichzeitig</h3>
    <p>Das Cockpit holt alle 20 Sekunden die Änderungen der anderen.</p>
    <p>Speichern zwei Personen fast gleichzeitig denselben Datensatz, wird der zweite Versuch <b>nicht</b> still überschrieben. Es erscheint ein Hinweis, die Ansicht wird aktualisiert – Änderung dann einfach erneut eintragen.</p>
  </div>
</div>

<div class="grid2">
  <div class="box">
    <h3>Nichts geht verloren</h3>
    <p>Jede gespeicherte Fassung bleibt erhalten. Die Koordination sieht im Personen- und Maßnahmen-Fenster den Knopf <b>„Verlauf“</b>: alle früheren Stände mit Zeit und Name. Ein alter Stand wird als neue Version zurückgeholt – nichts wird gelöscht, und auch das steht im Tagebuch.</p>
    <p>Zusätzlich sichert das Cockpit jeden Tag den Gesamtstand.</p>
  </div>
  <div class="box">
    <h3>Sicherheitsabfrage</h3>
    <p>Bei Aktionen wie „Wiederherstellen“ fragt das Cockpit nach: Knopf zeigt „erneut klicken“ – innerhalb von 4 Sekunden noch einmal klicken.</p>
    <p class="muted">„Großansicht“ oben vergrößert die Schrift, z. B. für Besprechungen am Bildschirm.</p>
  </div>
</div>

<div class="box nur-koord<?= $on(['koordination', 'admin']) ?>">
  <h3>Nur Koordination: Klarnamen und GA-Export</h3>
  <ol class="steps">
    <li>Die <b>Zuordnungsdatei</b> (<code>Zuordnung_Pseudonyme_<?= e($E['vorgangKurz']) ?>_….json</code>) liegt nur auf Ihrem Rechner – nie in E-Mail, Cloud oder Cockpit.</li>
    <li>Reiter „GA-Export“ → <b>„Zuordnungsdatei laden“</b>. Oben erscheint gelb „Klarnamen aktiv – nur auf diesem Rechner“. Die Namen werden nicht an den Server geschickt.</li>
    <li><b>„Fallliste exportieren“</b> bzw. <b>„Kontaktpersonen exportieren“</b> erzeugt die Datei für das Gesundheitsamt – mit Namen, weil die Zuordnung geladen ist. Ohne Zuordnung heißt die Datei „…_pseudonymisiert“.</li>
    <li><b>Neue Person angelegt?</b> Namen im Personen-Fenster eintragen. Dann erscheint ein gelber Hinweis → <b>„Zuordnung speichern“</b> und die alte Datei durch die neue ersetzen.</li>
    <li>Fertig: <b>„Klarnamen ausblenden“</b> oder abmelden.</li>
  </ol>
  <p class="muted">Die Exportdatei lässt sich mit Excel öffnen, aber auch direkt so an das Gesundheitsamt senden – die Spalten stehen schon in der Reihenfolge des GA-Formulars. Versand nur auf dem mit dem Gesundheitsamt abgesprochenen sicheren Weg.</p>
</div>

<div class="info">
  <h3>Probleme?</h3>
  <ul>
    <li>Code wird abgelehnt: Uhrzeit am Handy prüfen (automatisch stellen), nächsten Code abwarten.</li>
    <li>Nach 5 Fehlversuchen ist der Zugang 15 Minuten gesperrt – dann erneut versuchen.</li>
    <li>Passwort vergessen, Handy verloren, etwas sieht falsch aus: Koordination oder Hygienesystem M. Bott anrufen.</li>
  </ul>
</div>

</main>

<footer><div class="wrap">
  <div><b>Ausbruchs-Cockpit</b> – Server in Deutschland, Zugriff nur mit Anmeldung und Zweitfaktor. Daten pseudonymisiert (Kennungen statt Namen).</div>
  <div>Hygienesystem M. Bott · always a clean solution</div>
</div></footer>
</body>
</html>
