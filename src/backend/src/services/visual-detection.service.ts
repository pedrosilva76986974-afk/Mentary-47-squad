import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { VisualPageReference } from "./document-extraction.service.js";

const imageOperators = new Set<number>([
  pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintImageXObjectRepeat,
  pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintInlineImageXObjectGroup,
  pdfjs.OPS.paintImageMaskXObject, pdfjs.OPS.paintImageMaskXObjectGroup,
  pdfjs.OPS.paintImageMaskXObjectRepeat,
]);

/** Visual inspection is optional: a broken image must not discard readable question text. */
export async function detectVisualReferences(
  page: Pick<pdfjs.PDFPageProxy, "getOperatorList" | "getViewport">,
  pageNumber: number,
  signal?: AbortSignal,
): Promise<VisualPageReference[]> {
  signal?.throwIfAborted();
  try {
    const { fnArray, argsArray } = await page.getOperatorList();
    signal?.throwIfAborted();
    const viewport = page.getViewport({ scale: 1 });
    const references: VisualPageReference[] = [];
    const matrices: number[][] = [];
    let matrix = viewport.transform;
    let unpositionedImage = false;

    for (const [index, operation] of fnArray.entries()) {
      const args = argsArray[index];
      if (operation === pdfjs.OPS.save || operation === pdfjs.OPS.paintFormXObjectBegin) {
        matrices.push(matrix);
        if (operation === pdfjs.OPS.paintFormXObjectBegin && args?.[0]) {
          matrix = pdfjs.Util.transform(matrix, args[0]);
        }
      } else if (operation === pdfjs.OPS.restore || operation === pdfjs.OPS.paintFormXObjectEnd) {
        matrix = matrices.pop() ?? viewport.transform;
      } else if (operation === pdfjs.OPS.transform) {
        matrix = pdfjs.Util.transform(matrix, args);
      } else if (operation === pdfjs.OPS.paintImageXObject || operation === pdfjs.OPS.paintInlineImageXObject) {
        const bounds = [Infinity, Infinity, -Infinity, -Infinity];
        pdfjs.Util.axialAlignedBoundingBox([0, 0, 1, 1], matrix, bounds);
        const x = Math.max(0, bounds[0]! / viewport.width);
        const y = Math.max(0, bounds[1]! / viewport.height);
        const width = Math.min(1, bounds[2]! / viewport.width) - x;
        const height = Math.min(1, bounds[3]! / viewport.height) - y;
        if (width >= 0.95 && height >= 0.95) {
          unpositionedImage = true;
        } else if (width > 0 && height > 0) {
          references.push({ page: pageNumber, kind: "image", region: { x, y, width, height } });
        }
      } else if (imageOperators.has(operation)) {
        unpositionedImage = true;
      }
    }
    if (references.length > 0) return references;
    if (unpositionedImage) return [{ page: pageNumber, kind: "image" }];
    if (fnArray.includes(pdfjs.OPS.constructPath)) return [{ page: pageNumber, kind: "graphic" }];
    return [];
  } catch {
    signal?.throwIfAborted();
    return [{
      page: pageNumber,
      kind: "graphic",
      association: "unconfirmed",
      extractionWarning: "Não foi possível verificar os elementos visuais desta página. Confira o documento original.",
    }];
  }
}
