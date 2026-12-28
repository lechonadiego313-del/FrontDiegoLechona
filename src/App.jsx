import { Children, useCallback, useEffect, useState } from "react";
import DispatchControl from "./DispatchControl.jsx";
import ConfirmDialog, { requestConfirm } from "./ConfirmDialog.jsx";
import Payroll from "./Payroll.jsx";
import AccessGroups, { AccessGroupField } from "./AccessGroups.jsx";
import SupplierProfile from "./SupplierProfile.jsx";

const SPECIAL_VIEWS = new Set(["dash", "mae", "bk", "users", "dispatch-control", "payroll"]);
const EMPTY_ACCOUNT = { username: "", name: "", password: "", role: "user", accessGroupId: null };

const MASTER_NAMES = {
  productos: "Productos",
  areas: "Áreas",
  puntos: "Puntos de muestreo",
  proveedores: "Proveedores",
  clientes: "Clientes", 
  equipos: "Equipos / cámaras",
  personal: "Personal",
  superficies: "Superficies",
  utensilios: "Utensilios",
  tipos_plagas: "Tipos de plagas",
};
const FIELD_TYPES = {
  num: "Número",
  txt: "Texto",
  date: "Fecha",
  time: "Hora",
  sel: "Lista de opciones",
  chk: "Sí / No",
  cumple: "Cumple / No cumple",
  producto: "Producto",
  area: "Área",
  punto: "Punto de muestreo",
  proveedor: "Proveedor",
  cliente: "Cliente",
  equipo: "Equipo",
  responsable: "Persona / responsable",
  superficie: "Superficie",
  utensilio: "Utensilio",
  tipo_plaga: "Tipo de plaga",
  lote: "Lote",
};
const MODULE_ICONS = {
  agua: "AG", lyd: "LD", res: "RS", plag: "PL", mant: "MT", mues: "MS",
  cap: "FC", cp: "CP", pqrs: "PQ", traz: "TR", vid: "VD", aud: "AU",
  bpm: "BP", quim: "SQ", temp: "TP", doc: "DC",
};
const TODAY = new Date().toISOString().slice(0, 10);
const DEFAULT_MONTH = TODAY.slice(0, 7);
const emptyMasters = () => Object.fromEntries(Object.keys(MASTER_NAMES).map((key) => [key, []]));
const normalizeBootstrap = (payload) => ({
  ...(payload && typeof payload === "object" ? payload : {}),
  modules: Array.isArray(payload?.modules) ? payload.modules : [],
  masters: { ...emptyMasters(), ...(payload?.masters && typeof payload.masters === "object" ? payload.masters : {}) },
  formats: Array.isArray(payload?.formats) ? payload.formats : [],
  lastBackup: payload?.lastBackup || "",
});
const normalizeProgram = (payload, moduleId) => {
  const source = payload?.programs?.[moduleId] || payload || {};
  return {
    ...source,
    documents: Array.isArray(source.documents) ? source.documents : [],
    formats: Array.isArray(source.formats) ? source.formats : [],
    records: Array.isArray(source.records) ? source.records : [],
    schedules: Array.isArray(source.schedules) ? source.schedules : [],
    actions: Array.isArray(source.actions) ? source.actions : [],
  };
};
const newField = () => ({ n: "", t: "txt", u: "", min: "", max: "" });
const defaultFormatConfig = (moduleId) => ({ bulkMode: moduleId === "bpm" ? "personnel" : "none", defaultResult: moduleId === "lyd" ? "Cumple" : "" });
const bulkCriteria = (format) => format?.fields.filter((field) => field.t === "cumple") || [];
const normalFields = (format) => format?.fields.filter((field) => {
  if (format.config?.bulkMode === "personnel") return field.t !== "cumple" && field.t !== "responsable";
  if (format.config?.bulkMode === "surfaces") return field.t !== "superficie";
  return true;
}) || [];
const dateForMonth = (month) => month === DEFAULT_MONTH ? TODAY : `${month}-01`;
const endOfMonth = (month) => {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber, 0)).toISOString().slice(0, 10);
};
const API_BASE_URL = (
  import.meta.env.VITE_API_URL ||
  (import.meta.env.DEV ? "" : "https://backdiegolechona-1.onrender.com")
).replace(/\/+$/, "");
const GET_CACHE_TTL_MS = 15_000;
const getCache = new Map();
const pendingGets = new Map();   
let apiCacheGeneration = 0;

let pendingRequests = 0;
let pendingWrites = 0;

function clearApiCache() {
  apiCacheGeneration += 1;
  getCache.clear();
  pendingGets.clear();
}

async function monitoredFetch(url, options) {
  const isWrite = (options?.method || "GET").toUpperCase() !== "GET";
  pendingRequests += 1;
  if (isWrite) pendingWrites += 1;
  window.dispatchEvent(new CustomEvent("lechona:request-state", {
    detail: { pending: pendingRequests, writes: pendingWrites },
  }));
  try {
    return await fetch(url, options);
  } finally {
    pendingRequests -= 1;
    if (isWrite) pendingWrites -= 1;
    window.dispatchEvent(new CustomEvent("lechona:request-state", {
      detail: { pending: pendingRequests, writes: pendingWrites },
    }));
  }
}

async function api(path, options = {}) {
  const method = (options.method || "GET").toUpperCase();
  const cacheable = method === "GET" && !options.signal &&
    ["/bootstrap", "/auth/me", "/modules", "/masters"].includes(path);
  const cacheKey = path;
  if (cacheable) {
    const cached = getCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) return cached.value;
    if (cached) getCache.delete(cacheKey);
    const pending = pendingGets.get(cacheKey);
    if (pending) return pending;
  }
  const request = performApiRequest(path, options, method);
  if (!cacheable) {
    if (method !== "GET") clearApiCache();
    const result = await request;
    if (method !== "GET") clearApiCache();
    return result;
  }
  const generation = apiCacheGeneration;
  pendingGets.set(cacheKey, request);
  try {
    const result = await request;
    if (generation === apiCacheGeneration) {
      if (getCache.size >= 25) getCache.delete(getCache.keys().next().value);
      getCache.set(cacheKey, { value: result, expiresAt: Date.now() + GET_CACHE_TTL_MS });
    }
    return result;
  } finally {
    if (pendingGets.get(cacheKey) === request) pendingGets.delete(cacheKey);
  }
}

