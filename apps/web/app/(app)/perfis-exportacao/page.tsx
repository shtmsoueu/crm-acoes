'use client';
// Formatos de arquivo (perfis de exportação). Os três do Kolmeya são fixos (item 22): só leitura, duplicáveis.
import {
  CampoMailing,
  ROTULO_CAMPO_MAILING,
  ROTULO_FORMATO_TELEFONE,
  type ColunaPerfil,
  type PerfilExportacaoEntrada,
} from '@crm/contracts';
import { SlidersHorizontal } from 'lucide-react';
import { useRef, useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Caixa, Entrada, Selecao } from '@/app/_ui/campos';
import { Erro, Estados, Sucesso, useCarga, Vazio } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import type { Perfil } from '@/lib/acoes';
import { api, ErroHttp } from '@/lib/api';
import { numero } from '@/lib/rotulos';

type Valores = Required<Omit<PerfilExportacaoEntrada, 'colunas'>> & {
  colunas: { titulo: string; campo: CampoMailing; valor: string }[];
};

const NOVO: Valores = {
  nome: '',
  plataforma: '',
  formato: 'csv',
  delimitador: ';',
  codificacao: 'utf8',
  cabecalho: true,
  colunas: [
    { titulo: 'telefone', campo: 'telefone', valor: '' },
    { titulo: 'mensagem', campo: 'mensagem', valor: '' },
    { titulo: 'Cod_Modelo', campo: 'cod_modelo', valor: '' },
  ],
  formatoTelefone: 'ddi',
  modoMensagem: 'mesclada',
  limiteLinhas: 50_000,
  limiteBytes: null,
  semAspas: false,
  nomeArquivo: '{credor}_{acao}_{data}_{seq}',
};

const ROTULO_DELIMITADOR: Record<string, string> = {
  ';': 'Ponto e vírgula (;)',
  ',': 'Vírgula (,)',
  '|': 'Barra vertical (|)',
  '\t': 'Tabulação',
};

function paraValores(p: Perfil): Valores {
  return {
    ...p,
    colunas: p.colunas.map((c: ColunaPerfil) => ({ titulo: c.titulo, campo: c.campo, valor: c.valor ?? '' })),
  };
}

