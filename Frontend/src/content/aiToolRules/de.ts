import type { ToolRulesLocale } from './types';

const de: ToolRulesLocale = {
  ui: {
    title: 'Regeln und Anleitung',
    accepts: 'Was funktioniert',
    limits: 'Grenzen',
    wontWork: 'Was nicht funktioniert',
    showRules: 'Was funktioniert – und was nicht',
    hideRules: 'Regeln ausblenden',
    watchVideo: 'Videoanleitung ansehen',
    closeVideo: 'Video schließen',
    trialLine: (days, amount) => (amount ? `Kostenloser Test: ${days} Tage, bis zu ${amount}` : `Kostenloser Test: ${days} Tage`),
  },
  tools: {
    'childrens-book': {
      accepts: ['Name, Alter und eine kurze Beschreibung von Aussehen und Interessen Ihres Kindes', 'Optional ein Foto: JPG, PNG oder WebP, bis 8 MB', 'Buchsprache: Georgisch oder Englisch', 'Umfang: 5 bis 20 Seiten'],
      limits: ['Preis: 1 ₾ pro Seite, bezahlt nach Freigabe der Vorschau', 'Extras: Vertonung +5 ₾, Animationsvideo +10 ₾', 'Eine kostenlose Überarbeitung nach der Vorschau'],
      wontWork: ['HEIC, RAW oder Dateien über 8 MB – zuerst in JPG umwandeln', 'Gruppenfotos oder Gesichter hinter Sonnenbrille, Maske oder starken Filtern', 'Prominente, Marken- oder Zeichentrickfiguren als Helden', 'Andere Buchsprachen oder mehr als 20 Seiten'],
    },
    'english-tutor': {
      accepts: ['Ihre Muttersprache und Ihr Niveau (A1–C2)', 'Optional ein Lektionsthema, bis 200 Zeichen', 'Antworten im Dialog, je bis 2.000 Zeichen'],
      limits: ['Ein Dialog speichert die letzten 40 Beiträge', 'Jede Lektion, Antwortprüfung und Dialogantwort ist eine KI-Anfrage'],
      wontWork: ['Andere Sprachen als Englisch lernen', 'Ein offizielles Zertifikat – die Niveaus dienen nur der Übung', 'Audiodateien oder Dokumente zur Prüfung hochladen'],
    },
    'smart-reader': {
      accepts: ['Text, den Sie einfügen oder eintippen', '11 Sprachen: Englisch, Georgisch, Deutsch, Spanisch, Französisch, Ukrainisch, Türkisch, Armenisch, Aserbaidschanisch, Russisch, Italienisch', 'Ausspracheprüfung per Mikrofon in Chrome oder Edge'],
      limits: ['Kostenlos für alle, ohne Anmeldung', 'Bis zu 30 Anfragen pro 10 Minuten und 200 pro Tag je Gerät', 'Text bis 6.000 Zeichen, Wendungen bis 200'],
      wontWork: ['Dateien, PDFs, E-Books oder Weblinks – fügen Sie den Text selbst ein', 'DRM-geschützte E-Books oder kopiergeschützte Seiten', 'Ausspracheprüfung in Browsern ohne Spracherkennung (Firefox, manche iPhone-Browser)'],
    },
    'educator-hub': {
      accepts: ['Testvorlage: JPG, PNG, WebP oder PDF bis 15 MB oder eingefügter Text bis 12.000 Zeichen', 'Hausaufgabenfoto: JPG, PNG oder WebP bis 10 MB oder Text bis 20.000 Zeichen', 'Bis 30 Fragen pro Test, Unterrichtsstunden von 5–180 Minuten', 'Ergebnis auf Georgisch oder Englisch'],
      limits: ['Bezahlplan: bis 300 Generierungen und 50 Hausaufgabenkorrekturen pro Monat', '20 Generierungen pro 10 Minuten'],
      wontWork: ['Word-, PowerPoint- oder HEIC-Dateien – zuerst als PDF oder JPG speichern', 'Auf dem Foto unleserliche Handschrift', 'Endnoten ohne Ihre Prüfung – die KI-Bewertung ist ein Entwurf für die Lehrkraft'],
    },
    'ai-agents': {
      accepts: ['Eine Aufgabenbeschreibung von 3 bis 2.000 Zeichen', 'Drei Agenten: Texter, Analyse, Business-Assistent', 'Antworten auf Georgisch oder Englisch'],
      limits: ['20 Anfragen pro 5 Minuten'],
      wontWork: ['Dateien oder Tabellen hochladen – Zahlen direkt in die Aufgabe einfügen', 'Aktuelle Internet- oder Marktdaten – die Agenten surfen nicht im Web', 'Rechtliche oder finanzielle Entscheidungen ohne Prüfung durch Fachleute'],
    },
    'cnc-dxf': {
      accepts: ['Ein JPG-, PNG- oder WebP-Foto bis 8 MB', 'Breite 20–600 mm; die Höhe folgt dem Foto', 'Stencil für Holz / Sperrholz oder Gravur + Schnitt für Leder / Acryl'],
      limits: ['Kostenlose Demo: eine Vorschau mit Wasserzeichen, keine Datei', 'Standarddatei 1 Credit, KI-Porträt 5 Credits', '16 Credits pro Tag mit dem 29-₾-Pass; Aufladungen 5 / 10 / 15 ₾'],
      wontWork: ['Gruppenfotos, Sonnenbrillen oder starke Filter: die Gesichtskonturen werden unruhig', 'Sehr dunkle oder unscharfe Bilder', 'Schattierung und Farbe: das Ergebnis ist eine Schwarz-Weiß-Strichzeichnung', 'Maschinen, die kein DXF lesen: nutze stattdessen die SVG-Datei'],
    },
    'chatbot-builder': {
      accepts: ['Wissensdateien: PDF, DOCX, MD oder TXT, je bis 20 MB', 'Frage-Antwort-Einträge und eine Anweisung mit 10–4.000 Zeichen', 'Bis zu 20 Website-Domains, auf denen der Chat erscheinen darf'],
      limits: ['1 aktiver Chatbot pro Konto', 'Bis zu 2.000 Antworten pro Monat', 'Jede Person kann 30 Nachrichten pro 5 Minuten senden'],
      wontWork: ['Gescannte PDFs ohne markierbaren Text', 'Excel- oder PowerPoint-Dateien', 'Automatisches Auslesen Ihrer Website – Inhalte als Dateien oder Q&A hinzufügen', 'Websites, die nicht in Ihrer Domainliste stehen'],
    },
    'media-studio': {
      accepts: ['Audio- oder Videodateien: MP4, MOV, WEBM, MP3, WAV, M4A bis 300 MB', 'Öffentliche YouTube-Links (youtube.com/watch, /shorts, youtu.be)', 'Übersetzungstext bis 2.000 Zeichen, Vertonungstext bis 8.000 Zeichen'],
      limits: ['Jede Transkription, Übersetzung oder Vertonung ist eine Generierung'],
      wontWork: ['Private, nur für Mitglieder oder altersbeschränkte YouTube-Videos', 'Links anderer Seiten (Facebook, Instagram, TikTok, Google Drive) – Datei herunterladen und hochladen', 'DRM-geschützte Streams wie Netflix oder Bezahlkurse'],
    },
    'design-studio': {
      accepts: ['Bilder von Ihrem Computer, direkt im Browser bearbeitet', 'Vektorzeichnen mit Export Ihrer Arbeit', 'Fragen an den Mentor bis 2.000 Zeichen, in 9 Sprachen'],
      limits: ['Jede Antwort des KI-Mentors ist eine Anfrage', 'Dateien bleiben in Ihrem Browser – speichern Sie vor dem Schließen des Tabs'],
      wontWork: ['Den Mentor das Bild bearbeiten lassen – er erklärt, Sie bearbeiten', 'Sehr große Druckdateien können im Browser langsam sein', 'Schriften, die auf Ihrem Computer nicht installiert sind'],
    },
    'code-studio': {
      accepts: ['HTML, CSS und JavaScript mit Live-Vorschau', 'SQL auf den Beispieltabellen students, courses und orders: SELECT mit WHERE, ORDER BY und LIMIT sowie INSERT'],
      limits: ['Alles läuft in Ihrem Browser; auf dem Server wird nichts gespeichert'],
      wontWork: ['JOIN, CREATE TABLE oder eine echte Datenbankverbindung', 'Serverseitiger Code (Node.js, PHP, Python) oder npm-Pakete', 'Aufrufe externer APIs, die der Browser blockiert'],
    },
    proctoring: {
      accepts: ['Prüfungsthema (3–500 Zeichen) und 1–50 Multiple-Choice-Fragen', 'Material: PDF, DOCX, MD oder TXT bis 20 MB; Seitenfotos bis 15 MB', 'Video oder Audio bis 300 MB oder ein öffentlicher YouTube-Link'],
      limits: ['Jede neue Prüfung oder Wiederholung zählt als eine Prüfung', 'Kandidaten brauchen einen Computer mit Kamera, Mikrofon und aktuellem Browser'],
      wontWork: ['Private oder altersbeschränkte YouTube-Videos', 'Gescannte PDFs ohne markierbaren Text – laden Sie Seitenfotos hoch', 'Kandidaten, die die Kamera blockieren – die Sitzung wird markiert'],
    },
    'coloring-pages': {
      accepts: ['Ein Thema mit 2–200 Zeichen, in jeder Sprache', 'Druckbare Schwarz-Weiß-Seiten in A4'],
      limits: ['1 Seite gratis, danach Guthabenpakete; Guthaben verfällt nicht', 'Bis zu 20 Seiten pro Stunde, jeweils eine Zeichnung'],
      wontWork: ['Inhalte ab 18, Hass, Gewalt, Waffen oder Drogen', 'Reale Personen, Marken- oder Zeichentrickfiguren', 'Farbbilder – das Werkzeug zeichnet nur Umrisse'],
    },
    'trainer-live-training': {
      accepts: ["Titel 3–200 Zeichen, Beschreibung 20–2.000 Zeichen", "Titelbild: JPG, PNG oder WebP, bis 10 MB", "Meeting-Link (Zoom, Google Meet, Teams), nur https", "Promo-Video als Link: YouTube, Vimeo oder .mp4", "Plätze von 1 bis 10.000, Preis in GEL (0 = kostenlos)"],
      limits: ["Erscheint erst nach Freigabe durch einen Admin auf der Website", "Nach der Freigabe sind nur Datum, Uhrzeit, Zeitplan, Link und Plätze änderbar", "Ein KI-Mentor wird automatisch hinzugefügt und antwortet jedem Teilnehmer in seiner Website-Sprache"],
      wontWork: ["Eine Videodatei als Promo hochladen — füge einen YouTube- oder Vimeo-Link ein", "Private oder ablaufende Meeting-Links, die Teilnehmer nicht öffnen können", "Titel, Beschreibung oder Preis nach der Freigabe ändern — wende dich an einen Admin"],
    },
    'trainer-course-video': {
      accepts: ["Lektionsvideo: MP4 (H.264) empfohlen, MOV und WebM gehen auch", "Bis 2 GB pro Video", "Titel- und Bannerbild: JPG, PNG oder WebP, bis 10 MB"],
      limits: ["Der Kurs erscheint nach Prüfung und Freigabe durch einen Admin", "Jeder Kurs hat einen KI-Assistenten, der Lernenden in ihrer Sprache hilft", "Große Videos brauchen einige Minuten zum Hochladen und Verarbeiten"],
      wontWork: ["Dateien über 2 GB — auf mehrere Lektionen aufteilen", "DRM-geschützte Videos oder Videos ohne eigene Rechte", "Ein privater YouTube-Link als Lektionsvideo"],
    },
    'course-mentor': {
      accepts: ["PDF, Word, PowerPoint, Excel, OpenDocument, EPUB, RTF, Text- und Codedateien, ZIP, Bilder (PNG, JPG, WEBP)", "Getippte Antworten bis 20.000 Zeichen", "Fotos und Screenshots deiner Arbeit — der Mentor sieht sie sich direkt an"],
      limits: ["Eine Datei pro Antwort, bis 20 MB", "Gescannte PDFs werden per OCR gelesen und können länger dauern", "ZIP: Gelesen werden nur die enthaltenen Text-, Code-, Office- und PDF-Dateien, bis zu 30 Dateien", "Der Mentor liest bis zu etwa 16.000 Zeichen einer angehängten Datei"],
      wontWork: ["Passwort- oder DRM-geschützte Dateien können nicht gelesen werden", "Video- und Audiodateien", "Bilder in einem ZIP — lade das Bild einzeln hoch", "node_modules-, .git- und Build-Ordner in einem ZIP — sie werden übersprungen"],
    },
    'trainer-final-exam': {
      accepts: ["Prüfungstitel 3–200 Zeichen, Thema 3–500 Zeichen", "Optionales Material: eingefügte Notizen oder Lektionstext, bis 120.000 Zeichen", "1–50 Multiple-Choice-Fragen, Zeitlimit 5–180 Minuten"],
      limits: ["Bis zu 10 Prüfungen pro Training", "Lernende sehen die Prüfung auf ihrer Seite, solange sie offen ist; Ergebnisse werden über die eingegebene E-Mail zugeordnet", "Die Erstellung dauert etwa eine Minute"],
      wontWork: ["Eine bereits abgelegte Prüfung löschen: schließe sie stattdessen", "Hier eine Datei hochladen: füge den Text ein", "Fragen nach der Erstellung bearbeiten: erstelle eine neue Prüfung"],
    },
    'trainer-live-classroom': {
      accepts: ["Bildschirmfreigabe in Chrome, Edge oder Firefox am Computer", "Chatnachrichten bis 1.000 Zeichen", "Sitzungsaufnahme (Trainer): WebM, bis 100 MB"],
      limits: ["Geteilte Bildschirme werden alle 3 Sekunden aktualisiert; das ist kein Live-Video", "Anwesenheit zählt nur, solange diese Seite geöffnet ist", "Der Anruf-Link öffnet für Lernende 2 Stunden vor Beginn"],
      wontWork: ["Bildschirmfreigabe auf den meisten Smartphones und Tablets", "Aufnahmen länger als etwa 1 Stunde (über 100 MB)", "Dateien im Chat senden: teile stattdessen einen Link"],
    },
  },
};

export default de;
