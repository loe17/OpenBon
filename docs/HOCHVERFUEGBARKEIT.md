# OpenBon – Ausfallsicherheit & Cold-Standby (Litestream)

Ab **OpenBon v0.5.0** wurde das experimentelle Dual-Node-SQLite-HA bewusst durch ein **robustes, konsistentes Cold-Standby-Konzept mit Litestream + Offline-First-PWA** ersetzt. Dadurch wird Split-Brain vollständig ausgeschlossen und es werden lückenlos alle Tabellen (Bestellungen, Positionen, Zahlungen, Kassenbuch, Stammdaten) repliziert.

---

## 1. Architektur der Ausfallsicherheit

1. **Hauptserver (SQLite im WAL-Modus mit `PRAGMA synchronous = FULL`):**
   - Schreibt alle Buchungen transaktionssicher in `prisma/dev.db`.
   - Erstellt im konfigurierten Intervall konsistente Online-Snapshots via `VACUUM INTO` (`/admin/backup`).
2. **Kontinuierliche WAL-Replikation per Litestream:**
   - Spiegelt jede Änderung im Sekundentakt (RPO < 1 Sekunde) auf einen angeschlossenen USB-Stick, ein NAS oder einen zweiten Rechner im Netzwerk.
   - Konfiguration und Wiederherstellungsskripte sind im Detail in [`AUSFALLSICHERHEIT_LITESTREAM.md`](AUSFALLSICHERHEIT_LITESTREAM.md) beschrieben.
3. **Offline-First Client-Outbox auf allen Geräten:**
   - Bei kurzzeitigem WLAN-Ausfall oder während eines Server-Neustarts speichern Kassen und Kellner-Smartphones Bestellungen und Zahlungen in der lokalen IndexedDB-Outbox und synchronisieren sie nach Wiederverbindung chronologisch mit Idempotenz-Schlüsseln (keine Doppelbons).

---

## 2. Wiederherstellung im Ernstfall (< 2 Minuten)

1. Hauptserver bei Hardwaredefekt abschalten (kein Parallelbetrieb mit zwei Schreibservern).
2. USB-Stick am Ersatzrechner einstecken (oder NAS-Pfad einbinden) und Wiederherstellung ausführen:
   ```bash
   ./scripts/litestream-restore.sh
   ```
3. OpenBon auf dem Ersatzrechner starten (`node server.js` bzw. `start.bat`) – alle verbundenen Stationen synchronisieren ihre lokale Outbox automatisch.
