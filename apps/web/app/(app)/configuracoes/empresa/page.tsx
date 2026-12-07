'use client';
// Configurações da empresa: aprovação por outra pessoa (item 3) e preço por SMS (ficha e painel).
import { useRef, useState, type FormEvent } from 'react';
import { Cabecalho } from '@/app/_ui/cabecalho';
import { Botao, Caixa, Entrada } from '@/app/_ui/campos';
import { Erro, Estados, SemPermissao, Sucesso, useCarga } from '@/app/_ui/estados';
import { usePode } from '@/app/_ui/sessao';
import { api } from '@/lib/api';

interface Config {
  aprovacaoOutraPessoa: boolean;
  precoSms: number;
}

function Formulario({ inicial }: { inicial: Config }) {
  const [v, setV] = useState({ ...inicial, precoSms: String(inicial.precoSms).replace('.', ',') });
  const [erro, setErro] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const enviando = useRef(false);

  async function salvar(e: FormEvent) {
    e.preventDefault();
    if (enviando.current) return;
    enviando.current = true;
    setOcupado(true);
    setErro(null);
    setOk(false);
    try {
      await api('/configuracoes/empresa', {
        metodo: 'PUT',
        corpo: { aprovacaoOutraPessoa: v.aprovacaoOutraPessoa, precoSms: Number(v.precoSms.replace(',', '.')) },
      });
      setOk(true);
    } catch (x) {
      setErro(x);
    } finally {
      enviando.current = false;
      setOcupado(false);
    }
  }

  return (
    <form className="crm-secao grid gap-4" onSubmit={salvar} noValidate>
      <Caixa
        rotulo={
          <span className="grid gap-1">
            <strong>Texto só é aprovado por outra pessoa</strong>
            <span className="crm-nota">Quem criou ou editou uma versão não pode aprová-la. Recomendado ligado.</span>
          </span>
        }
        checked={v.aprovacaoOutraPessoa}
        onChange={(e) => setV({ ...v, aprovacaoOutraPessoa: e.target.checked })}
      />
      <div className="grid gap-3 md:grid-cols-3">
        <Entrada
          rotulo="Preço por SMS (R$)"
          inputMode="decimal"
          value={v.precoSms}
          onChange={(e) => setV({ ...v, precoSms: e.target.value })}
          ajuda="Usado no custo estimado da ficha e no custo real do painel."
        />
      </div>
      {erro != null && <Erro erro={erro} />}
      {ok && <Sucesso>Configurações salvas.</Sucesso>}
      <Botao ocupado={ocupado}>Salvar</Botao>
    </form>
  );
}

export default function Empresa() {
  const pode = usePode('usuarios');
  const carga = useCarga(() => api<Config>('/configuracoes/empresa'), []);
  if (!pode) return <SemPermissao oQue="as configurações da empresa" />;
  return (
    <>
      <Cabecalho sobrelinha="Configurações" titulo="Sua" destaque="empresa" />
      <Estados carga={carga}>{(c) => <Formulario inicial={c} />}</Estados>
    </>
  );
}
