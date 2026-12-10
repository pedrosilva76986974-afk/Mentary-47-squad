/**
 * Documentação OpenAPI 3.1 da API do Mentary, servida em /openapi.json e /docs.
 * Ao criar ou mudar uma rota, atualize aqui também (o teste openapi.test.ts confere a lista).
 */
type Schema = Record<string, unknown>;

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Schema, description = "OK") => ({ description, content: { "application/json": { schema } } });
const path = (name: string, description: string, format?: string) => ({
  name, in: "path", required: true, description, schema: { type: "string", ...(format ? { format } : {}) },
});
const query = (name: string, description: string, schema: Schema = { type: "string" }) => ({ name, in: "query", required: false, description, schema });
const body = (schema: Schema, required = true) => ({ required, content: { "application/json": { schema } } });
const errors = (...codes: number[]) => Object.fromEntries(codes.map((code) => [String(code), { $ref: `#/components/responses/E${code}` }]));
const anyObject: Schema = { type: "object", additionalProperties: true };

const documentId = path("documentId", "Identificador da extração (documento enviado).");
const page = query("page", "Página (começa em 1).", { type: "integer", minimum: 1 });
const pageSize = (max: number) => query("pageSize", `Itens por página (até ${max}).`, { type: "integer", minimum: 1, maximum: max });

const schoolLevel = (tag: string, label: string, segment: string, parent?: string) => ({
  [parent ? `/schools/${segment}/{parentId}` : "/schools"]: {
    post: {
      tags: [tag], summary: `Cadastrar ${label}`,
      ...(parent ? { parameters: [path("parentId", parent, "uuid")] } : {}),
      requestBody: body(ref("NameInput")),
      responses: { 201: json(ref("NamedItem"), "Criado"), ...errors(400, 404) },
    },
  },
  [`/schools/${segment}/item/{id}`]: {
    parameters: [path("id", `Identificador de ${label}.`, "uuid")],
    patch: { tags: [tag], summary: `Renomear ${label}`, requestBody: body(ref("NameInput")), responses: { 200: json(ref("NamedItem")), ...errors(400, 404) } },
    delete: { tags: [tag], summary: `Excluir ${label} (e o que estiver abaixo)`, responses: { 204: { description: "Excluído" }, ...errors(400, 404) } },
  },
});

