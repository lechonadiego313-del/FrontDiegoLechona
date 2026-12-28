import { useCallback, useEffect, useRef, useState } from "react";
import { requestConfirm } from "./ConfirmDialog.jsx";

const cameraMessage = (error) => !window.isSecureContext ? "La cámara requiere HTTPS (o localhost)." : error?.name === "NotAllowedError" ? "Permiso denegado. Habilita la cámara en los permisos del navegador." : error?.name === "NotFoundError" ? "No se encontró una cámara." : ["NotReadableError", "AbortError"].includes(error?.name) ? "La cámara está ocupada por otra aplicación." : error?.message || "No fue posible iniciar la cámara.";

export function CameraPanel({ onCapture, captureLabel, busy, automatic = false }) {
  const video = useRef(null), stream = useRef(null), generation = useRef(0);
  const [error, setError] = useState(""), [active, setActive] = useState(false), [starting, setStarting] = useState(false);
  const release = () => {
    generation.current += 1;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    if (video.current) video.current.srcObject = null;
  };
  useEffect(() => release, []);
  const stop = () => { release(); setActive(false); setStarting(false); };
  useEffect(() => {
    if (!active || !automatic) return;
    const controller = new AbortController();
    let timer;
    const scan = async () => {
      const completed = await onCapture(video.current, controller.signal);
      if (controller.signal.aborted) return;
      if (completed) stop();
      else timer = setTimeout(scan, 1500);
    };
    timer = setTimeout(scan, 1000);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, automatic, onCapture]);
  const start = async () => {
    stop();
    setError("");
    setStarting(true);
    const request = generation.current;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("El navegador no permite acceder a la cámara.");
      const acquired = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      if (request !== generation.current) {
        acquired.getTracks().forEach((track) => track.stop());
        return;
      }
      stream.current = acquired;
      video.current.srcObject = acquired;
      await video.current.play();
      if (request === generation.current) setActive(true);
    } catch (reason) {
      if (request === generation.current) { stop(); setError(cameraMessage(reason)); }
    } finally {
      if (request === generation.current) setStarting(false);
    }
  };
  useEffect(() => {
    if (automatic) void start();
  }, [automatic]);
  return <div className="camera-panel">
    <div className="camera-frame">
      <video ref={video} playsInline muted hidden={!active} aria-label="Vista de la cámara" />
      {!active && <div className="camera-placeholder">La cámara está detenida.</div>}
    </div>
    <div className="actions">
      {(!automatic || !active) && <button onClick={start} disabled={busy || starting}>{starting ? "Abriendo cámara…" : active ? "Reiniciar cámara" : "Iniciar cámara"}</button>}
      {active && !automatic && <button className="primary" disabled={busy} onClick={() => onCapture(video.current)}>{busy ? "Procesando…" : captureLabel}</button>}
      {(active || starting) && <button onClick={stop}>Detener cámara</button>}
    </div>
    {error && <div className="message error" role="alert">{error}</div>}
  </div>;
}

function captureJpeg(video) {
  if (!video.videoWidth || !video.videoHeight) throw new Error("Espera a que aparezca la imagen de la cámara.");
  const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  canvas.getContext("2d").drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.8).split(",")[1];
}

