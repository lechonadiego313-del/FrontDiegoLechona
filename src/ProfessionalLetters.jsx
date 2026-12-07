import { useEffect, useState } from "react";

const money = (value) => new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", maximumFractionDigits: 0,
}).format(Number(value || 0));

const safe = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[character]);

function printLetter(html) {
  const popup = window.open("", "_blank");
  if (!popup) throw new Error("Permite ventanas emergentes para imprimir.");
  popup.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Carta laboral · Diego Lechona</title><style>
    @page { size: letter; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #17233d; background: #eef1f6; font-family: Arial, Helvetica, sans-serif; }
    .document { width: 216mm; min-height: 279mm; margin: 18px auto; padding: 18mm 20mm 16mm; background: #fff; box-shadow: 0 14px 40px rgba(18,35,64,.16); }
    .print-actions { margin: 16px auto 30px; text-align: center; }
    .print-actions button { padding: 11px 18px; color: #fff; background: #182c55; border: 0; border-radius: 7px; font-weight: 700; cursor: pointer; }
    .letterhead { display: grid; grid-template-columns: 34mm 1fr; gap: 8mm; align-items: center; padding-bottom: 7mm; border-bottom: 2px solid #182c55; }
    .letter-logo { width: 31mm; height: 31mm; object-fit: contain; }
    .letter-company { text-align: right; }
    .letter-company strong { display: block; color: #182c55; font-size: 18pt; letter-spacing: .6px; }
    .letter-company span { color: #d42bb1; font-size: 9pt; font-weight: 700; letter-spacing: 1.8px; text-transform: uppercase; }
    .letter-date { margin: 12mm 0 10mm; text-align: right; font-size: 10.5pt; }
    .letter-recipient { margin-bottom: 9mm; font-size: 10.5pt; line-height: 1.55; }
    .letter-title { margin: 0 0 10mm; color: #182c55; font-size: 14pt; letter-spacing: 1px; text-align: center; text-transform: uppercase; }
    .letter-body { min-height: 92mm; font-family: Georgia, 'Times New Roman', serif; font-size: 11.5pt; line-height: 1.85; text-align: justify; }
    .letter-body p { margin: 0 0 6mm; }
    .letter-signature { width: 75mm; margin-top: 17mm; font-size: 10.5pt; line-height: 1.45; }
    .signature-line { margin-bottom: 3mm; border-top: 1px solid #17233d; }
    .letter-footer { margin-top: 18mm; padding-top: 4mm; color: #667085; border-top: 1px solid #ccd3de; font-size: 8.5pt; text-align: center; }
    @media print { body { background: #fff; } .document { margin: 0; box-shadow: none; } .print-actions { display: none; } }
  </style></head><body><main class="document">${html}</main><p class="print-actions"><button onclick="window.print()">Imprimir o guardar como PDF</button></p></body></html>`);
  popup.document.close();
}

export default function ProfessionalLetters({ api, employees, run }) {
  const kinds = ["Certificación laboral", "Llamado de atención", "Aviso de vacaciones", "Autorización de permiso"];
  const [rows, setRows] = useState([]);
  const [form, setForm] = useState({ employeeId: employees[0]?.id || "", kind: kinds[0], detail: "" });
  const loadRows = async () => {
    const result = await run(() => api("/payroll/letters"), "", false);
    if (result) setRows(result);
  };
  useEffect(() => { loadRows(); }, []);

  const generate = async () => {
    const letter = await run(() => api("/payroll/letters", { method: "POST", body: JSON.stringify(form) }), "Carta registrada.", false);
    if (!letter) return;
    const employee = letter.employee;
    const detail = safe(form.detail.trim());
    const name = safe(employee.name);
    const document = safe(employee.document);
    const issueDate = new Date().toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" });
    const hireDate = employee.hireDate
      ? new Date(`${employee.hireDate}T12:00:00`).toLocaleDateString("es-CO", { day: "numeric", month: "long", year: "numeric" })
      : "la fecha registrada en su contrato";
    let recipient = "A QUIEN PUEDA INTERESAR";
    let paragraphs;

    if (form.kind === kinds[0]) {
      paragraphs = `<p>Por medio de la presente, <strong>DIEGO LECHONA</strong> certifica que <strong>${name}</strong>, identificado(a) con cédula de ciudadanía No. <strong>${document}</strong>, ${employee.active ? "se encuentra vinculado(a)" : "estuvo vinculado(a)"} laboralmente con nuestra empresa desde el <strong>${hireDate}</strong>, desempeñando el cargo de <strong>${safe(employee.position || "cargo registrado")}</strong>.</p><p>La remuneración mensual correspondiente al cargo es de <strong>${safe(money(employee.salary))}</strong>.</p>${detail ? `<p>${detail}</p>` : ""}<p>La presente certificación se expide a solicitud del interesado(a) para los fines que estime convenientes.</p>`;
    } else if (form.kind === kinds[1]) {
      recipient = `SEÑOR(A)<br><strong>${name}</strong><br>C.C. ${document}`;
      paragraphs = `<p>Por medio de la presente se deja constancia de un llamado de atención relacionado con la siguiente situación:</p><p><strong>${detail || "Detalle pendiente de registrar."}</strong></p><p>Le solicitamos adoptar las medidas necesarias para corregir esta conducta y dar cumplimiento a sus responsabilidades, al reglamento interno de trabajo y a los procedimientos establecidos por la empresa.</p>`;
    } else if (form.kind === kinds[2]) {
      recipient = `SEÑOR(A)<br><strong>${name}</strong><br>C.C. ${document}`;
      paragraphs = `<p>Nos permitimos informarle que el periodo de vacaciones autorizado corresponde a:</p><p><strong>${detail || "Periodo pendiente de registrar."}</strong></p><p>Agradecemos coordinar oportunamente la entrega de sus responsabilidades antes del inicio del periodo indicado.</p>`;
    } else {
      recipient = `SEÑOR(A)<br><strong>${name}</strong><br>C.C. ${document}`;
      paragraphs = `<p>Por medio de la presente, DIEGO LECHONA autoriza el permiso solicitado en los siguientes términos:</p><p><strong>${detail || "Condiciones pendientes de registrar."}</strong></p><p>El empleado deberá retomar sus funciones conforme a las condiciones y horarios aquí autorizados.</p>`;
    }

    printLetter(`<header class="letterhead"><img class="letter-logo" src="${window.location.origin}/diego-lechona-logo.png" alt="Diego Lechona"><div class="letter-company"><strong>DIEGO LECHONA</strong><span>Documento laboral</span></div></header><p class="letter-date">Medellín, ${issueDate}</p><div class="letter-recipient">${recipient}</div><h1 class="letter-title">${safe(form.kind)}</h1><section class="letter-body">${paragraphs}<p>Cordialmente,</p></section><section class="letter-signature"><div class="signature-line"></div><strong>REPRESENTANTE LEGAL</strong><br>DIEGO LECHONA</section><footer class="letter-footer">DIEGO LECHONA · Documento generado desde el sistema de gestión</footer>`);
    loadRows();
  };

  return <><section className="card"><div className="card-header"><div><span className="eyebrow">DOCUMENTOS LABORALES</span><h2>Cartas laborales</h2><p>El documento toma automáticamente los datos vigentes de la ficha del empleado.</p></div></div><div className="form-grid"><label>Empleado<select value={form.employeeId} onChange={(event) => setForm({ ...form, employeeId: event.target.value })}>{employees.map((employee) => <option key={employee.id} value={employee.id}>{employee.name} · {employee.document}</option>)}</select></label><label>Tipo de documento<select value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>{kinds.map((kind) => <option key={kind}>{kind}</option>)}</select></label><label className="wide-field">Detalle adicional<textarea rows="4" maxLength="5000" value={form.detail} onChange={(event) => setForm({ ...form, detail: event.target.value })} placeholder={form.kind === kinds[0] ? "Opcional: finalidad o información adicional" : "Describe fechas, motivo o condiciones del documento"} /></label><button disabled={!form.employeeId} className="primary" onClick={generate}>Generar carta e imprimir</button></div></section><section className="card"><h3>Cartas emitidas</h3><div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Empleado</th><th>Tipo</th></tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row.id}><td>{row.issuedOn}</td><td>{row.employee?.name}</td><td>{row.kind}</td></tr>) : <tr><td colSpan="3">Ninguna aún.</td></tr>}</tbody></table></div></section></>;
}
