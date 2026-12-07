const money = (value) => new Intl.NumberFormat("es-CO", {
  style: "currency", currency: "COP", maximumFractionDigits: 0,
}).format(Number(value || 0));

export default function PayrollPeopleList({ employees }) {
  return <section className="card">
    <div className="card-header"><div><span className="eyebrow">FUENTE ÚNICA: MAESTROS</span><h2>Personal de nómina</h2><p>Esta sección es de consulta. Crea o modifica las fichas desde Maestros · Personal.</p></div></div>
    <div className="table-wrap"><table><thead><tr><th>Nombre</th><th>Cédula</th><th>Cargo</th><th>Ingreso</th><th>Turno</th><th>Sueldo</th><th>Auxilio</th><th>Estado</th><th>Historial</th></tr></thead><tbody>
      {employees.length ? employees.map((employee) => <tr key={employee.id}>
        <td>{employee.name}</td><td>{employee.document}</td><td>{employee.position || "—"}</td><td>{employee.hireDate || "—"}</td><td>{employee.shiftStart || "—"}</td><td>{money(employee.salary)}</td><td>{employee.transportAllowance ? "Sí" : "No"}</td><td><span className={`tag ${employee.active ? "good" : "bad"}`}>{employee.active ? "Activo" : "Inactivo"}</span></td><td><details><summary>Ver cambios</summary>{employee.history?.length ? employee.history.slice().reverse().map((entry, index) => <p key={`${entry.at}-${index}`}><small>{new Date(entry.at).toLocaleString("es-CO")} · {entry.by}</small><br />{entry.text}</p>) : <p>Sin cambios registrados.</p>}</details></td>
      </tr>) : <tr><td colSpan="9">No hay personal. Crea la primera ficha desde Maestros · Personal.</td></tr>}
    </tbody></table></div>
  </section>;
}
