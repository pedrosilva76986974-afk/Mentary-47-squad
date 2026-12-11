/** Inicia a classificação pedagógica sem depender da tela de revisão estar aberta. */
export function classifyWhenReady(documentId: string): void {
  if (!process.env.OLLAMA_MODEL) return;
  // Importação tardia: a classificação depende de serviços que importam a organização das questões.
  void import("./pedagogical-classification.service.js")
    .then(({ startClassification }) => startClassification(documentId))
    .catch((error: unknown) => {
      // Documento sem questões ou removido nesse meio-tempo: não há o que classificar.
      if (error instanceof Error && error.name === "DocumentValidationError") return;
      console.error("Falha ao iniciar a classificação pedagógica.", error);
    });
}
