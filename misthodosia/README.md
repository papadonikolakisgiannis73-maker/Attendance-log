# ΜΙΣΘΟΔΟΣΙΑ — εισαγωγή ωρών (browser)

Στατική σελίδα: διάλεξε JSON μήνα από το tablet + το `.xlsx` μισθοδοσίας → κατέβασμα ενημερωμένου Excel.

Live: https://papadonikolakisgiannis73-maker.github.io/Attendance-log/misthodosia/

## Αρχεία (δύο διαφορετικά)

1. **JSON μισθοδ.** από το tablet (`Μήνας` → `JSON μισθοδ.` → `parousiologio-month-….json` ή `le-jardin-month-….json`) — καθαρό JSON (`payroll-month-v1`), **όχι** zip.
2. **Excel ΜΙΣΘΟΔΟΣΙΑ** στον υπολογιστή — **ανοιχτό** `.xlsx` (χωρίς κωδικό). Εσωτερικά είναι zip· η σελίδα το ανοίγει με xlsx-populate/JSZip.

### Συχνό σφάλμα «Can't find end of central directory»

Αυτό βγαίνει από το JSZip όταν το «.xlsx» **δεν** είναι ανοιχτό zip. Συχνότερη αιτία στα πραγματικά αρχεία: το Excel είναι **κλειδωμένο με κωδικό** (μορφή OLE `EncryptedPackage`, magic `D0 CF 11 E0`) — το όνομα τελειώνει σε `.xlsx`, αλλά δεν είναι zip. Η σελίδα δεν μπορεί να το αποκρυπτογραφήσει στο browser.

**Τι να κάνεις:** άνοιξε το αρχείο στο Excel → βγάλε τον κωδικό → Αποθήκευση ως `.xlsx` χωρίς κωδικό → ξαναφόρτωσε στο βήμα 2.

Αντιστραμμένα αρχεία (JSON στο βήμα Excel) επίσης μπλοκάρονται με ελληνικό μήνυμα.

Η λογική αντιστοιχεί στο `payroll-import/import_hours.py` (κωδικός E0xx, `_IMPORT_META`, keep-manual / force).
