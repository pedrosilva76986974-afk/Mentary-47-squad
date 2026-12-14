import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { enforceExtractionLimits } from "../src/services/extraction-limit.service.js";
import { listExtractions } from "../src/services/extraction-history.service.js";

const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

test("limite: a mais antiga vai para a lixeira e a lixeira cheia apaga a mais antiga", async () => {
  const directory = await mkdtemp(join(tmpdir(), "limit-"));
  const previous = { ...process.env };
  delete process.env.DATABASE_URL;
  process.env.MENTARY_REVIEW_DIRECTORY = join(directory, "reviews");
  process.env.MENTARY_UPLOAD_REGISTRY = join(directory, "manifest.json");
  process.env.MENTARY_MAX_EXTRACTIONS = "2";
  process.env.MENTARY_MAX_TRASH = "1";
  try {

    await mkdir(process.env.MENTARY_REVIEW_DIRECTORY, { recursive: true });
    await writeFile(process.env.MENTARY_UPLOAD_REGISTRY, "[]");
    // 1 já está na lixeira; 2, 3 e 4 estão ativas (4 acabou de chegar).
    for (const n of [1, 2, 3, 4]) {
      await writeFile(join(process.env.MENTARY_REVIEW_DIRECTORY, `${id(n)}.json`), JSON.stringify({
        documentId: id(n), origin: { fileName: `${n}.pdf` }, pages: 1, method: "pdf-text",
        processedAt: `2026-01-0${n}T00:00:00.000Z`, questions: [],
        deletedAt: n === 1 ? "2026-02-01T00:00:00.000Z" : null,
      }));
    }

    assert.deepEqual(await enforceExtractionLimits(id(4)), { trashed: id(2), purged: id(1) });

    const ids = async (state: string) => (await listExtractions({ state })).extractions.map((item) => item.id);
    assert.deepEqual(await ids("active"), [id(4), id(3)]);
    assert.deepEqual(await ids("deleted"), [id(2)]);
    assert.equal((await readdir(process.env.MENTARY_REVIEW_DIRECTORY)).includes(`${id(1)}.json`), false);
    assert.deepEqual(await enforceExtractionLimits(id(4)), {});
  } finally {
    process.env = previous;
    await rm(directory, { recursive: true, force: true });
  }
});
