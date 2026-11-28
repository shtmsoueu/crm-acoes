'use client';
// Doc 04 §8: revisão e aprovação. Barrado pelo validador não aprova; alerta só aprova com justificativa.
import { ROTULO_FASE, ROTULO_OBJETIVO, ROTULO_STATUS_FRASEOLOGIA } from '@crm/contracts';
import { transliterarPtBr } from '@crm/sms-counter';
import Link from 'next/link';
import { use, useState } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Celular } from '@/app/_ui/celular';
import { AreaTexto, Botao } from '@/app/_ui/campos';
import { Erro, Estados, Sucesso, useCarga } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';
import { dataHora } from '@/lib/rotulos';
import { classeFase, classeStatusFraseologia, classeValidacao, rotuloValidacao, type Fraseologia } from '@/lib/marcas';

type Detalhe = Fraseologia & { versoes: Fraseologia[]; valoresPiorCaso: Record<string, string> | null };

function Acoes({ f, aoAtualizar }: { f: Detalhe; aoAtualizar: (d: Detalhe) => void }) {
  const podeEscrever = usePode('criar_acao');
  const podeAprovar = usePode('aprovar');
  const [texto, setTexto] = useState(f.texto);
  const [justificativa, setJustificativa] = useState('');
  const [comentario, setComentario] = useState('');
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);

  async function fazer(fn: () => Promise<Detalhe>, msg: string) {
    setOcupado(true);
    setErro(null);
    setOk(null);
    try {
      const d = await fn();
      aoAtualizar(d);
      setTexto(d.texto);
      setOk(msg);
      if (d.id !== f.id) window.history.replaceState(null, '', `/fraseologia/${d.id}`);
    } catch (e) {
      setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  const editavel = f.ultimaVersao && f.status !== 'em_revisao' && podeEscrever;

  return (
    <section className="grid gap-4">
      {editavel && (
        <div className="crm-card grid gap-2">
          <AreaTexto
            rotulo={f.status === 'aprovada' ? 'Editar (cria nova versão em rascunho; a aprovada continua valendo)' : 'Texto'}
            rows={4}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onBlur={(e) => setTexto(transliterarPtBr(e.target.value))}
          />
          <div className="flex flex-wrap gap-2">
            <Botao type="button" secundario ocupado={ocupado} disabled={texto === f.texto} onClick={() => void fazer(() => api<Detalhe>(`/fraseologias/${f.id}`, { metodo: 'PUT', corpo: { texto } }), 'Texto salvo.')}>
              Salvar texto
            </Botao>
            {(f.status === 'rascunho' || f.status === 'reprovada') && (
              <Botao type="button" ocupado={ocupado} disabled={texto !== f.texto || f.validacao.bloqueante} onClick={() => void fazer(() => api<Detalhe>(`/fraseologias/${f.id}/enviar`, { metodo: 'POST' }), 'Enviado para revisão.')}>
                Enviar para revisão
              </Botao>
            )}
          </div>
          {f.validacao.bloqueante && <p className="crm-nota text-estado-barrado">O validador barrou este texto: corrija antes de enviar.</p>}
        </div>
      )}

      {f.status === 'em_revisao' && podeAprovar && (
        <div className="crm-card grid gap-3">
          <h2 className="crm-h3">Decisão</h2>
          {f.validacao.exigeJustificativa && (
            <AreaTexto
              rotulo="Justificativa para aprovar com alertas (obrigatória)"
              rows={2}
              value={justificativa}
              onChange={(e) => setJustificativa(e.target.value)}
              ajuda="Fica registrada na trilha de auditoria. Mínimo 10 caracteres."
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Botao
              type="button"
              ocupado={ocupado}
              disabled={f.validacao.bloqueante || (f.validacao.exigeJustificativa && justificativa.trim().length < 10)}
              onClick={() => void fazer(() => api<Detalhe>(`/fraseologias/${f.id}/aprovar`, { corpo: { justificativa: justificativa.trim() || undefined } }), 'Texto aprovado.')}
            >
              Aprovar
            </Botao>
          </div>
          <AreaTexto rotulo="Comentário para reprovar" rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} />
          <div>
            <Botao type="button" secundario ocupado={ocupado} disabled={comentario.trim().length < 5} onClick={() => void fazer(() => api<Detalhe>(`/fraseologias/${f.id}/reprovar`, { corpo: { comentario } }), 'Texto reprovado.')}>
              Reprovar
            </Botao>
          </div>
        </div>
      )}
      {erro != null && <Erro erro={erro} />}
      {ok && <Sucesso>{ok}</Sucesso>}
    </section>
  );
}

export default function PaginaFraseologia({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const carga = useCarga(() => api<Detalhe>(`/fraseologias/${id}`), [id]);

  return (
    <Estados carga={carga}>
      {(f) => (
        <>
          <Cabecalho sobrelinha={`Fraseologia · ${f.brandKitNome}`} titulo={f.codigo} destaque={`v${f.versao}`}>
            <p className="crm-nota flex flex-wrap gap-2 items-center">
              <Link href="/fraseologia" className="crm-link">
                ← Biblioteca
              </Link>
              <span className={classeFase(f.fase)}>{ROTULO_FASE[f.fase]}</span>
              <span>{ROTULO_OBJETIVO[f.objetivo]}</span>
              <span className={classeStatusFraseologia(f.status)}>{ROTULO_STATUS_FRASEOLOGIA[f.status]}</span>
              <span className={classeValidacao(f.validacao)}>{rotuloValidacao(f.validacao)}</span>
            </p>
          </Cabecalho>
          <div className="grid gap-6 lg:grid-cols-[1fr_340px] items-start">
            <div className="grid gap-4">
              {(f.validacao.problemas.length > 0 || f.validacao.alertas.length > 0) && (
                <section className={`crm-alerta ${f.validacao.bloqueante ? 'crm-alerta--barrado' : ''}`}>
                  <strong>Validador</strong>
                  <ul className="crm-lista">
                    {f.validacao.problemas.map((p, i) => (
                      <li key={`p${i}`}>
                        {p.status}: {p.detalhe}
                      </li>
                    ))}
                    {f.validacao.alertas.map((a, i) => (
                      <li key={`a${i}`}>Alerta: {a.detalhe}</li>
                    ))}
                  </ul>
                </section>
              )}
              {f.comentarioDecisao && (
                <section className="crm-alerta crm-alerta--barrado">
                  <strong>Comentário do aprovador</strong>
                  <span>{f.comentarioDecisao}</span>
                </section>
              )}
              {f.justificativa && (
                <section className="crm-alerta">
                  <strong>Justificativa registrada</strong>
                  <span>{f.justificativa}</span>
                </section>
              )}
              <Acoes f={f} aoAtualizar={(d) => carga.setDados(d)} />
              <section className="crm-card grid gap-2">
                <h2 className="crm-h3">Histórico de versões</h2>
                <ul className="grid gap-2">
                  {f.versoes.map((v) => (
                    <li key={v.id} className="grid gap-1">
                      <span className="flex flex-wrap gap-2 items-center">
                        <Link href={`/fraseologia/${v.id}`} className="crm-link">
                          v{v.versao}
                        </Link>
                        <span className={classeStatusFraseologia(v.status)}>{ROTULO_STATUS_FRASEOLOGIA[v.status]}</span>
                        <span className="crm-nota">
                          criada {dataHora(v.criadoEm)} por {v.criadoPor ?? '—'}
                          {v.decididoEm && ` · decidida ${dataHora(v.decididoEm)} por ${v.decididoPor ?? '—'}`}
                        </span>
                      </span>
                      <span className="crm-nota">{v.texto}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
            <aside className="lg:sticky lg:top-16">
              <Celular texto={f.texto} remetente={f.brandKitNome} valores={f.valoresPiorCaso ?? undefined} />
            </aside>
          </div>
        </>
      )}
    </Estados>
  );
}
