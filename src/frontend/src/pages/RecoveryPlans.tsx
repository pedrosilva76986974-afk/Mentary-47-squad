import { Icon } from "../components/Icon.js";
import { Alert, Badge, PageHeader, Panel } from "../components/ui.js";
import { Link } from "../lib/router.js";

/**
 * The backend does not expose /ai/analyses or /recovery-plans yet. This screen states that
 * transparently instead of simulating AI recommendations.
 */
export function RecoveryPlans() {
  return (
    <div className="page">
      <PageHeader
        eyebrow="Inteligência avaliativa"
        title="Planos de recomposição"
        description="Recomendações pedagógicas assistidas por inteligência artificial, sempre sujeitas à validação do profissional responsável."
        actions={<Badge tone="ai">Assistido por IA</Badge>}
      />
      <Alert tone="warning" title="Funcionalidade ainda não disponível na API">
        Os endpoints de análise e planos de recomposição (<code>/ai/analyses</code>, <code>/recovery-plans</code>) previstos na documentação ainda não foram implementados no backend.
        Nenhuma recomendação é exibida ou simulada nesta tela.
      </Alert>
      <Panel title="Como o fluxo funcionará" description="Estrutura prevista na especificação do projeto.">
        <ol className="steps">
          <li><span>1</span><div><strong>Identificação das lacunas</strong><p>Habilidades e descritores críticos calculados a partir dos resultados.</p></div></li>
          <li><span>2</span><div><strong>Geração assistida por IA</strong><p>Objetivo pedagógico, atividades, lista de exercícios e sequência didática por turma ou grupo.</p></div></li>
          <li><span>3</span><div><strong>Validação humana</strong><p>O coordenador ou professor revisa, aprova ou rejeita cada recomendação.</p></div></li>
        </ol>
      </Panel>
      <Panel title="Disponível agora">
        <ul className="quick-actions">
          <li><Link to="/lacunas"><Icon name="gap" /> <span>Consultar lacunas de aprendizagem</span><Icon name="arrow" size={16} /></Link></li>
          <li><Link to="/banco"><Icon name="bank" /> <span>Montar lista de exercícios a partir do banco</span><Icon name="arrow" size={16} /></Link></li>
        </ul>
      </Panel>
    </div>
  );
}
