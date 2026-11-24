import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import type { VisualPageReference } from "./document-extraction.service.js";
import type { Region } from "./source-preview.service.js";

const imageOperators = new Set<number>([
  pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintImageXObjectRepeat,
  pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintInlineImageXObjectGroup,
  pdfjs.OPS.paintImageMaskXObject, pdfjs.OPS.paintImageMaskXObjectGroup,
  pdfjs.OPS.paintImageMaskXObjectRepeat,
]);
const paintOperators = new Set<number>([
  pdfjs.OPS.stroke, pdfjs.OPS.closeStroke, pdfjs.OPS.fill, pdfjs.OPS.eoFill,
  pdfjs.OPS.fillStroke, pdfjs.OPS.eoFillStroke, pdfjs.OPS.closeFillStroke, pdfjs.OPS.closeEOFillStroke,
]);

function viewportRegion(bounds: ArrayLike<number>, matrix: number[], viewport: { width: number; height: number }): Region {
  const transformed = [Infinity, Infinity, -Infinity, -Infinity];
  pdfjs.Util.axialAlignedBoundingBox(bounds, matrix, transformed);
  const x = Math.max(0, transformed[0]! / viewport.width);
  const y = Math.max(0, transformed[1]! / viewport.height);
  return { x, y, width: Math.min(1, transformed[2]! / viewport.width) - x,
    height: Math.min(1, transformed[3]! / viewport.height) - y };
}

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
    const clips: { region: Region; painted: boolean }[] = [];
    const states: { matrix: number[]; clip: typeof activeClip }[] = [];
    let matrix = viewport.transform;
    let activeClip: (typeof clips)[number] | undefined;
    let unpositionedImage = false;

    for (const [index, operation] of fnArray.entries()) {
      const args = argsArray[index];
      if (operation === pdfjs.OPS.save || operation === pdfjs.OPS.paintFormXObjectBegin) {
        states.push({ matrix, clip: activeClip });
        if (operation === pdfjs.OPS.paintFormXObjectBegin && args?.[0]) {
          matrix = pdfjs.Util.transform(matrix, args[0]);
        }
      } else if (operation === pdfjs.OPS.restore || operation === pdfjs.OPS.paintFormXObjectEnd) {
        const state = states.pop();
        matrix = state?.matrix ?? viewport.transform;
        activeClip = state?.clip;
      } else if (operation === pdfjs.OPS.transform) {
        matrix = pdfjs.Util.transform(matrix, args);
      } else if (operation === pdfjs.OPS.constructPath && args?.[2]) {
        const region = viewportRegion(args[2], matrix, viewport);
        const previous = fnArray[index - 1];
        // PDF.js emits a clip before the path that describes a placed SVG viewport.
        if (args[0] === pdfjs.OPS.endPath && (previous === pdfjs.OPS.clip || previous === pdfjs.OPS.eoClip)
          && region.width >= .04 && region.width <= .65 && region.height >= .02 && region.height <= .40) {
          activeClip = { region, painted: false };
          clips.push(activeClip);
        } else if (activeClip && paintOperators.has(args[0]) && region.width >= .012 && region.height >= .008
          && region.x >= activeClip.region.x - .005 && region.y >= activeClip.region.y - .005
          && region.x + region.width <= activeClip.region.x + activeClip.region.width + .005
          && region.y + region.height <= activeClip.region.y + activeClip.region.height + .005) {
          activeClip.painted = true;
        }
      } else if (operation === pdfjs.OPS.paintImageXObject || operation === pdfjs.OPS.paintInlineImageXObject) {
        const region = viewportRegion([0, 0, 1, 1], matrix, viewport);
        const { width, height } = region;
        if (width >= 0.95 && height >= 0.95) {
          unpositionedImage = true;
        } else if (width > 0 && height > 0) {
          references.push({ page: pageNumber, kind: "image", region });
        }
      } else if (imageOperators.has(operation)) {
        unpositionedImage = true;
      }
    }
    for (const { region, painted } of clips) {
      if (painted) references.push({ page: pageNumber, kind: "graphic", region });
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
