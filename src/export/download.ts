import type { Diagram } from "@/model/schema";
import { diagramSvg, exportFileName } from "./svg";

/** Spec §8: PNG at twice the drawing's size, so it stays sharp on slides and screens. */
const PNG_SCALE = 2;
/** Canvas limits that hold in every browser (iOS Safari: about 16.7M pixels, 16384 a side). */
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 16_384;

/** 2× when it fits; smaller for very large diagrams, so the canvas never fails. */
export function pngScale(width: number, height: number): number {
  return Math.min(
    PNG_SCALE,
    Math.sqrt(MAX_PIXELS / (width * height)),
    MAX_SIDE / Math.max(width, height),
  );
}

/** Loads an image; onload is more dependable than decode() for SVG in some browsers. */
function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Image did not load"));
    image.src = url;
  });
}

function save(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // Give the browser a moment to start the download before letting the file go.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function downloadSvg(d: Diagram): void {
  const { svg } = diagramSvg(d);
  save(new Blob([svg], { type: "image/svg+xml" }), exportFileName(d.title, "svg"));
}

/** Draws the SVG on a canvas and saves it as PNG. Rejects when the browser cannot. */
export async function downloadPng(d: Diagram): Promise<void> {
  const { svg, width, height } = diagramSvg(d);
  const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
  try {
    const image = await load(url);
    const scale = pngScale(width, height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.floor(width * scale);
    canvas.height = Math.floor(height * scale);
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No canvas");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const png = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!png) throw new Error("No PNG");
    save(png, exportFileName(d.title, "png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}
