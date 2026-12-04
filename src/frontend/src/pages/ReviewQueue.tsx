import { useState, type FormEvent } from "react";
import { Icon } from "../components/Icon.js";
import { Alert, Badge, EmptyState, PageHeader, Panel } from "../components/ui.js";
import { formatDate } from "../lib/assessments.js";
import { forgetDocument, methodLabel, useDocumentHistory } from "../lib/document-history.js";
import { Link, navigate } from "../lib/router.js";

export function ReviewQueue() {
  const history = useDocumentHistory();
  const [code, setCode] = useState("");
  const [confirming, setConfirming] = useState<string | null>(null);

  function open(event: FormEvent) {
    event.preventDefault();
    const id = code.trim();
    if (id) navigate(`/revisao?review=${encodeURIComponent(id)}`);
  }

  return (
    <div className="page">
      <PageHeader
        eyebrow="Gestão pedagógica"
        title="Revisão de questões"
        description="Revise enunciados, alternativas, gabarito e classificação pedagógica. Apenas questões aprovadas são publicadas no banco."
        actions={<Link to="/extrator" className="button button--primary"><Icon name="upload" size={16} /> Importar documento</Link>}
      />
      <Alert tone="ai" title="Revisão humana obrigatória">
        A extração e a classificação pedagógica são sugestões automáticas. Nenhuma questão é aprovada sem a validação do profissional responsável.
      </Alert>

      <Panel title="Documentos em revisão" description="Documentos importados neste navegador. O status de cada questão é consultado no servidor ao abrir a revisão.">
        {history.length === 0 ? (
          <EmptyState icon="file" title="Nenhum documento importado" action={<Link to="/extrator" className="button button--secondary">Ir para o extrator</Link>}>
            Importe uma prova ou lista de exercícios para iniciar a revisão.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Documento</th>
                  <th scope="col">Método</th>
                  <th scope="col">Questões</th>
                  <th scope="col">Status</th>
                  <th scope="col">Atualizado</th>
                  <th scope="col"><span className="sr-only">Ações</span></th>
                </tr>
              </thead>
              <tbody>
                {history.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      <Link to={`/revisao?review=${encodeURIComponent(item.id)}`} className="table-link">{item.fileName}</Link>
                      <small>{item.pages} página(s)</small>
                    </th>
                    <td>{methodLabel(item.method)}</td>
                    <td>{item.questionCount}</td>
                    <td>
                      <span className="badge-row">
                        {item.approved > 0 && <Badge tone="success">{item.approved} aprovada(s)</Badge>}
                        {item.pending > 0 && <Badge tone="warning">{item.pending} em revisão</Badge>}
                        {item.rejected > 0 && <Badge tone="danger">{item.rejected} rejeitada(s)</Badge>}
                        {item.questionCount === 0 && <Badge>Sem questões</Badge>}
                      </span>
                    </td>
                    <td>{formatDate(item.updatedAt)}</td>
                    <td className="table-actions">
                      <Link to={`/revisao?review=${encodeURIComponent(item.id)}`} className="button button--secondary button--sm">Revisar</Link>
                      {confirming === item.id ? (
                        <span className="confirm-inline" role="group" aria-label="Confirmar remoção do histórico">
                          <button type="button" className="button button--danger button--sm" onClick={() => { forgetDocument(item.id); setConfirming(null); }}>Remover</button>
                          <button type="button" className="button button--ghost button--sm" onClick={() => setConfirming(null)}>Cancelar</button>
                        </span>
                      ) : (
                        <button type="button" className="icon-button" aria-label={`Remover ${item.fileName} do histórico local`} title="Remover do histórico local (não apaga no servidor)" onClick={() => setConfirming(item.id)}>
                          <Icon name="trash" size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title="Abrir revisão por código" description="Use o identificador do documento para retomar uma revisão feita em outro dispositivo.">
        <form className="inline-form" onSubmit={open}>
          <label className="field">
            <span>Identificador do documento</span>
            <input value={code} onChange={(event) => setCode(event.currentTarget.value)} placeholder="ex.: 3f2a…" maxLength={200} />
          </label>
          <button type="submit" className="button button--primary" disabled={!code.trim()}>Abrir revisão</button>
        </form>
      </Panel>
    </div>
  );
}
