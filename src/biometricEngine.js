import * as ort from "onnxruntime-web";

const DETECTOR_SIZE = 320;
const FACE_SIZE = 112;
const STRIDES = [8, 16, 32];

ort.env.wasm.numThreads = Math.min(4, navigator.hardwareConcurrency || 1);

let sessions;
async function loadSessions() {
  if (!sessions) sessions = Promise.all([
    ort.InferenceSession.create("/models/face_detection_yunet_2023mar.onnx", { executionProviders: ["wasm"] }),
    ort.InferenceSession.create("/models/face_recognition_sface_2021dec.onnx", { executionProviders: ["wasm"] }),
  ]);
  return sessions;
}

function imageTensor(canvas, size, mean = [0, 0, 0]) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const { data } = context.getImageData(0, 0, size, size);
  const values = new Float32Array(3 * size * size);
  for (let pixel = 0; pixel < size * size; pixel += 1) {
    values[pixel] = data[pixel * 4 + 2] - mean[0];
    values[size * size + pixel] = data[pixel * 4 + 1] - mean[1];
    values[size * size * 2 + pixel] = data[pixel * 4] - mean[2];
  }
  return new ort.Tensor("float32", values, [1, 3, size, size]);
}

function output(result, prefix, stride) {
  const key = Object.keys(result).find((name) => name.toLowerCase().includes(prefix) && name.includes(String(stride)));
  return key ? result[key].data : null;
}

function iou(a, b) {
  const area = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return area / (a.w * a.h + b.w * b.h - area || 1);
}

function decode(result) {
  const found = [];
  for (const stride of STRIDES) {
    const cls = output(result, "cls", stride), obj = output(result, "obj", stride), bbox = output(result, "bbox", stride), kps = output(result, "kps", stride);
    if (!cls || !obj || !bbox || !kps) continue;
    const width = Math.ceil(DETECTOR_SIZE / stride), count = width * width;
    for (let index = 0; index < count; index += 1) {
      const score = Math.sqrt(Math.max(0, cls[index] * obj[index]));
      if (score < 0.85) continue;
      const x = index % width, y = Math.floor(index / width);
      const face = { score, x: (x + bbox[index * 4]) * stride, y: (y + bbox[index * 4 + 1]) * stride, w: Math.exp(bbox[index * 4 + 2]) * stride, h: Math.exp(bbox[index * 4 + 3]) * stride, landmarks: [] };
      face.x -= face.w / 2; face.y -= face.h / 2;
      for (let point = 0; point < 5; point += 1) face.landmarks.push([(x + kps[index * 10 + point * 2]) * stride, (y + kps[index * 10 + point * 2 + 1]) * stride]);
      found.push(face);
    }
  }
  const kept = [];
  found.sort((a, b) => b.score - a.score).forEach((face) => { if (!kept.some((other) => iou(face, other) > 0.3)) kept.push(face); });
  return kept;
}

function alignedFace(source, face) {
  const canvas = document.createElement("canvas"); canvas.width = FACE_SIZE; canvas.height = FACE_SIZE;
  const context = canvas.getContext("2d");
  const scaleX = source.videoWidth / DETECTOR_SIZE, scaleY = source.videoHeight / DETECTOR_SIZE;
  const [leftEye, rightEye] = face.landmarks;
  const angle = Math.atan2((rightEye[1] - leftEye[1]) * scaleY, (rightEye[0] - leftEye[0]) * scaleX);
  const cx = (face.x + face.w / 2) * scaleX, cy = (face.y + face.h / 2) * scaleY;
  const side = Math.max(face.w * scaleX, face.h * scaleY) * 1.35;
  context.translate(FACE_SIZE / 2, FACE_SIZE / 2); context.rotate(-angle);
  context.drawImage(source, cx - side / 2, cy - side / 2, side, side, -FACE_SIZE / 2, -FACE_SIZE / 2, FACE_SIZE, FACE_SIZE);
  return canvas;
}

export function cosineSimilarity(a, b) {
  let dot = 0, aa = 0, bb = 0;
  for (let index = 0; index < a.length; index += 1) { dot += a[index] * b[index]; aa += a[index] ** 2; bb += b[index] ** 2; }
  return dot / (Math.sqrt(aa * bb) || 1);
}

export async function extractFaceTemplate(video) {
  const [detector, recognizer] = await loadSessions();
  const canvas = document.createElement("canvas"); canvas.width = DETECTOR_SIZE; canvas.height = DETECTOR_SIZE;
  canvas.getContext("2d").drawImage(video, 0, 0, DETECTOR_SIZE, DETECTOR_SIZE);
  const detected = await detector.run({ [detector.inputNames[0]]: imageTensor(canvas, DETECTOR_SIZE) });
  const faces = decode(detected);
  if (faces.length !== 1) throw new Error(faces.length ? "Debe aparecer una sola persona frente a la cámara." : "No se detectó un rostro. Mejora la iluminación y mira de frente.");
  if (Math.min(faces[0].w, faces[0].h) < 70) throw new Error("Acércate un poco más a la cámara.");
  const aligned = alignedFace(video, faces[0]);
  const recognized = await recognizer.run({ [recognizer.inputNames[0]]: imageTensor(aligned, FACE_SIZE, [104, 117, 123]) });
  const vector = Array.from(recognized[recognizer.outputNames[0]].data);
  const norm = Math.hypot(...vector);
  return vector.map((item) => item / norm);
}

export function bestMatch(template, candidates, threshold = 0.363, ambiguityMargin = 0.04) {
  const ranked = candidates.map((candidate) => ({ ...candidate, score: cosineSimilarity(template, candidate.template) })).sort((a, b) => b.score - a.score);
  if (!ranked[0] || ranked[0].score < threshold) return null;
  if (ranked[1] && ranked[0].score - ranked[1].score < ambiguityMargin) throw new Error("Coincidencia ambigua. Intenta nuevamente o usa la alternativa manual autorizada.");
  return ranked[0];
}
