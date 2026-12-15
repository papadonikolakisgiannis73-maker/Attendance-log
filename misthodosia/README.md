# ΜΙΣΘΟΔΟΣΙΑ — εισαγωγή ωρών (browser)

Στατική σελίδα: διάλεξε JSON μήνα από το tablet + το `.xlsx` μισθοδοσίας → κατέβασμα ενημερωμένου Excel.

Live: https://papadonikolakisgiannis73-maker.github.io/Attendance-log/misthodosia/

## Αρχεία (δύο διαφορετικά)

1. **JSON μισθοδ.** από το tablet (`Μήνας` → `JSON μισθοδ.` → `parousiologio-month-….json` ή `le-jardin-month-….json`) — καθαρό JSON (`payroll-month-v1`), **όχι** zip.
2. **Excel ΜΙΣΘΟΔΟΣΙΑ** στον υπολογιστή (`.xlsx`) — αυτό είναι zip εσωτερικά· η σελίδα το ανοίγει με xlsx-populate/JSZip.

Αν βάλεις το JSON στο βήμα του Excel (ή το αντίστροφο), εμφανίζεται μήνυμα στα ελληνικά αντί για το αγγλικό «Can't find end of central directory».

Η λογική αντιστοιχεί στο `payroll-import/import_hours.py` (κωδικός E0xx, `_IMPORT_META`, keep-manual / force).