export function FaceReader({ api }) {
  const reader = useRef(null);
  const [message, setMessage] = useState("Ponte frente a la cámara.");
  const [confirmation, setConfirmation] = useState(null);
  const [expanded, setExpanded] = useState(false);
  const [displayError, setDisplayError] = useState("");
  const waiting = useRef(null);
  useEffect(() => {
    if (!confirmation) return;
    const timer = setTimeout(() => setConfirmation(null), 3000);
    return () => clearTimeout(timer);
  }, [confirmation]);
  useEffect(() => {
    const sync = () => setExpanded(document.fullscreenElement === reader.current);
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);
  const toggleFullscreen = async () => {
    setDisplayError("");
    try {
      if (document.fullscreenElement === reader.current) await document.exitFullscreen();
      else if (reader.current?.requestFullscreen) await reader.current.requestFullscreen();
      else throw new Error("Fullscreen is unavailable");
    } catch {
      setDisplayError("El navegador no permitió pantalla completa. Puedes ampliar la ventana con F11 en un computador.");
    }
  };
  const scan = useCallback(async (video, signal) => {
    try {
      const pending = waiting.current;
      const result = await api("/payroll/biometric-reader/mark", {
        method: "POST",
        signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
        body: JSON.stringify({
          image: captureJpeg(video),
          presenceOnly: Boolean(pending && !pending.employeeId),
          previousEmployeeId: pending?.employeeId,
        }),
      });
      if (signal.aborted) return true;
      if (result.sameEmployee) {
        pending.emptyFrames = 0;
        return false;
      }
      if (pending && !pending.employeeId) {
        pending.emptyFrames = result.present === false ? pending.emptyFrames + 1 : 0;
        if (pending.emptyFrames >= 2) {
          waiting.current = null;
          setMessage("Ponte frente a la cámara.");
        }
        return false;
      }
      const exit = result.mark.type === "S";
      waiting.current = { emptyFrames: 0, employeeId: result.employee.id };
      setConfirmation({
        title: exit ? "¡Gracias! Salida registrada" : "¡Bienvenido! Entrada registrada",
        employee: result.employee.name,
        time: new Date(result.mark.markedAt).toLocaleTimeString("es-CO", { timeZone: "America/Bogota", hour: "2-digit", minute: "2-digit" }),
      });
      setMessage("Retírate de la cámara para dar paso a la siguiente persona.");
      return false;
    } catch (error) {
      if (signal.aborted) return true;
      if (waiting.current) {
        if (error.code === "FACE_ABSENT") {
          waiting.current.emptyFrames += 1;
          if (waiting.current.emptyFrames >= 2) waiting.current = null;
        } else {
          waiting.current.emptyFrames = 0;
        }
      }
      if (error.code === "DUPLICATE_MARK") waiting.current = { emptyFrames: 0 };
      setMessage(error.code === "FACE_ABSENT" ? "Ponte frente a la cámara." : error.message);
      return error.code === "MODULE_ACCESS_DENIED";
    }
  }, [api]);
  return <section ref={reader} className="card face-reader">
    <div className="card-header">
      <h2>Lector facial</h2>
      <button type="button" onClick={toggleFullscreen}>{expanded ? "Salir de pantalla completa" : "Pantalla completa"}</button>
    </div>
    {displayError && <p className="message error" role="alert">{displayError}</p>}
    <p className="face-reader-instructions">Permite el acceso a la cámara y mira de frente. La marcación se registra automáticamente.</p>
    <CameraPanel automatic onCapture={scan} />
    {confirmation && <div className="message success face-reader-confirmation" role="status">
      <strong>{confirmation.title}</strong>
      <p>{confirmation.employee} · {confirmation.time}</p>
    </div>}
    {message && <div className="message face-reader-status" role="status">{message}</div>}
    <p className="face-reader-instructions">Mientras el lector está abierto, se envían capturas periódicas por HTTPS. Puedes detener la cámara en cualquier momento. El lector carece de detección de vida verificada.</p>
  </section>;
}

export function BiometricAdmin({ api, openPersonnel }) {
  const [rows, setRows] = useState([]), [selected, setSelected] = useState(""), [samples, setSamples] = useState([]), [busy, setBusy] = useState(false), [consent, setConsent] = useState(false), [verification, setVerification] = useState(""), [message, setMessage] = useState("");
  const load = async () => {
    const data = await api("/payroll/biometrics", { signal: AbortSignal.timeout(15000) });
    setRows(data);
    setSelected((value) => value || data[0]?.id || "");
  };
  useEffect(() => {
    load().catch((error) => setMessage(error.name === "TimeoutError"
      ? "La API no respondió al cargar el personal. Comprueba que el backend local esté iniciado y recarga la página."
      : error.message));
  }, []);
  const capture = async (video) => { setBusy(true); try { const next = [...samples, captureJpeg(video)].slice(-3); setSamples(next); setMessage(`Muestra ${next.length} de 3 capturada.`); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const enroll = async () => {
    if (busy) return;
    if (samples.length !== 3 || !consent || verification.trim().length < 5) {
      setMessage("Captura tres muestras, confirma la autorización y documenta la verificación de identidad.");
      return;
    }
    setBusy(true);
    setMessage("Procesando las tres capturas y guardando la plantilla…");
    try {
      const biometric = await api(`/payroll/biometrics/${selected}`, {
        method: "PUT",
        signal: AbortSignal.timeout(60000),
        body: JSON.stringify({ images: samples, consent, consentTextVersion: "v2026-12", identityVerification: verification }),
      });
      setRows((current) => current.map((row) => row.id === biometric.employeeId ? { ...row, biometric } : row));
      setSamples([]);
      setConsent(false);
      setMessage("Plantilla cifrada guardada.");
    } catch (error) {
      setMessage(error.name === "TimeoutError"
        ? "El servidor tardó más de un minuto. Recarga la página y revisa si el empleado figura como enrolado antes de volver a intentar."
        : error.message);
    } finally {
      setBusy(false);
    }
  };
  const retire = async () => { const reason = window.prompt("Motivo del retiro (mínimo 5 caracteres):")?.trim(); if (!reason || !await requestConfirm({ title: "Retirar plantilla", message: "El empleado ya no podrá marcar con su rostro." })) return; try { await api(`/payroll/biometrics/${selected}`, { method: "DELETE", body: JSON.stringify({ reason }) }); setMessage("Plantilla retirada."); await load(); } catch (e) { setMessage(e.message); } };
  const employee = rows.find((row) => row.id === selected);
  let blocker = "";
  if (!employee) blocker = "Selecciona una persona de Nómina.";
  else if (employee.active !== true) blocker = employee.active === false
    ? "La ficha está inactiva. Actívala y guarda en Maestros → Personal. Luego vuelve a esta pantalla."
    : "La API no informó el estado de la ficha. Comprueba que estás usando el backend actualizado.";
  else if (verification.trim().length < 5) blocker = "Describe cómo verificaste la identidad para habilitar la cámara.";
  else if (!consent) blocker = "Confirma la autorización del empleado para habilitar la cámara.";
  return <section className="card"><h2>Rostros del personal</h2>{openPersonnel && <button type="button" onClick={openPersonnel}>Abrir Maestros → Personal</button>}<p>Si una persona no aparece, completa primero su ficha de Nómina desde Maestros → Personal.</p>{!rows.length && <p>No hay fichas de Nómina disponibles para enrolar.</p>}<p>Verifica presencialmente la identidad antes de capturar. Las tres capturas se procesan en el servidor al guardar. Esta herramienta no garantiza cumplimiento legal.</p><label>Empleado<select value={selected} onChange={(e) => { setSelected(e.target.value); setSamples([]); setConsent(false); setVerification(""); }}>{rows.map((row) => <option key={row.id} value={row.id}>{row.name} · C.C. {row.document}{row.active === false ? " · Inactivo" : ""}{row.biometric ? " · Enrolado" : ""}</option>)}</select></label><label>Verificación de identidad<input value={verification} onChange={(e) => setVerification(e.target.value)} placeholder="Cédula original verificada presencialmente" /></label><div className="consent-box"><label><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> El empleado recibió el aviso, entendió finalidad, riesgos, derechos y alternativa manual, y autorizó expresamente el tratamiento de su plantilla facial.</label></div>{blocker && <p className="message" role="status">{blocker}</p>}{!blocker && <CameraPanel key={selected} onCapture={capture} busy={busy} captureLabel={`Capturar (${samples.length}/3)`} />}<div className="actions"><button className="primary" disabled={busy || Boolean(blocker) || samples.length !== 3} onClick={enroll}>{busy ? "Guardando…" : employee?.biometric ? "Reemplazar plantilla" : "Guardar enrolamiento"}</button>{employee?.biometric && <button className="danger-button" onClick={retire}>Retirar plantilla</button>}</div>{message && <div className="message">{message}</div>}</section>;
}
