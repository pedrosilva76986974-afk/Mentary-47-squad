import { createCanvas, ImageData } from "@napi-rs/canvas";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { DocumentValidationError } from "./document-validation.service.js";
import { standardFontDataUrl } from "./pdf-config.js";
import { renderSourcePreview } from "./source-preview.service.js";

const maxPixels = 8_000_000;
const rasterOps = new Set<number>([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintImageXObjectRepeat]);
type Raster = { width: number; height: number; kind?: number; data?: Uint8Array };

function encodeRaster(image: Raster): Buffer {
  const { width, height, data, kind } = image;
  const pixels = width * height;
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width > 10000 ||
    height > 10000 ||
    pixels > maxPixels ||
    !data
  )
    throw new Error("Imagem indisponível");
  const rgba = new Uint8ClampedArray(pixels * 4);
  if (kind === pdfjs.ImageKind.RGBA_32BPP && data.length === rgba.length) {
    rgba.set(data);
  } else if (kind === pdfjs.ImageKind.RGB_24BPP && data.length === pixels * 3) {
    for (let i = 0; i < pixels; i++) {
      rgba.set(data.subarray(i * 3, i * 3 + 3), i * 4);
      rgba[i * 4 + 3] = 255;
    }
  } else if (
    kind === pdfjs.ImageKind.GRAYSCALE_1BPP &&
    data.length === Math.ceil(width / 8) * height
  ) {
    const stride = Math.ceil(width / 8);
    for (let i = 0; i < pixels; i++) {
      const x = i % width,
        y = Math.floor(i / width);
      rgba.fill(data[y * stride + (x >> 3)]! & (128 >> (x % 8)) ? 255 : 0, i * 4, i * 4 + 3);
      rgba[i * 4 + 3] = 255;
    }
  } else {
    throw new Error("Formato de imagem indisponível");
  }
  const canvas = createCanvas(width, height);
  canvas.getContext("2d").putImageData(new ImageData(rgba, width, height), 0, 0);
  return canvas.toBuffer("image/png");
}

function resolveRaster(page: pdfjs.PDFPageProxy, id: string): Promise<Raster | null> {
  const objects = id.startsWith("g_") ? page.commonObjs : page.objs;
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), 1500);
    objects.get(id, (image: Raster | null) => {
      clearTimeout(timer);
      resolve(image);
    });
  });
}

export async function documentPageImages(
  content: Buffer,
  mimeType: string,
  pageNumber: number,
  index?: number,
) {
  if (!Number.isInteger(pageNumber) || pageNumber < 1)
    throw new DocumentValidationError("Página inválida.");
  if (mimeType !== "application/pdf") {
    if (pageNumber !== 1) throw new DocumentValidationError("Imagens possuem uma página.");
    return {
      images: [{ key: "original", kind: "original" }],
      warnings: [],
      binary: index === 0 ? content : undefined,
    };
  }
  const task = pdfjs.getDocument({
    data: new Uint8Array(content),
    standardFontDataUrl,
    maxImageSize: maxPixels,
    isOffscreenCanvasSupported: false,
    isImageDecoderSupported: false,
  });
  try {
    const document = await task.promise;
    if (pageNumber > document.numPages)
      throw new DocumentValidationError("Página fora do documento.");
    const page = await document.getPage(pageNumber);
    let operators: Awaited<ReturnType<typeof page.getOperatorList>>;
    try {
      operators = await page.getOperatorList();
    } catch {
      return {
        images: [],
        warnings: [
          "Não foi possível verificar as imagens incorporadas. Tente a página renderizada.",
        ],
      };
    }
    const { fnArray, argsArray } = operators;
    const sources: Array<string | Raster> = [];
    const seen = new Set<string>();
    let omitted = false;
    for (const [position, operation] of fnArray.entries()) {
      if (!rasterOps.has(operation) && operation !== pdfjs.OPS.paintInlineImageXObject) {
        if (
          operation === pdfjs.OPS.paintImageMaskXObject ||
          operation === pdfjs.OPS.paintImageMaskXObjectGroup ||
          operation === pdfjs.OPS.paintImageMaskXObjectRepeat ||
          operation === pdfjs.OPS.paintInlineImageXObjectGroup
        )
          omitted = true;
        continue;
      }
      const source = argsArray[position]?.[0] as string | Raster | undefined;
      if (!source || (typeof source === "string" && seen.has(source))) continue;
      if (sources.length >= 12) {
        omitted = true;
        continue;
      }
      if (typeof source === "string") seen.add(source);
      sources.push(source);
    }
    const raster = await Promise.all(
      sources.map((source) => (typeof source === "string" ? resolveRaster(page, source) : source)),
    );
    const images = raster.flatMap((value, i) =>
      value?.data
        ? [{ key: String(i), kind: "embedded", width: value.width, height: value.height }]
        : [],
    );
    const warnings =
      omitted || images.length !== sources.length
        ? ["Alguns elementos não estão disponíveis separadamente. Confira a página renderizada."]
        : [];
    if (index === undefined) return { images, warnings };
    const selected = raster[index];
    if (!selected?.data) return { images, warnings };
    try {
      return { images, warnings, binary: encodeRaster(selected) };
    } catch {
      return { images, warnings };
    }
  } finally {
    await task.destroy();
  }
}

export function renderPageImage(content: Buffer, mimeType: string, page: number) {
  return renderSourcePreview(content, mimeType, page, { x: 0, y: 0, width: 1, height: 1 });
}