async function performApiRequest(path, options, method) {
  const token = sessionStorage.getItem("lechona_access_token");
  const response = await monitoredFetch(`${API_BASE_URL}/api${path}`, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(token && path !== "/auth/login" ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (response.status === 401 && path !== "/auth/login") {
      sessionStorage.removeItem("lechona_access_token");
      clearApiCache();
      window.dispatchEvent(new Event("lechona:auth-expired"));
    }
    if (response.status === 403 && body.code === "MODULE_ACCESS_DENIED") {
      window.dispatchEvent(new Event("lechona:access-changed"));
    }
    throw Object.assign(new Error(body.error || `La API respondió ${response.status}.`), { code: body.code });
  }
  return response.status === 204 ? null : response.json();
}

function saveFile(name, content, type = "text/plain;charset=utf-8") {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([content], { type }));
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

function csvCell(value) {
  return `"${String(value ?? "").replaceAll('"', '""')}"`;
}

function Table({ headers, children, serverPagination }) {
  const [page, setPage] = useState(0);
  const rows = Children.toArray(children);
  const pageSize = 10;
  const pageCount = Math.ceil(rows.length / pageSize);
  const currentPage = Math.min(page, Math.max(0, pageCount - 1));

  return (
    <>
      <div className="table-wrap">
        <table>
          <thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
          <tbody>{serverPagination ? rows : rows.slice(currentPage * pageSize, (currentPage + 1) * pageSize)}</tbody>
        </table>
      </div>
      {(serverPagination ? serverPagination.pages > 1 : pageCount > 1) && <nav className="pagination" aria-label="Paginación de tabla">
        <span>Mostrando {serverPagination
          ? `${(serverPagination.page - 1) * serverPagination.pageSize + 1}–${Math.min(serverPagination.page * serverPagination.pageSize, serverPagination.total)} de ${serverPagination.total}`
          : `${currentPage * pageSize + 1}–${Math.min((currentPage + 1) * pageSize, rows.length)} de ${rows.length}`}</span>
        <div>
          <button type="button" disabled={serverPagination ? serverPagination.page <= 1 : currentPage === 0}
            onClick={() => serverPagination ? serverPagination.onPageChange(serverPagination.page - 1) : setPage(currentPage - 1)}>Anterior</button>
          <span>Página {serverPagination ? serverPagination.page : currentPage + 1} de {serverPagination ? serverPagination.pages : pageCount}</span>
          <button type="button" disabled={serverPagination ? serverPagination.page >= serverPagination.pages : currentPage >= pageCount - 1}
            onClick={() => serverPagination ? serverPagination.onPageChange(serverPagination.page + 1) : setPage(currentPage + 1)}>Siguiente</button>
        </div>
      </nav>}
    </>
  );
}

function TrendChart({ rows, field }) {
  if (!rows.length) return <Empty>No hay lecturas numéricas este mes.</Empty>;
  const width = 720;
  const height = 220;
  const values = rows.map((row) => row.value);
  const minValue = Math.min(...values, field.min === "" || field.min == null ? Infinity : Number(field.min));
  const maxValue = Math.max(...values, field.max === "" || field.max == null ? -Infinity : Number(field.max));
  const padding = (maxValue - minValue || 1) * 0.12;
  const low = minValue - padding;
  const high = maxValue + padding;
  const x = (index) => 32 + (rows.length === 1 ? 0 : index * (width - 64) / (rows.length - 1));
  const y = (value) => height - 30 - (value - low) * (height - 55) / (high - low);
  const path = rows.map((row, index) => `${index ? "L" : "M"} ${x(index)} ${y(row.value)}`).join(" ");
  const minLine = field.min === "" || field.min == null ? null : Number(field.min);
  const maxLine = field.max === "" || field.max == null ? null : Number(field.max);
  return <div className="trend-chart">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Tendencia de ${field.n}`} preserveAspectRatio="none">
      <line x1="30" y1={height - 30} x2={width - 24} y2={height - 30} className="axis" />
      {minLine !== null && <line x1="30" y1={y(minLine)} x2={width - 24} y2={y(minLine)} className="limit" />}
      {maxLine !== null && <line x1="30" y1={y(maxLine)} x2={width - 24} y2={y(maxLine)} className="limit" />}
      <path d={path} className="trend-line" />
      {rows.map((row, index) => <circle key={`${row.date}-${index}`} cx={x(index)} cy={y(row.value)} r="4" className="trend-point"><title>{row.date}: {row.value}</title></circle>)}
    </svg>
    <div className="trend-labels"><span>{rows[0].date}</span><b>{field.n}{field.u ? ` (${field.u})` : ""}</b><span>{rows.at(-1).date}</span></div>
    {(minLine !== null || maxLine !== null) && <p className="hint">Límites permitidos: {minLine ?? "—"} a {maxLine ?? "—"}</p>}
  </div>;
}

function Empty({ children = "Aún no hay elementos." }) {
  return <p className="empty">{children}</p>;
}

function ModuleLoading() {
  return <section className="card loading-card" aria-label="Cargando programa">
    <span className="loading-spinner" aria-hidden="true" />
    <div><strong>Preparando programa…</strong><p>Estamos cargando sus registros y formatos.</p></div>
  </section>;
}

function DashboardLoading() {
  return <div className="dashboard-skeleton" role="status" aria-label="Cargando dashboard">
    <div className="skeleton-stats">{Array.from({ length: 5 }, (_, index) => <div className="skeleton-block" key={index} />)}</div>
    <div className="skeleton-panels"><div className="skeleton-block" /><div className="skeleton-block" /></div>
    <div className="skeleton-block skeleton-alerts" />
  </div>;
}

function RequestIndicator({ requestState }) {
  if (!requestState.pending) return null;
  return (
    <div className="request-indicator" role="status" aria-live="polite">
      <span className="loading-spinner" aria-hidden="true" />
      {requestState.writes > 0 ? "Guardando cambios…" : "Cargando…"}
    </div>
  );
}

export default function App() {
  const [token, setToken] = useState(() => sessionStorage.getItem("lechona_access_token") || "");
  const [data, setData] = useState(null);
  const [programs, setPrograms] = useState({});
  const [requestedView, setView] = useState("dash");
  const [masterStart, setMasterStart] = useState("");
  const [tab, setTab] = useState("res");
  const [month, setMonth] = useState(DEFAULT_MONTH);
  const [preferredFormatId, setPreferredFormatId] = useState("");
  const [report, setReport] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [programLoading, setProgramLoading] = useState(false);
  const [reportLoading, setReportLoading] = useState(true);
  const [moduleRefresh, setModuleRefresh] = useState(0);
  const [requestState, setRequestState] = useState({ pending: 0, writes: 0 });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  useEffect(() => {
    const updateRequestState = (event) => setRequestState(event.detail);
    window.addEventListener("lechona:request-state", updateRequestState);
    return () => window.removeEventListener("lechona:request-state", updateRequestState);
  }, []);
  useEffect(() => {
    if (!mobileNavOpen) return undefined;
    const closeOnEscape = (event) => {
      if (event.key === "Escape") setMobileNavOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileNavOpen]);
  const currentUser = data?.user;
  const canManageUsers = ["super", "user_admin"].includes(currentUser?.role);
  const canManageSavedData = canManageUsers;
  const hasModule = (id) => currentUser?.moduleIds?.includes(id) ?? false;
  const view = requestedView === "users"
    ? (canManageUsers ? requestedView : "dash")
    : (hasModule(requestedView) ? requestedView : "dash");
  const moduleId = view;
  const isSpecialView = SPECIAL_VIEWS.has(view);

  const refresh = useCallback(async () => {
    const activeToken = sessionStorage.getItem("lechona_access_token");
    if (!activeToken) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const bootstrap = await api("/bootstrap");
      if (sessionStorage.getItem("lechona_access_token") === activeToken) setData(normalizeBootstrap(bootstrap));
    } catch (reason) {
      if (sessionStorage.getItem("lechona_access_token") === activeToken) setError(reason.message);
    } finally {
      if (sessionStorage.getItem("lechona_access_token") === activeToken) setLoading(false);
    }
  }, []);

  useEffect(() => { refresh(); }, [refresh, token]);
  useEffect(() => {
    if (!token || !currentUser) return;
    const controller = new AbortController();
    let checking = false;
    const checkAccess = async () => {
      if (checking || controller.signal.aborted) return;
      checking = true;
      try {
        const user = await api("/auth/me", { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (user.role !== currentUser.role || user.accessGroupId !== currentUser.accessGroupId ||
            user.moduleIds.join(",") !== currentUser.moduleIds.join(",") ||
            (user.payrollSectionIds || []).join(",") !== (currentUser.payrollSectionIds || []).join(",")) {
          clearApiCache();
          setData(null);
          setPrograms({});
          setReport(null);
          setView("dash");
          await refresh();
        }
      } catch {
        // Session expiry is handled by the shared API client. A later check retries network failures.
      } finally {
        checking = false;
      }
    };
    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") checkAccess();
    }, 30_000);
    window.addEventListener("focus", checkAccess);
    window.addEventListener("lechona:access-changed", checkAccess);
    return () => {
      controller.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", checkAccess);
      window.removeEventListener("lechona:access-changed", checkAccess);
    };
  }, [currentUser, refresh, token]);
  useEffect(() => {
    if (!token || !data || isSpecialView) return;
    let active = true;
    const controller = new AbortController();
    const programKey = `${moduleId}:${month}`;
    setProgramLoading(!programs[programKey]);
    api(`/modules/${encodeURIComponent(moduleId)}?month=${encodeURIComponent(month)}&records=0`, { signal: controller.signal })
      .then((program) => {
        if (active) setPrograms((current) => ({ ...current, [programKey]: normalizeProgram(program, moduleId) }));
      })
      .catch((reason) => {
        if (active && reason.name !== "AbortError") setError(reason.message);
      })
      .finally(() => {
        if (active) setProgramLoading(false);
      });
    return () => { active = false; controller.abort(); };
  }, [token, data, moduleId, month, isSpecialView, moduleRefresh]);
  useEffect(() => {
    const expireSession = () => {
      clearApiCache();
      sessionStorage.removeItem("lechona_access_token");
      setToken("");
      setData(null);
      setPrograms({});
      setReport(null);
      setView("dash");
    };
    window.addEventListener("lechona:auth-expired", expireSession);
    return () => window.removeEventListener("lechona:auth-expired", expireSession);
  }, []);
  useEffect(() => {
    if (!data?.modules.length || (isSpecialView && view !== "dash")) return;
    let active = true;
    const controller = new AbortController();
    setReportLoading(true);
    setReport(null);
    api(`/reports?month=${encodeURIComponent(month)}${view === "dash" ? "&history=1" : `&module=${encodeURIComponent(moduleId)}`}`, { signal: controller.signal })
      .then((result) => { if (active) setReport(result); })
      .catch((reason) => { if (active && reason.name !== "AbortError") setError(reason.message); })
      .finally(() => { if (active) setReportLoading(false); });
    return () => { active = false; controller.abort(); };
  }, [data, isSpecialView, month, moduleId, view, moduleRefresh]);

  const notify = useCallback(async (operation, successMessage, refreshScope = "module") => {
    setError("");
    setNotice("");
    try {
      await operation();
      if (successMessage) setNotice(successMessage);
      if (refreshScope === "bootstrap") {
        const bootstrap = await api("/bootstrap");
        setReport(null);
        setPrograms({});
        setData(normalizeBootstrap(bootstrap));
      } else {
        setModuleRefresh((value) => value + 1);
      }
      return true;
    } catch (reason) {
      setError(reason.message);
      return false;
    }
  }, []);

  const openModule = (id) => {
    setProgramLoading(!programs[`${id}:${month}`]);
    setView(id);
    setTab("res");
    setMobileNavOpen(false);
  };

  const openSpecialView = (nextView) => {
    setView(nextView);
    setMobileNavOpen(false);
  };

  const handleLogin = (accessToken) => {
    clearApiCache();
    sessionStorage.setItem("lechona_access_token", accessToken);
    setToken(accessToken);
  };
  const logout = () => {
    clearApiCache();
    sessionStorage.removeItem("lechona_access_token");
    setToken("");
    setData(null);
    setPrograms({});
    setReport(null);
    setView("dash");
    setError("");
    setNotice("");
  };

  if (!token) return <><RequestIndicator requestState={requestState} /><Login onLogin={handleLogin} /></>;
  if (loading && !data) return <><RequestIndicator requestState={requestState} /><div className="center-state">Cargando el sistema…</div></>;
  if (!data) {
    return (
      <div className="center-state">
        <h1>No se pudo cargar la aplicación</h1>
        <p>{error || "No se recibió información del servidor."}</p>
        <button className="primary" onClick={refresh}>Intentar de nuevo</button>
      </div>
    );
  }

  const module = (data.modules || []).find((item) => item.id === moduleId);
  const program = programs[`${moduleId}:${month}`];
  const currentMonthReport = report;

  return (
    <div className="layout">
      <ConfirmDialog />
      <RequestIndicator requestState={requestState} />
      <aside id="primary-navigation" className={`sidebar no-print ${mobileNavOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-mark">DL</div>
          <strong>Diego Lechona</strong>
          <span>Sistema de gestión</span>
        </div>
        <button className={`nav-item ${view === "dash" ? "active" : ""}`} onClick={() => openSpecialView("dash")}><span className="nav-icon">IN</span><span>Inicio</span></button>
        {data.modules.length > 0 && <div className="nav-label">Programas</div>}
        {(data.modules || []).map((item) => (
          <button key={item.id} className={`nav-item ${view === item.id ? "active" : ""}`} onClick={() => openModule(item.id)}>
            <span className="nav-icon">{MODULE_ICONS[item.id] || item.name.slice(0, 2).toUpperCase()}</span><span>{item.name}</span>
          </button>
        ))}
        {hasModule("dispatch-control") && <>
          <div className="nav-label">Control de salidas</div>
          <button className={`nav-item ${view === "dispatch-control" ? "active" : ""}`} onClick={() => openSpecialView("dispatch-control")}><span className="nav-icon">DV</span><span>Despacho y ventas</span></button>
        </>}
        {hasModule("payroll") && <>
          <div className="nav-label">Talento humano</div>
          <button className={`nav-item ${view === "payroll" ? "active" : ""}`} onClick={() => openSpecialView("payroll")}><span className="nav-icon">NO</span><span>Nómina</span></button>
        </>}
        {(hasModule("mae") || hasModule("bk") || canManageUsers) && <div className="nav-label">Administración</div>}
        {hasModule("mae") && <button className={`nav-item ${view === "mae" ? "active" : ""}`} onClick={() => openSpecialView("mae")}><span className="nav-icon">MA</span><span>Maestros</span></button>}
        {hasModule("bk") && <button className={`nav-item ${view === "bk" ? "active" : ""}`} onClick={() => openSpecialView("bk")}><span className="nav-icon">BK</span><span>Backup / Datos</span></button>}
        {canManageUsers && <button className={`nav-item ${view === "users" ? "active" : ""}`} onClick={() => openSpecialView("users")}><span className="nav-icon">US</span><span>Usuarios</span></button>}
      </aside>
      {mobileNavOpen && <button type="button" className="mobile-nav-backdrop no-print" aria-label="Cerrar menú" onClick={() => setMobileNavOpen(false)} />}
      <main className="content">
        <header className="topbar no-print">
          <button
            type="button"
            className="mobile-menu-button"
            aria-label={mobileNavOpen ? "Cerrar menú principal" : "Abrir menú principal"}
            aria-controls="primary-navigation"
            aria-expanded={mobileNavOpen}
            onClick={() => setMobileNavOpen((value) => !value)}
          >
            <span /><span /><span />
          </button>
          <div className="topbar-title">
            <span className="eyebrow">GESTIÓN DE CALIDAD E INOCUIDAD</span>
            <h1>{view === "dash" ? "Dashboard" : view === "mae" ? "Maestros" : view === "bk" ? "Backup / Datos" : view === "users" ? "Usuarios" : view === "dispatch-control" ? "Control de salidas" : view === "payroll" ? "Nómina" : module?.name}</h1>
          </div>
          <div className="topbar-actions">
          {!isSpecialView && (
            <label className="month-picker">
              Mes de trabajo
              <input type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
            </label>
          )}
            <div className="signed-in-user">
              <span>{currentUser?.name || currentUser?.username}</span>
              <small>{currentUser?.role === "super" ? "Super administrador" : currentUser?.role === "user_admin" ? "Administrador" : currentUser?.role === "quality" ? "Calidad" : "Usuario"}</small>
            </div>
            <button onClick={logout}>Cerrar sesión</button>
          </div>
        </header>

        {error && <div className="message error" role="alert">{error}<button onClick={() => setError("")}>Cerrar</button></div>}
        {notice && <div className="message success" role="status">{notice}<button onClick={() => setNotice("")}>Cerrar</button></div>}
        {view === "dash" && (data.modules.length > 0
          ? <Dashboard data={data} report={currentMonthReport} month={month} loading={reportLoading} onPrint={() => window.print()} />
          : <section className="card"><p>{currentUser?.moduleIds.length ? "Selecciona un módulo en el menú." : "Tu cuenta está activa. Pide a un administrador que te asigne un grupo de acceso."}</p></section>)}
        {view === "mae" && <Masters data={data} notify={notify} setError={setError} canManage={canManageSavedData} initialCategory={masterStart} />}
        {view === "bk" && <Backup lastBackup={data.lastBackup} month={month} notify={notify} />}
        {view === "users" && canManageUsers && <UserManagement currentUser={currentUser} />}
        {view === "dispatch-control" && <DispatchControl api={api} setError={setError} setNotice={setNotice} />}
        {view === "payroll" && <Payroll api={api} sectionIds={currentUser.payrollSectionIds || []} setError={setError} setNotice={setNotice} openPersonnel={hasModule("mae") ? () => { setMasterStart("personal"); setView("mae"); } : undefined} />}
        {!isSpecialView && !program && (programLoading
          ? <ModuleLoading />
          : <section className="card module-load-error">
            <p>No se pudo cargar este programa.</p>
            <button onClick={() => setModuleRefresh((value) => value + 1)}>Intentar de nuevo</button>
          </section>)}
        {!isSpecialView && program && (
          <>
            <nav className="tabs no-print">
              {[
                ["res", "Resumen"], ["doc", "Documentos"], ["fmt", "Formatos"],
                ["reg", "Registros"], ["cro", "Cronograma"], ["acc", "Acciones correctivas"],
                ["ale", "Alertas"], ["inf", "Informe"],
                ...(moduleId === "traz" ? [["rast", "Rastreo de lote"]] : []),
              ].map(([id, label]) => (
                <button key={id} className={tab === id ? "selected" : ""} onClick={() => setTab(id)}>{label}</button>
              ))}
            </nav>
            {tab === "res" && <ProgramSummary program={program} report={currentMonthReport} moduleId={moduleId} />}
            {tab === "doc" && <Documents moduleId={moduleId} documents={program.documents} notify={notify} />}
            {tab === "fmt" && <Formats moduleId={moduleId} formats={program.formats} notify={notify} canManage={canManageSavedData} onSelectFormat={(id) => { setPreferredFormatId(id); setTab("reg"); }} />}
            {tab === "reg" && <Records moduleId={moduleId} program={program} masters={data.masters || emptyMasters()} month={month} notify={notify} preferredFormatId={preferredFormatId} refreshKey={moduleRefresh} canManage={canManageSavedData} />}
            {tab === "cro" && <Schedules moduleId={moduleId} schedules={program.schedules} notify={notify} personnel={data.masters?.personal || []} canManage={canManageSavedData} />}
            {tab === "acc" && <Actions moduleId={moduleId} actions={program.actions} notify={notify} personnel={data.masters?.personal || []} canManage={canManageSavedData} />}
            {tab === "ale" && <Alerts alerts={currentMonthReport?.alerts || []} />}
            {tab === "inf" && <Report report={currentMonthReport} month={month} onPrint={() => window.print()} />}
            {tab === "rast" && moduleId === "traz" && <Traceability />}
          </>
        )}
      </main>
    </div>
  );
}

function Login({ onLogin }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const result = await api("/auth/login", {
        method: "POST",
        body: JSON.stringify({ username, password }),
      });
      onLogin(result.token);
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="login-page">
      <section className="login-showcase" aria-label="Sistema de gestión de calidad">
        <div className="login-showcase-brand"><span className="brand-mark">DL</span><strong>Diego Lechona</strong></div>
        <div className="login-showcase-copy">
          <div className="quality-illustration" aria-hidden="true">
            <span className="quality-clipboard"><i /><i /><i /></span>
            <span className="quality-flask" />
            <span className="quality-chart"><i /><i /><i /></span>
            <span className="quality-badge">✓</span>
          </div>
          <h2>Calidad, control y mejora continua</h2>
          <p>Programas, registros y acciones en un espacio claro y organizado.</p>
        </div>
        <small>Plataforma interna de gestión empresarial</small>
      </section>
      <form className="login-card" onSubmit={submit}>
        <div className="login-mobile-brand"><span className="brand-mark login-mark">DL</span><strong>Diego Lechona</strong></div>
        <span className="eyebrow">GESTIÓN DE LA CALIDAD</span>
        <h1>Bienvenido</h1>
        <p>Ingresa a tu plataforma de gestión de calidad.</p>
        {error && <div className="message error" role="alert">{error}</div>}
        <label>Usuario
          <input autoComplete="username" required autoFocus value={username} onChange={(event) => setUsername(event.target.value)} />
        </label>
        <label>Contraseña
          <input type="password" autoComplete="current-password" required value={password} onChange={(event) => setPassword(event.target.value)} />
        </label>
        <button className="primary login-submit" disabled={submitting}>
          {submitting ? "Validando…" : "Entrar"}
        </button>
      </form>
    </main>
  );
}

