import { useEffect, useRef, useState } from "react";
import { requestConfirm } from "./ConfirmDialog.jsx";

const TYPES = { E: "Entrada", SA: "Salida a almuerzo", EA: "Entrada de almuerzo", S: "Salida" };
const cameraMessage = (error) => !window.isSecureContext ? "La cámara requiere HTTPS (o localhost)." : error?.name === "NotAllowedError" ? "Permiso denegado. Habilita la cámara en los permisos del navegador." : error?.name === "NotFoundError" ? "No se encontró una cámara." : ["NotReadableError", "AbortError"].includes(error?.name) ? "La cámara está ocupada por otra aplicación." : error?.message || "No fue posible iniciar la cámara.";

export function CameraPanel({ onCapture, captureLabel, busy }) {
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
  return <div className="camera-panel">
    <div className="camera-frame">
      <video ref={video} playsInline muted hidden={!active} aria-label="Vista de la cámara" />
      {!active && <div className="camera-placeholder">La cámara está detenida.</div>}
    </div>
    <div className="actions">
      <button onClick={start} disabled={busy || starting}>{active ? "Reiniciar cámara" : "Iniciar cámara"}</button>
      {active && <button className="primary" disabled={busy} onClick={() => onCapture(video.current)}>{busy ? "Procesando…" : captureLabel}</button>}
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

async function submitMark(api, body) { try { return await api("/payroll/biometric-reader/mark", { method: "POST", body: JSON.stringify(body) }); } catch (error) { if (error.code !== "CONFIRM_MARK") throw error; const yes = await requestConfirm({ title: "Secuencia inusual", message: error.message, detail: "Confirma solo si es correcto." }); return yes ? api("/payroll/biometric-reader/mark", { method: "POST", body: JSON.stringify({ ...body, confirmWarning: true }) }) : null; } }

export function FaceReader({ api }) {
  const [type, setType] = useState("E"), [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const capture = async (video) => { setBusy(true); setMessage(""); try { const result = await submitMark(api, { image: captureJpeg(video), type }); if (result) setMessage(`${result.employee.name}: ${TYPES[type]} registrada.`); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  return <><section className="card"><h2>Lector facial</h2><p>Se envía una captura por HTTPS para analizarla en el servidor. La aplicación no guarda fotos ni transmite video.</p><label>Tipo<select value={type} onChange={(e) => setType(e.target.value)}>{Object.entries(TYPES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><CameraPanel onCapture={capture} busy={busy} captureLabel="Reconocer y marcar" />{message && <div className="message">{message}</div>}</section><section className="card privacy-warning"><h3>Limitaciones</h3><p>No existe detección de vida verificada: fotos, pantallas o videos pueden suplantar. La iluminación, ángulo y cámara pueden causar falsos positivos o negativos.</p></section></>;
}

export function BiometricAdmin({ api }) {
  const [rows, setRows] = useState([]), [selected, setSelected] = useState(""), [samples, setSamples] = useState([]), [busy, setBusy] = useState(false), [consent, setConsent] = useState(false), [verification, setVerification] = useState(""), [message, setMessage] = useState("");
  const load = async () => { const data = await api("/payroll/biometrics"); setRows(data); setSelected((value) => value || data[0]?.id || ""); }; useEffect(() => { load().catch((e) => setMessage(e.message)); }, []);
  const capture = async (video) => { setBusy(true); try { const next = [...samples, captureJpeg(video)].slice(-3); setSamples(next); setMessage(`Muestra ${next.length} de 3 capturada.`); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const enroll = async () => { if (samples.length !== 3 || !consent || verification.trim().length < 5) return setMessage("Captura 3 muestras, confirma la autorización y documenta la verificación de identidad."); setBusy(true); try { await api(`/payroll/biometrics/${selected}`, { method: "PUT", body: JSON.stringify({ images: samples, consent, consentTextVersion: "v2026-12", identityVerification: verification }) }); setSamples([]); setConsent(false); setMessage("Plantilla cifrada guardada; las capturas no se conservaron."); await load(); } catch (e) { setMessage(e.message); } finally { setBusy(false); } };
  const retire = async () => { const reason = window.prompt("Motivo del retiro (mínimo 5 caracteres):")?.trim(); if (!reason || !await requestConfirm({ title: "Retirar plantilla", message: "El empleado ya no podrá marcar con su rostro." })) return; try { await api(`/payroll/biometrics/${selected}`, { method: "DELETE", body: JSON.stringify({ reason }) }); setMessage("Plantilla retirada."); await load(); } catch (e) { setMessage(e.message); } };
  const employee = rows.find((row) => row.id === selected);
  return <section className="card"><h2>Administración biométrica</h2><p>Verifica presencialmente la identidad antes de capturar. Las tres capturas se procesan en el servidor al guardar. Esta herramienta no garantiza cumplimiento legal.</p><label>Empleado<select value={selected} onChange={(e) => { setSelected(e.target.value); setSamples([]); setConsent(false); setVerification(""); }}>{rows.map((row) => <option key={row.id} value={row.id}>{row.name} · C.C. {row.document}{row.biometric ? " · Enrolado" : ""}</option>)}</select></label><label>Verificación de identidad<input value={verification} onChange={(e) => setVerification(e.target.value)} placeholder="Cédula original verificada presencialmente" /></label><div className="consent-box"><label><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> El empleado recibió el aviso, entendió finalidad, riesgos, derechos y alternativa manual, y autorizó expresamente el tratamiento de su plantilla facial.</label></div><CameraPanel onCapture={capture} busy={busy} captureLabel={`Capturar (${samples.length}/3)`} /><div className="actions"><button className="primary" disabled={busy || samples.length !== 3 || !employee?.active} onClick={enroll}>{employee?.biometric ? "Reemplazar plantilla" : "Guardar enrolamiento"}</button>{employee?.biometric && <button className="danger-button" onClick={retire}>Retirar plantilla</button>}</div>{message && <div className="message">{message}</div>}</section>;
}
