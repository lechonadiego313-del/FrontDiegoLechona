# Frontend - Diego Lechona

Interfaz React y Vite para la API de Diego Lechona.

## Requisitos y desarrollo

- Node.js 20 o superior
- La API disponible en `https://backdiegolechona-1.onrender.com` (el servidor de desarrollo reenvía `/api` a esa dirección)

Instala las dependencias e inicia Vite:

```powershell
npm install
npm run dev
```

Abre `http://localhost:5173`.

## Compilación y despliegue

```powershell
npm run build
```

Publica el contenido de `dist/`. En producción, el frontend usa por defecto `https://backdiegolechona-1.onrender.com`. Si necesitas otra API, configura `VITE_API_URL` con la URL base pública, sin añadir `/api`. En desarrollo, Vite reenvía las llamadas a `/api` a `https://backdiegolechona-1.onrender.com`. Configura en el backend `CORS_ORIGIN` con el origen público exacto del frontend.

Para probar localmente una compilación:

```powershell
npm run preview
```
# Lector facial de Nómina

Vercel debe servir el frontend por HTTPS y `VITE_API_URL` debe apuntar a la API de Render. La primera apertura descarga YuNet/SFace y el runtime WebAssembly; después el procesamiento de imagen ocurre localmente. Verifique permisos de cámara del navegador, carga de `/models/*.onnx`, CORS exacto en Render y los permisos `payroll:mark` / `payroll:biometric-admin`.

No hay detección de vida verificada. Antes del piloto calibre umbral y margen con voluntarios autorizados, iluminación y cámaras representativas, midiendo falsos positivos y negativos; no conserve fotos de prueba.