function Formulario({
  inicial,
  id,
  aoSalvar,
  aoCancelar,
}: {
  inicial: Valores;
  id: string | null;
  aoSalvar: () => void;
  aoCancelar?: () => void;
}) {
  const [v, setV] = useState(inicial);
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  // Item 7: o estado do React demora um quadro; o ref barra o segundo clique antes disso.
  const enviando = useRef(false);
  const mudar = (p: Partial<Valores>) => setV({ ...v, ...p });
  const mudarColuna = (i: number, p: Partial<Valores['colunas'][number]>) =>
    mudar({ colunas: v.colunas.map((c, j) => (j === i ? { ...c, ...p } : c)) });
  const campos = erro instanceof ErroHttp ? erro.campos : {};

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErro(null);
    setOk(false);
    try {
      const corpo = {
        ...v,
        colunas: v.colunas.map((c) => ({ ...c, valor: c.campo === 'fixo' ? c.valor : null })),
      };
      await api(id ? `/perfis-exportacao/${id}` : '/perfis-exportacao', {
        metodo: id ? 'PUT' : 'POST',
        corpo,
      });
      setOk(true);
      if (!id) setV(NOVO);
      aoSalvar();
    } catch (x) {
      setErro(x);
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  return (
    <form className="grid gap-4" onSubmit={salvar} noValidate>
      <div className="grid gap-3 md:grid-cols-3">
        <Entrada
          rotulo="Nome do perfil"
          value={v.nome}
          onChange={(e) => mudar({ nome: e.target.value })}
          required
          erro={campos.nome}
        />
        <Entrada
          rotulo="Plataforma de disparo"
          value={v.plataforma}
          onChange={(e) => mudar({ plataforma: e.target.value })}
          required
          erro={campos.plataforma}
        />
        <Selecao
          rotulo="Formato"
          value={v.formato}
          onChange={(e) => mudar({ formato: e.target.value as Valores['formato'] })}
        >
          <option value="csv">CSV</option>
          <option value="txt">TXT delimitado</option>
        </Selecao>
        <Selecao
          rotulo="Delimitador"
          value={v.delimitador}
          onChange={(e) => mudar({ delimitador: e.target.value as Valores['delimitador'] })}
        >
          {Object.entries(ROTULO_DELIMITADOR).map(([d, r]) => (
            <option key={d} value={d}>
              {r}
            </option>
          ))}
        </Selecao>
        <Selecao
          rotulo="Codificação"
          value={v.codificacao}
          onChange={(e) => mudar({ codificacao: e.target.value as Valores['codificacao'] })}
        >
          <option value="utf8">UTF-8 sem BOM</option>
          <option value="latin1">ISO-8859-1 (Latin-1)</option>
        </Selecao>
        <Selecao
          rotulo="Telefone"
          value={v.formatoTelefone}
          onChange={(e) => mudar({ formatoTelefone: e.target.value as Valores['formatoTelefone'] })}
        >
          {Object.entries(ROTULO_FORMATO_TELEFONE).map(([f, r]) => (
            <option key={f} value={f}>
              {r}
            </option>
          ))}
        </Selecao>
        <Selecao
          rotulo="Mensagem"
          value={v.modoMensagem}
          onChange={(e) => mudar({ modoMensagem: e.target.value as Valores['modoMensagem'] })}
        >
          <option value="mesclada">Já mesclada (texto final por linha)</option>
          <option value="template">Template com variáveis (a plataforma faz o merge)</option>
        </Selecao>
        <Entrada
          rotulo="Linhas por arquivo"
          type="number"
          min={100}
          max={5_000_000}
          value={v.limiteLinhas}
          onChange={(e) => mudar({ limiteLinhas: Number(e.target.value) })}
          erro={campos.limiteLinhas}
        />
        <Entrada
          rotulo="Nome do arquivo"
          value={v.nomeArquivo}
          onChange={(e) => mudar({ nomeArquivo: e.target.value })}
          ajuda="Variáveis: {codacao} {carteira} {fase} {codmodelo} {credor} {acao} {data} {seq}"
          erro={campos.nomeArquivo}
        />
      </div>
      <Caixa
        rotulo="Primeira linha com o nome das colunas"
        checked={v.cabecalho}
        onChange={(e) => mudar({ cabecalho: e.target.checked })}
      />
      <Caixa
        rotulo="Mensagem com o delimitador ou aspas barra o contato (para plataformas que não leem aspas)"
        checked={v.semAspas}
        onChange={(e) => mudar({ semAspas: e.target.checked })}
      />

      <fieldset className="grid gap-2">
        <legend className="crm-rotulo">Colunas, na ordem do arquivo</legend>
        {v.colunas.map((c, i) => (
          <div key={i} className="grid gap-2 md:grid-cols-[1fr_1fr_1fr_auto] items-end">
            <Entrada
              rotulo={`Título da coluna ${i + 1}`}
              value={c.titulo}
              onChange={(e) => mudarColuna(i, { titulo: e.target.value })}
              required
            />
            <Selecao
              rotulo="Conteúdo"
              value={c.campo}
              onChange={(e) => mudarColuna(i, { campo: e.target.value as CampoMailing })}
            >
              {CampoMailing.options.map((o) => (
                <option key={o} value={o}>
                  {ROTULO_CAMPO_MAILING[o]}
                </option>
              ))}
            </Selecao>
            {c.campo === 'fixo' ? (
              <Entrada
                rotulo="Valor fixo"
                value={c.valor}
                onChange={(e) => mudarColuna(i, { valor: e.target.value })}
                required
              />
            ) : (
              <span />
            )}
            <Botao
              type="button"
              secundario
              disabled={v.colunas.length <= 1}
              onClick={() => mudar({ colunas: v.colunas.filter((_, j) => j !== i) })}
            >
              Remover
            </Botao>
          </div>
        ))}
        <div>
          <Botao
            type="button"
            secundario
            onClick={() => mudar({ colunas: [...v.colunas, { titulo: '', campo: 'id_cliente', valor: '' }] })}
          >
            Adicionar coluna
          </Botao>
        </div>
        {campos.colunas && <span className="crm-nota text-estado-barrado">{campos.colunas}</span>}
      </fieldset>

      {erro != null && <Erro erro={erro} />}
      {ok && <Sucesso>Perfil salvo.</Sucesso>}
      <div className="flex flex-wrap gap-3">
        <Botao ocupado={ocupado}>{id ? 'Salvar perfil' : 'Criar perfil'}</Botao>
        {aoCancelar && (
          <Botao type="button" secundario onClick={aoCancelar}>
            Cancelar
          </Botao>
        )}
      </div>
    </form>
  );
}

export default function Perfis() {
  const pode = usePode('exportar');
  const carga = useCarga(() => api<Perfil[]>('/perfis-exportacao'), []);
  const [editando, setEditando] = useState<string | null>(null);
  const [erro, setErro] = useState<unknown>(null);

  return (
    <>
      <Cabecalho sobrelinha="Configurações" titulo="Formatos de" destaque="arquivo" />
      <p className="crm-nota">
        Todo formato leva telefone, mensagem e o código do texto (Cod_Modelo, na coluna ou no nome do arquivo). Sai
        um arquivo por texto, dividido em partes no limite de linhas.
      </p>
      {pode && (
        <section id="novo-perfil" className="crm-secao" aria-labelledby="titulo-novo-perfil">
          <h2 id="titulo-novo-perfil" className="crm-h2">
            Novo perfil
          </h2>
          <Formulario inicial={NOVO} id={null} aoSalvar={() => void carga.recarregar()} />
        </section>
      )}
      <section className="crm-secao" aria-label="Perfis cadastrados">
        <Estados
          carga={carga}
          vazio={
            <Vazio
              icone={SlidersHorizontal}
              titulo="Nenhum perfil de exportação"
              acao={
                pode ? (
                  <a href="#novo-perfil" className="crm-btn">
                    Criar perfil
                  </a>
                ) : null
              }
            >
              {pode
                ? 'Cadastre o layout da plataforma de disparo que a operação usa.'
                : 'Quem tem permissão de exportar cadastra os perfis.'}
            </Vazio>
          }
        >
          {(lista) => (
            <div className="grid gap-3">
              {erro != null && <Erro erro={erro} />}
              {lista.map((p) =>
                editando === p.id ? (
                  <div key={p.id} className="crm-card">
                    <Formulario
                      inicial={paraValores(p)}
                      id={p.id}
                      aoSalvar={() => {
                        setEditando(null);
                        void carga.recarregar();
                      }}
                      aoCancelar={() => setEditando(null)}
                    />
                  </div>
                ) : (
                  <div key={p.id} className="crm-card flex flex-wrap items-center justify-between gap-3">
                    <div className="grid gap-1">
                      <strong>
                        {p.nome} <span className="crm-nota">· {p.plataforma}</span>{' '}
                        {p.sistema && <span className="crm-selo">Fixo do sistema</span>}{' '}
                        {p.padrao && <span className="crm-selo">Padrão</span>}
                      </strong>
                      {p.aguardandoExemplo && (
                        <span className="crm-nota text-estado-atencao-texto">A confirmar com um arquivo de exemplo do Kolmeya.</span>
                      )}
                      <span className="crm-nota">
                        {p.formato.toUpperCase()} · {ROTULO_DELIMITADOR[p.delimitador]} ·{' '}
                        {p.codificacao === 'utf8' ? 'UTF-8' : 'Latin-1'} · telefone{' '}
                        {ROTULO_FORMATO_TELEFONE[p.formatoTelefone]} · {numero(p.limiteLinhas)} linhas por
                        arquivo
                      </span>
                      <span className="crm-nota">Colunas: {p.colunas.map((c) => c.titulo).join(' · ')}</span>
                    </div>
                    {pode && p.sistema && (
                      <Botao
                        type="button"
                        secundario
                        onClick={async () => {
                          setErro(null);
                          try {
                            const copia = await api<Perfil>(`/perfis-exportacao/${p.id}/duplicar`, { metodo: 'POST' });
                            await carga.recarregar();
                            setEditando(copia.id);
                          } catch (e) {
                            setErro(e);
                          }
                        }}
                      >
                        Duplicar para editar
                      </Botao>
                    )}
                    {pode && !p.sistema && (
                      <div className="flex gap-2">
                        <Botao type="button" secundario onClick={() => setEditando(p.id)}>
                          Editar
                        </Botao>
                        <Botao
                          type="button"
                          secundario
                          onClick={async () => {
                            setErro(null);
                            try {
                              await api(`/perfis-exportacao/${p.id}/arquivar`, { metodo: 'POST' });
                              void carga.recarregar();
                            } catch (e) {
                              setErro(e);
                            }
                          }}
                        >
                          Arquivar
                        </Botao>
                      </div>
                    )}
                  </div>
                ),
              )}
            </div>
          )}
        </Estados>
      </section>
    </>
  );
}
