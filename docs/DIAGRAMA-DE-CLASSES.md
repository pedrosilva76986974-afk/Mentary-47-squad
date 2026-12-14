# Modelo de domínio e diagrama de classes

O diagrama representa entidades e serviços lógicos. Os serviços são implementados como funções TypeScript, não como classes instanciadas.

```mermaid
classDiagram
  class DocumentOrigin {
    +UUID id
    +string fileName
    +string mimeType
    +string sha256
  }
  class ReviewResult {
    +UUID documentId
    +string sourceText
    +ReviewQuestion[] questions
  }
  class ReviewQuestion {
    +string id
    +string prompt
    +string answerKey
    +string status
    +string reviewedBy
    +NullableNumber pageStart
    +NullableNumber pageEnd
  }
  class Alternative {
    +string label
    +string text
  }
  class Pedagogy {
    +string discipline
    +string grade
    +string topic
    +string[] bnccSkills
    +string descriptor
    +string difficulty
  }
  class VisualReference {
    +number page
    +string kind
    +string association
    +Region region
    +OptionalString extractionWarning
  }
  class Region {
    +number x
    +number y
    +number width
    +number height
  }
  class PublishedQuestion {
    +UUID id
    +string fingerprint
    +string prompt
    +string answerKey
  }
  class PublicationSource {
    +string reviewQuestionId
    +UUID documentId
    +boolean active
    +Pedagogy pedagogy
  }
  class QuestionBankService {
    <<service>>
    +syncQuestionBank()
    +searchQuestionBank()
    +selectBankQuestions()
  }
  class ExtractionService {
    <<service>>
    +extractDocument()
  }
  class ClassificationService {
    <<service>>
    +startClassification()
    +cancelClassification()
  }
  class Assessment {
    +UUID id
    +string title
    +date appliedAt
    +string classId
  }
  class QuestionResult {
    +string questionId
    +number correct
    +number incorrect
    +number omitted
    +number[] distractorCounts
  }
  class QuestionQuality {
    <<derived analysis>>
    +number facility
    +number discrimination
    +QualityFlag[] flags
  }
  class RecoveryPlan {
    +UUID id
    +string classId
    +string title
    +string status
    +string model
  }
  class RecoveryActivity {
    +string focus
    +string title
    +string objective
    +string description
    +string duration
  }
  class ApiDocumentation {
    +OpenAPI 3.1
    +/openapi.json
    +/docs Swagger UI
  }
  DocumentOrigin "1" -- "1" ReviewResult : identifica
  ReviewResult "1" *-- "0..*" ReviewQuestion : contém
  ReviewQuestion "1" *-- "0..*" Alternative
  ReviewQuestion "1" *-- "0..1" Pedagogy
  ReviewQuestion "1" *-- "0..*" VisualReference
  VisualReference *-- Region
  PublishedQuestion "1" *-- "1..*" PublicationSource
  PublishedQuestion "1" *-- "2..*" Alternative
  PublicationSource --> DocumentOrigin : snapshot
  PublicationSource ..> ReviewQuestion : identidade lógica da origem
  QuestionBankService --> PublishedQuestion
  ExtractionService --> ReviewResult
  ClassificationService --> Pedagogy
  Assessment "1" *-- "1..*" QuestionResult
  QuestionResult --> PublishedQuestion : questão analisada
  QuestionResult ..> QuestionQuality : indicadores calculados
  RecoveryPlan "1" *-- "1..*" RecoveryActivity
  RecoveryPlan ..> Assessment : lacunas de aprendizagem
```

A relação entre PublicationSource e a revisão é lógica: o conteúdo publicado não é apagado em cascata por remoção administrativa da revisão. A limpeza automática protege origens com publicações ativas. Alternativas publicadas e snapshots são valores JSONB; as alternativas da revisão possuem tabela relacional própria.

RF20 calcula sinais de qualidade a partir dos resultados e respostas por alternativa; `QuestionQuality` é análise derivada, não entidade persistida. RF21/RF22 geram planos de recomposição a partir das lacunas das avaliações. O plano e as atividades são persistidos e exigem revisão/aprovação docente. `ApiDocumentation` representa as rotas de documentação, não uma entidade de domínio.

## Execução e documentação da API

```mermaid
flowchart LR
  Browser[Browser local] -->|HTTP localhost| App[Container app opcional]
  App --> API[Express API + frontend compilado]
  API --> DB[(PostgreSQL / volume)]
  API --> Uploads[(Volume de uploads)]
  API -->|host.docker.internal| Ollama[Ollama fora do Docker]
  Dev[Vite de desenvolvimento] --> API
  Swagger[Swagger UI /docs] --> API
  OpenAPI[/openapi.json/] --> API
```

O serviço `app` usa o perfil Docker `app`; a aplicação e o Swagger são servidos na porta local configurada. Consulte comandos e variáveis atuais no [README](../README.md).

```mermaid
sequenceDiagram
  actor Revisor
  participant UI
  participant API
  participant PostgreSQL
  Revisor->>UI: Aprovar questão
  UI->>API: PATCH revisão
  API->>API: Validar estado final
  API->>PostgreSQL: BEGIN
  API->>PostgreSQL: Salvar revisão e alternativas
  API->>PostgreSQL: Publicar por fingerprint e vincular origem
  API->>PostgreSQL: COMMIT
  API-->>UI: Revisão salva e publicação confirmada
  Revisor->>UI: Pesquisar e selecionar
  UI->>API: GET /questions com filtros
  API->>PostgreSQL: Consultar somente origens ativas aprovadas
  API-->>UI: Resultados paginados
```
