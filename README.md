# OpenBon – Kassen-, Bestell- & Festmanagementsystem

[![Version](https://img.shields.io/badge/version-v0.5.0-blue.svg)](https://github.com/loe17/OpenBon/releases)
[![Tests](https://img.shields.io/badge/tests-40%20suites%20%7C%20256%20passed-brightgreen.svg)](https://github.com/loe17/OpenBon)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Platform](https://img.shields.io/badge/platform-PWA%20%7C%20Linux%20%7C%20Windows%20%7C%20Docker%20%7C%20iOS%20%7C%20Android-lightgrey.svg)](https://github.com/loe17/OpenBon)
[![Positioning](https://img.shields.io/badge/Einsatzbereich-Vereins-%20%26%20Festkasse%20(ohne%20TSE)-amber.svg)](https://github.com/loe17/OpenBon)

**OpenBon** ist ein modernes, plattformunabhängiges und offline-fähiges Open-Source Kassen- und Bestellsystem – optimiert für **Vereinsfeste, Feuerwehrfeste, Sport- & Musikvereine, Schützenfeste und Vereinsheime**. Alle Arbeits- und Admin-Ansichten sind durchgängig responsiv für **5"-Smartphones bis 13"-Tablets/Laptops** gestaltet; der eigenständige **SB-Kiosk (`/kiosk`)** ist gezielt für **15"–27"-Touchscreens** (Hochformat-Stele & Querformat-Terminal) optimiert.

> **Transparenter Hinweis zum Einsatzbereich:** OpenBon v0.5.0 ist als **Vereins- & Festkasse ohne zertifizierte Technische Sicherheitseinrichtung (TSE)** konzipiert. Alle Buchungen, Stornos, Bar-Erstattungen, X-/Z-Abschlüsse und Kassenbuchbewegungen werden cent-genau und revisionsnah protokolliert und als DATEV-EXTF (SKR03 / Windows-1252) sowie CSV-/ZIP-Archiv exportiert. Für dauerhaft gewerbliche Gastronomiebetriebe mit gesetzlicher TSE-Pflicht ist eine zertifizierte Hardware- oder Cloud-TSE erforderlich.

---

## 📸 Screenshots & Benutzeroberfläche

### 1. Stationsübersicht & Bonkasse / Thekenverkauf
| 🚀 Stationsauswahl & Schnellstart | 💳 Bonkasse / Theke (Schnellverkauf) |
| :---: | :---: |
| ![Stationsauswahl](public/docs/images/01_home_station_select.png) | ![Bonkasse Theke](public/docs/images/03a_pos_leer.png) |
| *Zentrale Kachelübersicht mit Direktzugriff auf Service, Theke, Küche, SB-Kiosk & Admin.* | *Schnellverkauf mit 1-Tap „Bar Passend“, Warengruppen, Wertmarken & Kassenlade.* |

---

### 2. Mobiles Kellnern, Tischplan & Kassiermodal (5"–13")
| 📱 Grafischer Tischplan (Service) | ✍️ Schnelle Bestellaufnahme am Handy | 💰 Mobil Kassieren & Tisch-Splitting |
| :---: | :---: | :---: |
| ![Tischplan](public/docs/images/04a_waiter_tischplan.png) | ![Bestellaufnahme](public/docs/images/05a_waiter_order_leer.png) | ![Mobiles Kassieren](public/docs/images/06a_waiter_payment_splitting.png) |
| *Tischstatus, Filter („Alle / Meine / Offen / Frei“) & Beträge in Echtzeit.* | *Varianten, Optionen mit Mengenstepper & Sonderwünsche per Fingertipp.* | *Teilabrechnungen, Rückpfand-Matrix, Trinkgeldrechner & Bar/Karte.* |

---

### 3. Küchen- & Ausschankmonitor (KDS) & Digitaler E-Bon
| 👨‍🍳 Küchen- & Ausschankmonitor (KDS) | 🧾 Digitaler E-Bon (QR & Web-NFC) |
| :---: | :---: |
| ![Küchenmonitor KDS](public/docs/images/08_kitchen_kds.png) | ![Digitaler E-Bon](public/docs/images/12_receipt_ebon.png) |
| *Tisch- & FIFO-Modus, Wartezeit-Ampel, Ausverkauft-Steuerung & KDS-Drucksteuerung.* | *Papierloser Bewirtungsbeleg am Gast-Smartphone via QR-Code, Web-NFC oder Webhosting-Brücke.* |

---

### 4. Admin-Leitstand, Warenwirtschaft & Personal-Abrechnung
| 👑 Admin-Dashboard & Live-Leitstand | 🍺 Warenwirtschaft & Schankmonitor | 💼 Personal & Schichtabrechnung |
| :---: | :---: | :---: |
| ![Admin Dashboard](public/docs/images/16_admin_dashboard.png) | ![Schankmonitor](public/docs/images/14_taps_flow_monitor.png) | ![Personal Kassensturz](public/docs/images/22_admin_settle.png) |
| *Live-Umsatz, offene Tische, 24h-Prognose & ressourcenschonende 5s-Systemmetriken.* | *Artikelbestand, geteilte Lagerposten/Rezepte, Fassmonitor & Bestellvorschlag in einem Hub.* | *Geführter Kassensturz, Trinkgeld-Pools & Live-Bedienungs-Umsätze.* |

---

## 💳 Unterstützte Kartenzahlung (4 Anbieter)

OpenBon konzentriert sich ab v0.5.0 vollständig auf die vier im deutschen Vereins- und Festbetrieb bewährten Anbieter:

1. **ZVT-over-IP (EC-Terminal im LAN/WLAN):** Direkte TCP-Anbindung (Standard-Port `20007`) an stationäre und mobile Terminals (Ingenico, Verifone, CCV) inklusive 04 0F Status-Parsing, Verbindungstest und **Kassenschnitt (`06 50`)** direkt aus den Einstellungen.
2. **SumUp:** App-to-App Deep-Link (`sumupmerchant://pay/1.0`) mit signierter Callback-Verifikation.
3. **Volksbank VR Pay:Me (SoftPOS):** App-to-App & separates Begleiter-Smartphone (`/pos/card-terminal`) ohne zusätzlichen Kartenleser.
4. **Sparkasse S-POS (SoftPOS):** Direkte App-to-App-Abwicklung (`spos://pay`) auf das Vereinskonto.

---

## 🚀 Schnellstart & Installation

### 1. Headless 1-Klick Komplettinstallation (Raspberry Pi & Linux)
```bash
curl -fsSL https://raw.githubusercontent.com/loe17/OpenBon/master/install-headless.sh | sudo bash
```
*Richtet automatisch Node.js, Avahi-mDNS (`http://openbon.local`), SQLite im WAL-Modus, Litestream-Replikation und den systemd-Hintergrunddienst ein.*

### 2. Windows (1-Klick Start)
Doppelklick auf die Datei:
```cmd
start.bat
```

### 3. Manueller Start & Entwicklung
```bash
# 1. Abhängigkeiten installieren
npm install

# 2. Datenbank synchronisieren & Demo-Stammdaten einspielen
npx prisma db push
node prisma/seed.js

# 3. Vollständige Prüfungen (TypeScript, Vitest auf isolierter prisma/test.db & ESLint)
npm test
npm run lint

# 4. Produktions-Build erstellen & Server starten
npm run build
NODE_ENV=production node server.js
```

---

## 💻 Hardware-Empfehlungen & Gerätegrößen

- **Bedienung, Bonkasse, Küche & Admin:** Vollständig bedienbar ab **5"-Smartphones (`360×640` Hochformat & `640×360` Querformat)** über **7"–11"-Tablets** bis **13"-Tablets/Laptops (`1280×800` / `1366×768`)** – ohne horizontales Überlaufen und mit touch-optimierten Zielen (`>= 48px`).
- **SB-Terminal (`/kiosk`):** Gezielt für **15"–27"-Touchscreens** (Hochformat-Stele `1080×1920` & Querformat-Theke `1920×1080`).

| Festgröße & Besucherzahl | Gleichzeitige Geräte | Empfohlener Hauptrechner | RAM & Speicher |
| :--- | :--- | :--- | :--- |
| **Kleines Fest** (bis ca. 500 Gäste) | Bis zu 5 Geräte | Mini-PC, älterer Laptop oder Raspberry Pi 4 | Mind. 4 GB RAM, 30 GB SSD frei |
| **Mittleres Vereinsfest** (500–2.500 Gäste) | 6 bis 20 Geräte | Intel N95/N100, Core i3/i5 oder Raspberry Pi 5 | Mind. 8 GB RAM, 60 GB SSD frei |
| **Großes Festzelt** (über 2.500 Gäste) | 20 bis 50+ Geräte | Desktop-PC oder leistungsstarker Mini-PC (i5/Ryzen 5+) | Mind. 16 GB RAM, 120 GB NVMe |

> **Praxistipp:** Den Hauptrechner immer per **LAN-Kabel** direkt an den Festzelt-Router anschließen; ein Laptop bringt über den Akku automatisch eine integrierte USV mit.

---

## 📱 Zentrale Stationen & Konsolidierte Admin-Navigation (11 Bereiche)

| Bereich | URL | Funktion |
| :--- | :--- | :--- |
| **🚀 Stationsauswahl & Setup** | `/` · `/setup` | Schnelleinstieg & 3-Schritte Erststart-Assistent |
| **📱 Bedienung (5"–13")** | `/waiter` · `/waiter/order` · `/waiter/payment` | Tischplan, Bestellaufnahme, Varianten/Optionen, Splitting & Rückpfand |
| **💳 Bonkasse / Theke** | `/pos` · `/pos/card-terminal` | Express-Verkauf, 1-Tap „Bar Passend“, Wertmarken, Kassenlade & SoftPOS-Begleiter |
| **👨‍🍳 Küchenmonitor (KDS)** | `/kitchen` | Tisch- & FIFO-Spalten, Wartezeit-Ampel, Ausverkauft-Steuerung & Verlauf |
| **🖥️ SB-Terminal (15"–27")** | `/kiosk` | Selbstbedienung mit Kartenzahlung und Abholnummer |
| **📲 Gast-QR & E-Bon** | `/guest/table/[nr]` · `/receipt/[code]` | Digitale Tisch-Speisekarte & papierloser Beleg |
| **💬 Team-Funk** | `/chat` | Echtzeit-Nachrichten & Eildurchsagen mit Signalton |
| **👑 Admin-Leitstand** | `/admin/dashboard` | Live-KPIs, offene Tische, 24h-Prognose & 5s-Metriken |
| **🍕 Artikel & Warenwirtschaft** | `/admin/products` · `/admin/inventory` | Speisekarte/PDF-Import sowie 4-Tab-Hub (Bestand, Lagerposten/Rezepte, Fässer, Bestellvorschlag) |
| **📊 Berichte, Kassenbuch & Abrechnung** | `/admin/reports` · `/admin/cashbook` · `/admin/settle` | X-/Z-Bon, Belegarchiv & 1-Klick-Bar-Erstattungen, Bar-Kassenbuch/Wertmarken, Schichtabrechnung |
| **📁 Exporte, Tischplan, Drucker, Geräte & System** | `/admin/fiscal` · `/admin/tables` · `/admin/printers` · `/admin/devices` · `/admin/settings` · `/admin/backup` | DATEV/Archiv, Touch-Tischplan, Spooler & Virtueller Monitor, Geräte/QR-Beitritt, 5 Settings-Reiter, VACUUM-Backup & Litestream Cold-Standby |

---

## 🛡️ Sicherheit, Buchhaltungs- & Ausfall-Härtung (v0.5.0)

- **Zentrale RBAC-Matrix & Fail-Closed-Auth:** Einheitliche Rollenmatrix (`ADMIN`, `POS_CASHIER`, `WAITER`, `KITCHEN`) für alle `/api/*`-Endpunkte und Admin-Routen; `__Host-openbon_session` Cookie + serverseitiger Session-Widerruf (`RevokedSession`).
- **PBKDF2-SHA512 PIN-Hashing & Brute-Force-Schutz:** Stations- & Kellner-PINs (6–12 Ziffern) mit 100.000 Runden, zufälligem Salt und persistenter Sperrlogik; Secrets und PINs werden niemals im Klartext ausgeliefert oder auf Bons gedruckt.
- **Socket.IO-Authentifizierung & Raum-Isolation:** JWT-Prüfung im Handshake; sensible Events (`admin:*`, `kds:*`, `device:*`) gehen nur an berechtigte Räume; Rate-Limiting gegen Event-Flooding.
- **SSRF- & Security-Header-Schutz:** Strikte Validierung von Drucker-IPs (inkl. Blockierung von `169.254.0.0/16` Link-Local/Cloud-Metadaten), CSRF-Origin-Prüfung, CSP-, X-Frame-Options- und Referrer-Policy-Header.
- **Exakte Cent-Buchhaltung:** Atomare Bar-Erstattungen mit Über-Erstattungsschutz (HTTP 409) und proportionaler MwSt-Aufteilung (19 % / 7 % / 0 %), pro-rata Rabattverteilung ohne Rundungsfehler, korrigiertes Bar-Soll ohne doppelten Rückpfandabzug und echte 24-Stunden-Auswertung für Nachtfeste.
- **Offline-First & Litestream Cold-Standby:** Service Worker + IndexedDB-Outbox mit streng chronologischem Replay und `PAUSED_AUTH`-Status bei abgelaufener Sitzung; atomare `VACUUM INTO`-Snapshots + Litestream WAL-Replikation auf USB/NAS/Ersatzgerät (statt fehleranfälligem Dual-Node-SQLite-HA).

---

## 📚 Dokumentation & Leitfäden

Im Verzeichnis [`docs/`](docs/) sowie direkt offline in der Anwendung unter `/admin/docs` stehen alle Handbücher bereit:

- 📖 **[`docs/ANLEITUNG.md`](docs/ANLEITUNG.md)** – Vollständige Bedienungsanleitung
- 💻 **[`docs/HARDWARE_EMPFEHLUNGEN.md`](docs/HARDWARE_EMPFEHLUNGEN.md)** – Hardware- & Kapazitätsplanung
- 🖨️ **[`docs/DRUCKER_SETUP.md`](docs/DRUCKER_SETUP.md)** – ESC/POS Netzwerkdrucker & Spooler
- 💾 **[`docs/AUSFALLSICHERHEIT_LITESTREAM.md`](docs/AUSFALLSICHERHEIT_LITESTREAM.md)** – Litestream Cold-Standby & Recovery
- 📱 **[`docs/OFFLINE_FIRST_GUIDE.md`](docs/OFFLINE_FIRST_GUIDE.md)** – Offline-Betrieb & Outbox im Festzelt
- 🌐 **[`docs/EBON_ONLINE_ANLEITUNG.md`](docs/EBON_ONLINE_ANLEITUNG.md)** – Webhosting-Brücke für digitale E-Bons & PDF-Karte
- 🆘 **[`docs/NOTFALL_RUNBOOK.md`](docs/NOTFALL_RUNBOOK.md)** – Stufenplan & Notbetrieb

---

## 📄 Lizenz

Dieses Projekt steht unter der [MIT License](LICENSE) – 100 % Open Source ohne Lizenzschlüssel oder Gerätelimits.