function Stats({ totals, historical = false }) {
  if (!totals) return <div className="card muted">Cargando indicadores…</div>;
  return (
    <div className="stats-grid">
      <div className="stat"><strong>{totals.records}</strong><span>{historical ? "Registros históricos" : "Registros del mes"}</span></div>
      <div className="stat danger"><strong>{totals.deviations}</strong><span>Desviaciones</span></div>
      <div className="stat"><strong>{totals.conformity}%</strong><span>Conformidad</span></div>
      <div className="stat danger"><strong>{totals.openActions}</strong><span>Acciones abiertas</span></div>
      <div className="stat danger"><strong>{totals.overdueSchedules}</strong><span>Actividades vencidas</span></div>
    </div>
  );
}

function AlertList({ alerts = [] }) {
  if (!alerts.length) return <Empty>✅ Sin alertas para este periodo.</Empty>;
  return <div className="alert-list">{alerts.map((alert, index) => (
    <div className="alert" key={`${alert.moduleId}-${index}`}>
      <b>{alert.kind}</b><span>{alert.moduleName || ""}</span><p>{alert.description}</p>
    </div>
  ))}</div>;
}

function Dashboard({ data, report, month, loading, onPrint }) {
  const formats = data.formats || Object.values(data.programs || {}).flatMap((program) => program.formats);
  const numericFields = formats.flatMap((format) => {
    const module = data.modules.find((item) => item.id === format.moduleId);
    if (!module) return [];
    return format.fields.filter((field) => field.t === "num").map((field) => ({
      id: `${module.id}|${format.id}|${field.n}`,
      moduleId: module.id,
      formatId: format.id,
      field,
      label: `${module.name} › ${format.name} › ${field.n}`,
    }));
  }).filter((item, index, all) => all.findIndex((candidate) => candidate.id === item.id) === index);
  const [seriesId, setSeriesId] = useState("");
  if (loading) return <DashboardLoading />;
  if (!report) return <section className="card"><Empty>No se pudieron cargar los indicadores.</Empty></section>;
  const selectedSeries = numericFields.find((item) => item.id === seriesId) || numericFields[0];
  const bars = data.modules.map((module) => {
    const rows = report?.records.filter((record) => record.moduleId === module.id) || [];
    return { ...module, total: rows.length, deviations: rows.filter((record) => record.deviations.length).length };
  });
  const seriesRecords = selectedSeries
    ? (report?.records || [])
      .filter((record) => record.moduleId === selectedSeries.moduleId && record.formatId === selectedSeries.formatId && record.values[selectedSeries.field.n] !== "")
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((record) => ({ date: record.date, value: Number(record.values[selectedSeries.field.n]) }))
      .filter((record) => Number.isFinite(record.value))
    : [];
  return (
    <>
      <Stats totals={report?.totals} historical />
      <div className="dashboard-panels">
        <div className="card">
          <div className="section-heading"><div><h2>Registros por programa</h2><p>Histórico acumulado de todos los meses</p></div></div>
          <div className="program-bars">
            {bars.map((item) => (
              <div className="bar-row" key={item.id}>
                <span>{item.name}</span>
                <div className="bar-track"><i style={{ width: `${Math.max(2, item.total ? item.total * 100 / Math.max(...bars.map((bar) => bar.total), 1) : 0)}%` }} /></div>
                <b>{item.total}</b><em>{item.deviations} desviación(es)</em>
              </div>
            ))}
          </div>
        </div>
        <div className="card">
          <h2>Tendencia de variable</h2>
          {numericFields.length ? <>
            <label className="compact-label">Variable numérica<select value={selectedSeries?.id || ""} onChange={(event) => setSeriesId(event.target.value)}>
              {numericFields.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
            </select></label>
            <TrendChart rows={seriesRecords} field={selectedSeries.field} />
          </> : <Empty>No hay campos numéricos en los formatos.</Empty>}
        </div>
      </div>
      <div className="card"><h2>Alertas vigentes</h2><AlertList alerts={report?.alerts} /></div>
      <div className="card no-print action-row">
        <button className="primary" onClick={onPrint}>Imprimir / guardar informe en PDF</button>
        <button onClick={() => exportReportCsv(report, month)}>Descargar informe general CSV</button>
      </div>
    </>
  );
}

function ProgramSummary({ program, report, moduleId }) {
  const relevant = report?.records?.filter((row) => row.moduleId === moduleId) || [];
  return (
    <>
      <Stats totals={report?.totals} />
      <div className="card"><h2>Alertas</h2><AlertList alerts={report?.alerts || []} /></div>
      <div className="card"><h2>Últimos registros</h2>
        {relevant.length ? <Table headers={["Fecha", "Formato", "Responsable", "Adjuntos", "Estado"]}>
          {relevant.slice(-8).reverse().map((row, index) => <tr key={`${row.date}-${index}`}><td>{row.date}</td><td>{row.format}</td><td>{row.responsible || "—"}</td><td>{(row.attachments || []).map((attachment) => <button key={attachment.id} className="link-button" onClick={async () => { const file = await api(`/modules/${moduleId}/records/${row.id}/attachments/${attachment.id}`); const link = document.createElement("a"); link.href = file.data; link.download = file.name; link.click(); }}>{attachment.name} · {attachment.mime} · {new Date(attachment.createdAt).toLocaleDateString("es-CO")}</button>)}{!row.attachments?.length && (row.attachmentName || "—")}</td><td><StatusTag bad={row.deviations.length > 0}>{row.deviations.length ? "Desviación" : "OK"}</StatusTag></td></tr>)}
        </Table> : <Empty>No hay registros este mes.</Empty>}
      </div>
      <div className="card muted">Documentos: {program.documents.length} · Formatos: {program.formats.length} · Cronograma: {program.schedules.length} · Acciones: {program.actions.length}</div>
    </>
  );
}

function StatusTag({ bad, children }) {
  return <span className={`tag ${bad ? "bad" : "good"}`}>{children}</span>;
}

function Masters({ data, notify, setError, canManage, initialCategory = "" }) {
  const [category, setCategory] = useState(initialCategory);
  const [value, setValue] = useState("");
  const [filter, setFilter] = useState("");
  const [equipmentConfig, setEquipmentConfig] = useState({ type: "Refrigeración", min: "0", max: "4" });
  const [personnelConfig, setPersonnelConfig] = useState({ document: "", phone: "", cargo: "", hireDate: "", shiftStart: "", salary: "", transportAllowance: true, active: true });
  const [editingPersonnel, setEditingPersonnel] = useState(null);
  const [supplierConfig, setSupplierConfig] = useState({ classification: "B", contact: "", email: "", phone: "", nit: "", rutExpiry: "", chamberExpiry: "", nextEvaluation: "" });
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [supplierProfileItem, setSupplierProfileItem] = useState(null);
  const [masterFiles, setMasterFiles] = useState({ technicalSheet: null, serviceHistory: null });
  const name = MASTER_NAMES[category];
  const masters = data.masters || emptyMasters();
  const items = masters[category] || [];
  const filteredItems = items.filter((item) =>
    item.value.toLocaleLowerCase("es").includes(filter.trim().toLocaleLowerCase("es")),
  );

  const openCategory = (nextCategory) => {
    setCategory(nextCategory);
    setFilter("");
    setValue("");
    setEquipmentConfig({ type: "Refrigeración", min: "0", max: "4" });
    setPersonnelConfig({ document: "", phone: "", cargo: "", hireDate: "", shiftStart: "", salary: "", transportAllowance: true, active: true });
    setEditingPersonnel(null);
    setSupplierConfig({ classification: "B", contact: "", email: "", phone: "", nit: "", rutExpiry: "", chamberExpiry: "", nextEvaluation: "" });
    setEditingSupplier(null);
    setSupplierProfileItem(null);
    setMasterFiles({ technicalSheet: null, serviceHistory: null });
    setError("");
  };

  const addItem = async (event) => {
    event.preventDefault();
    const normalizedValue = value.trim();
    if (!normalizedValue) {
      setError("Escribe un nombre antes de agregarlo.");
      return;
    }
    const alreadyExists = items.some((item) =>
      item.value.toLocaleLowerCase("es") === normalizedValue.toLocaleLowerCase("es"),
    );
    if (alreadyExists) {
      setError(`“${normalizedValue}” ya existe en ${name.toLocaleLowerCase("es")}.`);
      return;
    }
    const saved = await notify(
      () => api(`/masters/${category}`, {
        method: "POST",
        body: JSON.stringify({ value: normalizedValue, ...(category === "equipos" ? { config: { ...equipmentConfig, ...masterFiles } } : category === "productos" ? { config: { technicalSheet: masterFiles.technicalSheet } } : category === "personal" ? { config: personnelConfig } : category === "proveedores" ? { config: supplierConfig } : {}) }),
      }),
      `Se agregó el elemento a ${name.toLocaleLowerCase("es")}.`,
      "bootstrap",
    );
    if (saved) {
      setValue("");
      if (category === "personal") setPersonnelConfig({ document: "", phone: "", cargo: "", hireDate: "", shiftStart: "", salary: "", transportAllowance: true, active: true });
    }
  };

  const savePersonnel = async (event) => {
    event.preventDefault();
    const config = editingPersonnel.config;
    const body = config.masterItemId
      ? { value: editingPersonnel.value, config }
      : { name: editingPersonnel.value, document: config.document, phone: config.phone, position: config.cargo, hireDate: config.hireDate, shiftStart: config.shiftStart, salary: config.salary, transportAllowance: config.transportAllowance, active: config.active, ...(config.legacy ? { masterItemId: editingPersonnel.id } : {}) };
    const url = config.masterItemId
      ? `/masters/personal/${editingPersonnel.id}`
      : config.employeeId ? `/payroll/employees/${config.employeeId}` : "/payroll/employees";
    const saved = await notify(
      () => api(url, { method: config.employeeId ? "PUT" : "POST", body: JSON.stringify(body) }),
      `Se actualizó la ficha de “${editingPersonnel.value}”.`,
      "bootstrap",
    );
    if (saved) setEditingPersonnel(null);
  };

  const configureEquipment = async (item) => {
    const type = window.prompt("Tipo de equipo: Refrigeración o Congelación", item.config?.type || "Refrigeración");
    if (type === null) return;
    const min = window.prompt("Temperatura mínima permitida (°C)", item.config?.min ?? "0");
    if (min === null) return;
    const max = window.prompt("Temperatura máxima permitida (°C)", item.config?.max ?? "4");
    if (max === null) return;
    await notify(
      () => api(`/masters/equipos/${item.id}`, { method: "PUT", body: JSON.stringify({ config: { ...item.config, type, min, max } }) }),
      `Se actualizó el rango de “${item.value}”.`,
      "bootstrap",
    );
  };

  const pdfInput = (key, label) => <label>{label}<input type="file" accept="application/pdf,.pdf" onChange={async (event) => {
    const file = event.target.files?.[0];
    if (!file) return setMasterFiles((current) => ({ ...current, [key]: null }));
    if (file.type !== "application/pdf" || file.size > 1_500_000) { event.target.value = ""; return setError("El archivo debe ser un PDF de máximo 1,5 MB."); }
    const data = await readFile(file);
    setMasterFiles((current) => ({ ...current, [key]: { name: file.name, mime: file.type, data } }));
  }} /></label>;

  const updateMasterPdf = async (item, key, file) => {
    if (file.type !== "application/pdf" || file.size > 1_500_000) return setError("El archivo debe ser un PDF de máximo 1,5 MB.");
    const config = { ...(item.config || {}), [key]: { name: file.name, mime: file.type, data: await readFile(file) } };
    await notify(() => api(`/masters/${category}/${item.id}`, { method: "PUT", body: JSON.stringify({ config }) }), "Adjunto guardado.", "bootstrap");
  };
  const downloadMasterPdf = (file) => { const link = document.createElement("a"); link.href = file.data; link.download = file.name; link.click(); };

  const saveSupplier = async (event) => {
    event.preventDefault();
    const saved = await notify(
      () => api(`/masters/proveedores/${editingSupplier.id}`, { method: "PUT", body: JSON.stringify({ config: editingSupplier.config }) }),
      `Se actualizó la ficha de “${editingSupplier.value}”.`,
      "bootstrap",
    );
    if (saved) setEditingSupplier(null);
  };

  const removeItem = async (item) => {
    if (!await requestConfirm({ title: `Eliminar ${item.value}`, message: `¿Deseas eliminar este elemento de ${name}?`, detail: "Esta acción no se puede deshacer." })) return;
    notify(
      () => api(`/masters/${category}/${item.id}`, { method: "DELETE" }),
      `Se eliminó “${item.value}” de ${name.toLocaleLowerCase("es")}.`,
      "bootstrap",
    );
  };

  if (category) {
    return (
      <section className="card master-detail">
        <div className="master-detail-heading">
          <div>
            <button className="back-button no-print" onClick={() => openCategory("")}>← Todos los maestros</button>
            <h2>{name}</h2>
            <p>Agrega, consulta y administra los elementos de este maestro.</p>
          </div>
          <span className="count-badge">{items.length} {items.length === 1 ? "elemento" : "elementos"}</span>
        </div>

        <form className="master-toolbar" onSubmit={addItem}>
          <label className="master-create">
            Nuevo {name.toLocaleLowerCase("es")}
            <input
              autoFocus
              value={value}
              onChange={(event) => setValue(event.target.value)}
              placeholder={`Escribe el nombre de ${name.toLocaleLowerCase("es")}`}
              maxLength={200}
            />
          </label>
          {category === "equipos" && <>
            <label>Tipo de conservación<select value={equipmentConfig.type} onChange={(event) => setEquipmentConfig({ ...equipmentConfig, type: event.target.value })}>
              <option>Refrigeración</option><option>Congelación</option>
            </select></label>
            <label>Temperatura mínima (°C)<input required type="number" step="any" value={equipmentConfig.min} onChange={(event) => setEquipmentConfig({ ...equipmentConfig, min: event.target.value })} /></label>
            <label>Temperatura máxima (°C)<input required type="number" step="any" value={equipmentConfig.max} onChange={(event) => setEquipmentConfig({ ...equipmentConfig, max: event.target.value })} /></label>
            {pdfInput("technicalSheet", "Ficha técnica PDF")}{pdfInput("serviceHistory", "Hoja de vida PDF")}
          </>}
          {category === "productos" && pdfInput("technicalSheet", "Ficha técnica PDF")}
          {category === "personal" && <>
            <label>Cédula<input required inputMode="numeric" maxLength="30" value={personnelConfig.document} onChange={(event) => setPersonnelConfig({ ...personnelConfig, document: event.target.value })} /></label>
            <label>Celular (con 57)<input maxLength="30" value={personnelConfig.phone} onChange={(event) => setPersonnelConfig({ ...personnelConfig, phone: event.target.value })} /></label>
            <label>Cargo<input required value={personnelConfig.cargo} maxLength="120" onChange={(event) => setPersonnelConfig({ ...personnelConfig, cargo: event.target.value })} /></label>
            <label>Fecha de ingreso<input type="date" value={personnelConfig.hireDate} onChange={(event) => setPersonnelConfig({ ...personnelConfig, hireDate: event.target.value })} /></label>
            <label>Hora de turno<input type="time" value={personnelConfig.shiftStart} onChange={(event) => setPersonnelConfig({ ...personnelConfig, shiftStart: event.target.value })} /></label>
            <label>Sueldo base mensual<input required min="1" type="number" step="0.01" value={personnelConfig.salary} onChange={(event) => setPersonnelConfig({ ...personnelConfig, salary: event.target.value })} /></label>
            <label>Auxilio de transporte<select value={String(personnelConfig.transportAllowance)} onChange={(event) => setPersonnelConfig({ ...personnelConfig, transportAllowance: event.target.value === "true" })}><option value="true">Sí aplica</option><option value="false">No aplica</option></select></label>
            <label>Estado<select value={String(personnelConfig.active)} onChange={(event) => setPersonnelConfig({ ...personnelConfig, active: event.target.value === "true" })}><option value="true">Activo</option><option value="false">Inactivo</option></select></label>
          </>}
          {category === "proveedores" && <>
            <label>Clasificación<select value={supplierConfig.classification} onChange={(event) => setSupplierConfig({ ...supplierConfig, classification: event.target.value })}><option>A</option><option>B</option><option>C</option><option>Crítico</option></select></label>
            <label>Correo<input type="email" value={supplierConfig.email} onChange={(event) => setSupplierConfig({ ...supplierConfig, email: event.target.value })} /></label>
            <label>NIT / RUT<input value={supplierConfig.nit} onChange={(event) => setSupplierConfig({ ...supplierConfig, nit: event.target.value })} /></label>
          </>}
          <button className="primary" type="submit">Agregar</button>
          <label className="master-filter">
            Filtrar tabla
            <input
              type="search"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              placeholder={`Buscar en ${name.toLocaleLowerCase("es")}…`}
            />
          </label>
        </form>

        <div className="master-table-summary">
          {filter.trim()
            ? `${filteredItems.length} resultado(s) para “${filter.trim()}”`
            : `Mostrando ${filteredItems.length} de ${items.length} elemento(s)`}
        </div>
        {filteredItems.length ? (
          <Table headers={category === "equipos" ? ["#", "Nombre", "Tipo", "Rango", "Fecha de creación", "Acciones"] : category === "personal" ? ["#", "Nombre", "Cédula", "Cargo", "Sueldo", "Estado", "Acciones"] : category === "proveedores" ? ["#", "Proveedor", "Clasificación", "Contacto", "Próxima evaluación", "Acciones"] : ["#", "Nombre", "Fecha de creación", "Acciones"]}>
            {filteredItems.map((item, index) => (
              <tr key={item.id}>
                <td>{index + 1}</td>
                <td className="master-value">{item.value}</td>
                {category === "equipos" && <><td>{item.config?.type || "Sin configurar"}</td><td>{item.config?.min != null && item.config?.max != null ? `${item.config.min} a ${item.config.max} °C` : "—"}</td></>}
                {category === "personal" && <><td>{item.config?.document || "—"}</td><td>{item.config?.cargo || "—"}</td><td>{item.config?.salary ? new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 }).format(Number(item.config.salary)) : "—"}</td><td><StatusTag bad={item.config?.active === false}>{item.config?.active === false ? "Inactivo" : "Activo"}</StatusTag></td></>}
                {category === "proveedores" && <><td>{item.config?.classification || "—"}</td><td>{item.config?.email || item.config?.phone || "—"}</td><td>{item.config?.nextEvaluation || "—"}</td></>}
                {category !== "proveedores" && category !== "personal" && <td>{item.createdAt ? new Date(item.createdAt).toLocaleDateString("es-CO") : "—"}</td>}
                <td>
                  {category === "equipos" && <button onClick={() => configureEquipment(item)}>Configurar</button>}
                  {(category === "productos" || category === "equipos") && <label className="button-like">{item.config?.technicalSheet ? "Cambiar ficha" : "Adjuntar ficha"}<input hidden type="file" accept="application/pdf,.pdf" onChange={(e) => e.target.files?.[0] && updateMasterPdf(item, "technicalSheet", e.target.files[0])} /></label>}
                  {item.config?.technicalSheet && <button onClick={() => downloadMasterPdf(item.config.technicalSheet)}>Ver ficha</button>}
                  {category === "equipos" && <label className="button-like">{item.config?.serviceHistory ? "Cambiar hoja de vida" : "Adjuntar hoja de vida"}<input hidden type="file" accept="application/pdf,.pdf" onChange={(e) => e.target.files?.[0] && updateMasterPdf(item, "serviceHistory", e.target.files[0])} /></label>}
                  {category === "equipos" && item.config?.serviceHistory && <button onClick={() => downloadMasterPdf(item.config.serviceHistory)}>Ver hoja de vida</button>}
                  {category === "proveedores" && <button onClick={() => setSupplierProfileItem(item)}>Ficha e historial</button>}
                  {category === "personal" && <button onClick={() => setEditingPersonnel({ ...item, config: { document: "", phone: "", cargo: "", hireDate: "", shiftStart: "", salary: "", transportAllowance: true, active: true, ...(item.config || {}) } })}>{item.config?.employeeId ? "Editar ficha" : "Completar ficha"}</button>}
                  {category !== "personal" && <button className="danger-button" onClick={() => removeItem(item)}>Eliminar</button>}
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <Empty>
            {filter.trim()
              ? "No hay elementos que coincidan con el filtro."
              : "Este maestro está vacío. Usa el formulario para agregar el primer elemento."}
          </Empty>
        )}
        {supplierProfileItem && <SupplierProfile api={api} supplier={supplierProfileItem} canManage={canManage} notify={notify} onEdit={() => { setEditingSupplier({ ...supplierProfileItem, config: { classification: "B", contact: "", email: "", phone: "", nit: "", rutExpiry: "", chamberExpiry: "", nextEvaluation: "", ...(supplierProfileItem.config || {}) } }); setSupplierProfileItem(null); }} onClose={() => setSupplierProfileItem(null)} />}
        {editingPersonnel && <form className="form-grid supplier-profile" onSubmit={savePersonnel}>
          <div className="wide-field"><h3>Ficha laboral de {editingPersonnel.value}</h3><p className="hint">Los cambios se reflejan automáticamente en Nómina, asistencia y cartas laborales.</p></div>
          <label>Nombre completo<input required maxLength="160" value={editingPersonnel.value} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, value: event.target.value })} /></label>
          <label>Cédula<input required inputMode="numeric" maxLength="30" disabled={Boolean(editingPersonnel.config.employeeId)} value={editingPersonnel.config.document} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, config: { ...editingPersonnel.config, document: event.target.value } })} />{editingPersonnel.config.employeeId && <small>La cédula queda bloqueada después de crear la ficha laboral.</small>}</label>
          <label>Celular (con 57)<input maxLength="30" value={editingPersonnel.config.phone} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, config: { ...editingPersonnel.config, phone: event.target.value } })} /></label>
          <label>Cargo<input required maxLength="120" value={editingPersonnel.config.cargo} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, config: { ...editingPersonnel.config, cargo: event.target.value } })} /></label>
          <label>Fecha de ingreso<input type="date" value={editingPersonnel.config.hireDate || ""} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, config: { ...editingPersonnel.config, hireDate: event.target.value } })} /></label>
          <label>Hora de turno<input type="time" value={editingPersonnel.config.shiftStart || ""} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, config: { ...editingPersonnel.config, shiftStart: event.target.value } })} /></label>
          <label>Sueldo base mensual<input required min="1" type="number" step="0.01" value={editingPersonnel.config.salary} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, config: { ...editingPersonnel.config, salary: event.target.value } })} /></label>
          <label>Auxilio de transporte<select value={String(editingPersonnel.config.transportAllowance)} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, config: { ...editingPersonnel.config, transportAllowance: event.target.value === "true" } })}><option value="true">Sí aplica</option><option value="false">No aplica</option></select></label>
          <label>Estado<select value={String(editingPersonnel.config.active)} onChange={(event) => setEditingPersonnel({ ...editingPersonnel, config: { ...editingPersonnel.config, active: event.target.value === "true" } })}><option value="true">Activo</option><option value="false">Inactivo</option></select></label>
          <div className="action-row"><button className="primary">Guardar ficha</button><button type="button" onClick={() => setEditingPersonnel(null)}>Cancelar</button></div>
        </form>}
        {editingSupplier && <form className="form-grid supplier-profile" onSubmit={saveSupplier}>
          <div className="wide-field"><h3>Ficha de {editingSupplier.value}</h3><p className="hint">Los soportes (RUT, Cámara de Comercio y fichas técnicas) se cargan en Control de clientes y proveedores → Documentos, usando el nombre del proveedor.</p></div>
          <label>Clasificación<select value={editingSupplier.config.classification} onChange={(e) => setEditingSupplier({ ...editingSupplier, config: { ...editingSupplier.config, classification: e.target.value } })}><option>A</option><option>B</option><option>C</option><option>Crítico</option></select></label>
          <label>Contacto<input value={editingSupplier.config.contact} onChange={(e) => setEditingSupplier({ ...editingSupplier, config: { ...editingSupplier.config, contact: e.target.value } })} /></label>
          <label>Correo<input required type="email" value={editingSupplier.config.email} onChange={(e) => setEditingSupplier({ ...editingSupplier, config: { ...editingSupplier.config, email: e.target.value } })} /></label>
          <label>Teléfono<input required value={editingSupplier.config.phone} onChange={(e) => setEditingSupplier({ ...editingSupplier, config: { ...editingSupplier.config, phone: e.target.value } })} /></label>
          <label>NIT / RUT<input required value={editingSupplier.config.nit} onChange={(e) => setEditingSupplier({ ...editingSupplier, config: { ...editingSupplier.config, nit: e.target.value } })} /></label>
          <label>Vigencia RUT<input type="date" value={editingSupplier.config.rutExpiry} onChange={(e) => setEditingSupplier({ ...editingSupplier, config: { ...editingSupplier.config, rutExpiry: e.target.value } })} /></label>
          <label>Vigencia Cámara de Comercio<input type="date" value={editingSupplier.config.chamberExpiry} onChange={(e) => setEditingSupplier({ ...editingSupplier, config: { ...editingSupplier.config, chamberExpiry: e.target.value } })} /></label>
          <label>Próxima evaluación<input required type="date" value={editingSupplier.config.nextEvaluation} onChange={(e) => setEditingSupplier({ ...editingSupplier, config: { ...editingSupplier.config, nextEvaluation: e.target.value } })} /></label>
          <div className="action-row"><button className="primary">Guardar ficha</button><button type="button" onClick={() => setEditingSupplier(null)}>Cancelar</button></div>
        </form>}
      </section>
    );
  }

  return (
    <>
      <div className="master-intro">
        <p>Selecciona un maestro para administrar sus elementos. Cada lista se mantiene separada.</p>
      </div>
      <div className="master-grid">
        {Object.entries(MASTER_NAMES).map(([key, label]) => {
          const count = (masters[key] || []).length;
          return (
            <button className="master-card" key={key} onClick={() => openCategory(key)}>
              <span className="master-card-icon">{label.charAt(0)}</span>
              <span className="master-card-copy">
                <strong>{label}</strong>
                <small>{count} {count === 1 ? "elemento" : "elementos"} registrados</small>
              </span>
              <span className="master-card-arrow" aria-hidden="true">→</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Documents({ moduleId, documents, notify }) {
  const [form, setForm] = useState({ name: "", tipo: "Programa", ver: "1", rev: "" });
  const download = async (item) => {
    try {
      const documentData = await api(`/modules/${moduleId}/documents/${item.id}`);
      if (!documentData.data) throw new Error("Este documento no tiene un archivo adjunto.");
      const link = document.createElement("a");
      link.href = documentData.data;
      link.download = documentData.file || item.name;
      link.click();
    } catch (reason) {
      window.alert(reason.message);
    }
  };
  const add = async (event) => {
    event.preventDefault();
    const file = event.currentTarget.file.files[0];
    if (file && file.size > 1_500_000) return window.alert("El archivo no puede superar 1,5 MB.");
    let data = "";
    try {
      data = file ? await fileToDataUrl(file) : "";
    } catch (reason) {
      return window.alert(reason.message);
    }
    const saved = await notify(() => api(`/modules/${moduleId}/documents`, {
      method: "POST",
      body: JSON.stringify({ ...form, file: file?.name || "", data }),
    }), "Documento guardado.");
    if (saved) setForm({ name: "", tipo: "Programa", ver: "1", rev: "" });
  };
  return (
    <>
      <section className="card">
        <h2>Subir documento</h2>
        <form className="form-grid" onSubmit={add}>
          <label>Nombre<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>Tipo<select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>{["Programa", "Formato", "Procedimiento", "Registro", "Otro"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label>Versión<input value={form.ver} onChange={(e) => setForm({ ...form, ver: e.target.value })} /></label>
          <label>Próxima revisión<input type="date" value={form.rev} onChange={(e) => setForm({ ...form, rev: e.target.value })} /></label>
          <label>Archivo<input name="file" type="file" /></label>
          <button className="primary">Guardar documento</button>
        </form>
        <p className="hint">Los archivos de hasta 1,5 MB se almacenan con sus datos en Neon.</p>
      </section>
      <section className="card"><h2>Documentos registrados</h2>
        {documents.length ? <Table headers={["Documento", "Tipo", "Versión", "Revisión", "Archivo", ""]}>
          {documents.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.tipo}</td><td>{item.ver}</td><td>{item.rev || "—"}</td><td>{item.file ? <button className="link-button" onClick={() => download(item)}>Descargar {item.file}</button> : "—"}</td><td><button className="danger-button" onClick={() => requestConfirm({ title: "Eliminar documento", message: `Se eliminará “${item.name}”${item.file ? " y su archivo adjunto" : ""}.` }).then((confirmed) => confirmed && notify(() => api(`/modules/${moduleId}/documents/${item.id}`, { method: "DELETE" }), "Documento eliminado."))}>Eliminar</button></td></tr>)}
        </Table> : <Empty />}</section>
    </>
  );
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error("No fue posible leer el archivo."));
    reader.readAsDataURL(file);
  });
}

function Formats({ moduleId, formats, notify, onSelectFormat, canManage }) {
  const [editing, setEditing] = useState(null);
  const startNew = () => setEditing({ name: "", freq: "Diario", fields: [newField()], config: defaultFormatConfig(moduleId) });
  const edit = (format) => setEditing({ ...format, config: { ...defaultFormatConfig(moduleId), ...(format.config || {}) }, fields: format.fields.map((field) => ({ ...field })) });
  const updateField = (index, key, value) => setEditing((current) => ({
    ...current, fields: current.fields.map((field, i) => i === index ? { ...field, [key]: value } : field),
  }));
  const save = async () => {
    if (!editing.name.trim() || !editing.fields.length || editing.fields.some((field) => !field.n.trim())) {
      return window.alert("Ingresa el nombre del formato y el nombre de cada campo.");
    }
    const method = editing.id ? "PUT" : "POST";
    const url = `/modules/${moduleId}/formats${editing.id ? `/${editing.id}` : ""}`;
    const saved = await notify(() => api(url, { method, body: JSON.stringify(editing) }), "Formato guardado.", "bootstrap");
    if (saved) setEditing(null);
  };
  return (
    <>
      {editing ? <section className="card">
        <h2>{editing.id ? "Editar formato" : "Nuevo formato"}</h2>
        <div className="form-grid">
          <label>Nombre<input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} /></label>
          <label>Frecuencia<select value={editing.freq} onChange={(e) => setEditing({ ...editing, freq: e.target.value })}>{["Diario", "Semanal", "Quincenal", "Mensual", "Por evento"].map((value) => <option key={value}>{value}</option>)}</select></label>
          <label>Modo de diligenciamiento<select value={editing.config?.bulkMode || "none"} onChange={(e) => setEditing({ ...editing, config: { ...(editing.config || {}), bulkMode: e.target.value, defaultResult: e.target.value === "surfaces" ? "Cumple" : "" } })}>
            <option value="none">Registro normal</option><option value="personnel">Varias personas</option><option value="surfaces">Todas las superficies</option>
          </select></label>
          <label>Adjunto de soporte<select value={editing.config?.allowAttachment ? "yes" : "no"} onChange={(e) => setEditing({ ...editing, config: { ...(editing.config || {}), allowAttachment: e.target.value === "yes" } })}>
            <option value="no">No permitir adjunto</option><option value="yes">Permitir PDF adjunto</option>
          </select></label>
          {editing.config?.bulkMode === "surfaces" && <label>Resultado inicial<select value={editing.config.defaultResult || "Cumple"} onChange={(e) => setEditing({ ...editing, config: { ...editing.config, defaultResult: e.target.value } })}><option>Cumple</option><option>No cumple</option></select></label>}
        </div>
        {editing.config?.bulkMode === "personnel" && <p className="hint">Los campos “Cumple / No cumple” serán los criterios que se repetirán para cada persona seleccionada.</p>}
        {editing.config?.bulkMode === "surfaces" && <p className="hint">El registro incluirá automáticamente todas las superficies del maestro. No uses este modo para concentración.</p>}
        <Table headers={["Campo", "Tipo", "Unidad u opciones", "Mínimo", "Máximo", ""]}>
          {editing.fields.map((field, index) => <tr key={index}>
            <td><input value={field.n} onChange={(e) => updateField(index, "n", e.target.value)} /></td>
            <td><select value={field.t} onChange={(e) => updateField(index, "t", e.target.value)}>{Object.entries(FIELD_TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></td>
            <td><input value={field.u} placeholder={field.t === "sel" ? "opción 1, opción 2" : ""} onChange={(e) => updateField(index, "u", e.target.value)} /></td>
            <td><input type="number" step="any" value={field.min ?? ""} onChange={(e) => updateField(index, "min", e.target.value)} /></td>
            <td><input type="number" step="any" value={field.max ?? ""} onChange={(e) => updateField(index, "max", e.target.value)} /></td>
            <td><button className="icon-button" onClick={() => setEditing({ ...editing, fields: editing.fields.filter((_, i) => i !== index) })}>×</button></td>
          </tr>)}
        </Table>
        <div className="action-row">
          <button onClick={() => setEditing({ ...editing, fields: [...editing.fields, newField()] })}>+ Agregar campo</button>
          <button className="primary" onClick={save}>Guardar formato</button>
          <button onClick={() => setEditing(null)}>Cancelar</button>
        </div>
      </section> : <div className="action-row no-print"><button className="primary" onClick={startNew}>+ Crear formato</button></div>}
      <section className="card"><h2>Formatos</h2>
        {formats.length ? <Table headers={["Formato", "Frecuencia", "Campos", "Acciones"]}>
          {formats.map((format) => <tr key={format.id}><td>{format.name}</td><td>{format.freq}</td><td>{format.fields.map((field) => field.n).join(", ")}</td>
            <td className="action-cell"><button onClick={() => onSelectFormat(format.id)}>Registrar</button><button disabled={!canManage} title={!canManage ? "Solo un administrador puede editar" : ""} onClick={() => edit(format)}>Editar</button><button disabled={!canManage} className="danger-button" onClick={() => {
              requestConfirm({ title: `Eliminar ${format.name}`, message: "Los registros existentes se conservarán, pero el formato dejará de estar disponible." }).then((confirmed) => confirmed && notify(() => api(`/modules/${moduleId}/formats/${format.id}`, { method: "DELETE" }), "Formato eliminado.", "bootstrap"));
            }}>Eliminar</button></td></tr>)}
        </Table> : <Empty>Crea tu primer formato para empezar.</Empty>}</section>
    </>
  );
}

function Records({ moduleId, program, masters, month, notify, preferredFormatId, refreshKey, canManage }) {
  const [formatId, setFormatId] = useState(program.formats[0]?.id || "");
  const [values, setValues] = useState({});
  const [bulkResults, setBulkResults] = useState({});
  const [meta, setMeta] = useState({ date: dateForMonth(month), resp: "", obs: "" });
  const [history, setHistory] = useState({ items: [], total: 0, page: 1, pageSize: 10, pages: 0 });
  const [historyPage, setHistoryPage] = useState(1);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [trendRecords, setTrendRecords] = useState([]);
  const [trendsLoading, setTrendsLoading] = useState(false);
  const [attachments, setAttachments] = useState([]);
  useEffect(() => {
    if (preferredFormatId && program.formats.some((format) => format.id === preferredFormatId)) {
      setFormatId(preferredFormatId);
    } else if (!program.formats.some((format) => format.id === formatId)) {
      setFormatId(program.formats[0]?.id || "");
    }
  }, [preferredFormatId, program.formats, formatId]);
  useEffect(() => {
    setMeta((current) => current.date.startsWith(`${month}-`)
      ? current
      : { ...current, date: dateForMonth(month) });
    setHistoryPage(1);
  }, [moduleId, month]);
  useEffect(() => {
    if (!formatId) {
      setHistory({ items: [], total: 0, page: 1, pageSize: 10, pages: 0 });
      setHistoryLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    setHistoryLoading(true);
    setHistoryError("");
    setHistory({ items: [], total: 0, page: historyPage, pageSize: 10, pages: 0 });
    const query = new URLSearchParams({
      month,
      format: formatId,
      page: String(historyPage),
      limit: "10",
    });
    api(`/modules/${encodeURIComponent(moduleId)}/records?${query}`, { signal: controller.signal })
      .then((result) => {
        setHistory(result);
        if (result.pages > 0 && historyPage > result.pages) setHistoryPage(result.pages);
      })
      .catch((reason) => {
        if (reason.name !== "AbortError") setHistoryError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [moduleId, month, formatId, historyPage, refreshKey]);
  const format = program.formats.find((item) => item.id === formatId);
  const rows = format ? history.items : [];
  const bulkMode = format?.config?.bulkMode || "none";
  const criteria = bulkCriteria(format);
  const bulkMasters = bulkMode === "personnel" ? (masters.personal || []) : bulkMode === "surfaces" ? (masters.superficies || []) : [];
  const showTrends = moduleId === "agua" || moduleId === "temp";
  const numericFields = format?.fields.filter((field) => field.t === "num") || [];
  const equipmentField = format?.fields.find((field) => field.t === "equipo");
  const selectedEquipment = moduleId === "temp" && equipmentField
    ? (masters.equipos || []).find((item) => item.value === values[equipmentField.n])
    : null;
  useEffect(() => {
    if (bulkMode !== "surfaces") return;
    const initialResult = format?.config?.defaultResult || "Cumple";
    setBulkResults(Object.fromEntries((masters.superficies || []).map((item) => [item.id, bulkResults[item.id] || initialResult])));
  }, [formatId, bulkMode, masters.superficies]);
  useEffect(() => {
    if (!showTrends || !formatId) {
      setTrendRecords([]);
      setTrendsLoading(false);
      return undefined;
    }
    const controller = new AbortController();
    const query = new URLSearchParams({ month, format: formatId });
    setTrendsLoading(true);
    api(`/modules/${encodeURIComponent(moduleId)}/records?${query}`, { signal: controller.signal })
      .then(setTrendRecords)
      .catch((reason) => {
        if (reason.name !== "AbortError") setHistoryError(reason.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setTrendsLoading(false);
      });
    return () => controller.abort();
  }, [moduleId, month, formatId, refreshKey, showTrends]);
  const save = async (event) => {
    event.preventDefault();
    if (!format) return;
    if (!meta.date.startsWith(`${month}-`)) {
      setHistoryError("La fecha debe pertenecer al mes de trabajo seleccionado.");
      return;
    }
    let bulkValue;
    if (bulkMode === "personnel") {
      bulkValue = { mode: bulkMode, items: bulkMasters.filter((item) => bulkResults[item.id]).map((item) => ({ masterId: item.id, results: bulkResults[item.id] })) };
    } else if (bulkMode === "surfaces") {
      bulkValue = { mode: bulkMode, items: bulkMasters.map((item) => ({ masterId: item.id, result: bulkResults[item.id] || format.config?.defaultResult || "Cumple" })) };
    }
    const recordValues = bulkValue ? { ...values, __bulk: bulkValue } : values;
    const saved = await notify(() => api(`/modules/${moduleId}/records`, {
      method: "POST",
      body: JSON.stringify({ fmt: format.id, ...meta, month, vals: recordValues, attachments }),
    }), "Registro guardado.");
    if (saved) { setValues({}); setBulkResults({}); setAttachments([]); setMeta({ date: dateForMonth(month), resp: "", obs: "" }); }
  };
  if (!program.formats.length) return <section className="card"><Empty>Crea primero un formato en la pestaña Formatos.</Empty></section>;
  return (
    <>
      <section className="card">
        <h2>Nuevo registro</h2>
        <label className="compact-label">Formato<select id="record-format" value={formatId} onChange={(e) => { setFormatId(e.target.value); setValues({}); setBulkResults({}); }}>{program.formats.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {format && <form className="form-grid record-form" onSubmit={save}>
          <label>Fecha<input type="date" required min={`${month}-01`} max={endOfMonth(month)} value={meta.date} onChange={(e) => setMeta({ ...meta, date: e.target.value })} /></label>
          <label>Responsable<input list="personnel-records" value={meta.resp} onChange={(e) => setMeta({ ...meta, resp: e.target.value })} /></label><PersonnelOptions id="personnel-records" items={masters.personal || []} />
          {normalFields(format).map((field) => {
            const usesEquipmentRange = selectedEquipment?.config && field.t === "num" && field.n.toLocaleLowerCase("es").includes("temperatura");
            const effectiveField = usesEquipmentRange
              ? { ...field, min: selectedEquipment.config.min, max: selectedEquipment.config.max }
              : field;
            return <FieldInput key={field.n} field={effectiveField} masters={masters} value={values[field.n] ?? ""} onChange={(value) => setValues({ ...values, [field.n]: value })} />;
          })}
          {bulkMode === "personnel" && <PersonnelReviewMatrix personnel={bulkMasters} criteria={criteria} results={bulkResults} onChange={setBulkResults} />}
          {bulkMode === "surfaces" && <SurfaceReviewMatrix surfaces={bulkMasters} results={bulkResults} defaultResult={format.config?.defaultResult || "Cumple"} onChange={setBulkResults} />}
          <label className="wide-field">Observaciones<input value={meta.obs} onChange={(e) => setMeta({ ...meta, obs: e.target.value })} /></label>
          {format.config?.allowAttachment && <label className="wide-field">Adjuntos / soportes PDF (máx. 10 archivos de 1,5 MB)<input type="file" multiple accept="application/pdf,.pdf" onChange={async (e) => {
            const files = [...(e.target.files || [])];
            if (!files.length) return setAttachments([]);
            if (files.length > 10 || files.some((file) => file.type !== "application/pdf" || file.size > 1_500_000)) { e.target.value = ""; return setHistoryError("Selecciona máximo 10 PDF de 1,5 MB cada uno."); }
            setAttachments(await Promise.all(files.map(async (file) => ({ name: file.name, mime: file.type, data: await readFile(file) }))));
          }} /></label>}
          <button className="primary">Guardar registro</button>
        </form>}
      </section>
      {showTrends && numericFields.length > 0 && <section className="card">
        <div className="section-heading"><div><h2>Gráficas del histórico</h2><p>Tendencias de {format.name} en {month}</p></div></div>
        {trendsLoading ? <p role="status">Cargando gráficas…</p> : <div className="record-trends">
          {numericFields.map((field) => {
            const series = trendRecords
              .filter((record) => record.vals?.[field.n] !== "" && record.vals?.[field.n] != null)
              .sort((a, b) => a.date.localeCompare(b.date))
              .map((record) => ({ date: record.date, value: Number(record.vals[field.n]) }))
              .filter((record) => Number.isFinite(record.value));
            return <article className="record-trend" key={field.n}>
              <h3>{field.n}{field.u ? ` (${field.u})` : ""}</h3>
              <TrendChart rows={series} field={field} />
            </article>;
          })}
        </div>}
      </section>}
      <section className="card"><h2>Histórico {month} · {history.total}</h2>
        {historyError && <p className="message error" role="alert">{historyError}</p>}
        {historyLoading ? <p role="status">Cargando registros…</p> : rows.length ? <Table
          headers={bulkMode === "none" ? ["Fecha", "Responsable", ...format.fields.map((field) => field.n), "Observaciones", "Estado", ""] : ["Fecha", "Responsable", bulkMode === "personnel" ? "Personal revisado" : "Superficies revisadas", "Observaciones", "Estado", ""]}
          serverPagination={{
            page: history.page,
            pageSize: history.pageSize,
            pages: history.pages,
            total: history.total,
            onPageChange: setHistoryPage,
          }}>
          {rows.map((record) => <tr key={record.id} className={record.devs.length ? "bad-row" : ""}>
            <td>{record.date}</td><td>{record.resp || "—"}</td>{bulkMode === "none" ? format.fields.map((field) => <td key={field.n} className={record.devs.some((item) => item.startsWith(`${field.n}:`)) ? "bad-value" : ""}>{record.vals[field.n] ?? ""}</td>) : <td><BulkReviewDetails bulk={record.vals?.__bulk} /></td>}
            <td>{record.obs}</td><td><StatusTag bad={record.devs.length > 0}>{record.devs.length ? "Desviación" : "OK"}</StatusTag></td>
            <td>{(record.attachments || []).map((attachment) => <button key={attachment.id} onClick={async () => { const file = await api(`/modules/${moduleId}/records/${record.id}/attachments/${attachment.id}`); const link = document.createElement("a"); link.href = file.data; link.download = file.name; link.click(); }}>{attachment.name} · {attachment.mime} · {new Date(attachment.createdAt).toLocaleDateString("es-CO")}</button>)}{!record.attachments?.length && record.attachmentName && <button onClick={async () => { const file = await api(`/modules/${moduleId}/records/${record.id}/attachment`); const link = document.createElement("a"); link.href = file.data; link.download = file.name; link.click(); }}>Descargar soporte</button>}{canManage && <button className="danger-button" onClick={() => {
              requestConfirm({ title: "Eliminar registro", message: `Se eliminará el registro del ${record.date}.`, detail: "Esta acción no se puede deshacer." }).then((confirmed) => confirmed && notify(() => api(`/modules/${moduleId}/records/${record.id}`, { method: "DELETE" }), "Registro eliminado."));
            }}>Eliminar</button>}</td>
          </tr>)}
        </Table> : <Empty>No hay registros para este formato y mes.</Empty>}</section>
    </>
  );
}

function FieldInput({ field, masters, value, onChange }) {
  const masterCategory = { producto: "productos", area: "areas", punto: "puntos", proveedor: "proveedores", cliente: "clientes", equipo: "equipos", responsable: "personal", superficie: "superficies", utensilio: "utensilios", tipo_plaga: "tipos_plagas" }[field.t];
  const label = `${field.n}${field.t === "num" && (field.u || field.min !== "" || field.max !== "") ? ` (${field.u}${field.min !== "" || field.max !== "" ? ` ${field.min ?? ""}–${field.max ?? ""}` : ""})` : ""}`;
  if (field.t === "chk") return <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Seleccionar…</option><option>Sí</option><option>No</option></select></label>;
  if (field.t === "cumple") return <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Seleccionar…</option><option>Cumple</option><option>No cumple</option></select></label>;
  if (field.t === "sel") return <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Seleccionar…</option>{String(field.u || "").split(",").map((item) => item.trim()).filter(Boolean).map((item) => <option key={item}>{item}</option>)}</select></label>;
  if (field.t === "equipo") return <label>{label}<select value={value} onChange={(e) => onChange(e.target.value)}><option value="">Seleccionar…</option>{(masters.equipos || []).map((item) => <option key={item.id} value={item.value}>{item.value}{item.config?.type ? ` · ${item.config.type} (${item.config.min} a ${item.config.max} °C)` : ""}</option>)}</select></label>;
  if (masterCategory) return <label>{label}<input list={`master-${field.t}`} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Elegir o escribir" /><datalist id={`master-${field.t}`}>{(masters[masterCategory] || []).map((item) => <option key={item.id} value={item.value} />)}</datalist></label>;
  return <label>{label}<input type={field.t === "num" ? "number" : field.t === "date" ? "date" : field.t === "time" ? "time" : "text"} step={field.t === "num" ? "any" : undefined} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}

function PersonnelReviewMatrix({ personnel, criteria, results, onChange }) {
  const togglePerson = (person, selected) => onChange((current) => {
    if (!selected) return Object.fromEntries(Object.entries(current).filter(([id]) => id !== person.id));
    return { ...current, [person.id]: Object.fromEntries(criteria.map((field) => [field.n, ""])) };
  });
  const updateResult = (personId, criterion, result) => onChange((current) => ({
    ...current, [personId]: { ...current[personId], [criterion]: result },
  }));
  return <fieldset className="bulk-review wide-field"><legend>Personal que asistió</legend>
    {!criteria.length && <p className="message error">Este formato todavía no tiene criterios “Cumple / No cumple”. Agrégalos desde la pestaña Formatos.</p>}
    {!personnel.length && <p className="hint">No hay personas registradas en el maestro de Personal.</p>}
    <div className="bulk-selector">{personnel.map((person) => <label key={person.id}><input type="checkbox" checked={Boolean(results[person.id])} onChange={(event) => togglePerson(person, event.target.checked)} />{person.value}</label>)}</div>
    {Object.keys(results).length > 0 && criteria.length > 0 && <div className="table-wrap"><table><thead><tr><th>Persona</th>{criteria.map((field) => <th key={field.n}>{field.n}</th>)}</tr></thead><tbody>
      {personnel.filter((person) => results[person.id]).map((person) => <tr key={person.id}><td>{person.value}</td>{criteria.map((field) => <td key={field.n}><select required value={results[person.id]?.[field.n] || ""} onChange={(event) => updateResult(person.id, field.n, event.target.value)}><option value="">Seleccionar…</option><option>Cumple</option><option>No cumple</option></select></td>)}</tr>)}
    </tbody></table></div>}
  </fieldset>;
}

function SurfaceReviewMatrix({ surfaces, results, defaultResult, onChange }) {
  return <fieldset className="bulk-review wide-field"><legend>Revisión de superficies</legend>
    {!surfaces.length && <p className="hint">No hay superficies registradas en el maestro.</p>}
    <div className="surface-review-grid">{surfaces.map((surface) => <label key={surface.id}>{surface.value}<select value={results[surface.id] || defaultResult} onChange={(event) => onChange((current) => ({ ...current, [surface.id]: event.target.value }))}><option>Cumple</option><option>No cumple</option></select></label>)}</div>
  </fieldset>;
}

function BulkReviewDetails({ bulk }) {
  if (!bulk?.items?.length) return "—";
  return <div className="bulk-details">{bulk.items.map((item) => <div key={item.masterId}><strong>{item.masterName || item.masterId}</strong>{bulk.mode === "personnel"
    ? <span>{Object.entries(item.results || {}).map(([criterion, result]) => `${criterion}: ${result}`).join(" · ")}</span>
    : <span className={item.result === "No cumple" ? "bad-value" : ""}>{item.result}</span>}</div>)}</div>;
}

function Schedules({ moduleId, schedules, notify, personnel, canManage }) {
  const [form, setForm] = useState({ name: "", date: TODAY, rep: "Única", resp: "" });
  const add = async (event) => {
    event.preventDefault();
    const saved = await notify(() => api(`/modules/${moduleId}/schedules`, { method: "POST", body: JSON.stringify(form) }), "Actividad agregada.");
    if (saved) setForm({ name: "", date: TODAY, rep: "Única", resp: "" });
  };
  const orderedSchedules = [...schedules].sort((a, b) =>
    String(a.date).localeCompare(String(b.date)) || String(a.name).localeCompare(String(b.name), "es"),
  );
  return <>
    <section className="card"><h2>Agregar actividad</h2><form className="form-grid" onSubmit={add}>
      <label>Actividad<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
      <label>Fecha<input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></label>
      <label>Repetir<select value={form.rep} onChange={(e) => setForm({ ...form, rep: e.target.value })}>{[["Única", "Única"], ["1", "Diaria"], ["7", "Semanal"], ["15", "Quincenal"], ["30", "Mensual"], ["90", "Trimestral"], ["180", "Semestral"], ["365", "Anual"]].map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label>Responsable<input list="personnel-schedules" value={form.resp} onChange={(e) => setForm({ ...form, resp: e.target.value })} /></label><PersonnelOptions id="personnel-schedules" items={personnel} /><button className="primary">Agregar</button>
    </form></section>
    <section className="card"><h2>Cronograma</h2><p className="hint">Ordenado de la fecha más próxima a la más lejana.</p>{orderedSchedules.length ? <Table headers={["Actividad", "Fecha", "Repetición", "Responsable", "Estado", ""]}>
      {orderedSchedules.map((item) => <tr key={item.id}><td>{item.name}</td><td>{item.date}</td><td>{item.rep === "Única" ? "Única" : `Cada ${item.rep} días`}</td><td>{item.resp || "—"}</td><td><StatusTag bad={!item.ok && item.date < TODAY}>{item.ok ? "Cumplida" : item.date < TODAY ? "Vencida" : "Pendiente"}</StatusTag></td>
        <td className="action-cell">{!item.ok && <button disabled={!canManage} onClick={() => notify(() => api(`/modules/${moduleId}/schedules/${item.id}/complete`, { method: "POST", body: JSON.stringify({}) }), "Actividad marcada como cumplida.")}>✓ Cumplir</button>}<button disabled={!canManage} className="danger-button" onClick={() => requestConfirm({ title: "Eliminar actividad", message: `Se eliminará “${item.name}” del cronograma.` }).then((confirmed) => confirmed && notify(() => api(`/modules/${moduleId}/schedules/${item.id}`, { method: "DELETE" }), "Actividad eliminada."))}>Eliminar</button></td></tr>)}
    </Table> : <Empty />}</section>
  </>;
}

function Actions({ moduleId, actions, notify, personnel, canManage }) {
  const [form, setForm] = useState({ desc: "", resp: "", due: new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) });
  const [editing, setEditing] = useState(null);
  const add = async (event) => {
    event.preventDefault();
    const saved = await notify(() => api(`/modules/${moduleId}/actions`, { method: "POST", body: JSON.stringify(form) }), "Acción correctiva creada.");
    if (saved) setForm({ desc: "", resp: "", due: form.due });
  };
  const manage = (item) => setEditing({
    id: item.id,
    desc: item.desc,
    resp: item.resp || "",
    due: item.due,
    e: item.e,
    correction: item.correction || "",
    cause: item.cause || "",
    actionPlan: item.actionPlan || "",
    evidence: item.evidence || "",
    evidences: item.evidences || [],
    verification: item.verification || "",
    closedBy: item.closedBy || "",
  });
  const saveManagement = async (event) => {
    event.preventDefault();
    const saved = await notify(
      () => api(`/modules/${moduleId}/actions/${editing.id}`, { method: "PUT", body: JSON.stringify(editing) }),
      editing.e === "Cerrada" ? "Acción verificada y cerrada." : "Seguimiento de la acción actualizado.",
    );
    if (saved) setEditing(null);
  };
  return <>
    <section className="card"><h2>Crear acción correctiva</h2><form className="form-grid" onSubmit={add}>
      <label className="wide-field">Descripción<input required value={form.desc} onChange={(e) => setForm({ ...form, desc: e.target.value })} /></label>
      <label>Responsable<input list="personnel-actions-new" value={form.resp} onChange={(e) => setForm({ ...form, resp: e.target.value })} /></label><PersonnelOptions id="personnel-actions-new" items={personnel} />
      <label>Fecha límite<input type="date" required value={form.due} onChange={(e) => setForm({ ...form, due: e.target.value })} /></label><button className="primary">Crear acción</button>
    </form></section>
    {editing && <section className="card corrective-management">
      <div className="section-heading"><div><h2>Gestionar acción correctiva</h2><p>{editing.desc}</p></div></div>
      <form className="form-grid" onSubmit={saveManagement}>
        <label>Responsable<input required list="personnel-actions-edit" value={editing.resp} onChange={(e) => setEditing({ ...editing, resp: e.target.value })} /></label><PersonnelOptions id="personnel-actions-edit" items={personnel} />
        <label>Fecha límite<input required type="date" value={editing.due} onChange={(e) => setEditing({ ...editing, due: e.target.value })} /></label>
        <label>Estado<select value={editing.e} onChange={(e) => setEditing({ ...editing, e: e.target.value })}>
          <option>Abierta</option><option>En proceso</option><option>Pendiente de verificación</option><option>Cerrada</option>
        </select></label>
        <label className="wide-field">Corrección inmediata<textarea required={editing.e === "Cerrada"} value={editing.correction} onChange={(e) => setEditing({ ...editing, correction: e.target.value })} placeholder="¿Qué se hizo para controlar el problema en el momento?" /></label>
        <label className="wide-field">Causa identificada<textarea required={editing.e === "Cerrada"} value={editing.cause} onChange={(e) => setEditing({ ...editing, cause: e.target.value })} placeholder="¿Por qué ocurrió el incumplimiento?" /></label>
        <label className="wide-field">Plan de acción correctiva<textarea required={editing.e === "Cerrada"} value={editing.actionPlan} onChange={(e) => setEditing({ ...editing, actionPlan: e.target.value })} placeholder="¿Qué evitará que vuelva a suceder?" /></label>
        <label className="wide-field">Nota de evidencia (opcional)<textarea value={editing.evidence} onChange={(e) => setEditing({ ...editing, evidence: e.target.value })} placeholder="Referencia o nota adicional" /></label>
        <ActionEvidences moduleId={moduleId} action={editing} notify={notify} onChange={(evidences) => setEditing({ ...editing, evidences })} />
        <label className="wide-field">Verificación de eficacia<textarea required={editing.e === "Cerrada"} value={editing.verification} onChange={(e) => setEditing({ ...editing, verification: e.target.value })} placeholder="Resultado del seguimiento que demuestra que la acción funcionó" /></label>
        <label>Responsable del cierre<input required={editing.e === "Cerrada"} list="personnel-actions-edit" value={editing.closedBy} onChange={(e) => setEditing({ ...editing, closedBy: e.target.value })} /></label>
        <div className="action-row"><button className="primary">Guardar seguimiento</button><button type="button" onClick={() => setEditing(null)}>Cancelar</button></div>
      </form>
      {editing.e === "Cerrada" && <p className="hint">La acción solo se cerrará si todos los campos y la verificación de eficacia están completos.</p>}
    </section>}
    <section className="card"><h2>Acciones</h2>{actions.length ? <Table headers={["Acción", "Responsable", "Límite", "Estado", "Seguimiento", ""]}>
      {actions.map((item) => <tr className={item.e !== "Cerrada" && item.due < TODAY ? "bad-row" : ""} key={item.id}><td>{item.desc}</td><td>{item.resp || "—"}</td><td>{item.due}</td><td><StatusTag bad={item.e !== "Cerrada"}>{item.e}</StatusTag></td><td>{item.e === "Cerrada" ? `${item.closedOn || ""} · ${item.closedBy || ""}` : item.actionPlan || "Pendiente de documentar"}</td><td className="action-cell">
        <button disabled={!canManage} onClick={() => manage(item)}>{item.e === "Cerrada" ? "Ver / editar" : "Gestionar"}</button>
        <button disabled={!canManage} className="danger-button" onClick={() => requestConfirm({ title: "Eliminar acción correctiva", message: `Se eliminará “${item.desc}”.`, detail: "También se perderán sus evidencias asociadas." }).then((confirmed) => confirmed && notify(() => api(`/modules/${moduleId}/actions/${item.id}`, { method: "DELETE" }), "Acción eliminada."))}>Eliminar</button>
      </td></tr>)}
    </Table> : <Empty />}</section>
  </>;
}

function PersonnelOptions({ id, items }) {
  return <datalist id={id}>{items.map((item) => <option key={item.id} value={item.value}>{item.config?.cargo || ""}</option>)}</datalist>;
}

function ActionEvidences({ moduleId, action, notify, onChange }) {
  const [draft, setDraft] = useState({ type: "Documento", description: "", file: null });
  const [feedback, setFeedback] = useState("");
  const upload = async () => {
    setFeedback("");
    if (!draft.file) return setFeedback("Selecciona un archivo o fotografía.");
    if (!draft.description.trim()) return setFeedback("Escribe una descripción para la evidencia.");
    if (draft.file.size > 1_500_000) return setFeedback("El archivo debe pesar máximo 1,5 MB.");
    try {
      const data = await fileToDataUrl(draft.file);
      const created = await api(`/modules/${moduleId}/actions/${action.id}/evidences`, { method: "POST", body: JSON.stringify({ type: draft.type, description: draft.description, fileName: draft.file.name, mimeType: draft.file.type || "application/octet-stream", data }) });
      onChange([...(action.evidences || []), created]);
      setDraft({ type: "Documento", description: "", file: null });
      await notify(() => Promise.resolve(), "Evidencia adjuntada.");
    } catch (error) { setFeedback(`No fue posible cargar la evidencia: ${error.message}`); }
  };
  const download = async (item) => { setFeedback(""); try { const result = await api(`/modules/${moduleId}/actions/${action.id}/evidences/${item.id}`); const link = document.createElement("a"); link.href = result.data; link.download = result.fileName; link.click(); } catch (error) { setFeedback(`No fue posible descargar la evidencia: ${error.message}`); } };
  const remove = async (item) => { if (!await requestConfirm({ title: "Eliminar evidencia", message: `Se eliminará “${item.fileName}”.`, detail: "El archivo adjunto no podrá recuperarse." })) return; setFeedback(""); try { await api(`/modules/${moduleId}/actions/${action.id}/evidences/${item.id}`, { method: "DELETE" }); onChange((action.evidences || []).filter((row) => row.id !== item.id)); await notify(() => Promise.resolve(), "Evidencia eliminada."); } catch (error) { setFeedback(`No fue posible eliminar la evidencia: ${error.message}`); } };
  return <div className="wide-field evidence-panel"><h3>Archivos y fotografías</h3>{(action.evidences || []).map((item) => <div className="evidence-row" key={item.id}><div><strong>{item.type} · {item.fileName}</strong><small>{item.description}</small></div><button type="button" onClick={() => download(item)}>Ver / descargar</button><button type="button" className="danger-button" onClick={() => remove(item)}>Eliminar</button></div>)}
    <div className="evidence-upload"><label>Tipo<select value={draft.type} onChange={(e) => setDraft({ ...draft, type: e.target.value })}>{["Documento", "Fotografía", "Registro", "Orden de trabajo", "Otro"].map((type) => <option key={type}>{type}</option>)}</select></label><label>Descripción<input value={draft.description} maxLength="500" onChange={(e) => setDraft({ ...draft, description: e.target.value })} /></label><label>Archivo o fotografía<input type="file" accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.csv,.txt" onChange={(e) => setDraft({ ...draft, file: e.target.files[0] || null })} /></label><button type="button" onClick={upload}>Adjuntar evidencia</button></div>{feedback && <p className="message error" role="alert">{feedback}</p>}
  </div>;
}

function Alerts({ alerts }) {
  return <section className="card"><h2>Alertas del mes</h2><AlertList alerts={alerts} /></section>;
}

function Report({ report, month, onPrint }) {
  if (!report) return <section className="card muted">Cargando informe…</section>;
  return <>
    <div className="card no-print action-row"><button className="primary" onClick={onPrint}>Imprimir / guardar PDF</button><button onClick={() => exportReportCsv(report, month)}>Descargar CSV (Excel)</button></div>
    <div className="card printable-report">
      <h2>Informe · {month}</h2><Stats totals={report.totals} />
      <h2>Alertas</h2><AlertList alerts={report.alerts} />
      <h2>Registros</h2><ReportRows report={report} />
    </div>
  </>;
}

function ReportRows({ report }) {
  return report.records.length ? <Table headers={["Programa", "Formato", "Fecha", "Responsable", "Datos", "Desviaciones", "Observaciones"]}>
    {report.records.map((row, index) => <tr className={row.deviations.length ? "bad-row" : ""} key={`${row.moduleId}-${row.date}-${index}`}>
      <td>{row.moduleName}</td><td>{row.format}</td><td>{row.date}</td><td>{row.responsible}</td>
      <td>{formatRecordValues(row.values)}</td><td>{row.deviations.join(" | ")}</td><td>{row.observations}</td>
    </tr>)}
  </Table> : <Empty>No hay registros para este periodo.</Empty>;
}

function exportReportCsv(report, month) {
  if (!report) return;
  const header = ["Programa", "Formato", "Fecha", "Responsable", "Datos", "Desviaciones", "Observaciones"];
  const body = report.records.map((row) => [
    row.moduleName, row.format, row.date, row.responsible,
    formatRecordValues(row.values),
    row.deviations.join(" | "), row.observations,
  ]);
  saveFile(`informe_calidad_${month}.csv`, [header, ...body].map((row) => row.map(csvCell).join(",")).join("\r\n"), "text/csv;charset=utf-8");
}

function formatRecordValues(values) {
  const regular = Object.entries(values || {}).filter(([key]) => key !== "__bulk").map(([key, value]) => `${key}=${value}`);
  const bulk = values?.__bulk;
  const repeated = (bulk?.items || []).map((item) => bulk.mode === "personnel"
    ? `${item.masterName || item.masterId} [${Object.entries(item.results || {}).map(([criterion, result]) => `${criterion}: ${result}`).join(", ")}]`
    : `${item.masterName || item.masterId}: ${item.result}`);
  return [...regular, ...repeated].join("; ");
}

function Traceability() {
  const [lot, setLot] = useState("");
  const [results, setResults] = useState(null);
  const [error, setError] = useState("");
  const search = async (event) => {
    event.preventDefault();
    setError("");
    try {
      const result = await api(`/trace?lot=${encodeURIComponent(lot)}`);
      setResults(result.results);
    } catch (reason) { setError(reason.message); }
  };
  return <>
    <section className="card"><h2>Rastreo de lote</h2><form className="inline-form" onSubmit={search}>
      <label>Número de lote (proveedor o interno)<input value={lot} onChange={(e) => setLot(e.target.value)} /></label><button className="primary">Rastrear</button>
    </form><p className="hint">Busca el lote en todos los programas y muestra los registros cronológicamente para apoyar un recall.</p>{error && <p className="error-text">{error}</p>}</section>
    {results && <section className="card"><h2>{results.length} registro(s) con el lote “{lot}”</h2>
      {results.length ? <Table headers={["Fecha", "Programa", "Formato", "Datos", "Estado"]}>
        {results.map((record) => <tr className={record.devs.length ? "bad-row" : ""} key={record.id}><td>{record.date}</td><td>{record.moduleName}</td><td>{record.formatName}</td><td>{formatRecordValues(record.vals)}</td><td>{record.devs.length ? "Desviación" : "OK"}</td></tr>)}
      </Table> : <Empty>No se encontraron coincidencias.</Empty>}
    </section>}
  </>;
}

function UserManagement({ currentUser }) {
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState(EMPTY_ACCOUNT);
  const [access, setAccess] = useState(null);
  const [accessError, setAccessError] = useState("");
  const [accessRetry, setAccessRetry] = useState(0);
  const groups = access?.groups || [];
  const groupNames = new Map(groups.map(({ id, name }) => [id, name]));
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [editingUser, setEditingUser] = useState(null);
  const isSuper = currentUser?.role === "super";

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      setUsers(await api("/auth/users"));
      setError("");
    } catch (reason) {
      setError(reason.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { loadUsers(); }, [loadUsers]);

  useEffect(() => {
    const controller = new AbortController();
    setAccessError("");
    api("/auth/access-groups", { signal: controller.signal }).then(setAccess).catch((reason) => {
      if (reason.name !== "AbortError") setAccessError(reason.message);
    });
    return () => controller.abort();
  }, [accessRetry]);

  const filteredUsers = users.filter((user) =>
    `${user.name} ${user.username} ${user.role} ${groupNames.get(user.accessGroupId) || ""}`.toLocaleLowerCase("es").includes(filter.trim().toLocaleLowerCase("es")),
  );

  const createUser = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const created = await api("/auth/users", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setNotice(`Cuenta “${created.username}” creada. Comparte la contraseña de forma segura.`);
      setForm(EMPTY_ACCOUNT);
      await loadUsers();
    } catch (reason) {
      setError(reason.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleStatus = async (user) => {
    const active = !user.active;
    const verb = active ? "activar" : "desactivar";
    if (!await requestConfirm({ title: `${active ? "Activar" : "Desactivar"} cuenta`, message: `¿Deseas ${verb} la cuenta de ${user.name} (${user.username})?`, confirmText: active ? "Sí, activar" : "Sí, desactivar" })) return;
    setError("");
    setNotice("");
    try {
      await api(`/auth/users/${user.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ active }),
      });
      setNotice(`La cuenta “${user.username}” quedó ${active ? "activa" : "desactivada"}.`);
      await loadUsers();
    } catch (reason) {
      setError(reason.message);
    }
  };

  const saveUser = async (event) => {
    event.preventDefault(); setSaving(true); setError("");
    try { await api(`/auth/users/${editingUser.id}`, { method: "PUT", body: JSON.stringify(editingUser) }); setEditingUser(null); setNotice("Cuenta actualizada."); await loadUsers(); }
    catch (reason) { setError(reason.message); } finally { setSaving(false); }
  };
  const deleteUser = async (user) => {
    if (!await requestConfirm({ title: "Eliminar cuenta", message: `Se eliminará la cuenta de ${user.name} (${user.username}).`, detail: "Esta acción no se puede deshacer.", confirmText: "Sí, eliminar" })) return;
    try { await api(`/auth/users/${user.id}`, { method: "DELETE" }); setNotice("Cuenta eliminada."); await loadUsers(); } catch (reason) { setError(reason.message); }
  };

  const roleName = (role) => ({
    super: "Super administrador",
    user_admin: "Administrador de usuarios",
    quality: "Calidad",
    user: "Usuario",
  })[role] || role;

  return (
    <>
      {accessError && <div className="message error" role="alert">{accessError}<button onClick={() => setAccessRetry((attempt) => attempt + 1)}>Reintentar</button></div>}
      {access && <AccessGroups api={api} groups={groups} modules={access.modules} onChange={(updatedGroups) => {
        const exists = (id) => !id || updatedGroups.some((group) => group.id === id);
        setAccess({ ...access, groups: updatedGroups });
        setForm((account) => exists(account.accessGroupId) ? account : { ...account, accessGroupId: null });
        setEditingUser((account) => !account || exists(account.accessGroupId) ? account : { ...account, accessGroupId: null });
      }} />}
      <section className="card">
        <h2>Crear cuenta</h2>
        <p className="hint">Cada persona inicia sesión con su propio usuario. Las contraseñas se guardan cifradas como hash y no se pueden consultar después.</p>
        {error && <div className="message error" role="alert">{error}<button onClick={() => setError("")}>Cerrar</button></div>}
        {notice && <div className="message success" role="status">{notice}<button onClick={() => setNotice("")}>Cerrar</button></div>}
        <form className="form-grid" onSubmit={createUser}>
          <label>Usuario
            <input required minLength={3} maxLength={50} pattern="[a-zA-Z0-9._\-]+" autoComplete="off" value={form.username} onChange={(event) => setForm({ ...form, username: event.target.value })} />
          </label>
          <label>Nombre
            <input required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label>Contraseña inicial
            <input type="password" required minLength={12} autoComplete="new-password" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
          </label>
          <label>Rol
            <select value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value })}>
              <option value="user">Usuario</option>
              <option value="quality">Calidad</option>
              {isSuper && <><option value="user_admin">Administrador de usuarios</option><option value="super">Super administrador</option></>}
            </select>
          </label>
          <AccessGroupField account={form} groups={groups} onChange={(accessGroupId) => setForm({ ...form, accessGroupId })} />
          <button className="primary" disabled={saving || !access}>{saving ? "Creando…" : "Crear cuenta"}</button>
        </form>
        <p className="hint">Mínimo 12 caracteres. El sistema no tiene registro público.</p>
      </section>

      {editingUser && <section className="card"><h2>Editar cuenta</h2><form className="form-grid" onSubmit={saveUser}>
        <label>Usuario<input required value={editingUser.username} onChange={(e) => setEditingUser({ ...editingUser, username: e.target.value })} /></label>
        <label>Nombre<input required value={editingUser.name} onChange={(e) => setEditingUser({ ...editingUser, name: e.target.value })} /></label>
        <label>Nueva contraseña (opcional)<input type="password" minLength={12} value={editingUser.password || ""} onChange={(e) => setEditingUser({ ...editingUser, password: e.target.value })} /></label>
        <label>Rol<select disabled={!isSuper || editingUser.id === currentUser.id} value={editingUser.role} onChange={(e) => setEditingUser({ ...editingUser, role: e.target.value })}><option value="user">Usuario</option><option value="quality">Calidad</option>{isSuper && <><option value="user_admin">Administrador de usuarios</option><option value="super">Super administrador</option></>}</select></label>
        <AccessGroupField account={editingUser} groups={groups} onChange={(accessGroupId) => setEditingUser({ ...editingUser, accessGroupId })} />
        <div className="action-row"><button className="primary" disabled={saving || !access}>Guardar cambios</button><button type="button" onClick={() => setEditingUser(null)}>Cancelar</button></div>
      </form></section>}

      <section className="card">
        <div className="users-heading">
          <div><h2>Cuentas del sistema</h2><p className="hint">Solo se muestran datos de la cuenta, nunca las contraseñas.</p></div>
          <label className="users-filter">Filtrar
            <input type="search" placeholder="Nombre, usuario, rol o grupo…" value={filter} onChange={(event) => setFilter(event.target.value)} />
          </label>
        </div>
        {loading ? <p className="muted">Cargando usuarios…</p> : filteredUsers.length ? (
          <Table headers={["Nombre", "Usuario", "Rol", "Acceso", "Estado", "Último acceso", "Acciones"]}>
            {filteredUsers.map((user) => (
              <tr key={user.id}>
                <td>{user.name}</td>
                <td>{user.username}</td>
                <td>{roleName(user.role)}</td>
                <td>{["user", "quality"].includes(user.role) ? (groupNames.get(user.accessGroupId) || "Sin grupo") : "Todos los módulos"}</td>
                <td><StatusTag bad={!user.active}>{user.active ? "Activa" : "Desactivada"}</StatusTag></td>
                <td>{user.lastLoginAt ? new Date(user.lastLoginAt).toLocaleString("es-CO") : "Nunca"}</td>
                <td>
                  <button disabled={!isSuper && !["user", "quality"].includes(user.role)} onClick={() => setEditingUser({ ...user, password: "" })}>Editar</button>
                  <button
                    disabled={user.id === currentUser.id || (!isSuper && !["user", "quality"].includes(user.role))}
                    title={user.id === currentUser.id ? "No puedes desactivar tu propia cuenta" : ""}
                    onClick={() => toggleStatus(user)}
                  >
                    {user.active ? "Desactivar" : "Activar"}
                  </button>
                  <button className="danger-button" disabled={user.id === currentUser.id || (!isSuper && !["user", "quality"].includes(user.role))} onClick={() => deleteUser(user)}>Eliminar</button>
                </td>
              </tr>
            ))}
          </Table>
        ) : <Empty>{users.length ? "No hay cuentas que coincidan con el filtro." : "Aún no hay otras cuentas registradas."}</Empty>}
      </section>
    </>
  );
}

function Backup({ lastBackup, month, notify }) {
  const [backupMonth, setBackupMonth] = useState(month);
  const [backupError, setBackupError] = useState("");
  const makeBackup = async (selectedMonth) => {
    setBackupError("");
    try {
      const backup = await api(`/backup${selectedMonth ? `?month=${encodeURIComponent(selectedMonth)}` : ""}`);
      saveFile(`backup_diego_lechona_${selectedMonth || "completo"}_${TODAY}.json`, JSON.stringify(backup, null, 2), "application/json");
      await notify(() => Promise.resolve(), "Backup descargado.", "bootstrap");
    } catch (reason) {
      setBackupError(reason.message);
    }
  };
  return <>
    <section className="card"><h2>Datos guardados en Neon</h2><p>Los maestros, formatos, registros, documentos y actividades se guardan directamente en la base de datos. La última copia descargada fue: <b>{lastBackup || "ninguna"}</b>.</p>
      <div className="action-row"><button className="primary" onClick={() => makeBackup("")}>Backup completo (JSON)</button><label>Backup de un mes<input type="month" value={backupMonth} onChange={(e) => setBackupMonth(e.target.value)} /></label><button onClick={() => makeBackup(backupMonth)}>Descargar mes</button></div>
      <p className="hint">La descarga es solo una copia local para consulta. No se pueden subir ni restaurar backups desde esta aplicación.</p>
      {backupError && <p className="error-text" role="alert">{backupError}</p>}
    </section>
  </>;
}
