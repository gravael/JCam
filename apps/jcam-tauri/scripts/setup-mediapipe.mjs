import { cpSync, existsSync, mkdirSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const wasmSrc = join(root, "node_modules/@mediapipe/tasks-vision/wasm");
const outDir = join(root, "public/mediapipe");
const wasmDst = join(outDir, "wasm");
const modelDst = join(outDir, "face_landmarker.task");
const modelUrl =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

mkdirSync(outDir, { recursive: true });
if (existsSync(wasmSrc) && !existsSync(wasmDst)) {
  cpSync(wasmSrc, wasmDst, { recursive: true });
}

if (!existsSync(modelDst)) {
  try {
    const res = await fetch(modelUrl);
    if (res.ok) {
      await writeFile(modelDst, Buffer.from(await res.arrayBuffer()));
    }
  } catch {
    // Offline installs can run without face tracking until model is fetched.
  }
}
