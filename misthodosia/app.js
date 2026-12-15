(function () {
  "use strict";

  const jsonFile = document.getElementById("json-file");
  const jsonPaste = document.getElementById("json-paste");
  const xlsxFile = document.getElementById("xlsx-file");
  const xlsxName = document.getElementById("xlsx-name");
  const forceEl = document.getElementById("force");
  const btnGo = document.getElementById("btn-go");
  const statusEl = document.getElementById("status");
  const reportEl = document.getElementById("report");

  let exportText = "";
  let exportFilename = "";
  let xlsxBuffer = null;
  let xlsxOrigName = "";

  function setStatus(msg, kind) {
    statusEl.textContent = msg || "";
    statusEl.className = "status" + (kind ? " " + kind : "");
  }

  function refreshReady() {
    const hasExport = !!(exportText && exportText.trim());
    const hasXlsx = !!xlsxBuffer;
    btnGo.disabled = !(hasExport && hasXlsx);
  }

  function looksLikeZipMagic(buf) {
    if (!buf || buf.byteLength < 4) return false;
    const u8 = new Uint8Array(buf);
    // PK\x03\x04 (local file) or PK\x05\x06 (empty zip) — .xlsx is a zip
    return u8[0] === 0x50 && u8[1] === 0x4b && (u8[2] === 0x03 || u8[2] === 0x05);
  }

  function looksLikeJsonText(text) {
    const t = String(text || "").replace(/^\uFEFF/, "").trim();
    return t.startsWith("{") || t.startsWith("[");
  }

  function rejectWrongJsonFile(file, text) {
    const name = (file && file.name) || "";
    const lower = name.toLowerCase();
    if (/\.xlsx?$/i.test(lower) || /\.ods$/i.test(lower) || /\.zip$/i.test(lower)) {
      throw new Error(
        "Αυτό φαίνεται Excel/ZIP, όχι JSON μισθοδ. Βάλε το εδώ μόνο το αρχείο από «JSON μισθοδ.» στο tablet (.json). Το Excel μισθοδοσίας μπαίνει στο βήμα 2."
      );
    }
    const sample = String(text || "").slice(0, 64);
    if (/^PK[\x03\x05\x07]/.test(sample)) {
      throw new Error(
        "Διάλεξες αρχείο Excel/ZIP στο βήμα JSON. Χρειάζεται το .json από το tablet («JSON μισθοδ.»)."
      );
    }
    if (!looksLikeJsonText(text) && !/\.csv$/i.test(lower) && !String(text || "").includes(";")) {
      // Soft check: allow CSV; otherwise warn early if clearly not JSON/CSV
      const head = String(text || "").replace(/^\uFEFF/, "").trim().slice(0, 80);
      if (head && !head.includes("Κωδικός") && !head.includes("{") && !head.includes("[")) {
        throw new Error(
          "Το αρχείο δεν μοιάζει με JSON μισθοδ. Από το tablet: Μήνας → «JSON μισθοδ.» (.json), μετά φόρτωσέ το εδώ."
        );
      }
    }
  }

  function rejectWrongXlsxFile(file, buf) {
    const name = (file && file.name) || "";
    const lower = name.toLowerCase();
    if (/\.json$/i.test(lower) || /\.csv$/i.test(lower) || /\.txt$/i.test(lower)) {
      throw new Error(
        "Αυτό είναι JSON/κείμενο από το tablet — όχι το Excel μισθοδοσίας. Στο βήμα 1 βάλε το .json· εδώ βάλε το αρχείο ΜΙΣΘΟΔΟΣΙΑ (.xlsx) από τον υπολογιστή σου."
      );
    }
    if (!looksLikeZipMagic(buf)) {
      // Peek as text: JSON often put in the Excel slot by mistake
      const u8 = new Uint8Array(buf || new ArrayBuffer(0));
      let head = "";
      try {
        head = new TextDecoder("utf-8").decode(u8.slice(0, Math.min(120, u8.length)));
      } catch (_) {
        head = "";
      }
      head = head.replace(/^\uFEFF/, "").trim();
      if (head.startsWith("{") || head.startsWith("[")) {
        throw new Error(
          "Βάλε το JSON στο βήμα 1, όχι εδώ. Εδώ χρειάζεται το Excel ΜΙΣΘΟΔΟΣΙΑ (.xlsx)."
        );
      }
      throw new Error(
        "Το αρχείο δεν είναι έγκυρο Excel (.xlsx). Διάλεξε το ΜΙΣΘΟΔΟΣΙΑ ….xlsx από τον υπολογιστή σου (όχι το JSON του tablet)."
      );
    }
  }

  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Αποτυχία ανάγνωσης αρχείου."));
      reader.readAsText(file, "UTF-8");
    });
  }

  function readFileAsArrayBuffer(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Αποτυχία ανάγνωσης Excel."));
      reader.readAsArrayBuffer(file);
    });
  }

  function friendlyImportError(err) {
    const msg = String((err && err.message) || err || "");
    if (
      /central directory|is this a zip|JSZip|Corrupt zip|Can't find end/i.test(msg)
    ) {
      return "Το αρχείο στο βήμα 2 δεν είναι Excel (.xlsx). Συχνά μπαίνει κατά λάθος το JSON του tablet — βάλε το .json στο βήμα 1 και το ΜΙΣΘΟΔΟΣΙΑ.xlsx εδώ.";
    }
    return msg || "Κάτι πήγε στραβά";
  }

  function downloadBuffer(buf, filename) {
    const blob = new Blob([buf], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function formatReport(report) {
    const lines = [];
    lines.push(`Μήνας: ${report.month} · φύλλο ${report.sheetName}`);
    lines.push(`Γράφτηκαν κελιά: ${report.written}`);
    lines.push(`Αντιστοιχίστηκαν: ${report.matched.length}`);
    for (const m of report.matched.slice(0, 25)) {
      lines.push(`  ${m.code} ${m.name} → ${m.dept} στήλη ${m.col}`);
    }
    if (report.matched.length > 25) {
      lines.push(`  … +${report.matched.length - 25}`);
    }
    if (report.unmatched.length) {
      lines.push("ΔΕΝ βρέθηκαν στον ΚΑΤΑΛΟΓΟ:");
      for (const u of report.unmatched) {
        lines.push(`  id=${u.id || "—"} ${u.short || ""} ${u.name || ""}`);
      }
    }
    if (report.skipped_locked.length) {
      lines.push(
        `Κλειδωμένα (χειροκίνητα) που κρατήθηκαν: ${report.skipped_locked.length}`
      );
    }
    if (report.overflow_dept.length) {
      lines.push("Ενεργοί χωρίς θέση στο τμήμα:");
      for (const o of report.overflow_dept) {
        lines.push(`  ${o.code} ${o.name} (${o.dept})`);
      }
    }
    return lines.join("\n");
  }

  jsonFile.addEventListener("change", async () => {
    const file = jsonFile.files && jsonFile.files[0];
    if (!file) return;
    try {
      const text = await readFileAsText(file);
      rejectWrongJsonFile(file, text);
      exportText = text;
      exportFilename = file.name;
      jsonPaste.value = "";
      setStatus(`JSON: ${file.name}`, "ok");
      reportEl.hidden = true;
    } catch (e) {
      exportText = "";
      exportFilename = "";
      jsonFile.value = "";
      setStatus(e.message || "Σφάλμα JSON", "err");
    }
    refreshReady();
  });

  jsonPaste.addEventListener("input", () => {
    const t = jsonPaste.value.trim();
    if (t) {
      exportText = t;
      exportFilename = "paste.json";
      jsonFile.value = "";
      setStatus("JSON από επικόλληση", "ok");
      reportEl.hidden = true;
    } else if (!(jsonFile.files && jsonFile.files[0])) {
      exportText = "";
      exportFilename = "";
    }
    refreshReady();
  });

  xlsxFile.addEventListener("change", async () => {
    const file = xlsxFile.files && xlsxFile.files[0];
    if (!file) {
      xlsxBuffer = null;
      xlsxOrigName = "";
      xlsxName.hidden = true;
      refreshReady();
      return;
    }
    try {
      const buf = await readFileAsArrayBuffer(file);
      rejectWrongXlsxFile(file, buf);
      xlsxBuffer = buf;
      xlsxOrigName = file.name;
      xlsxName.hidden = false;
      xlsxName.textContent = "Έτοιμο: " + file.name;
      setStatus("Excel έτοιμο", "ok");
      reportEl.hidden = true;
    } catch (e) {
      xlsxBuffer = null;
      xlsxOrigName = "";
      xlsxName.hidden = true;
      xlsxFile.value = "";
      setStatus(e.message || "Σφάλμα Excel", "err");
    }
    refreshReady();
  });

  btnGo.addEventListener("click", async () => {
    if (btnGo.disabled) return;
    btnGo.disabled = true;
    setStatus("Επεξεργασία… περίμενε λίγο", "");
    reportEl.hidden = true;
    try {
      if (!looksLikeZipMagic(xlsxBuffer)) {
        throw new Error(
          "Το αρχείο στο βήμα 2 δεν είναι Excel (.xlsx). Βάλε το ΜΙΣΘΟΔΟΣΙΑ.xlsx — όχι το JSON του tablet."
        );
      }
      const result = await MisthodosiaImport.runImport({
        xlsxBuffer,
        exportText,
        exportFilename,
        force: forceEl.checked,
      });
      const outName = xlsxOrigName
        ? xlsxOrigName.replace(/\.xlsx$/i, "") + "-με-ώρες.xlsx"
        : result.outName;
      downloadBuffer(result.outBuf, outName);
      setStatus(
        `Έτοιμο — κατέβηκε το αρχείο (${result.report.written} κελιά).`,
        "ok"
      );
      reportEl.hidden = false;
      reportEl.textContent = formatReport(result.report);
    } catch (e) {
      console.error(e);
      setStatus(friendlyImportError(e), "err");
    } finally {
      refreshReady();
    }
  });

  refreshReady();
})();
