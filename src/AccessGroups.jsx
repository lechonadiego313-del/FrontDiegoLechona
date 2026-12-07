import { useState } from "react";
import { requestConfirm } from "./ConfirmDialog.jsx";

const emptyGroup = { name: "", moduleIds: [] };

export function AccessGroupField({ account, groups, onChange }) {
  if (!["user", "quality"].includes(account.role)) return <p className="hint">Acceso a todos los módulos.</p>;
  return (
    <label>Grupo de acceso
      <select value={account.accessGroupId || ""} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">Sin módulos asignados</option>
        {groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
      </select>
    </label>
  );
}

export default function AccessGroups({ api, groups, modules, onChange }) {
  const [draft, setDraft] = useState(emptyGroup);
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);
  const moduleNames = new Map(modules.flatMap(({ id, name, sections }) =>
    sections ? sections.map((section) => [section.id, `${name} · ${section.name}`]) : [[id, name]],
  ));

  const permissionCheckbox = ({ id, name }) => (
    <label key={id}>
      <input type="checkbox" checked={draft.moduleIds.includes(id)} onChange={(event) => {
        const checked = event.target.checked;
        setDraft((current) => ({
          ...current,
          moduleIds: checked ? [...current.moduleIds, id] : current.moduleIds.filter((selected) => selected !== id),
        }));
      }} />
      {name}
    </label>
  );

  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const group = await api(draft.id ? `/auth/access-groups/${draft.id}` : "/auth/access-groups", {
        method: draft.id ? "PUT" : "POST",
        body: JSON.stringify({ name: draft.name, moduleIds: draft.moduleIds }),
      });
      onChange([...groups.filter(({ id }) => id !== group.id), group]);
      setDraft(emptyGroup);
      setFeedback({ text: "Grupo guardado." });
    } catch (error) {
      setFeedback({ text: error.message, error: true });
    } finally {
      setSaving(false);
    }
  }

  async function remove(group) {
    if (!await requestConfirm({ title: "Eliminar grupo de acceso", message: `Se eliminará el grupo “${group.name}”.`, confirmText: "Eliminar grupo" })) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api(`/auth/access-groups/${group.id}`, { method: "DELETE" });
      onChange(groups.filter(({ id }) => id !== group.id));
      if (draft.id === group.id) setDraft(emptyGroup);
      setFeedback({ text: "Grupo eliminado." });
    } catch (error) {
      setFeedback({ text: error.message, error: true });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card">
      <h2>Grupos de acceso</h2>
      <p className="hint">Elige los módulos y las secciones de Nómina para todas las cuentas del grupo.</p>
      {feedback && <p className={`message ${feedback.error ? "error" : "success"}`} role={feedback.error ? "alert" : "status"}>{feedback.text}</p>}
      <form className="form-grid" onSubmit={save}>
        <label>{draft.id ? "Editar nombre del grupo" : "Nombre del grupo"}
          <input required maxLength={100} value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
        </label>
        <fieldset className="access-modules">
          <legend>Módulos permitidos</legend>
          <div>{modules.filter(({ sections }) => !sections).map(permissionCheckbox)}</div>
        </fieldset>
        {modules.filter(({ sections }) => sections?.length).map(({ id, name, sections }) => (
          <fieldset key={id} className="access-modules">
            <legend>{name}</legend>
            <div>{sections.map(permissionCheckbox)}</div>
          </fieldset>
        ))}
        <div className="action-row">
          <button className="primary" disabled={saving}>{draft.id ? "Guardar grupo" : "Crear grupo"}</button>
          {draft.id && <button type="button" onClick={() => setDraft(emptyGroup)}>Cancelar</button>}
        </div>
      </form>
      {groups.length > 0 && <ul className="access-group-list">
        {[...groups].sort((a, b) => a.name.localeCompare(b.name, "es")).map((group) => (
          <li key={group.id}>
            <div><strong>{group.name}</strong><p>{group.moduleIds.map((id) => moduleNames.get(id)).filter(Boolean).join(", ") || "Sin módulos asignados"}</p></div>
            <div className="action-row">
              <button disabled={saving} onClick={() => { setFeedback(null); setDraft(group); }}>Editar grupo</button>
              <button className="danger-button" disabled={saving} onClick={() => remove(group)}>Eliminar grupo</button>
            </div>
          </li>
        ))}
      </ul>}
    </section>
  );
}
