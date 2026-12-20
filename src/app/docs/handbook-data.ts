/**
 * Umfassendes Handbuch und Referenz-Dokumentation für OpenBon.
 * Offline verfügbar, druckoptimiert (A4) und thematisch gegliedert.
 * Enthält Screenshots aller Programmbereiche und lückenlose Erklärungen aller Funktionen.
 */

export interface DocSection {
  id: string;
  heading: string;
  paragraphs?: string[];
  steps?: string[];
  hints?: { kind: 'tip' | 'warn'; text: string }[];
  table?: { headers: string[]; rows: string[][] };
  image?: { src: string; alt: string; caption?: string };
}

export interface DocChapter {
  id: string;
  chapterNumber: number;
  title: string;
  subtitle: string;
  icon: 'system' | 'waiter' | 'pos' | 'kitchen' | 'products' | 'printers' | 'payment' | 'backup' | 'diagnostics';
  sections: DocSection[];
}

export const HANDBOOK: DocChapter[] = [
  {
    id: 'system',
    chapterNumber: 1,
    title: 'Systemarchitektur, Erststart & Sicherheit',
    subtitle: 'Lokaler Betrieb, Stationsauswahl, Einrichtungsassistent, PIN-Schutz und Installation',
    icon: 'system',
    sections: [
      {
        id: '1.1',
        heading: '1.1 Grundkonzept: Lokaler Fest-Server & Unabhängigkeit',
        paragraphs: [
          'OpenBon wurde speziell für Vereinsfeste, Feuerwehrfeste, Schützenfeste, Biergärten und die Gastronomie entwickelt. Das System läuft komplett auf Ihrem eigenen Computer vor Ort – eine ständige Internetverbindung ist zu keinem Zeitpunkt erforderlich.',
          'Alle Daten (Bestellungen, Tische, Zahlungen und Berichte) werden direkt auf dem Kassenrechner in einer geschützten Datenbank gespeichert. Smartphones der Bedienungen, stationäre Kassen und Küchendrucker kommunizieren rein über das lokale WLAN-Netzwerk.',
        ],
        hints: [
          {
            kind: 'tip',
            text: 'Sollte während des Festbetriebs das externe Internet oder der Telefonanschluss ausfallen, arbeitet OpenBon völlig ungestört weiter.',
          },
        ],
      },
      {
        id: '1.2',
        heading: '1.2 Startseite & Stationsauswahl',
        paragraphs: [
          'Beim Aufrufen von OpenBon erscheint die zentrale Stationsauswahl. Hier wählt jeder Mitarbeiter mit einer Berührung seinen Einsatzbereich aus:',
          '• Bedienung (Kellner): Schnelle Tischaufnahme, Wünsche, Splitten und Kassieren auf Smartphones.',
          '• Bonkasse / Theke: Schneller Direktverkauf für Einlass, Wertmarken und Schänken.',
          '• Küche (KDS): Digitaler Küchen- und Ausschankmonitor zur Abarbeitung der Bestellungen.',
          '• SB-Kiosk: Gästeterminal (15"–27") zur kontaktlosen Selbstbestellung mit Kartenzahlung und Abholnummer.',
          '• Drucker-Monitor: Virtuelle Live-Vorschau aller ESC/POS-Thermobons im Browser.',
          '• Administration: Alle Einstellungen, Artikel, Tische, Drucker, Berichte und Abrechnungen.',
        ],
        image: {
          src: '/docs/images/01_home_station_select.png',
          alt: 'Stationsauswahl OpenBon',
          caption: 'Die Startseite: Direkter Einstieg in alle Stationen mit Touch-Bedienung',
        },
      },
      {
        id: '1.3',
        heading: '1.3 Erststart-Assistent (Setup-Wizard)',
        paragraphs: [
          'Wird OpenBon zum ersten Mal gestartet oder ist das System noch nicht konfiguriert, öffnet sich automatisch der geführte Erststart-Assistent. In 4 einfachen Schritten ist das System einsatzbereit:',
          '1. Fest- & Betriebsdaten: Name der Veranstaltung, Währung und Standard-Steuersätze hinterlegen.',
          '2. Sichere PIN-Vergabe: Festlegung von individuellen Geheimzahlen für Admin, Kasse, Küche und Kellner.',
          '3. Tische & Räume: Blitzschnelle automatische Erstellung von Tischreihen (z. B. Tische 1 bis 50).',
          '4. Drucker-Zuweisung: Auswahl der Netzwerkdrucker für Theke, Küche und Kassenbelege.',
        ],
        image: {
          src: '/docs/images/02_setup_wizard.png',
          alt: 'Erststart-Assistent Setup-Wizard',
          caption: 'Geführter 4-Schritte-Assistent bei der Erstinbetriebnahme',
        },
        hints: [
          {
            kind: 'tip',
            text: 'Sobald aktive Buchungen im System vorhanden sind, wird der Assistent automatisch gesperrt, damit keine Live-Daten versehentlich überschrieben werden.',
          },
        ],
      },
      {
        id: '1.4',
        heading: '1.4 Netzwerk-Setup & Mobilgeräte verbinden',
        steps: [
          'Schließen Sie den Kassenrechner (Server) per Netzwerkkabel an den WLAN-Router (z. B. FRITZ!Box) an.',
          'Stellen Sie im Router ein, dass der Server immer die gleiche feste IP-Adresse erhält (z. B. 192.168.1.100).',
          'Verbinden Sie die Smartphones und Tablets mit dem Fest-WLAN.',
          'Öffnen Sie auf den Mobilgeräten den Browser und geben Sie die Kassen-Adresse ein (z. B. http://192.168.1.100:3000 oder http://openbon.local).',
        ],
      },
      {
        id: '1.5',
        heading: '1.5 Rollenbasierte PIN-Sicherheit',
        paragraphs: [
          'Sensible Bereiche sind durch separate Geheimzahlen geschützt. Das Kassenpersonal kann Bestellungen aufnehmen und kassieren, aber nicht eigenmächtig Preise ändern oder Tage abschließen.',
        ],
        table: {
          headers: ['Rolle / Station', 'Standard-PIN', 'Rechte & Aufgaben'],
          rows: [
            ['Administrator', '1234', 'Vollzugriff: Preise, Stammdaten, Berichte, Drucker, Backups & Kassensturz'],
            ['Kasse / Theke (POS)', '0000', 'Direktverkauf, Bon-Druck, Kassenladen-Öffnung, Kassenbuch'],
            ['Küche (KDS)', '2222', 'Küchen- & Ausschankmonitor, Bon-Statusverwaltung, Gang-Freigaben'],
            ['Bedienung (Kellner)', '1111', 'Tischaufnahme, Wünsche-Baukasten, Rechnungs-Splitting & Kassieren'],
          ],
        },
        hints: [
          {
            kind: 'warn',
            text: 'Bitte ändern Sie die Standard-PINs vor dem Festbetrieb in den Systemeinstellungen.',
          },
        ],
      },
      {
        id: '1.6',
        heading: '1.6 Progressive Web App (PWA) & Vollbild-Betrieb',
        paragraphs: [
          'OpenBon lässt sich auf jedem Apple- und Android-Gerät als vollwertige App ohne App-Store installieren:',
          '1. Kassen-Adresse auf dem Smartphone in Safari (iOS) oder Chrome (Android) öffnen.',
          '2. Auf die Teilen-Taste bzw. das Drei-Punkte-Menü tippen.',
          '3. "Zum Home-Bildschirm" auswählen.',
          'OpenBon startet fortan im Vollbildmodus ohne störende Adresszeile.',
        ],
      },
      {
        id: '1.7',
        heading: '1.7 Navigationsschutz, Stationswechsel & Menü-Scroll-Kapselung',
        paragraphs: [
          'Damit bei langen Menüs oder Listen auf Touch-Geräten kein versehentliches Verschieben des Hintergrunds auftritt, kapselt OpenBon das Hauptmenü vollständig ab. Das Scrollen bleibt exakt im Menüfenster gebunden.',
          'Direkter Stationswechsel im Hauptmenü: Tippt man im Seitenmenü auf eine andere Station (z. B. Küche, Kasse oder Verwaltung), schließt sich das Menü sofort von selbst und das PIN-Zahlenfeld erscheint direkt im Vordergrund. Niemand muss das Menü erst umständlich von Hand wegdrücken.',
          'Werden in den Systemeinstellungen Änderungen vorgenommen und der Benutzer möchte die Seite verlassen, erinnert ein automatischer Sicherheitsdialog an das Speichern ungesicherter Eingaben.',
        ],
      },
      {
        id: '1.8',
        heading: '1.8 Hardware-Empfehlungen & Kapazitätsplanung nach Festgröße',
        paragraphs: [
          'Wie viele Geräte (Bedienungs-Handys, Kassenmonitore, Küchenbildschirme) können gleichzeitig mit dem Hauptrechner verbunden werden? Dies hängt vor allem von der Leistungsfähigkeit des Computers ab, auf dem OpenBon läuft.',
          'Da OpenBon extrem sparsam programmiert ist, genügt für viele Vereinsfeste bereits ein vorhandener Laptop oder ein günstiger Mini-PC. Wichtig ist vor allem eine moderne SSD-Festplatte und eine feste Netzwerkverbindung (LAN-Kabel) zum WLAN-Router.',
          'In der folgenden Tabelle finden Sie praxiserprobte Empfehlungen, aufgeteilt nach der Größe Ihres Festes:',
        ],
        table: {
          headers: ['Festgröße & Gästezahl', 'Gleichzeitige Geräte', 'Empfohlener Rechner & Mindestanforderung an den Prozessor', 'Arbeitsspeicher & Speicherplatz'],
          rows: [
            [
              'Kleines Fest (bis ca. 500 Gäste)',
              'Bis zu 5 Geräte (z. B. 2 Kellner, 1 Kasse, 1 Küchenanzeige)',
              'Einfacher Laptop oder kompakter Mini-PC. Prozessor: mind. Intel Core i3 ab der 2. Generation (z. B. Core i3-2350M oder höher), Intel Celeron N4100 / N5100, AMD Athlon 3000G oder Raspberry Pi 4.',
              'Mindestens 4 GB Arbeitsspeicher, SSD-Festplatte (mind. 30 GB freier Speicher).'
            ],
            [
              'Mittleres Vereinsfest (500 bis 2.500 Gäste)',
              '6 bis 20 Geräte (z. B. 8 Kellner, 2 Kassen, 2 Küchen- & Schankmonitore, 1 SB-Kiosk)',
              'Moderner Mini-PC oder Office-Laptop. Prozessor: mind. Intel Prozessor N95 / N100 (Alder-Lake-Generation), Intel Core i3 oder Core i5 ab der 6. Generation (z. B. Core i5-6400, Core i3-8100 oder neuer), AMD Ryzen 3 / 5 ab der 2000er-Serie (z. B. Ryzen 3 2200G, Ryzen 5 3500U) oder Raspberry Pi 5.',
              'Mindestens 8 GB Arbeitsspeicher, schnelle SSD-Festplatte (mind. 60 GB freier Speicher).'
            ],
            [
              'Großes Festzelt & Großveranstaltung (über 2.500 Gäste)',
              '20 bis über 50 Geräte dauerhaft im Volleinsatz',
              'Leistungsstarker Desktop-PC oder starker Mini-PC. Prozessor: mind. Intel Core i5 oder Core i7 ab der 10. Generation (z. B. Core i5-10400, Core i5-12400 oder neuer) oder AMD Ryzen 5 / 7 ab der 4000/5000er-Serie (z. B. Ryzen 5 5600G).',
              'Mindestens 16 GB Arbeitsspeicher, blitzschnelle NVMe-SSD (mind. 120 GB freier Speicher).'
            ],
          ],
        },
        hints: [
          {
            kind: 'tip',
            text: 'Tipp für stabile Verbindungen: Schließen Sie den Hauptrechner immer mit einem echten Netzwerkkabel (LAN) an den WLAN-Router an, anstatt ihn über WLAN zu betreiben. Das sorgt für blitzschnelle Reaktionszeiten aller Handys.',
          },
        ],
      },
    ],
  },
  {
    id: 'waiter',
    chapterNumber: 2,
    title: 'Kellner- & Servicehandbuch',
    subtitle: 'Tischauswahl, Bestellungen, Wünsche, Stornierung, Splitting & Kassieren',
    icon: 'waiter',
    sections: [
      {
        id: '2.1',
        heading: '2.1 Schnelle Tischauswahl per Ziffernblock (Keypad) & Daumen-Leiste',
        paragraphs: [
          'Im hektischen Festbetrieb ist das Tippen der Tischnummer schneller als das Suchen auf großen Raumplänen. Die Kellneransicht nutzt das optimierte Design „2b Daumen-Leiste“:',
          '• Feste 56 px Kopfleiste: Touch-Schaltflächen (44×44 px) für Menü, Kellner-Name mit farbigem Live-WLAN-Signalpunkt, Tisch-Bestellhistorie, Kellner-Abrechnung (X-Bon) sowie einen direkten Stumm-Schalter.',
          '• Kompakte 3-Spalten-Tischübersicht: Alle Tische werden in übersichtlichen 3 Spalten mit 92 px Kachelhöhe dargestellt. Offene Tische mit Betrag heben sich sofort farblich hervor.',
          '• Große Daumen-Taste („Tischnummer eingeben“): Eine 56 px hohe Taste am unteren Bildschirmrand öffnet mit einem Fingertipp das Ziffern-Keypad.',
          'Geben Sie die Tischnummer (z. B. "12") ein und tippen Sie auf "Tisch öffnen". Existiert der Tisch noch nicht, wird er sofort automatisch angelegt.',
        ],
        image: {
          src: '/docs/images/04b_waiter_tischnummer_keypad.png',
          alt: 'Tischnummern Keypad',
          caption: 'Schnelle Direkteingabe der Tischnummer über das Touch-Keypad',
        },
      },
      {
        id: '2.2',
        heading: '2.2 Tischplan & Statusfarben in Echtzeit',
        paragraphs: [
          'Über den Reiter "Tischplan" werden alle Tische räumlich übersichtlich dargestellt. Statusänderungen synchronisieren sich sekundenschnell zwischen allen Geräten.',
        ],
        table: {
          headers: ['Farbe', 'Bedeutung', 'Aktion bei Berührung'],
          rows: [
            ['Dunkelgrau', 'Freier Tisch', 'Öffnet sofort eine neue Bestellung'],
            ['Blau / Bernstein', 'Belegter Tisch mit offenen Posten', 'Öffnet das Tisch-Aktionsmenü (Bestellen, Kassieren, Storno)'],
            ['Rot blinkend', 'Wartezeit-Warnung', 'Bestellung wartet schon ungewöhnlich lange auf Zubereitung'],
          ],
        },
        image: {
          src: '/docs/images/04a_waiter_tischplan.png',
          alt: 'Grafischer Tischplan mit Statusfarben',
          caption: 'Tischplan-Übersicht mit Räumen und farbiger Belegungskennzeichnung',
        },
      },
      {
        id: '2.3',
        heading: '2.3 Tisch-Aktionsmenü',
        paragraphs: [
          'Beim Antippen eines bereits belegten Tisches öffnet sich das zentrale Aktionsmenü. Hier stehen alle relevanten Werkzeuge auf einen Blick bereit:',
          '• [ Bestellen ]: Neue Speisen und Getränke für diesen Tisch aufnehmen.',
          '• [ Kassieren ]: Zur Abrechnung wechseln (Gesamt oder Getrennt zahlen).',
          '• [ Bestellung stornieren ]: Macht fehlerhafte Buchungen innerhalb der eingestellten Frist rückgängig.',
          '• [ Tisch umbuchen ]: Zieht die Gäste auf einen anderen Tisch um oder legt zwei Tische zusammen.',
          '• [ Gleiche Runde ]: Lädt alle zuletzt bestellten Getränke mit einem Tipp erneut in den Warenkorb.',
          '• [ Bestellhistorie ]: Zeigt alle bisher für diesen Tisch aufgenommenen Runden mit Uhrzeit und Kellner an.',
        ],
        image: {
          src: '/docs/images/04c_waiter_tisch_aktionen.png',
          alt: 'Tisch Aktionsmenü',
          caption: 'Das Aktionsmenü beim Klick auf einen belegten Tisch',
        },
      },
      {
        id: '2.4',
        heading: '2.4 Storno-Funktion mit Frist-Countdown & Barauszahlung',
        paragraphs: [
          'Tippfehler passieren. OpenBon bietet ein durchdachtes Storno-Verfahren:',
          '1. Storno-Zeitfenster: In den Admin-Einstellungen wird festgelegt, wie viele Minuten nach der Bestellung eine Stornierung durch das Servicepersonal zulässig ist (z. B. 3 Minuten). Nach Ablauf dieser Zeit ist der Storno-Knopf gesperrt.',
          '2. Countdown-Anzeige: Wenn die Option im Adminbereich aktiviert ist, zeigt der Storno-Knopf am Tisch minutengenau an, wie lange die Stornierung noch möglich ist.',
          '3. Automatischer Auszahlvorgang: Wurde die Bestellung direkt mit "Bestellen & Kassieren" abgeschlossen und bezahlt, führt der Storno-Knopf einen Auszahlvorgang des Geldes an den Gast durch. Der Betrag wird ordnungsgemäß aus der Kellnerkasse ausgebucht.',
          '4. Lager-Korrektur & Nachvollziehbarkeit: Verknüpfte Zutatenlagerbestände werden wieder gutgeschrieben und der Vorgang erscheint lückenlos im Schichtbericht unter "Stornierte Artikel".',
        ],
        hints: [
          {
            kind: 'tip',
            text: 'Wird in den Admin-Einstellungen die Storno-Zeit auf 0 gesetzt oder deaktiviert, können Kellner gar nicht mehr nachträglich stornieren, sondern nur noch die Kassenleitung.',
          },
        ],
      },
      {
        id: '2.5',
        heading: '2.5 Bestellaufnahme & Warenkorb',
        paragraphs: [
          'Die Bestellmaske listet alle Warengruppen auf. Ein Fingertipp auf ein Produkt legt es in den Warenkorb. Besitzt ein Artikel Untervarianten (z. B. Groß/Klein oder verschiedene Beilagen), öffnet sich automatisch das Auswahlfenster.',
          'Der Warenkorb am unteren Bildschirmrand fasst Menge und Summe zusammen. Mit der Taste "Bestellen" werden die Bons an Küche und Schänke gedruckt.',
        ],
        image: {
          src: '/docs/images/05b_waiter_order_warenkorb.png',
          alt: 'Bestellmaske mit Warenkorb',
          caption: 'Bestellmaske mit Warengruppen und geöffnetem Warenkorb',
        },
      },
      {
        id: '2.6',
        heading: '2.6 Sonderwünsche-Baukasten & Freitext',
        paragraphs: [
          'Über die Schaltfläche "+ Wunsch" öffnet sich der Wünsche-Baukasten. Hier können typische Gastwünsche ("ohne Zwiebeln", "extra Soße", "kross gebraten") kombiniert oder freie Notizen eingegeben werden.',
          'Sonderwünsche werden auf dem Küchenausdruck und dem Monitor besonders auffällig markiert.',
        ],
      },
      {
        id: '2.7',
        heading: '2.7 Gänge-Steuerung & HOLD (Zurückhalten)',
        paragraphs: [
          'Speisen können Gängen zugeordnet werden (Gang 1: Vorspeise, Gang 2: Hauptgang, Gang 3: Dessert).',
          'Wird ein Gang auf "Zurückhalten (HOLD)" gesetzt, wird der Küchenbon noch nicht gedruckt. Erst wenn die Bedienung den Gang später am Tisch freigibt, beginnt die Küche mit der Zubereitung.',
        ],
      },
      {
        id: '2.8',
        heading: '2.8 Rechnungs-Splitting (Getrennt zahlen)',
        paragraphs: [
          'Wollen Gäste getrennt bezahlen, bietet OpenBon eine komfortable Splitting-Maske:',
          '1. Auf "Getrennt zahlen" tippen.',
          '2. Die Artikel antippen, die der erste Gast übernimmt (oder Mengen mit +/- anpassen).',
          '3. Sofort kassieren. Nach dem Bezahlvorgang kehrt OpenBon direkt zum Tisch zurück, um den nächsten Gast abzurechnen.',
        ],
        image: {
          src: '/docs/images/06a_waiter_payment_splitting.png',
          alt: 'Rechnungs-Splitting',
          caption: 'Postenweises Auswählen beim getrennten Bezahlen',
        },
      },
      {
        id: '2.9',
        heading: '2.9 Touch-Bargeldrechner & Trinkgeld-Schnellrundung',
        paragraphs: [
          'Der Bezahlbildschirm beschleunigt das Kassieren spürbar:',
          '• Pfeiltasten-Schnellrundung: Mit den 4 Touch-Pfeilen kann die Rechnung schnell auf volle Euro oder 50-Cent aufgerundet werden. Das Trinkgeld wird automatisch errechnet.',
          '• Geldscheine & Münzen: Ein Tipp auf die abgebildeten Euro-Scheine und Münzen summiert das übergebene Geld.',
          '• Rückgeldanzeige: Das exakte Wechselgeld wird groß und fett in Grün angezeigt.',
        ],
        image: {
          src: '/docs/images/06c_waiter_payment_cash_rechner.png',
          alt: 'Bargeldrechner und Trinkgeld-Rundung',
          caption: 'Touch-Bargeldrechner mit Scheinen, Münzen und Schnellrundung',
        },
      },
      {
        id: '2.10',
        heading: '2.10 Pfandrückgabe-Matrix',
        paragraphs: [
          'Bringen Gäste Gläser, Krüge oder Flaschen zurück, können diese direkt im Bezahlfenster über die Pfandmatrix verrechnet werden. Der Pfandbetrag wird sofort vom Zahlbetrag abgezogen.',
        ],
        image: {
          src: '/docs/images/06d_waiter_payment_pfand_matrix.png',
          alt: 'Pfandrückgabe Matrix',
          caption: 'Verrechnung von Pfandgut direkt im Bezahlprozess',
        },
      },
      {
        id: '2.11',
        heading: '2.11 X-Bon Zwischenstand & Tischhistorie',
        paragraphs: [
          'Jede Bedienung kann am Smartphone jederzeit ihren aktuellen Zwischenumsatz (X-Bon) abfragen, um den bisherigen Kassenstand zu kontrollieren.',
        ],
        image: {
          src: '/docs/images/04d_waiter_xbon_zwischenstand.png',
          alt: 'X-Bon Zwischenstand',
          caption: 'Kellner-Zwischenstand mit Umsatz, Baranteil und Kartenzahlungen',
        },
      },
      {
        id: '2.12',
        heading: '2.12 Bedienungsname, Schichtwechsel, Pausen & Schicht-Ende',
        paragraphs: [
          'Bedienungsname und Stift-Symbol: In der oberen Leiste steht der Name der aktuellen Bedienung. Ein Fingertipp auf das Stift-Symbol öffnet das Wechsel- und Abmeldefenster.',
          'Sicherer Helferwechsel ohne Versehentliches Umschalten: Tippt man auf einen Namen aus der Schnellauswahl, wird dieser zunächst sicher in das Namensfeld eingetragen. Erst wenn man auf die grüne Taste "Wechseln & Weiter" tippt, wird der Wechsel tatsächlich ausgeführt.',
          'Auswahl beim Abmelden (Pause vs. Schichtende):',
          '• Kurze Pause (Nur sperren): Das Smartphone wird vorübergehend gesperrt, damit während einer kurzen Essens- oder WC-Pause niemand versehentlich darauf bucht. Bei erneuter Anmeldung setzt die Bedienung ihre Schicht nahtlos mit derselben Schicht-Kennnummer und Schichtzeit fort.',
          '• Schicht beenden (Ganz abmelden): Beendet die aktuelle Schicht vollständig und erfasst das genaue Abmeldedatum mit Uhrzeit. Meldet sich dieselbe Person später für eine neue Schicht wieder an, vergibt das System automatisch eine neue Schicht-Kennnummer mit eigener, frischer Startzeit.',
          'Live-Geräteübertragung: Der Name der angemeldeten Bedienung wird in Echtzeit an die Kassenleitung (/admin/devices) übertragen, sodass immer ersichtlich ist, wer welches Smartphone nutzt.',
          'WLAN-Empfangs-Ampel: Neben dem Namen befindet sich eine praktische Status-Ampel für das Zelt-WLAN:',
          '• Grün ("WLAN OK"): Die Funkverbindung zur Hauptkasse ist stabil. Bestellungen werden sofort übermittelt.',
          '• Rot blinkend ("Offline / WLAN getrennt"): Sobald eine Bedienung außerhalb der Funkreichweite gerät (z. B. im hinteren Biergarten), schlägt die Ampel rot an und ein auffälliges Warnbanner weist darauf hin. So weiß die Bedienung sofort, dass sie sich wieder ein Stück in Richtung Zelt bewegen muss, bevor sie Bestellungen absendet.',
        ],
      },
    ],
  },
  {
    id: 'pos',
    chapterNumber: 3,
    title: 'Stationäre Kasse & SB-Terminal',
    subtitle: 'Direktverkauf, Wertmarken, Kassenlade, E-Bon, SB-Terminal (15"–27") und Android Kiosk-Modus',
    icon: 'pos',
    sections: [
      {
        id: '3.1',
        heading: '3.1 Sofortverkauf an der Bonkasse',
        paragraphs: [
          'Unter /pos befindet sich die optimierte Theken- und Bonkasse für feste Kassenplätze, Wertmarkenbuden und Zelteingänge.',
          'Artikel werden über ein großzügiges 4-Spalten-Raster mit 104 px Kachelhöhe ausgewählt und erscheinen im 320 px breiten Warenkorb.',
          'Feste 72 px Aktionsleiste unten: Die wichtigsten Kassenfunktionen liegen dauerhaft erreichbar im Daumen-Bereich: Direkter Umschalter für den Ausgabemodus („Nur Kassieren“, „Wertmarken“, „Gutschein + Gegenbon“), zentraler Papierbon-Knopf mit Statusanzeige (AUS / AKTIV), extragroße Gesamtsumme (34 px) und der 308×56 px große Kassieren-Knopf.',
          'Kompakte Kopfleiste (46 px): Zeigt den Stationsnamen mit Umschalt-Option, Artikel-Schnellsuche, kompakte Lagerbestands-Warnungen sowie die gesetzliche Jugendschutz-Datumsanzeige direkt in der Leiste an.',
          'Touch-Artikelsuche mit Bildschirmtastatur: Oben in der Menüleiste befindet sich neben der Kassenlade die Suchfunktion mit Lupen-Symbol. Ein Klick öffnet links die Live-Trefferliste und rechts eine Touch-Tastatur zur bequemen Eingabe ohne physische Tastatur.',
          'Ergonomischer Bezahlvorgang: Im Bezahlfenster stehen Scheine, Münzen und Ziffernblock nebeneinander, sodass auf keinem Bildschirm mehr gescrollt werden muss. Mit dem integrierten 4-Pfeile-Trinkgeldsystem kann der Betrag wie in der Kellner-Ansicht in 1-Euro- oder 50-Cent-Schritten aufgerundet werden.',
        ],
        image: {
          src: '/docs/images/07_pos_direct_sale.png',
          alt: 'Bonkasse Sofortverkauf',
          caption: 'Direktverkauf an der Bonkasse mit schneller Artikelauswahl',
        },
      },
      {
        id: '3.2',
        heading: '3.2 Nummernblock: Schnelle Mengeneingabe',
        paragraphs: [
          'Über den integrierten Ziffernblock können Beträge oder Stückzahlen blitzschnell eingetippt werden.',
          'Die Tasten "Übernehmen" und "C" (Löschen) sind für zügiges Kassieren besonders groß gestaltet und lassen sich auch mit nassen Fingern treffsicher bedienen.',
        ],
        image: {
          src: '/docs/images/08_pos_numpad.png',
          alt: 'Nummernblock Bonkasse',
          caption: 'Großzügig dimensionierter Nummernblock für Fehleingabe-freies Arbeiten',
        },
      },
      {
        id: '3.3',
        heading: '3.3 Kassenschublade manuell & automatisch öffnen',
        paragraphs: [
          'OpenBon steuert Kassenladen direkt über den angeschlossenen Bondrucker an (über das Standard-RJ11/RJ12-Kabel an der Rückseite des Druckers).',
          'Stationsgenaue Zuweisung ("Bonkasse benennen"): Jede Kassenstation kann oben rechts über das Einstellungs-Symbol genau dem Thermodrucker zugewiesen werden, an dem die Schublade per Kabel angeschlossen ist. So öffnet sich immer exakt die Lade an der richtigen Theke – auch wenn mehrere Kassen, Küchendrucker oder Schenkendrucker im Einsatz sind.',
          'Automatisches Öffnen beim Kassieren: Sobald eine Barzahlung verbucht wird, sendet OpenBon zusammen mit dem Belegauftrag den Öffnungsimpuls an den zugewiesenen Kassen-Drucker.',
          'Manuelles Öffnen auf Knopfdruck: In der Bonkasse befindet sich oben in der Leiste der Button "Lade öffnen". Damit kann die Kassenlade jederzeit geöffnet werden – z. B. für Wechselgeldprüfungen oder Geldwechsel.',
          'Klares optisches Feedback: Bei manuellem Öffnen bestätigt eine grüne Erfolgsmeldung ("Kassenlade geöffnet!"). Sollte das Druckerkabel nicht eingesteckt oder der Drucker offline sein, erscheint eine deutliche, leicht verständliche Hinweismeldung statt stummem Verhalten.',
          'Berechtigung & Sicherheit: Um Reibungsverluste am Thekenplatz zu vermeiden, dürfen Hauptadministratoren (ADMIN), Thekenkräfte (Rolle POS_CASHIER) und Kellner mit Kassenberechtigung (WAITER) die Schublade öffnen.',
          'Voraussetzung: In der Druckerverwaltung unter /admin/printers muss beim zuständigen Thermodrucker die Option "Kassenlade angeschlossen" aktiviert sein, und in den Stationseinstellungen der Bonkasse muss der Haken bei "Kassenlade an dieser Station vorhanden" gesetzt sein.',
        ],
      },
      {
        id: '3.4',
        heading: '3.4 Wertmarken & Abhol-Tokens',
        paragraphs: [
          'Für Festzelte mit separater Essens- oder Getränkeausgabe druckt OpenBon auf Wunsch fortlaufende Wertmarkennummern auf separate Bons, sodass Gäste ihre Speisen an der Essensausgabe per Nummernabruf abholen können.',
          'Direkte Auswahl beim Bezahlen: Der Kassierende entscheidet direkt im Bezahlfenster mit einem Klick zwischen [Barzahlung] (reiner Thekenverkauf ohne Bons) und [Wertmarke] (automatischer Druck von Abholbons für Küche und Schänke).',
        ],
      },
      {
        id: '3.5',
        heading: '3.5 Digitaler E-Bon per QR-Code, Webhosting-Brücke & Speisekarte (PDF)',
        paragraphs: [
          'Nach dem Kassieren kann dem Gast auf Wunsch ein papierloser digitaler Beleg ausgestellt werden. Das schont Thermopapier und die Umwelt.',
          'Einfacher QR-Code statt komplizierter Technik: Der Beleg wird als gut lesbarer QR-Code direkt auf dem Kassenbildschirm oder Kellner-Smartphone angezeigt. Der Gast öffnet einfach die normale Kamera-App seines Smartphones und scannt den Code ab – funktioniert auf jedem iPhone und Android-Gerät ohne zusätzliche App.',
          'Garantierter Sofort-Abruf ohne 404-Fehler: Die erzeugten QR-Codes verwenden für externe Webhostings (wie Netcup oder Vereins-Webspaces) die universelle Link-Struktur "?code=EBON-...". Diese funktioniert auf 100 % aller Webserver sofort beim ersten Klick – selbst wenn keine speziellen Umleitungsregeln (.htaccess / mod_rewrite) aktiv sind.',
          'Schnelleres Scannen im Zelt: Durch den kompakteren Link enthält der QR-Code weniger Punkte und wird von Handykameras auch bei schwächerem Zeltlicht oder aus größerer Distanz blitzschnell erfasst.',
          'Webhosting-Brücke (LTE/5G Abruf): Damit Gäste den digitalen Beleg und die Speisekarte auch ohne Einwahl in das Festzelt-WLAN abrufen können, synchronisiert OpenBon die Belege auf ein gewöhnliches Webhosting (z. B. Netcup Webhosting 1000 oder ein Vereins-Webspace).',
          'Höchste Sicherheit & kein DynDNS: Das Kassennetzwerk im Zelt baut nur ausgehende, verschlüsselte Verbindungen zum Webhosting auf. Es ist WEDER eine Portfreigabe noch DynDNS am Zeltrouter nötig. Das Kassensystem bleibt von außen unangreifbar.',
          'Automatischer Datenschutz nach 24 Stunden: Alle auf das Webhosting übertragenen Belege werden nach genau 24 Stunden automatisch gelöscht. So bleibt der Speicherplatz sauber und Gastdaten werden nicht dauerhaft im Web gespeichert.',
          '1-Klick Verbindungstest: Unter "Einstellungen -> Bonlayout & Vorschau" prüft die Schaltfläche "Webhosting-Verbindung prüfen" in 3 Schritten, ob das Webhosting erreichbar ist, der Beleg uploadbar ist und die Daten wieder gelöscht werden können.',
          'Automatische Internet-Erkennung & Offline-Schutz: OpenBon prüft im Hintergrund in regelmäßigen Abständen, ob der Kassen-Computer tatsächlichen Internetzugang hat. Ist das Zelt-WLAN offline oder die Mobilfunkverbindung unterbrochen, wird die E-Bon-Option automatisch pausiert und stattdessen der Papierbon als zuverlässiger Fallback angeboten. So wird verhindert, dass Gäste QR-Codes scannen, die ohne Internet nicht aufgerufen werden können.',
          'Digitale Speisekarte als Vollbild-PDF: Beim Aufruf der Speisekarte über das Smartphone erscheint direkt das PDF randlos auf die volle Bildschirmbreite skaliert – ohne störende Buttons, Balken oder Umwege. Gäste können mit zwei Fingern stufenlos heranzoomen.',
          'Selbstlöschung nach 7 Tagen oder Wunsch-Festende: Die Speisekarte verschwindet nach 7 Tagen automatisch vom Webserver. Zusätzlich kann in den Kassen-Einstellungen ein minutengenaues Festende hinterlegt werden: Die Karte wird dann pünktlich vom Webspace gelöscht, selbst wenn alle Kassenrechner längst ausgeschaltet sind.',
        ],
        table: {
          headers: ['Schritt', 'Aktion', 'Erklärung (ohne Fachbegriffe)'],
          rows: [
            ['1. ZIP herunterladen', 'In OpenBon unter "Einstellungen -> Bonlayout & Vorschau"', 'Klicke neben der Basis-URL auf "ZIP-Paket herunterladen". Alle nötigen PHP-Dateien und der Sicherheitsschlüssel sind fertig verpackt.'],
            ['2. Webspace hochladen', 'Dateimanager (Plesk / cPanel) oder FTP', 'Entpacke das ZIP-Paket einfach in den Web-Ordner deines Webhostings (meist "httpdocs").'],
            ['3. Adresse eintragen', 'Öffentliche Basis-URL speichern', 'Trage die Web-Adresse (z. B. https://bon.mein-verein.de) in OpenBon ein. Fertig!'],
            ['4. Funktion testen', 'Schaltfläche "Webhosting-Verbindung prüfen"', 'Prüft sofort live, ob Übertragung und Belegabruf fehlerfrei funktionieren.'],
          ],
        },
        image: {
          src: '/docs/images/12_receipt_ebon.png',
          alt: 'Digitaler E-Bon',
          caption: 'Papierloser digitaler Kassenbeleg mit kryptografischem Prüfcode (Vereinskasse ohne zertifizierte TSE)',
        },
      },
      {
        id: '3.6',
        heading: '3.6 SB-Kiosk (Self-Order-Terminal) & "Alles löschen"',
        paragraphs: [
          'Das SB-Kiosk (/kiosk) erlaubt es Gästen, Speisen und Getränke selbstständig an einem Terminal auszuwählen und bargeldlos zu bezahlen.',
          'Um Verwirrung durch unerwartete Zeitabläufe zu vermeiden, wurde der automatische 60-Sekunden-Countdown entfernt. Stattdessen befindet sich im Warenkorb ein deutlicher Button "Alles löschen", mit dem der Gast oder die nächste Person den Warenkorb bei Bedarf mit einem Klick vollständig leeren kann.',
        ],
        image: {
          src: '/docs/images/09_kiosk_self_order.png',
          alt: 'SB-Kiosk Selbstbedienung',
          caption: 'SB-Kiosk mit klarer Artikelauswahl und "Alles löschen"-Schaltfläche',
        },
      },
      {
        id: '3.7',
        heading: '3.7 Digitale Gästekarte am Tisch (QR-Bestellung)',
        paragraphs: [
          'Über am Tisch angebrachte QR-Codes können Gäste mit dem eigenen Smartphone die Speisekarte (/guest/table/...) aufrufen, Preise und Allergene prüfen sowie bei aktivierter Selbstbestellung direkt an Küche und Ausschank bestellen.',
        ],
        image: {
          src: '/docs/images/11_guest_table_menu.png',
          alt: 'Digitale Speisekarte Gast',
          caption: 'Speisekarte auf dem Smartphone des Gastes',
        },
      },
      {
        id: '3.9',
        heading: '3.9 Android-Tablets dauerhaft im Vollbild (Kiosk-Modus)',
        paragraphs: [
          'Auf Festen sollen Kassen- und Kellner-Tablets dauerhaft im Vollbild laufen. Normale Webbrowser wie Google Chrome sind dafür ungeeignet: Chrome beendet den Vollbildmodus automatisch, sobald das Tablet gesperrt und wieder entsperrt wird oder der Bildschirm kurz ausgeht.',
          'Die praxiserprobte und empfohlene Lösung für Android-Tablets: "Fully Kiosk Browser & Launcher" (kostenlos im Google Play Store erhältlich).',
          'Vorteile von Fully Kiosk Browser für das Vereinsfest:',
          '1. Dauerhafter Immersive Fullscreen: Adressleiste und Android-Navigationsleiste werden vollständig ausgeblendet. Auch nach dem Sperren und Entsperren des Tablets bleibt OpenBon zuverlässig im Vollbild.',
          '2. Zuverlässig bei Festzelt-WLAN: Verliert das Tablet kurz das WLAN und verbindet sich neu, lädt Fully Kiosk die Kassenoberfläche automatisch neu ("Auto-Reload on Network Reconnect").',
          '3. Fehlbedienung verhindern: Wischgesten oder der versehentliche Druck auf die Home-Taste können blockiert werden, sodass Helfer nicht versehentlich in die Android-Einstellungen gelangen.',
          '4. Bildschirm dauerhaft aktiv halten: Über die Einstellung "Keep Screen On" bleibt das Display während der gesamten Schicht eingeschaltet.',
        ],
        table: {
          headers: ['Einstellung in Fully Kiosk', 'Empfohlener Wert', 'Erklärung (ohne Fachbegriffe)'],
          rows: [
            ['Start URL', 'http://openbon.local:3000 oder IP', 'Öffnet beim Starten des Tablets sofort die Kassenoberfläche'],
            ['Enable Fullscreen Mode', 'Aktiviert (AN)', 'Blendet alle störenden Browser- und Android-Leisten aus'],
            ['Keep Screen On', 'Aktiviert (AN)', 'Verhindert automatisches Abdunkeln während des Kassenbetriebs'],
            ['Auto-Reload on Network Reconnect', 'Aktiviert (AN)', 'Stellt die Kasse nach kurzen WLAN-Pausen automatisch wieder her'],
          ],
        },
      },
      {
        id: '3.10',
        heading: '3.10 Android: Google Chrome Warnung („Dies ist keine sichere Verbindung“) & Festzelt-HTTPS (Port 3443)',
        paragraphs: [
          'Warum meldet Google Chrome auf Android-Geräten bei HTTPS (Port 3443) „Dies ist keine sichere Verbindung“?',
          'Da OpenBon auf Vereinsfesten in einem eigenen, autarken Festzelt-Netzwerk ohne weltweite Internetverbindung läuft, besitzt die Kasse eine lokale Netzwerk-Adresse (z. B. https://192.168.178.50:3443). Der Browser kennt dieses lokale Festzelt-Zertifikat zunächst noch nicht und zeigt eine rote Sicherheitswarnung an.',
          'Die 2-Sekunden-Lösung (Sofort startklar ganz OHNE Datei-Installation – Empfohlen!):',
          'Tippen Sie auf dem Smartphone auf den grauen Button „Erweitert“ und danach ganz unten auf den Link „Weiter zu [IP-Adresse] (unsicher)“. Schon öffnet sich OpenBon sofort über https://[IP-Adresse]:3443 mit voller HTTPS-Verschlüsselung, PWA-Funktionen und Ton-Signalen. Diese Freigabe merkt sich Chrome dauerhaft.',
          'Lösung für die Meldung: „Für das Installieren von Zertifikaten ist ein Privater Schlüssel erforderlich“:',
          'Diese Meldung erscheint auf Android-Handys nur dann, wenn das Smartphone glaubt, man wolle ein persönliches Ausweis-Zertifikat einrichten. OpenBon stellt dafür ab Version 0.4.58 ein reines Stamm-Vertrauenszertifikat bereit (Download als openbon-ca.crt unter Admin -> QR-Codes).',
          'So speichern Sie es dauerhaft im Handy ein: Öffnen Sie die Android-Einstellungen -> „Sicherheit & Datenschutz“ -> „Zertifikat installieren“ -> wählen Sie zwingend den Menüpunkt „CA-Zertifikat“ aus und bestätigen Sie die Datei openbon-ca.crt mit „Trotzdem installieren“. Es wird kein privater Schlüssel und kein Kennwort verlangt!',
          'Tipp: Wenn Sie überhaupt keine Zertifikatsdateien auf Handys installieren möchten, nutzen Sie einfach „Fully Kiosk Browser“ (siehe Abschnitt 3.9). Dieser läuft auch über Standard-HTTP perfekt im Vollbildmodus.',
        ],
      },
      {
        id: '3.11',
        heading: '3.11 Smartphone als Bezahlterminal am SB-Kiosk (SoftPOS / VR Pay:Me Beta)',
        paragraphs: [
          'Kann man ein ganz normales Smartphone als Kartenterminal am SB-Kiosk nutzen, ohne ein extra Kartenlesegerät kaufen zu müssen?',
          'Ja! Mit modernen Android-Smartphones (ab Android 13 mit NFC-Funkchip) und Apps wie "VR Pay:Me" (von den Volksbanken / Raiffeisenbanken) verwandelt sich das Smartphone selbst in ein vollständiges Kartenterminal ("SoftPOS").',
          'Wie der Ablauf in der Praxis funktioniert (vollautomatisch ohne Helfer-Eingriff):',
          '1. Platzierung am Kiosk: Neben dem Bestell-Bildschirm oder Kiosk-Tablet liegt oder steht das Bezahl-Smartphone. Darauf ist die Seite "/pos/card-terminal" geöffnet (über den QR-Code unter "Admin -> QR-Codes" sofort startklar).',
          '2. Bestellung & Übertragung: Der Gast stellt am Kiosk seine Bestellung zusammen und tippt auf "Jetzt Bezahlen". Das Kiosk-Terminal schickt den genauen Cent-Betrag sekundenschnell über das Festzelt-Netzwerk an das Bezahl-Smartphone.',
          '3. Karte anhalten: Das Smartphone wacht auf, zeigt den Betrag groß an und fordert den Gast auf: "Bitte Karte an die Rückseite dieses Handys halten". Der Gast hält seine Girokarte, Kreditkarte oder sein eigenes Smartphone (Apple Pay / Google Pay) an die Rückseite des Bezahl-Handys.',
          '4. Was passiert bei PIN-Eingabe? Bei Beträgen über 50 Euro oder bei Sicherheitsprüfungen verlangt die Bank eine PIN. Diese muss NICHT auf einem separaten Gerät eingegeben werden: Die VR Pay:Me App blendet eine sichere Zifferntastatur direkt auf dem Display des Bezahl-Handys ein ("PIN on Glass"). Der Gast tippt seine 4-stellige PIN ein und bestätigt.',
          '5. Vollautomatischer Rückkanal & Bondruck: Das Bezahl-Handy meldet den Zahlungserfolg sofort an OpenBon zurück. Der Kiosk springt automatisch auf "Vielen Dank für Ihre Bestellung!", zeigt die Abholnummer an und druckt die Küchenbons sowie die Abholmarke aus – ganz ohne dass ein Helfer eingreifen muss.',
          'Dauerhaft eingeschaltetes Display: Die Seite "/pos/card-terminal" verhindert automatisch das Einschlafen des Bildschirms ("Wake Lock"), sodass das Bezahl-Handy während der gesamten Schicht immer empfangsbereit bleibt.',
          'Beta-Testmodus ohne Bankvertrag: Sollten Sie noch keinen aktiven Händlervertrag besitzen, können Sie die Funktion trotzdem sofort vorab ausprobieren: Auf dem Bezahl-Smartphone befinden sich zwei Test-Schaltflächen ("Zahlung simulieren" und "Abbrechen"), mit denen der gesamte Ablauf inklusive Kiosk-Reaktion und Bondruck realistisch getestet werden kann.',
        ],
        table: {
          headers: ['Schritt', 'Wo passiert es?', 'Aktion / Was ist zu tun?'],
          rows: [
            ['1. Bestellen', 'SB-Kiosk Bildschirm', 'Gast wählt Artikel und drückt "Jetzt Bezahlen"'],
            ['2. Automatische Weiterleitung', 'Netzwerk (WLAN)', 'Kiosk sendet den Betrag an das Bezahl-Smartphone'],
            ['3. Karte vorhalten', 'Rückseite des Handys', 'Gast hält Karte oder Handy an die Rückseite'],
            ['4. PIN-Eingabe (falls > 50 €)', 'Display des Handys', 'Gast tippt PIN direkt auf dem Bildschirm ein ("PIN on Glass")'],
            ['5. Bondruck & Abholung', 'Kiosk & Drucker', 'Erfolgsmeldung erscheint, Belege und Abholmarke werden gedruckt'],
          ],
        },
      },
    ],
  },
  {
    id: 'kitchen',
    chapterNumber: 4,
    title: 'Küchen- & Ausschank-Monitor (KDS)',
    subtitle: 'Digitale Bonleiste, Garzeiten, Alarmierung, Team-Chat und Schankanlagen-Monitor',
    icon: 'kitchen',
    sections: [
      {
        id: '4.1',
        heading: '4.1 Digitale Bonleiste & Farbsignalisierung',
        paragraphs: [
          'Der Küchen- und Schankmonitor (/kitchen) ersetzt Papierbons durch digitale Kacheln auf einem Touch-Bildschirm.',
          'Volle Bildschirmhöhe je Tisch: Jeder Tisch bzw. Bon belegt genau eine senkrechte Spalte über die volle Monitorhöhe. Tische werden niemals untereinander gestapelt. Bis zu 7 Spalten sind gleichzeitig sichtbar, weitere Tische lassen sich seitlich flüssig durchwischen.',
          'Feste 60 px Werkzeugleiste unten: Enthält ein horizontales Rückstandsband („RÜCKSTAND“ mit Mengen-Pillen), Knöpfe für Ausverkauft, Warengruppen-Filter, Umschalter Wartezeit / Nach Tisch sowie Tages-Historie und Aktualisieren.',
        ],
        table: {
          headers: ['Farbe der Bonkarte', 'Wartezeit', 'Status & Bedeutung'],
          rows: [
            ['Grün', '0 bis 5 Minuten', 'Neu eingetroffene Bestellung'],
            ['Gelb / Bernstein', '5 bis 12 Minuten', 'In Zubereitung am Grill / an der Schänke'],
            ['Rot blinkend', 'Über 12 Minuten', 'Dringend! Akustischer Warnton ertönt'],
          ],
        },
        image: {
          src: '/docs/images/08_kitchen_kds.png',
          alt: 'Küchenmonitor KDS',
          caption: 'Digitaler Küchenmonitor mit farblicher Wartezeit-Einstufung',
        },
      },
      {
        id: '4.2',
        heading: '4.2 Tisch-Spalten, Einzel-Abhaken & Wartezeit-Sortierung',
        paragraphs: [
          'Der Küchenmonitor bündelt alle aktiven Bestellungen tischweise in übersichtlichen, senkrechten Spalten über die gesamte Bildschirmhöhe (ideal für Tablets im Querformat). Mehrere Tische lassen sich bequem seitlich durchwischen.',
          'Feste Display-Höhe: Die Tischkarten überschreiten niemals die Bildschirmhöhe. Kopf- und Fußzeile bleiben fixiert; bei vielen Positionen scrollt der Inhalt flüssig innerhalb der Karte.',
          'Tischbezeichnung oben & Bestellnummer beim Kellner: Im Kopf der Karte steht prominent die Tischnummer (bzw. "Theke" oder "Abholmarke"), gefolgt von der Bestellnummer und dem Kellnernamen, der gelben Wartezeitanzeige und einem Haken zur Komplettauswahl.',
          'Intelligente 1-Klick-Aktion unten an der Karte: Jede Tischspalte schließt unten mit einem einzigen Hauptknopf ab. Ist nichts ausgewählt, steht dort „Fertig“ (druckt und quittiert alle offenen Speisen auf einmal). Wurde eine Teilauswahl angetippt, schaltet der Button dynamisch auf „Auswahl fertig (X)“ um (druckt und quittiert nur die gewählten Speisen; der Rest verbleibt auf dem Monitor).',
          'Sortierung nach Wartezeit: Neue Bestellungen reihen sich links ein, während der Tisch, an dem die Gäste am längsten warten, ganz rechts im Blickfeld steht.',
          'Klare Warengruppen-Trennung: Innerhalb der Tischkarte sind die Positionen nach ihren exakten Warengruppen übersichtlich mit Trennbannern (ohne Emojis) gegliedert.',
        ],
        steps: [
          'Artikel antippen: Das grüne Häkchen markiert die Speise als fertig zubereitet.',
          'Mit "Alles markieren" / "Auswahl aufheben" können alle offenen Positionen mit einem Tipp an- oder abgewählt werden.',
          'Wurde ein Artikel versehentlich angetippt, kann dies innerhalb von 10 Minuten mit "Rückgängig" korrigiert werden.',
          'Über den Warengruppen-Filter in der oberen Werkzeugleiste lässt sich der Monitor gezielt auf bestimmte Warengruppen eingrenzen (z. B. nur Küche oder nur Schänke; "Keine" leert die Ansicht).',
        ],
      },
      {
        id: '4.3',
        heading: '4.3 Drucksteuerung durch den Monitor & Warte-Bons',
        paragraphs: [
          'Über den Modus-Schalter in der oberen Werkzeugleiste kann zwischen zwei Arbeitsweisen gewählt werden:',
          '1. "Reine Überwachung": Bons drucken sofort beim Kellner; der Monitor dient zur Übersicht.',
          '2. "Monitor steuert Druck": Wenn Kellner bestellen, wird noch kein Küchenbon gedruckt. Erst wenn das Küchenteam auf "Fertig" (oder "Auswahl fertig") bestätigt, druckt der Bon aus. Noch nicht fertige Positionen verbleiben auf dem Monitor.',
          'Warte-Bon: Dauert ein Artikel länger (z. B. Kaiserschmarrn), kann bei Teillieferungen zeitgleich ein kompakter Hinweisbon für den Service gedruckt werden ("Speise folgt in Kürze nach!"). So weiß die Bedienung Bescheid und informiert die Gäste am Tisch direkt.',
        ],
      },
      {
        id: '4.4',
        heading: '4.4 Team-Chat & Durchsagen',
        paragraphs: [
          'Über das Chat-Symbol können Küche, Schänke, Kassenleitung und Kellner kurze Textdurchsagen austauschen (z. B. "Pommes dauert 5 Min", "Fasswechsel an Bar 2").',
        ],
        image: {
          src: '/docs/images/13_team_chat.png',
          alt: 'Team-Chat',
          caption: 'Integrierter Funk-Ersatz: Schnelle Text-Durchsagen ans Team',
        },
      },
      {
        id: '4.5',
        heading: '4.5 Schankanlagen-Überwachung (Flow Monitor)',
        paragraphs: [
          'Unter /taps können Durchflussmesser an den Bierzapfhähnen angebunden werden, um den Füllstand der Fässer in Litern und Prozent exakt im Blick zu behalten.',
        ],
        image: {
          src: '/docs/images/14_taps_flow_monitor.png',
          alt: 'Schankanlagen Monitor',
          caption: 'Live-Füllstandsanzeige aller angeschlossenen Bierfässer',
        },
      },
      {
        id: '4.6',
        heading: '4.6 Ausverkauft-Schnellzugriff (Artikel direkt in der Küche sperren)',
        paragraphs: [
          'Geht ein Gericht oder Getränk zur Neige (z. B. Grillhähnchen oder Fassbier ausverkauft), muss die Küche nicht zur Hauptkasse laufen.',
          'Über den Button "Ausverkauft" in der Kopfzeile des Küchenmonitors öffnet sich eine bequeme Schnellauswahl aller Artikel mit Suchfeld und Kategoriefilter.',
          'Mit einem Fingertipp wird der Artikel sofort gesperrt. Alle Kellner-Handys und Kassen übernehmen diese Sperre in Echtzeit, sodass keine neuen Bestellungen dafür mehr aufgenommen werden können.',
          'Sobald Nachschub bereitsteht, genügt ein weiterer Klick auf "Wieder freigeben", um den Artikel sekundenschnell wieder buchbar zu machen.',
        ],
      },
    ],
  },
  {
    id: 'products',
    chapterNumber: 5,
    title: 'Stammdaten, Speisekarte & Zutatenlager',
    subtitle: 'Artikel, Warengruppen, Rezepturen, Zutatenlager (StockUnit) und Allergene',
    icon: 'products',
    sections: [
      {
        id: '5.1',
        heading: '5.1 Warengruppen & Artikelpflege',
        paragraphs: [
          'Unter /admin/products werden Speisen und Getränke angelegt. Warengruppen (z. B. "Biere", "Alkoholfrei", "Grill", "Kaffee & Kuchen") sorgen für Struktur und erhalten eigene Kennfarben.',
        ],
        image: {
          src: '/docs/images/17_admin_products.png',
          alt: 'Artikelverwaltung',
          caption: 'Verwaltung von Artikeln, Warengruppen, Preisen und Steuersätzen',
        },
      },
      {
        id: '5.2',
        heading: '5.2 Steuersätze & Pfandartikel',
        paragraphs: [
          'Jedem Artikel wird der korrekte Steuersatz (19 % Vor-Ort-Verzehr oder 7 % Mitnahme/Grundnahrungsmittel) zugewiesen. Bei Pfandartikeln (z. B. 1,00 € Glaspfand) wird der Pfandbetrag separat hinterlegt und finanzamtkonform als durchlaufender Posten geführt.',
        ],
      },
      {
        id: '5.3',
        heading: '5.3 Zutatenlager (StockUnit) & Rezepturabzug',
        paragraphs: [
          'Verkaufsartikel können mit echten Rohstoffen verknüpft werden. Ein Beispiel: "Bratwurstsemmel" und "Steaksemmel" greifen beide auf die Zutat "Semmeln" zu. Beim Verkauf wird die Zutat automatisch abgebucht.',
        ],
        image: {
          src: '/docs/images/27_admin_stock_units.png',
          alt: 'Zutatenlager StockUnits',
          caption: 'Verknüpfung von Verkaufsartikeln mit Zutaten und Gebinden',
        },
      },
      {
        id: '5.4',
        heading: '5.4 Inventar & Meldebestand',
        paragraphs: [
          'Für jeden Artikel oder jede Zutat kann ein Meldebestand hinterlegt werden. Fällt der Bestand unter diesen Wert, warnt OpenBon das Personal rechtzeitig vor dem Ausverkauf.',
        ],
        image: {
          src: '/docs/images/26_admin_inventory.png',
          alt: 'Lagerbestand Übersicht',
          caption: 'Lagerbestände mit Warnanzeige bei knappem Vorrat',
        },
      },
      {
        id: '5.5',
        heading: '5.5 Beschaffungsliste & Nachbestellungen',
        paragraphs: [
          'Unter /admin/procurement wird auf Basis der aktuellen Bestände automatisch eine druckbare Einkaufsliste generiert.',
        ],
        image: {
          src: '/docs/images/28_admin_procurement.png',
          alt: 'Beschaffungsliste',
          caption: 'Automatisch berechnete Einkaufs- und Nachbestellungsliste',
        },
      },
      {
        id: '5.6',
        heading: '5.6 Druckbare Speisekarte (4 Vorlagen)',
        paragraphs: [
          'Mit einem Klick lässt sich die Speisekarte in 4 verschiedenen A4- und A5-Layouts drucken oder als PDF speichern: Klassisch, Modernes Raster, Großschrift-Aushang für Kassenhäuschen und A5-Tischaufsteller.',
        ],
      },
      {
        id: '5.7',
        heading: '5.7 PDF-Speisekarten-Import & Automatische Erkennung',
        paragraphs: [
          'Sparen Sie sich das mühsame manuelle Eintippen aller Speisen und Getränke: Über den Button "PDF-Karte importieren" in der Artikelverwaltung (/admin/products) können Sie bestehende PDF-Speisekarten, Flyer oder Preislisten direkt hochladen.',
          'Automatische Erkennung: Das System liest die PDF-Datei ein, erkennt selbstständig die Namen der Gerichte und Getränke, die Preise und ordnet sie den passenden Warengruppen (z. B. Speisen, Getränke, Grill) sowie den richtigen Steuersätzen (7 % Speisen, 19 % Getränke) zu.',
          'Interaktive Vorschlags-Tabelle: Vor der endgültigen Übernahme öffnet sich eine übersichtliche Tabelle. Hier können Sie jeden vorgeschlagenen Namen, Preis oder Steuersatz direkt per Tastatur anpassen, einzelne Zeilen abwählen, neue Zeilen hinzufügen oder nicht gewünschte Einträge löschen.',
          'Mit einem Klick auf "Ausgewählte Artikel jetzt anlegen" werden alle bestätigten Positionen sofort in die Kasse übernommen und sind einsatzbereit.',
        ],
      },
      {
        id: '5.8',
        heading: '5.8 Artikel-Zeitfenster (Zeitgesteuerte Verfügbarkeit)',
        paragraphs: [
          'Viele Speisen oder Getränke werden nur zu bestimmten Zeiten angeboten – zum Beispiel der Mittagstisch von 11:30 bis 14:00 Uhr, Kaffee und Kuchen ab 14:30 Uhr oder die Bar erst ab 20:00 Uhr am Abend.',
          'Zeitfenster aktivieren: Im Artikel-Bearbeitungsfenster schalten Sie einfach das Kästchen "Zeitfenster aktivieren" ein. Wie bei den Sorten und Varianten können Sie beliebig viele Zeitfenster hinzufügen und wieder entfernen.',
          'Uhrzeit und Wochentage: Für jedes Zeitfenster legen Sie die Startzeit, die Endzeit sowie die gewünschten Wochentage fest (z. B. nur Samstag und Sonntag oder nur werktags). Auch Nachtzeiten über Mitternacht hinweg (z. B. 21:00 bis 02:00 Uhr) werden voll unterstützt.',
          'Automatische Ausblendung: Ist ein Artikel außerhalb seines Zeitfensters inaktiv, wird er auf den Smartphones der Bedienungen und an den Kassen automatisch ausgeblendet. Dadurch bleibt der Bildschirm stets aufgeräumt und es können keine Gerichte bestellt werden, die die Küche gerade gar nicht anbietet.',
          'In der Artikelverwaltung bleibt der Artikel für den Betreiber sichtbar und zeigt mit einem farbigen Uhr-Symbol auf einen Blick, ob er gerade aktiv oder zeitgesteuert pausiert ist.',
        ],
      },
    ],
  },
  {
    id: 'printers',
    chapterNumber: 6,
    title: 'Druckermanagement & Raumpläne',
    subtitle: 'ESC/POS-Bondrucker, Bonverbrauchsrechner, Web-Relay, Tischplan-Editor und Randleisten',
    icon: 'printers',
    sections: [
      {
        id: '6.1',
        heading: '6.1 Bondrucker einrichten & Verbindungsarten',
        paragraphs: [
          'OpenBon steuert Standard-Thermodrucker (z. B. Epson, Star, Munbyn) flexibel über drei verschiedene Wege an:',
          '• Netzwerk (LAN / WLAN): Der Drucker hängt direkt im Fest-Netzwerk und wird über seine IP-Adresse (Port 9100) angesteuert. Es sind keinerlei Treiber auf Windows erforderlich.',
          '• Server-Direkt (USB/COM): Der Drucker ist direkt per USB-Kabel oder seriellem Anschluss am Hauptserver angeschlossen (z. B. /dev/usb/lp0 unter Linux oder COM3 unter Windows).',
          '• USB-Freigabe über Kassen-PC (Web-Relay): Ist ein Drucker per USB an einem Computer angeschlossen, auf dem die Bonkasse im Browser läuft, kann er mit einem einzigen Klick im Browser gekoppelt werden. Alle anderen Geräte im System (Kellner-Smartphones, Kiosk, weitere Kassen) können dann vollautomatisch über diese Kassen-Station drucken – ganz ohne komplizierte Windows-Freigaben.',
        ],
        image: {
          src: '/docs/images/20_admin_printers.png',
          alt: 'Druckerverwaltung',
          caption: 'Konfiguration von Bondruckern mit Verbindungsart, Papierüberwachung und Druckergruppen',
        },
      },
      {
        id: '6.2',
        heading: '6.2 Bonverbrauchsrechner & Rollenüberwachung',
        paragraphs: [
          'OpenBon misst millimetergenau, wie viel Papier jeder Drucker während der Veranstaltung verbraucht:',
          '• Echte Längenmessung & Live-Zähler: Für jede Bonart (Kassenbelege, Küchenbons, Stornos, Zwischenstände und Tagesabschlüsse) wird die genaue Bonlänge berechnet. Bei aktiver Rollen-Überwachung zählt der Meterstand und der Fortschrittsbalken im Browser sofort live bei jedem Druckvorgang mit.',
          '• Standardmäßig aus & vollkommen ausgeblendet: Ist die Rollen-Überwachung in den Admin-Einstellungen deaktiviert (Standard), werden der Status-Sensor und die Papierverbrauchs-Boxen sowohl in der Druckerverwaltung als auch im Bericht vollständig ausgeblendet.',
          '• Rollen-Fortschritt & manuelle Anpassung: Bei aktivierter Überwachung sehen Sie unter /admin/printers und /admin/reports, wie viele Meter einer Rolle verbraucht sind. Mit dem Knopf "Neue Rolle eingelegt" setzen Sie den Zähler auf 0 Meter zurück.',
          '• Drucker-Sensorhebel & Countdown: Schlägt der Vorwarnhebel im Drucker an, zählt das System die letzten Meter herunter und druckt vollautomatisch einen geräuschlosen Stopp-Bon ("STOPP - LETZTER BON AUF DIESER ROLLE"), damit kein Bon unvollständig abreißt.',
          '• Flexibel aktivierbar: Unter /admin/settings (Reiter "Drucker") kann die Rollen-Überwachung jederzeit mit einem Schalter ein- oder ausgeschaltet werden.',
        ],
      },
      {
        id: '6.3',
        heading: '6.3 Virtueller Testdrucker',
        paragraphs: [
          'Ist kein echter Bondrucker angeschlossen, fängt der "Virtuelle Drucker" alle Belege ab und zeigt sie 1:1 im Browserfenster an. Perfekt zum Testen vor dem Fest.',
        ],
        image: {
          src: '/docs/images/15_virtual_printer.png',
          alt: 'Virtueller Drucker',
          caption: 'Simulation von Kassen- und Küchenbons direkt im Browser',
        },
      },
      {
        id: '6.4',
        heading: '6.4 Druckergruppen & Bon-Splitting',
        paragraphs: [
          'Jeder Artikel ist einer Druckergruppe zugeordnet (z. B. Küche -> Grillstation, Getränke -> Ausschank 1). Bestellt ein Gast Steak und Bier zusammen, trennt OpenBon die Positionen automatisch und druckt parallel an den richtigen Stationen.',
          'Werden viele Getränke auf einmal geordert, teilt das Tablett-Splitting den Druck automatisch in handliche Bons auf (z. B. max. 6 Krüge pro Bon).',
        ],
      },
      {
        id: '6.5',
        heading: '6.5 Tisch- & Raumplan-Editor mit Randleisten',
        paragraphs: [
          'Unter /admin/tables können Tische frei im Raum angeordnet, Gänge eingefügt und Raum-Orientierungen festgelegt werden:',
          '• Randleisten an allen vier Seiten: An jeder Seite des Tischplans (oben/Nord, unten/Süd, links/West, rechts/Ost) befindet sich eine Randleiste. Die Felder links und rechts sind mit 38 Pixeln genau halb so breit, abgestimmt auf die oberen und unteren Randfelder.',
          '• Um 90° gedrehte Beschriftung: Die Texte in den seitlichen Randfeldern stehen platzsparend um 90° gedreht.',
          '• Sachliche Vorlagen ohne Emojis: Wichtige Orientierungspunkte wie "Eingang", "Ausgang", "Notausgang", "Küche", "Bar / Schank", "WC", "Bühne", "Garderobe" oder "Kasse / Info" können direkt per Knopfdruck ausgewählt oder frei beschriftet werden – ganz ohne ablenkende Emojis.',
          '• Flexible Breite & Farben: Randfelder können sich über mehrere Tische erstrecken und farblich markiert werden (z. B. Grün für Türen, Rot für Notausgänge, Gelb für die Bar).',
          '• Nur im Designer und Ausdruck sichtbar: Die Randfelder sind bewusst nur im Tischplan-Designer und auf dem Raumplan-Ausdruck zu sehen. Auf den Bildschirmen der Bedienungen bleiben die Tische sauber und übersichtlich.',
        ],
        image: {
          src: '/docs/images/18_admin_tables.png',
          alt: 'Tischplan Editor',
          caption: 'Visueller Raumplan-Editor mit Tischen, Gängen und Randfeldern für Türen, Küche und Bar',
        },
      },
      {
        id: '6.6',
        heading: '6.6 Tischplan drucken (Offizieller Raumplan)',
        paragraphs: [
          'Für die Schichtleitung, die Feuerwehr oder den Ausschank kann der Tischplan unter /admin/tables/print ausgedruckt werden. Auf dem Ausdruck sind alle Tische mit großen, klaren Nummern sowie die Randfelder (Türen, Notausgänge, Küche, Bar, WC) gut lesbar abgebildet.',
        ],
        image: {
          src: '/docs/images/19_admin_tables_print.png',
          alt: 'Druckbarer Tischplan',
          caption: 'Druckfertiger Tischplan mit Tischen und Randmarkierungen',
        },
      },
      {
        id: '6.7',
        heading: '6.7 Tischmarken für Biertische drucken (Bondrucker)',
        paragraphs: [
          'Über den Tischplan-Designer (/admin/tables) können praktische Tischmarken für Biertische und Garnituren auf jedem beliebigen Bondrucker ausgedruckt werden:',
          '• Flexible Anzahl je Tisch (Standard: 2): Legen Sie fest, wie viele Marken pro Tisch gedruckt werden sollen (z. B. 2 Ausdrucke, damit an beiden Seiten einer langen Bierzeltgarnitur die Tischnummer gut sichtbar angebracht werden kann). Bei 10 Tischen und Anzahl 2 druckt OpenBon vollautomatisch 20 fertige Abschnitte.',
          '• Maximale Schriftgröße (Vollbreite auf Stufe 10): Die Zifferngröße kann stufenlos von Stufe 1 bis 10 eingestellt werden. Auf der höchsten Stufe 10 nimmt die Tischnummer ohne störenden Umbruch die gesamte Rollenbreite des Bons ein – für perfekte Lesbarkeit selbst aus mehreren Metern Entfernung.',
          '• Aufgeräumter Ausdruck: Störende gestrichelte Trennlinien und automatische Standardtexte wurden entfernt. Der Ausdruck bleibt sauber und minimalistisch (nur Tischnummer, optionaler Smartphone-Bestell-QR-Code und bei Bedarf ein individueller Zusatztext).',
          '• Live-Vorschau in Echtzeit: Jede Anpassung der Schriftgröße, der Tischnummer oder des QR-Codes wird rechts im maßstabsgetreuen Belegfenster (58 mm oder 80 mm) sofort eins zu eins angezeigt.',
        ],
      },
    ],
  },
  {
    id: 'payment',
    chapterNumber: 7,
    title: 'Zahlungen, Trinkgeld & Abrechnung',
    subtitle: 'Kartenterminals, Kassensturz, Storno-Übersicht, Touch-Numpad und Kassenbuch',
    icon: 'payment',
    sections: [
      {
        id: '7.1',
        heading: '7.1 Kartenzahlung, Terminals & Smartphone als Bezahlstation (Beta)',
        paragraphs: [
          'OpenBon unterstützt sowohl klassische Kartenterminals als auch den modernen Einsatz eines Smartphones als Bezahlterminal (SoftPOS):',
          'Hinweis: OpenBon unterstützt exakt die vier im deutschen Vereins- und Festbetrieb gängigen Anbieter: ZVT-over-IP (inkl. Kassenschnitt 06 50), SumUp, Volksbank VR Pay:Me und Sparkasse S-POS. Führen Sie vor Festbeginn stets Testbuchungen mit Ihrem Terminal durch.',
          'Besonderheit Smartphone als Terminal: Mit VR Pay:Me kann ein separates Smartphone ohne extra Kartenleser als Bezahlterminal neben dem SB-Kiosk betrieben werden.',
        ],
        table: {
          headers: ['Anbieter', 'Verbindungsart', 'Einsatzgebiet'],
          rows: [
            ['ZVT-over-IP', 'Netzwerk (TCP Port 20007)', 'Stationäre & mobile EC-Terminals (Ingenico, Verifone, CCV) inkl. 06 50 Kassenschnitt'],
            ['SumUp', 'App-to-App & Bluetooth', 'Kompakte mobile Leser für Kellner & Theken'],
            ['Volksbank VR Pay:Me (SoftPOS)', 'App-to-App & Begleiter-Smartphone', 'Smartphone selbst als NFC-Kartenterminal am Kiosk oder Stand'],
            ['Sparkasse S-POS', 'App-to-App (Sparkassen)', 'Direkte SoftPOS-Abrechnung auf das Vereinskonto'],
          ],
        },
      },
      {
        id: '7.2',
        heading: '7.2 Trinkgeld-Modelle & Personal',
        paragraphs: [
          'Unter "Personal & Abrechnung" (/admin/settle) können flexible Trinkgeld-Verteilungsregeln hinterlegt werden: Kellner behält 100 %, Team-Pool mit Schänke und Küche, oder individuelle Prozentaufteilungen.',
        ],
        image: {
          src: '/docs/images/30_admin_tips.png',
          alt: 'Trinkgeld-Verwaltung',
          caption: 'Regeln für Trinkgeld-Ausschüttung und Team-Pool',
        },
      },
      {
        id: '7.3',
        heading: '7.3 Geführter Kassensturz & Touch-Numpad',
        paragraphs: [
          'Die Schichtabrechnung erfolgt in einem sicheren 5-Schritte-Assistenten:',
          '1. Mitarbeiter wählen: Neben dem Namen werden hier auch die Schicht-Kennnummer, der Pausenstatus sowie das genaue Anmelde- und Abmeldedatum mit Uhrzeit übersichtlich angezeigt.',
          '2. Soll-Umsatz und Zahlungsmittel prüfen.',
          '3. Gezähltes Bargeld eingeben: Hier erscheint bei Berührung automatisch das Touch-Zahlenfeld mit praktischen Tasten für +5, +10, +20, +50 €. Das Tippen ist fehlerfrei möglich, da störende führende Nullen automatisch ersetzt werden.',
          '4. Abrechnungsbericht mit 4 Reitern prüfen: Übersicht, Verkaufte Artikel, Bestellungen und der Reiter "Stornierte Artikel".',
          '5. Abrechnung ausdrucken und Schicht abschließen.',
        ],
        image: {
          src: '/docs/images/22b_admin_settle_touch_numpad.png',
          alt: 'Touch-Zahlenfeld Bargeld',
          caption: 'Touch-Zahlenfeld mit extra großen Tasten für Übernehmen und Löschen sowie Schnelladdition (+5, +10, +20, +50 €)',
        },
      },
      {
        id: '7.4',
        heading: '7.4 Schichtzeiten, Kennnummer & Berichts-Ausdruck',
        paragraphs: [
          'Jede Kellnerschicht erhält eine eigene Kennnummer sowie die exakten Zeitstempel für Anmeldung und Schichtabmeldung.',
          'Sowohl auf dem A4-Ausdruck als auch auf dem 80mm-Thermobon-Ausdruck werden die Kellner-Kennnummer, Schicht-ID sowie Beginn und Ende mit Datum und Uhrzeit lückenlos aufgedruckt.',
          'Zusätzlich listet der Reiter "Stornierte Artikel" alle Stornierungen der Schicht auf (Artikelname, Anzahl, Einzelpreis und Gesamtsumme), sodass Kassenleitung und Vereinsvorstand vollständige Transparenz haben.',
        ],
        image: {
          src: '/docs/images/22_admin_settle.png',
          alt: 'Schichtabrechnung mit Storno-Reiter',
          caption: 'Schichtabrechnung mit den 4 Reitern inklusive "Stornierte Artikel"',
        },
      },
      {
        id: '7.5',
        heading: '7.5 Kassenbuch & Wertmarken',
        paragraphs: [
          'Unter /admin/cashbook werden Bareinlagen (Wechselgeld-Vorschuss), Barauslagen, Tresor-Entnahmen sowie das Wertmarken- und Token-System gemeinsam verwaltet.',
        ],
        image: {
          src: '/docs/images/23_admin_cashbook.png',
          alt: 'Kassenbuch und Wertmarken',
          caption: 'Kassenbuch für Bareinlagen, Barentnahmen und Wertmarken',
        },
      },
      {
        id: '7.6',
        heading: '7.6 Buchhaltung, DATEV-Export & Kassen-Archiv',
        paragraphs: [
          'Für Steuerbüro und Vereinskassierer stellt OpenBon unter /admin/fiscal sowohl DATEV-EXTF-Buchungsstapel (SKR03, Windows-1252, inkl. 19 % / 7 % / 0 % Pfand) als auch ein strukturiertes CSV-/ZIP-Archiv bereit.',
        ],
        image: {
          src: '/docs/images/24_admin_fiscal.png',
          alt: 'DATEV & Archiv Export',
          caption: 'DATEV-EXTF-Buchungsstapel und Kassen-Archiv für den Verein',
        },
      },
      {
        id: '7.7',
        heading: '7.7 Abschlussbericht der Veranstaltung (PDF & Excel / CSV)',
        paragraphs: [
          'Unter /admin/reports steht am Ende der Veranstaltung oder nach Abschluss aller Festtage der Abschlussbericht per 1-Klick-Download bereit. Zudem enthält der Reiter „Belege & Erstattungen“ die zentrale Belegsuche mit 1-Klick-Neudruck und Bar-Erstattung.',
          'Druckfähiger PDF-Abschlussbericht & Excel/CSV: Fasst Gesamtumsatz (Brutto/Netto), MwSt.-Aufteilung (19 % und 7 %), Bar- und Karteneinnahmen, Trinkgelder, Pfandsaldo, Bedienungsabrechnungen und Artikelverbrauch sauber zusammen (Excel-CSV mit UTF-8-BOM und Semikolon).',
        ],
      },
    ],
  },
  {
    id: 'backup',
    chapterNumber: 8,
    title: 'Archiv, Datensicherung & Ausfallsicherheit',
    subtitle: 'Vereinskasse (ohne TSE), Litestream Cold-Standby, Auto-Backups und Event-Vorlagen',
    icon: 'backup',
    sections: [
      {
        id: '8.1',
        heading: '8.1 Positionierung als Vereins- & Festkasse (ohne zertifizierte TSE)',
        paragraphs: [
          'OpenBon v0.5.0 arbeitet bewusst als Vereins- und Festkasse ohne zertifizierte Technische Sicherheitseinrichtung (TSE). Alle Vorgänge, Stornos, Z-Bons und Kassenbuch-Buchungen werden revisionsnah mit lückenlosen Belegnummern und Audit-Protokoll gespeichert.',
          'Unter /admin/fiscal stehen DATEV-EXTF-Exporte und ein CSV-/ZIP-Archiv mit SHA-256-Prüfsumme für den Vereinskassenwart bereit. Für dauerhaft gewerbliche Gastronomiebetriebe mit TSE-Pflicht ist eine zertifizierte TSE erforderlich.',
        ],
        image: {
          src: '/docs/images/24_admin_fiscal.png',
          alt: 'Exporte DATEV & Archiv',
          caption: 'DATEV-EXTF und Kassen-Archiv für Vereinsfeste',
        },
      },
      {
        id: '8.2',
        heading: '8.2 System-Stammdatenblatt & Geräteverzeichnis',
        paragraphs: [
          'Unter /admin/fiscal/kassenmeldung erzeugt OpenBon ein druckfähiges System-Stammdatenblatt mit Veranstalterdaten, Softwareversion und allen registrierten Endgeräten für die Vereinsdokumentation.',
        ],
        image: {
          src: '/docs/images/25_admin_fiscal_kassenmeldung.png',
          alt: 'System-Stammdatenblatt',
          caption: 'Druckfähiges Stammdaten- und Geräteverzeichnis',
        },
      },
      {
        id: '8.3',
        heading: '8.3 Smartphone-Outbox (WLAN-Ausfallsicherheit)',
        paragraphs: [
          'Sollte das WLAN im Festzelt kurzzeitig abreißen, bleiben die Kellner-Handys bedienbar: Bestellungen werden lokal in der Outbox zwischengespeichert und chronologisch übertragen, sobald die Verbindung wieder steht. Bei abgelaufener Anmeldung pausiert die Outbox sicher bis zum erneuten PIN-Login.',
        ],
      },
      {
        id: '8.4',
        heading: '8.4 Auto-Backups (VACUUM INTO) & Litestream Cold-Standby',
        paragraphs: [
          'Unter /admin/backup erstellt OpenBon im konfigurierten Intervall konsistente SQLite-Snapshots via VACUUM INTO (ohne laufende Buchungen zu blockieren). Zusätzlich unterstützt die Docker-Konfiguration kontinuierliche WAL-Replikation per Litestream auf USB, NAS oder einen Cold-Standby-Ersatzrechner.',
        ],
        image: {
          src: '/docs/images/35_admin_backup.png',
          alt: 'Datensicherung und Backups',
          caption: 'Auto-Backup, JSON-Restore und Event-Vorlagen unter /admin/backup',
        },
      },
      {
        id: '8.5',
        heading: '8.5 Event-Vorlagen exportieren & importieren',
        paragraphs: [
          'Im zweiten Reiter unter /admin/backup („Event-Vorlagen & Snapshots“) kann die gesamte Fest-Konfiguration (Speisekarte, Tische, Preise, Drucker) als JSON-Vorlage gesichert und im Folgejahr in Sekunden wiederhergestellt werden.',
        ],
      },
    ],
  },
  {
    id: 'diagnostics',
    chapterNumber: 9,
    title: 'Systemdiagnose, Einstellungen & Updates',
    subtitle: 'Preflight-Check, Audit-Protokoll, 5 Einstellungs-Reiter und Update-Manager',
    icon: 'diagnostics',
    sections: [
      {
        id: '9.1',
        heading: '9.1 1-Klick Preflight-Check & Generalprobe',
        paragraphs: [
          'Unter /admin/diagnostics prüft der Preflight-Check lautlos Datenbank, Speicherplatz, Drucker-Sockets und Litestream-Backup. Die Fest-Generalprobe testet alle physischen Drucker inklusive Papierschnitt und Kassenlade.',
          '100 % Open Source (MIT-Lizenz): Keine Lizenzschlüssel, keine Gerätelimits.',
        ],
        image: {
          src: '/docs/images/34_admin_diagnostics.png',
          alt: 'Systemdiagnose Preflight-Check',
          caption: 'Preflight-Check und Hardware-Diagnose vor Festbeginn',
        },
      },
      {
        id: '9.2',
        heading: '9.2 Revisions- & Audit-Protokoll',
        paragraphs: [
          'Jede Buchung, Stornierung, Preisänderung, Erstattung und Anmeldung wird im ActionLog mit Zeitstempel und Akteur protokolliert und lässt sich als CSV, TXT oder JSON exportieren.',
        ],
        image: {
          src: '/docs/images/36_admin_logs.png',
          alt: 'ActionLog Revisionsprotokoll',
          caption: 'Audit-Protokoll aller Systemereignisse und Kassenaktionen',
        },
      },
      {
        id: '9.3',
        heading: '9.3 Zentrale Systemeinstellungen (5 klare Reiter)',
        paragraphs: [
          'Unter /admin/settings sind alle Einstellungen übersichtlich in 5 Reiter gegliedert: Allgemein, Bonlayout, Kartenzahlung, Sicherheit & PINs sowie Steuern & DATEV. Druckoptionen befinden sich direkt unter /admin/printers, Vorlagen unter /admin/backup.',
          'Schutz vor Datenverlust: Bei ungespeicherten Änderungen warnt OpenBon beim Reiter- oder Seitenwechsel.',
        ],
        image: {
          src: '/docs/images/37_admin_settings.png',
          alt: 'Systemeinstellungen Übersicht',
          caption: 'Konsolidierte Systemeinstellungen in 5 Reitern',
        },
      },
      {
        id: '9.3.1',
        heading: '9.3.1 Einstellungen: Reiter „Allgemein“',
        paragraphs: [
          'Veranstaltungsname, Anschrift, Steuernummern, aktivierbare Stationen (Gänge, E-Bon, Tisch-QR, SB-Kiosk, Alterskontrolle, Storno-Verzögerung), Auto-Lock, 4 Farb-Themes (Dunkel, Hell, Kompakt Dunkel, Kompakt Hell) sowie selektiver Daten-Reset.',
        ],
      },
      {
        id: '9.3.2',
        heading: '9.3.2 Einstellungen: Reiter „Bonlayout“',
        paragraphs: [
          'Konfiguration von Kopf-/Fußzeile, Speisen-Bon, Getränke-Bon, Gast-Kassenbeleg, Schriftgrößen (1–10), digitalem E-Bon und optionaler Webhosting-Brücke inklusive maßstabsgetreuer 58-/80-mm-Vorschau.',
        ],
      },
      {
        id: '9.3.4',
        heading: '9.3.3 Einstellungen: Reiter „Kartenzahlung“ (4 Anbieter)',
        paragraphs: [
          'OpenBon unterstützt genau 4 praxiserprobte Zahlungsanbieter ohne unnötigen Ballast:',
        ],
        table: {
          headers: ['Anbieter', 'Anbindung', 'Besonderheit'],
          rows: [
            ['EC-Terminal (ZVT-over-IP)', 'Direkt per TCP im LAN/WLAN (Port 20007)', 'Inklusive 1-Klick-Verbindungstest und ZVT-Kassenschnitt (06 50) zum Festende.'],
            ['SumUp', 'App-to-App Deep Link', 'Übergibt den exakten Betrag automatisch an die SumUp-App auf demselben Gerät.'],
            ['Volksbank / VR Pay:Me', 'SoftPOS / App-to-App & Terminal-Ansicht', 'Auch als separates NFC-Smartphone neben Theke oder SB-Kiosk nutzbar.'],
            ['Sparkasse POS (S-POS)', 'App-to-App Deep Link', 'Direkte Übergabe an die Sparkasse S-POS-App auf Android-Geräten.'],
          ],
        },
      },
      {
        id: '9.3.5',
        heading: '9.3.4 Einstellungen: Reiter „Sicherheit & PINs“',
        paragraphs: [
          'Stations-PINs (Admin, Kasse, Küche, Kellner) werden mit PBKDF2-SHA512 gehasht gespeichert und unterstützen 6 bis 12 Ziffern. Rate-Limiter, serverseitiger Session-Widerruf beim Logout und selbstsigniertes Fest-HTTPS-Zertifikat (Port 3443, 365 Tage gültig) schützen den Betrieb im lokalen WLAN.',
        ],
      },
      {
        id: '9.3.6',
        heading: '9.3.5 Einstellungen: Reiter „Steuern & DATEV“',
        paragraphs: [
          'Aktivierung des MwSt.-Ausweises (19 % / 7 % vs. Kleinunternehmer/Verein) sowie Pflege der DATEV-Berater-, Mandanten- und Kassenkontonummer.',
        ],
      },
      {
        id: '9.4',
        heading: '9.4 Geräte-Monitor & QR-Beitritt',
        paragraphs: [
          'Unter /admin/devices sind sowohl die Live-Übersicht aller verbundenen Geräte (inkl. Akku-Alarm ≤ 20 % und Suchton-PING) als auch der Reiter „QR-Beitritt & Links“ zum schnellen Einbinden neuer Smartphones und Tablets vereint.',
        ],
        image: {
          src: '/docs/images/32_admin_devices.png',
          alt: 'Geräteübersicht und QR-Beitritt',
          caption: 'Live-Gerätemonitor und QR-Beitrittscodes unter /admin/devices',
        },
      },
      {
        id: '9.5',
        heading: '9.5 System-Update & Ressourcen-Monitor',
        paragraphs: [
          'Unter /admin/system-update prüft OpenBon auf neue Releases und führt Updates mit Sperrschutz gegen Doppelstarts durch. CPU- und RAM-Auslastung werden schonend im 5-Sekunden-Takt aktualisiert.',
        ],
        image: {
          src: '/docs/images/38_admin_system_update.png',
          alt: 'System-Update Manager',
          caption: 'Update-Manager mit Speicheranzeige und Release-Filter',
        },
      },
      {
        id: '9.6',
        heading: '9.6 Konsolidierte Admin-Navigation (11 Hauptpunkte)',
        paragraphs: [
          'Das Admin-Menü wurde von 24 auf 11 klare Hauptpunkte in 4 Gruppen verschlankt (plus 6 kompakte System-Tools):',
          '1. Sortiment & Lager: Artikel & Speisekarte (/admin/products), Warenwirtschaft & Fässer (/admin/inventory mit 4 Reitern: Artikelbestand, Lagerposten, Schankmonitor, Bestellvorschlag).',
          '2. Kasse & Finanzen: Berichte, Z-Bon & Belege (/admin/reports), Kassenbuch & Wertmarken (/admin/cashbook), Personal & Abrechnung (/admin/settle), Exporte DATEV & Archiv (/admin/fiscal).',
          '3. Geräte & Tische: Tischplan Designer mit Touch-Verschiebemodus (/admin/tables), Drucker & Monitor (/admin/printers), Geräte & QR-Beitritt (/admin/devices).',
          '4. Leitstand & Einstellungen: Admin Leitstand (/admin/dashboard), Einstellungen & Bon-Design (/admin/settings).',
          'Alle Ansichten sind für Displaygrößen ab 5"-Smartphone bis 13"-Tablet/Laptop optimiert; einzig der SB-Kiosk (/kiosk) ist speziell auf 15"–27"-Touchscreens (Hoch- und Querformat) ausgelegt.',
        ],
      },
    ],
  },
];