export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "Mentary API",
    version: "1.0.0",
    description:
      "API do Mentary: extração de questões de PDFs e imagens, revisão humana, classificação pedagógica com IA local (Ollama), banco de questões, avaliações, escolas e planos de recomposição.\n\n" +
      "Todas as respostas de erro têm o formato `{ \"error\": \"mensagem\" }`. A API escuta só em 127.0.0.1 por padrão.",
  },
  servers: [{ url: "/", description: "Mesma origem (API local)" }],
  tags: [
    { name: "Sistema", description: "Saúde da API." },
    { name: "Extrações", description: "Envio de documentos, revisão das questões extraídas e lixeira." },
    { name: "Classificação", description: "Análise pedagógica com o Ollama (BNCC, dificuldade, série)." },
    { name: "Banco de questões", description: "Questões aprovadas e publicadas." },
    { name: "Avaliações", description: "Aplicações recebidas do sistema principal e resultados por turma." },
    { name: "Escolas", description: "Cadastro de escolas, turmas e alunos." },
    { name: "Referências", description: "Catálogo BNCC e escalas SAEB." },
    { name: "Planos de recomposição", description: "Planos gerados com IA que só valem depois de aprovados." },
  ],
  paths: {
    "/health": {
      get: { tags: ["Sistema"], summary: "Verificar se a API está no ar", responses: { 200: json({ type: "object", properties: { status: { const: "ok" } } }) } },
    },

    "/documents": {
      get: {
        tags: ["Extrações"], summary: "Listar extrações (ativas ou na lixeira)",
        description: "Além da página pedida, `pending` traz o total de questões aguardando revisão e de documentos com pendências, considerando a busca.",
        parameters: [query("state", "active (padrão) ou deleted (lixeira).", { enum: ["active", "deleted"] }), query("q", "Busca pelo nome do arquivo (até 200 caracteres)."), query("review", "all (padrão), pending (com questões a revisar) ou done (nenhuma questão pendente).", { enum: ["all", "pending", "done"] }), page, pageSize(50)],
        responses: { 200: json(anyObject), ...errors(400) },
      },
      post: {
        tags: ["Extrações"], summary: "Enviar um PDF ou imagem e extrair as questões",
        description: "Aceita PDF, PNG ou JPG de até 20 MB no campo `document`. Uploads simultâneos são limitados.",
        requestBody: { required: true, content: { "multipart/form-data": { schema: { type: "object", required: ["document"], properties: { document: { type: "string", format: "binary" } } } } } },
        responses: { 200: json(anyObject, "Extração criada"), ...errors(400, 413, 422, 429) },
      },
    },
    "/documents/{documentId}": {
      parameters: [documentId],
      delete: {
        tags: ["Extrações"], summary: "Mover a extração para a lixeira",
        requestBody: body({ type: "object", required: ["expectedRevisions"], properties: { expectedRevisions: { type: "array", description: "Uma entrada por questão, com a revisão vista na tela, para não apagar edições de outra aba.", items: { type: "object", required: ["id", "revision"], properties: { id: { type: "string" }, revision: { type: "string" } } } } } }),
        responses: { 200: json(anyObject), ...errors(400, 404, 409) },
      },
    },
    "/documents/{documentId}/restore": {
      parameters: [documentId],
      post: { tags: ["Extrações"], summary: "Restaurar uma extração da lixeira", responses: { 200: json(anyObject), ...errors(404) } },
    },
    "/documents/{documentId}/review": {
      parameters: [documentId],
      get: { tags: ["Extrações"], summary: "Obter as questões extraídas para revisão", responses: { 200: json(anyObject), ...errors(404) } },
    },
    "/documents/{documentId}/review/questions/{questionId}": {
      parameters: [documentId, path("questionId", "Identificador da questão.")],
      patch: {
        tags: ["Extrações"], summary: "Salvar a revisão de uma questão (texto, alternativas, gabarito, aprovação)",
        requestBody: body(anyObject), responses: { 200: json(anyObject), ...errors(400, 404, 409) },
      },
    },
    "/documents/{documentId}/structure": {
      parameters: [documentId],
      get: { tags: ["Extrações"], summary: "Progresso da organização das questões pela IA", responses: { 200: json(anyObject) } },
    },
    "/documents/{documentId}/source": {
      parameters: [documentId],
      get: { tags: ["Extrações"], summary: "Baixar o arquivo original enviado", responses: { 200: { description: "Arquivo original", content: { "application/pdf": {}, "image/png": {}, "image/jpeg": {} } }, ...errors(404) } },
    },
    "/documents/{documentId}/preview": {
      parameters: [documentId],
      get: {
        tags: ["Extrações"], summary: "Recorte de uma página do original em PNG",
        parameters: [
          query("page", "Página (padrão 1).", { type: "integer", minimum: 1 }),
          ...["x", "y", "width", "height"].map((key) => query(key, "Recorte relativo de 0 a 1.", { type: "number", minimum: 0, maximum: 1 })),
        ],
        responses: { 200: { description: "Imagem PNG", content: { "image/png": {} } }, ...errors(400, 404) },
      },
    },
    "/documents/{documentId}/images/{page}": {
      parameters: [documentId, path("page", "Página do documento.")],
      get: { tags: ["Extrações"], summary: "Imagem da página inteira", parameters: [query("download", "Use 1 para baixar como anexo.", { enum: ["1"] })], responses: { 200: { description: "Imagem", content: { "image/png": {}, "image/jpeg": {} } }, ...errors(404) } },
    },
    "/documents/{documentId}/images/{page}/{key}": {
      parameters: [documentId, path("page", "Página do documento."), path("key", "Identificador da figura na página.")],
      get: { tags: ["Extrações"], summary: "Figura extraída de uma página", parameters: [query("download", "Use 1 para baixar como anexo.", { enum: ["1"] })], responses: { 200: { description: "Imagem", content: { "image/png": {}, "image/jpeg": {} } }, ...errors(404) } },
    },

    "/documents/{documentId}/classification": {
      parameters: [documentId],
      post: {
        tags: ["Classificação"], summary: "Iniciar a análise pedagógica das questões",
        requestBody: body({ type: "object", properties: { grade: { type: "string", description: "Série única do documento (opcional)." }, force: { type: "boolean", description: "Refazer também as questões já classificadas." } } }, false),
        responses: { 202: json(anyObject, "Análise iniciada"), ...errors(400, 404) },
      },
      get: { tags: ["Classificação"], summary: "Andamento e resultado da análise", responses: { 200: json(anyObject), ...errors(404) } },
    },
    "/documents/{documentId}/classification/cancel": {
      parameters: [documentId],
      post: { tags: ["Classificação"], summary: "Cancelar a análise em andamento", responses: { 200: json(anyObject), ...errors(404) } },
    },

    "/questions": {
      get: {
        tags: ["Banco de questões"], summary: "Buscar questões publicadas",
        parameters: [query("q", "Texto da questão."), query("bncc", "Código BNCC (ex.: EF05MA08)."), query("difficulty", "Dificuldade.", { enum: ["easy", "medium", "hard", "unknown"] }), page, pageSize(50)],
        responses: { 200: json(anyObject), ...errors(400) },
      },
    },
    "/questions/selection": {
      post: {
        tags: ["Banco de questões"], summary: "Obter várias questões pelos identificadores",
        requestBody: body({ type: "object", required: ["ids"], properties: { ids: { type: "array", items: { type: "string" } } } }),
        responses: { 200: json({ type: "object", properties: { questions: { type: "array", items: anyObject } } }), ...errors(400, 413) },
      },
    },
    "/questions/{questionId}": {
      parameters: [path("questionId", "Identificador da questão no banco.")],
      get: { tags: ["Banco de questões"], summary: "Obter uma questão", responses: { 200: json(anyObject), ...errors(400) } },
    },

    "/assessments": {
      get: {
        tags: ["Avaliações"], summary: "Listar aplicações de avaliação",
        parameters: [query("schoolId", "Escola."), query("classId", "Turma."), query("from", "Data inicial (AAAA-MM-DD)."), query("to", "Data final (AAAA-MM-DD)."), page],
        responses: { 200: json(anyObject), ...errors(400) },
      },
      post: {
        tags: ["Avaliações"], summary: "Receber uma aplicação com as respostas dos alunos",
        description: "Envio idempotente: reenviar a mesma aplicação devolve 200 em vez de 201. Limite de 2 MB.",
        requestBody: body(anyObject), responses: { 200: json(anyObject, "Já existia"), 201: json(anyObject, "Criada"), ...errors(400, 409, 413) },
      },
    },
    "/assessments/{id}": {
      parameters: [path("id", "Identificador da aplicação.")],
      get: { tags: ["Avaliações"], summary: "Resultados da aplicação (acertos, habilidades, qualidade das questões)", responses: { 200: json(anyObject), ...errors(404) } },
      put: {
        tags: ["Avaliações"], summary: "Corrigir dados de uma aplicação",
        requestBody: body({ type: "object", required: ["payload", "expectedRevision", "reason"], properties: { payload: anyObject, expectedRevision: { type: "integer" }, reason: { type: "string" } } }),
        responses: { 200: json(anyObject), ...errors(400, 404, 409) },
      },
    },
    "/assessments/{id}/student": {
      parameters: [path("id", "Identificador da avaliação.")],
      get: {
        tags: ["Avaliações"], summary: "Obter questões para um estudante matriculado sem revelar o gabarito",
        description: "Antes do envio, não traz gabarito nem respostas. Depois do envio, traz `result` (com o gabarito de cada questão) e `answers` (alternativa marcada por questão).",
        parameters: [query("studentId", "Identificador do estudante cadastrado na avaliação.")],
        responses: { 200: json(anyObject), ...errors(400, 404) },
      },
      post: {
        tags: ["Avaliações"], summary: "Enviar respostas do estudante e atualizar os resultados da avaliação",
        requestBody: body({ type: "object", required: ["studentId", "answers"], properties: { studentId: { type: "string" }, answers: { type: "object", additionalProperties: { type: "string" } } } }),
        responses: { 200: json(anyObject), ...errors(400, 404, 409) },
      },
    },
    "/assessments/{id}/edit": {
      parameters: [path("id", "Identificador da aplicação.")],
      get: { tags: ["Avaliações"], summary: "Dados da aplicação para edição", responses: { 200: json(anyObject), ...errors(404) } },
    },
    "/assessments/{id}/revisions": {
      parameters: [path("id", "Identificador da aplicação.")],
      get: { tags: ["Avaliações"], summary: "Versões anteriores da aplicação", responses: { 200: json(anyObject), ...errors(404) } },
    },
    "/assessments/{id}/history": {
      parameters: [path("id", "Identificador da aplicação.")],
      get: { tags: ["Avaliações"], summary: "Histórico de alterações", responses: { 200: json(anyObject), ...errors(404) } },
    },
    "/assessments/settings/{schoolId}": {
      parameters: [path("schoolId", "Escola.")],
      get: { tags: ["Avaliações"], summary: "Configurações de avaliação da escola", responses: { 200: json(anyObject), ...errors(400) } },
      put: {
        tags: ["Avaliações"], summary: "Salvar configurações de avaliação da escola",
        requestBody: body({ type: "object", required: ["config", "expectedRevision"], properties: { config: anyObject, expectedRevision: { type: "integer" } } }),
        responses: { 200: json(anyObject), ...errors(400, 409) },
      },
    },

    "/schools": {
      get: {
        tags: ["Escolas"], summary: "Listar escolas com turmas e alunos",
        responses: { 200: json({ type: "object", properties: { schools: { type: "array", items: ref("School") } } }), ...errors(400) },
      },
    },
    ...schoolLevel("Escolas", "uma escola", "schools"),
    ...schoolLevel("Escolas", "uma turma", "classes", "Escola da turma."),
    ...schoolLevel("Escolas", "um aluno", "students", "Turma do aluno."),

    "/bncc": {
      get: {
        tags: ["Referências"], summary: "Buscar habilidades da BNCC",
        description: "Use `codes` para buscar por códigos exatos ou `q` para buscar por texto (até 20 resultados).",
        parameters: [query("codes", "Até 20 códigos separados por vírgula."), query("q", "Texto da busca (2 a 120 caracteres).")],
        responses: { 200: json({ type: "object", properties: { skills: { type: "array", items: ref("BnccSkill") } } }), ...errors(400) },
      },
    },
    "/saeb": {
      get: {
        tags: ["Referências"], summary: "Níveis da escala SAEB",
        parameters: [query("discipline", "Disciplina (ex.: matemática)."), query("grade", "Série (ex.: 5º ano).")],
        responses: { 200: json({ type: "object", properties: { levels: { type: "array", items: anyObject } } }) },
      },
    },

    "/recovery-plans": {
      get: {
        tags: ["Planos de recomposição"], summary: "Listar planos (até 50, mais novos primeiro)",
        parameters: [query("schoolId", "Escola."), query("classId", "Turma."), query("status", "Situação.", { enum: ["pending", "approved", "rejected"] })],
        responses: { 200: json({ type: "object", properties: { plans: { type: "array", items: ref("RecoveryPlan") } } }), ...errors(400) },
      },
      post: {
        tags: ["Planos de recomposição"], summary: "Gerar um plano com IA para as lacunas da turma",
        description: "O plano é criado como `pending` e só vale depois de aprovado por uma pessoa.",
        requestBody: body({
          type: "object", required: ["schoolId", "classId", "focus"],
          properties: {
            schoolId: { type: "string" }, classId: { type: "string" }, title: { type: "string", maxLength: 200 },
            focus: { type: "array", minItems: 1, maxItems: 6, items: ref("PlanFocus") },
          },
        }),
        responses: { 201: json(ref("RecoveryPlan"), "Criado"), ...errors(400, 500, 502, 503, 504) },
      },
    },
    "/recovery-plans/{id}": {
      parameters: [path("id", "Identificador do plano.", "uuid")],
      patch: {
        tags: ["Planos de recomposição"], summary: "Editar, aprovar, rejeitar ou reabrir um plano",
        description: "Aprovar ou rejeitar exige `reviewer`. Editar um plano já decidido o devolve para `pending`.",
        requestBody: body({
          type: "object", required: ["expectedRevision"],
          properties: {
            expectedRevision: { type: "integer" }, status: { enum: ["pending", "approved", "rejected"] },
            title: { type: "string" }, activities: { type: "array", items: ref("PlanActivity") },
            reviewer: { type: "string", maxLength: 200 }, reviewNote: { type: "string", maxLength: 1000, description: "Obrigatória ao rejeitar (status rejected)." },
          },
        }),
        responses: { 200: json(ref("RecoveryPlan")), ...errors(400, 404, 409) },
      },
    },
  },
  components: {
    schemas: {
      Error: { type: "object", required: ["error"], properties: { error: { type: "string" } } },
      NameInput: { type: "object", required: ["name"], properties: { name: { type: "string", minLength: 1, maxLength: 200 } } },
      NamedItem: { type: "object", properties: { id: { type: "string", format: "uuid" }, name: { type: "string" } } },
      School: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" }, name: { type: "string" },
          classes: { type: "array", items: { type: "object", properties: { id: { type: "string" }, name: { type: "string" }, students: { type: "array", items: ref("NamedItem") } } } },
        },
      },
      BnccSkill: {
        type: "object",
        properties: { code: { type: "string" }, description: { type: "string" }, stage: { type: "string" }, years: { type: "string" }, component: { type: "string" }, sheet: { type: "string" }, row: { type: "integer" } },
      },
      PlanFocus: {
        type: "object", required: ["kind", "id", "percentage"],
        properties: { kind: { enum: ["skill", "descriptor", "question"] }, id: { type: "string", maxLength: 250 }, percentage: { type: "number", minimum: 0, maximum: 100 } },
      },
      PlanActivity: {
        type: "object", required: ["title", "objective", "description"],
        properties: {
          focus: { type: "string", maxLength: 120 }, title: { type: "string", maxLength: 120 }, objective: { type: "string", maxLength: 300 },
          description: { type: "string", maxLength: 1500 }, duration: { type: "string", maxLength: 60 },
        },
      },
      RecoveryPlan: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" }, schoolId: { type: "string" }, classId: { type: "string" }, title: { type: "string" },
          focus: { type: "array", items: ref("PlanFocus") }, activities: { type: "array", items: ref("PlanActivity") },
          status: { enum: ["pending", "approved", "rejected"] }, model: { type: "string" }, reviewer: { type: ["string", "null"] },
          reviewNote: { type: ["string", "null"] }, revision: { type: "integer" },
          createdAt: { type: "string", format: "date-time" }, updatedAt: { type: "string", format: "date-time" }, reviewedAt: { type: ["string", "null"], format: "date-time" },
        },
      },
    },
    responses: {
      E400: json(ref("Error"), "Dados inválidos ou banco não configurado"),
      E404: json(ref("Error"), "Não encontrado"),
      E409: json(ref("Error"), "Conflito: o registro foi alterado em outra tela"),
      E413: json(ref("Error"), "Envio grande demais"),
      E422: json(ref("Error"), "Não foi possível processar o documento"),
      E429: json(ref("Error"), "Muitos envios ao mesmo tempo"),
      E500: json(ref("Error"), "Erro interno"),
      E502: json(ref("Error"), "A IA local respondeu com erro ou com um plano incompleto"),
      E503: json(ref("Error"), "A IA local (Ollama) não está respondendo ou o modelo não está instalado"),
      E504: json(ref("Error"), "A IA local demorou demais e o pedido foi interrompido"),
    },
  },
} as const;
