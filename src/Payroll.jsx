import { useEffect, useMemo, useState } from "react";
import { requestConfirm } from "./ConfirmDialog.jsx";
import ProfessionalLetters from "./ProfessionalLetters.jsx";
import PayrollPeopleList from "./PayrollPeopleList.jsx";
import { BiometricAdmin, FaceReader } from "./PayrollBiometrics.jsx";

const today = () => new Date().toISOString().slice(0, 10);
const monthStart = () => `${today().slice(0, 7)}-01`;
const monthEnd = () => { const [y, m] = today().split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const money = (value) => new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(Number(value || 0));
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const hours = (value) => value == null ? "—" : `${Math.floor(value)} h ${String(Math.round(value % 1 * 60)).padStart(2, "0")} min`;
const TYPES = { E: "Entrada", SA: "Salida a almuerzo", EA: "Entrada de almuerzo", S: "Salida del turno" };
const SECTIONS = [
  ["mark", "Marcar"], ["biometric-admin", "Biometría"], ["attendance", "Asistencia"], ["people", "Personal"],
  ["deductions", "Consumos y préstamos"], ["calculate", "Nómina"],
  ["letters", "Cartas"], ["settings", "Ajustes"],
];
const emptyEmployee = { document: "", name: "", phone: "", position: "", hireDate: "", shiftStart: "", salary: "", transportAllowance: true, active: true };

function Printable({ html, documentClass = "" }) {
  const win = window.open("", "_blank");
  if (!win) throw new Error("Permite ventanas emergentes para imprimir.");
  win.document.write(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Diego Lechona</title><style>
    @page { size: letter; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #17233d; background: #eef1f6; font-family: Arial, Helvetica, sans-serif; }
    .document { width: 216mm; min-height: 279mm; margin: 18px auto; padding: 18mm 20mm 16mm; background: #fff; box-shadow: 0 14px 40px rgba(18,35,64,.16); }
    table { width: 100%; border-collapse: collapse; }
    td, th { padding: 7px; border: 1px solid #bac3d1; }
    th { color: #fff; background: #182c55; }
    .right { text-align: right; }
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
    @media print {
      body { background: #fff; }
      .document { margin: 0; box-shadow: none; }
      .print-actions { display: none; }
    }
  </style></head><body><main class="document ${documentClass}">${html}</main><p class="print-actions"><button onclick="window.print()">Imprimir o guardar como PDF</button></p></body></html>`);
  win.document.close();
}

export default function Payroll({ api, sectionIds, setError, setNotice }) {
  const sections = SECTIONS.filter(([id]) => sectionIds.includes(id));
  const [selectedTab, setTab] = useState("");
  const tab = sectionIds.includes(selectedTab) ? selectedTab : sections[0]?.[0];
  const [data, setData] = useState({ employees: [], settings: {} });
  const [loading, setLoading] = useState(true);
  const load = async () => { setLoading(true); try { setData(await api("/payroll")); } catch (e) { setError(e.message); } finally { setLoading(false); } };
  useEffect(() => { load(); }, []);
  const run = async (operation, message, reload = true) => { setError(""); try { const result = await operation(); if (message) setNotice(message); if (reload) await load(); return result; } catch (e) { setError(e.message); return null; } };
  if (!tab) return null;
  if (loading) return <section className="card"><p>Cargando nómina…</p></section>;
  return <div className="payroll-module"><nav className="tabs no-print" aria-label="Secciones de nómina">
    {sections.map(([id, label]) => <button key={id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}>{label}</button>)}
    </nav>
    {tab === "mark" && <Mark api={api} />}
    {tab === "biometric-admin" && <BiometricAdmin api={api} />}
    {tab === "attendance" && <AttendanceWithReason api={api} employees={data.employees} run={run} />}
    {tab === "people" && <PayrollPeopleList employees={data.employees} />}
    {tab === "deductions" && <Deductions api={api} employees={data.employees} run={run} />}
    {tab === "calculate" && <Liquidation api={api} />}
    {tab === "letters" && <ProfessionalLetters api={api} employees={data.employees} run={run} />}
    {tab === "settings" && <Settings initial={data.settings} run={run} api={api} />}
  </div>;
}

function AttendanceWithReason({ api, employees, run }) {
  const [filters, setFilters] = useState({ employeeId: "", from: monthStart(), to: today() });
  const [marks, setMarks] = useState([]);
  const [manual, setManual] = useState({ employeeId: employees[0]?.id || "", type: "E", markedAt: "", reason: "" });
  const search = async () => { const rows = await run(() => api(`/payroll/attendance?${new URLSearchParams(filters)}`), "", false); if (rows) setMarks(rows); };
  useEffect(() => { search(); }, []);
  const remove = async (mark) => {
    const reason = window.prompt("Motivo de la corrección (5 a 500 caracteres):")?.trim();
    if (!reason || reason.length < 5 || reason.length > 500) return;
    if (!await requestConfirm({ title: "Anular marcación", message: "Se retirará la marcación del historial y quedará registrada en auditoría." })) return;
    const result = await run(async () => {
      await api(`/payroll/attendance/${mark.id}`, { method: "DELETE", body: JSON.stringify({ reason }) });
      return true;
    }, "Marcación anulada.", false);
    if (result) await search();
  };
  return <><section className="card"><h2>Historial de asistencia</h2><div className="form-grid payroll-filters"><label>Persona<select value={filters.employeeId} onChange={(e) => setFilters({ ...filters, employeeId: e.target.value })}><option value="">Todas</option>{employees.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Desde<input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label><label>Hasta<input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label><button className="primary" onClick={search}>Ver</button></div></section>
    <section className="card"><h3>Marcación manual excepcional</h3><div className="form-grid"><label>Persona<select value={manual.employeeId} onChange={(e) => setManual({ ...manual, employeeId: e.target.value })}>{employees.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Tipo<select value={manual.type} onChange={(e) => setManual({ ...manual, type: e.target.value })}>{Object.entries(TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><label>Fecha y hora<input type="datetime-local" value={manual.markedAt} onChange={(e) => setManual({ ...manual, markedAt: e.target.value })} /></label><label>Motivo<input value={manual.reason} minLength="5" maxLength="500" onChange={(e) => setManual({ ...manual, reason: e.target.value })} /></label><button onClick={async () => { if (await run(() => api("/payroll/attendance", { method: "POST", body: JSON.stringify(manual) }), "Marcación manual registrada.", false)) { setManual({ ...manual, markedAt: "", reason: "" }); search(); } }}>Registrar</button></div></section>
    <section className="card"><div className="table-wrap"><table><thead><tr><th>Fecha y hora</th><th>Persona</th><th>Tipo</th><th>Método / motivo</th><th>Corrección</th></tr></thead><tbody>{marks.length ? marks.map((mark) => <tr key={mark.id}><td>{new Date(mark.markedAt).toLocaleString("es-CO")}</td><td>{mark.employee?.name}</td><td>{TYPES[mark.type]}</td><td>{mark.manual ? `Manual: ${mark.manualReason}` : mark.method === "facial" ? "Facial" : "Cédula"}</td><td><button className="danger-button" onClick={() => remove(mark)}>Anular</button></td></tr>) : <tr><td colSpan="5">Sin registros.</td></tr>}</tbody></table></div></section></>;
}

function Mark({ api }) {
  const [mode, setMode] = useState("face");
  const [document, setDocument] = useState("");
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);

  async function mark(type) {
    setSaving(true);
    setFeedback(null);
    const submit = (confirmWarning) => api("/payroll/mark", {
      method: "POST",
      body: JSON.stringify({ document: document.trim(), type, confirmWarning }),
    });
    try {
      const response = await submit(false).catch(async (error) => {
        if (error.code !== "CONFIRM_MARK") throw error;
        const confirmed = await requestConfirm({ title: "Confirmar marcación", message: error.message });
        return confirmed ? submit(true) : null;
      });
      if (response) {
        const time = new Date(response.mark.markedAt).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" });
        setFeedback({ text: `${TYPES[type]} registrada a las ${time}.` });
      }
    } catch (error) {
      setFeedback({ error: true, text: error.message });
    } finally {
      setSaving(false);
    }
  }

  if (mode === "face") return <><div className="actions no-print"><button className="primary">Lector facial</button><button onClick={() => setMode("document")}>Usar cédula</button></div><FaceReader api={api} /></>;
  return (<>
    <div className="actions no-print"><button onClick={() => setMode("face")}>Lector facial</button><button className="primary">Usar cédula</button></div>
    <section className="card">
      <div className="card-header"><div><span className="eyebrow">AUTOSERVICIO</span><h2>Registrar asistencia</h2></div></div>
      <label>Cédula
        <input inputMode="numeric" value={document} disabled={saving} onChange={(event) => {
          setDocument(event.target.value);
          setFeedback(null);
        }} placeholder="Ej: 1020304050" />
      </label>
      <p className="message">{document.trim() ? "Elige la marcación." : "Escribe tu cédula para empezar."}</p>
      <div className="payroll-mark-grid">
        {Object.entries(TYPES).map(([type, label]) => (
          <button key={type} disabled={saving || !document.trim()} onClick={() => mark(type)}>{label}</button>
        ))}
      </div>
      {feedback && <div className={`message ${feedback.error ? "error" : "success"}`} role={feedback.error ? "alert" : "status"}>{feedback.text}</div>}
    </section></>
  );
}

function Attendance({ api, employees, run }) { const [filters, setFilters] = useState({ employeeId: "", from: monthStart(), to: today() }); const [marks, setMarks] = useState([]); const [manual, setManual] = useState({ employeeId: employees[0]?.id || "", type: "E", markedAt: "", reason: "" }); const search = async () => { const q = new URLSearchParams(filters); const rows = await run(() => api(`/payroll/attendance?${q}`), "", false); if (rows) setMarks(rows); }; useEffect(() => { search(); }, []);
  const grouped = useMemo(() => { const map = {}; marks.forEach((mark) => { const key = `${mark.employeeId}:${mark.markedAt.slice(0,10)}`; (map[key] ||= { date: mark.markedAt.slice(0,10), employee: mark.employee, marks: {} }).marks[mark.type] ||= mark; }); return Object.values(map); }, [marks]);
  return <><section className="card"><h2>Historial y alertas</h2><div className="form-grid payroll-filters"><label>Persona<select value={filters.employeeId} onChange={(e) => setFilters({ ...filters, employeeId: e.target.value })}><option value="">Todas</option>{employees.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Desde<input type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} /></label><label>Hasta<input type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} /></label><button className="primary" onClick={search}>Ver</button></div></section><section className="card"><h3>Agregar marcación manual</h3><div className="form-grid payroll-filters"><label>Persona<select value={manual.employeeId} onChange={(e) => setManual({ ...manual, employeeId: e.target.value })}>{employees.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</select></label><label>Tipo<select value={manual.type} onChange={(e) => setManual({ ...manual, type: e.target.value })}>{Object.entries(TYPES).map(([k,v]) => <option key={k} value={k}>{v}</option>)}</select></label><label>Fecha y hora<input type="datetime-local" value={manual.markedAt} onChange={(e) => setManual({ ...manual, markedAt: e.target.value })} /></label><button onClick={async () => { if (await run(() => api("/payroll/attendance", { method: "POST", body: JSON.stringify(manual) }), "Marcación agregada.", false)) search(); }}>Agregar</button></div></section><section className="card"><div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Persona</th>{Object.values(TYPES).map((x) => <th key={x}>{x}</th>)}</tr></thead><tbody>{grouped.length ? grouped.map((day) => <tr key={`${day.employee.id}:${day.date}`}><td>{day.date}</td><td>{day.employee.name}</td>{Object.keys(TYPES).map((type) => <td key={type}>{day.marks[type] ? <>{new Date(day.marks[type].markedAt).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit" })} <button className="danger-button" onClick={async () => { if (await requestConfirm({ title: "Eliminar marcación", message: "La marcación se eliminará de forma permanente." })) { await run(() => api(`/payroll/attendance/${day.marks[type].id}`, { method: "DELETE" }), "Marcación eliminada.", false); search(); } }}>Borrar</button></> : "—"}</td>)}</tr>) : <tr><td colSpan="6">Sin registros en este rango.</td></tr>}</tbody></table></div></section></>;
}

function People({ employees, api, run }) { const [editing, setEditing] = useState(null); const [form, setForm] = useState(emptyEmployee); const edit = (row) => { setEditing(row); setForm({ ...row, salary: Number(row.salary) }); }; const save = async (e) => { e.preventDefault(); const isExisting = Boolean(editing?.id); const url = isExisting ? `/payroll/employees/${editing.id}` : "/payroll/employees"; if (await run(() => api(url, { method: isExisting ? "PUT" : "POST", body: JSON.stringify(form) }), "Persona guardada.")) { setEditing(null); setForm(emptyEmployee); } };
  return <><section className="card"><div className="card-header"><div><h2>Personal</h2><p>Los cambios quedan registrados en el historial laboral.</p></div><button className="primary" onClick={() => { setEditing({}); setForm(emptyEmployee); }}>Agregar persona</button></div>{editing && <form className="form-grid payroll-person-form" onSubmit={save}>{[["name","Nombre completo"],["document","Cédula"],["phone","Celular (con 57)"],["position","Cargo"]].map(([key,label]) => <label key={key}>{label}<input required={key === "name" || key === "document"} disabled={Boolean(editing.id) && key === "document"} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}<label>Fecha de ingreso<input type="date" value={form.hireDate || ""} onChange={(e) => setForm({ ...form, hireDate: e.target.value })} /></label><label>Hora de turno<input type="time" value={form.shiftStart || ""} onChange={(e) => setForm({ ...form, shiftStart: e.target.value })} /></label><label>Sueldo base mensual<input required min="1" type="number" value={form.salary} onChange={(e) => setForm({ ...form, salary: e.target.value })} /></label><label>Auxilio de transporte<select value={String(form.transportAllowance)} onChange={(e) => setForm({ ...form, transportAllowance: e.target.value === "true" })}><option value="true">Sí aplica</option><option value="false">No aplica</option></select></label><label>Estado<select value={String(form.active)} onChange={(e) => setForm({ ...form, active: e.target.value === "true" })}><option value="true">Activo</option><option value="false">Inactivo</option></select></label><div className="actions"><button type="button" onClick={() => setEditing(null)}>Cancelar</button><button className="primary">Guardar</button></div></form>}</section><section className="card"><div className="table-wrap"><table><thead><tr><th>Nombre</th><th>Cédula</th><th>Cargo</th><th>Sueldo</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{employees.length ? employees.map((row) => <tr key={row.id}><td>{row.name}</td><td>{row.document}</td><td>{row.position || "—"}</td><td>{money(row.salary)}</td><td><span className={`tag ${row.active ? "good" : "bad"}`}>{row.active ? "Activo" : "Inactivo"}</span></td><td><button onClick={() => edit(row)}>Editar</button> <details><summary>Historial</summary>{row.history?.length ? row.history.slice().reverse().map((h,i) => <p key={i}><small>{new Date(h.at).toLocaleString("es-CO")} · {h.by}</small><br />{h.text}</p>) : <p>Sin cambios.</p>}</details></td></tr>) : <tr><td colSpan="6">Aún no hay personal.</td></tr>}</tbody></table></div></section></>;
}

function Deductions({ api, employees, run }) { const [rows, setRows] = useState([]); const [form, setForm] = useState({ employeeId: employees[0]?.id || "", kind: "Consumo", amount: "", date: today(), description: "" }); const loadRows = async () => { const result = await run(() => api("/payroll/deductions"), "", false); if (result) setRows(result); }; useEffect(() => { loadRows(); }, []); return <><section className="card"><h2>Consumos y préstamos</h2><div className="form-grid"><label>Persona<select value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>{employees.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label><label>Tipo<select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>{["Consumo","Préstamo","Adelanto"].map((x) => <option key={x}>{x}</option>)}</select></label><label>Valor<input type="number" min="1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label><label>Fecha<input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label><label>Detalle<input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label><button className="primary" onClick={async () => { if (await run(() => api("/payroll/deductions", { method: "POST", body: JSON.stringify(form) }), "Registro creado.", false)) { setForm({ ...form, amount: "", description: "" }); loadRows(); } }}>Registrar</button></div></section><section className="card"><div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Persona</th><th>Tipo</th><th>Detalle</th><th>Valor</th><th></th></tr></thead><tbody>{rows.length ? rows.map((r) => <tr key={r.id}><td>{r.date}</td><td>{r.employee?.name}</td><td>{r.kind}</td><td>{r.description || "—"}</td><td>{money(r.amount)}</td><td><button className="danger-button" onClick={async () => { if (await requestConfirm({ title: "Eliminar registro", message: "Este descuento dejará de aplicarse a la nómina." })) { await run(() => api(`/payroll/deductions/${r.id}`, { method: "DELETE" }), "Registro eliminado.", false); loadRows(); } }}>Eliminar</button></td></tr>) : <tr><td colSpan="6">Sin registros.</td></tr>}</tbody></table></div></section></>;
}

function Liquidation({ api }) { const [range, setRange] = useState({ from: monthStart(), to: monthEnd() }); const [rows, setRows] = useState([]); const [error, setError] = useState(""); const calculate = async () => { setError(""); try { setRows(await api(`/payroll/calculate?${new URLSearchParams(range)}`)); } catch (e) { setError(e.message); } }; useEffect(() => { calculate(); }, []); const receipt = (row) => { const p = row.payroll, e = row.employee; Printable({ html: `<div style="text-align:center"><h2>DIEGO LECHONA</h2><b>Comprobante de pago de nómina</b></div><p>Empleado: <b>${e.name}</b> · C.C. ${e.document}<br>Cargo: ${e.position || "—"} · Sueldo base: ${money(e.salary)}<br>Periodo: ${range.from} a ${range.to} (${p.periodDays} días)</p><table><tr><th>Concepto</th><th>Valor</th></tr><tr><td>Salario básico</td><td class="right">${money(p.base)}</td></tr><tr><td>Horas extra</td><td class="right">${money(p.overtime)}</td></tr><tr><td>Recargos</td><td class="right">${money(p.surcharges)}</td></tr><tr><td>Auxilio de transporte</td><td class="right">${money(p.transportAllowance)}</td></tr><tr><td>Salud</td><td class="right">-${money(p.health)}</td></tr><tr><td>Pensión</td><td class="right">-${money(p.pension)}</td></tr><tr><td>Fondo de solidaridad</td><td class="right">-${money(p.solidarity)}</td></tr><tr><td>Consumos, préstamos y adelantos</td><td class="right">-${money(p.otherDeductions)}</td></tr><tr><th>Neto a pagar</th><th class="right">${money(p.net)}</th></tr></table>` }); }; return <><section className="card"><h2>Liquidación de nómina</h2><div className="form-grid payroll-filters"><label>Desde<input type="date" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} /></label><label>Hasta<input type="date" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} /></label><button className="primary" onClick={calculate}>Calcular</button></div><p className="hint">Mes completo = máximo 30 días. Para quincena usa del 1 al 15 o del 16 al 30.</p>{error && <div className="message error">{error}</div>}</section><section className="card"><div className="table-wrap"><table><thead><tr><th>Persona</th><th>Básico</th><th>H. extra</th><th>Extras y recargos</th><th>Auxilio</th><th>Descuentos</th><th>Neto</th><th></th></tr></thead><tbody>{rows.length ? rows.map((row) => <tr key={row.employee.id}><td>{row.employee.name}</td><td>{money(row.payroll.base)}</td><td>{hours(row.payroll.extraHours)}</td><td>{money(row.payroll.overtime + row.payroll.surcharges)}</td><td>{money(row.payroll.transportAllowance)}</td><td>{money(row.payroll.totalDeductions)}</td><td><strong>{money(row.payroll.net)}</strong></td><td><button onClick={() => receipt(row)}>Colilla</button>{row.employee.phone && <a className="button" target="_blank" rel="noreferrer" href={`https://wa.me/${row.employee.phone}?text=${encodeURIComponent(`Diego Lechona\nComprobante de nómina ${range.from} a ${range.to}\nNeto a pagar: ${money(row.payroll.net)}`)}`}>WhatsApp</a>}</td></tr>) : <tr><td colSpan="8">Agrega personal activo.</td></tr>}</tbody></table></div><p className="payroll-total">Total a pagar: {money(rows.reduce((s,r) => s + r.payroll.net, 0))}</p></section></>;
}

function Letters({ api, employees, run }) { const kinds = ["Certificación laboral","Llamado de atención","Aviso de vacaciones","Autorización de permiso"]; const [rows,setRows] = useState([]); const [form,setForm] = useState({ employeeId: employees[0]?.id || "", kind: kinds[0], detail: "" }); const loadRows = async () => { const x = await run(() => api("/payroll/letters"), "", false); if (x) setRows(x); }; useEffect(() => { loadRows(); }, []); const generate = async () => { const letter = await run(() => api("/payroll/letters", { method: "POST", body: JSON.stringify(form) }), "Carta registrada.", false); if (!letter) return; const e = letter.employee; const text = form.kind === kinds[0] ? `Hace constar que <b>${e.name}</b>, identificado(a) con C.C. ${e.document}, ${e.active ? "labora" : "laboró"} en nuestra empresa desde el ${e.hireDate || "___"} en el cargo de ${e.position || "___"}, con un salario mensual de ${money(e.salary)}. ${form.detail}` : form.kind === kinds[1] ? `Señor(a) <b>${e.name}</b>, C.C. ${e.document}: se realiza un llamado de atención por: ${form.detail || "___"}. Se solicita corregir esta conducta y cumplir el reglamento interno de trabajo.` : form.kind === kinds[2] ? `Señor(a) <b>${e.name}</b>, C.C. ${e.document}: sus vacaciones serán concedidas en el siguiente periodo: ${form.detail || "___"}.` : `Se autoriza a <b>${e.name}</b>, C.C. ${e.document}, un permiso en los siguientes términos: ${form.detail || "___"}.`; Printable({ html: `<div style="text-align:center"><h2>DIEGO LECHONA</h2></div><p>Medellín, ${new Date().toLocaleDateString("es-CO", { day:"numeric",month:"long",year:"numeric" })}</p><h3 style="text-align:center">${form.kind.toUpperCase()}</h3><p style="line-height:1.7">${text}</p><p>Atentamente,</p><br><br>______________________<br>Representante legal<br>Diego Lechona` }); loadRows(); }; return <><section className="card"><h2>Cartas laborales</h2><div className="form-grid"><label>Persona<select value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId:e.target.value })}>{employees.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>Tipo<select value={form.kind} onChange={(e) => setForm({ ...form, kind:e.target.value })}>{kinds.map((x) => <option key={x}>{x}</option>)}</select></label><label className="wide-field">Detalle adicional<textarea rows="3" value={form.detail} onChange={(e) => setForm({ ...form, detail:e.target.value })} /></label><button className="primary" onClick={generate}>Generar e imprimir</button></div></section><section className="card"><h3>Cartas emitidas</h3><div className="table-wrap"><table><thead><tr><th>Fecha</th><th>Persona</th><th>Tipo</th></tr></thead><tbody>{rows.length ? rows.map((x) => <tr key={x.id}><td>{x.issuedOn}</td><td>{x.employee?.name}</td><td>{x.kind}</td></tr>) : <tr><td colSpan="3">Ninguna aún.</td></tr>}</tbody></table></div></section></>;
}

function Settings({ initial, api, run }) { const [form,setForm] = useState({ ...initial, holidays: (initial.holidays || []).join(", ") }); const fields = [["smmlv","Salario mínimo (SMMLV)"],["transportAllowance","Auxilio de transporte"],["healthPercent","Salud empleado %"],["pensionPercent","Pensión empleado %"],["holidaySurchargePercent","Recargo dominical/festivo %"],["monthlyHours","Horas mensuales (divisor)"],["dailyHours","Horas ordinarias por día"],["nightStart","Inicio hora nocturna (24h)"],["nightEnd","Fin hora nocturna (24h)"],["maxLunchMinutes","Máx. almuerzo (min)"],["lateToleranceMinutes","Tolerancia llegada (min)"]]; return <section className="card"><h2>Ajustes y normativa</h2><p>Revisa estos valores cada año con la norma vigente y con tu contador.</p><div className="form-grid">{fields.map(([key,label]) => <label key={key}>{label}<input type="number" min="0" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} /></label>)}<label>WhatsApp de avisos (con 57)<input value={form.notificationWhatsapp || ""} onChange={(e) => setForm({ ...form, notificationWhatsapp:e.target.value })} /></label><label className="wide-field">Festivos (AAAA-MM-DD separados por coma)<input value={form.holidays} onChange={(e) => setForm({ ...form, holidays:e.target.value })} /></label><button className="primary" onClick={() => run(() => api("/payroll/settings", { method:"PUT", body:JSON.stringify({ ...form, holidays:form.holidays.split(",").map((x) => x.trim()).filter(Boolean) }) }), "Ajustes guardados.")}>Guardar ajustes</button></div></section>;
}
