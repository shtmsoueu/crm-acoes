'use client';
// Cadastro da empresa em 3 passos (doc 01 §2.1 e §3): empresa → responsável → aceites.
import { DOCUMENTOS_LEGAIS, normalizarCnpj, SENHA_MINIMO, validarCnpj } from '@crm/contracts';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { Botao, Caixa, Entrada } from '@/app/_ui/campos';
import { Erro, Sucesso } from '@/app/_ui/estados';
import { api, ErroHttp } from '@/lib/api';

const PASSOS = ['Empresa', 'Responsável', 'Termos'] as const;
type Erros = Record<string, string>;

/** Máscara visual 00.000.000/0000-00 (aceita letras do CNPJ alfanumérico). */
function mascaraCnpj(v: string): string {
  const s = v.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 14);
  return [s.slice(0, 2), s.slice(2, 5), s.slice(5, 8)].filter(Boolean).join('.') + (s.length > 8 ? `/${s.slice(8, 12)}` : '') + (s.length > 12 ? `-${s.slice(12)}` : '');
}

const passoDoCampo = (campo: string) => (campo.startsWith('empresa') ? 0 : campo.startsWith('responsavel') ? 1 : 2);

export default function Cadastro() {
  const [passo, setPasso] = useState(0);
  const [empresa, setEmpresa] = useState({ razaoSocial: '', nomeFantasia: '', cnpj: '' });
  const [resp, setResp] = useState({ nome: '', email: '', senha: '', confirmar: '' });
  const [aceites, setAceites] = useState({ termos_uso: false, politica_privacidade: false, dpa: false });
  const [erros, setErros] = useState<Erros>({});
  const [erro, setErro] = useState<unknown>(null);
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState(false);

  function validarPasso(p: number): Erros {
    const e: Erros = {};
    if (p === 0) {
      if (empresa.razaoSocial.trim().length < 2) e['empresa.razaoSocial'] = 'Informe a razão social.';
      if (empresa.nomeFantasia.trim().length < 2) e['empresa.nomeFantasia'] = 'Informe o nome fantasia.';
      if (!validarCnpj(empresa.cnpj)) e['empresa.cnpj'] = 'CNPJ inválido. Confira os dígitos.';
    }
    if (p === 1) {
      if (resp.nome.trim().length < 3) e['responsavel.nome'] = 'Informe o nome completo.';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resp.email)) e['responsavel.email'] = 'E-mail inválido.';
      if (resp.senha.length < SENHA_MINIMO) e['responsavel.senha'] = `Use pelo menos ${SENHA_MINIMO} caracteres.`;
      if (resp.senha !== resp.confirmar) e.confirmar = 'As senhas não conferem.';
    }
    if (p === 2 && !(aceites.termos_uso && aceites.politica_privacidade && aceites.dpa)) e.aceites = 'É preciso aceitar os três documentos.';
    return e;
  }

  function avancar(e: FormEvent) {
    e.preventDefault();
    const v = validarPasso(passo);
    setErros(v);
    if (Object.keys(v).length === 0) setPasso(passo + 1);
  }

  async function concluir(e: FormEvent) {
    e.preventDefault();
    const v = validarPasso(2);
    setErros(v);
    if (Object.keys(v).length) return;
    setOcupado(true);
    setErro(null);
    try {
      await api('/auth/cadastro', {
        publica: true,
        corpo: {
          empresa: { ...empresa, cnpj: normalizarCnpj(empresa.cnpj) },
          responsavel: { nome: resp.nome, email: resp.email, senha: resp.senha },
          aceites,
        },
      });
      setFeito(true);
    } catch (e) {
      if (e instanceof ErroHttp) {
        const c = e.campos;
        if (e.codigo === 'cnpj_em_uso') c['empresa.cnpj'] = e.message;
        if (e.codigo === 'email_em_uso') c['responsavel.email'] = e.message;
        if (e.codigo.startsWith('senha_')) c['responsavel.senha'] = e.message;
        setErros(c);
        const primeiro = Object.keys(c)[0];
        if (primeiro) setPasso(passoDoCampo(primeiro));
        else setErro(e);
      } else setErro(e);
    } finally {
      setOcupado(false);
    }
  }

  if (feito) {
    return (
      <>
        <h1 className="crm-titulo">
          Quase <b>pronto</b>
        </h1>
        <Sucesso>
          <strong>Conta criada.</strong>
          <span>
            Enviamos um link para <b>{resp.email}</b>. Confirme o e-mail para entrar pela primeira vez. O link vale por 24 horas.
          </span>
        </Sucesso>
        <Link className="crm-link" href="/entrar">
          Ir para o login
        </Link>
      </>
    );
  }

  return (
    <>
      <div>
        <p className="crm-sobrelinha">
          Passo {passo + 1} de 3 · {PASSOS[passo]}
        </p>
        <h1 className="crm-titulo">
          Cadastre sua <b>empresa</b>
        </h1>
      </div>
      <ol className="crm-seg" aria-label="Passos do cadastro">
        {PASSOS.map((p, i) => (
          <li key={p}>
            <button type="button" aria-pressed={i === passo} aria-current={i === passo ? 'step' : undefined} disabled={i > passo} onClick={() => i < passo && setPasso(i)}>
              {i + 1}. {p}
            </button>
          </li>
        ))}
      </ol>

      {passo === 0 && (
        <form className="crm-secao" onSubmit={avancar} noValidate>
          <Entrada rotulo="Razão social" value={empresa.razaoSocial} onChange={(e) => setEmpresa({ ...empresa, razaoSocial: e.target.value })} erro={erros['empresa.razaoSocial']} autoComplete="organization" />
          <Entrada rotulo="Nome fantasia" value={empresa.nomeFantasia} onChange={(e) => setEmpresa({ ...empresa, nomeFantasia: e.target.value })} erro={erros['empresa.nomeFantasia']} />
          <Entrada
            rotulo="CNPJ"
            inputMode="text"
            placeholder="00.000.000/0000-00"
            value={empresa.cnpj}
            onChange={(e) => setEmpresa({ ...empresa, cnpj: mascaraCnpj(e.target.value) })}
            erro={erros['empresa.cnpj']}
            ajuda="Validamos os dígitos verificadores. Aceita o CNPJ alfanumérico."
          />
          <Botao type="submit">Continuar</Botao>
        </form>
      )}

      {passo === 1 && (
        <form className="crm-secao" onSubmit={avancar} noValidate>
          <Entrada rotulo="Nome do responsável" value={resp.nome} onChange={(e) => setResp({ ...resp, nome: e.target.value })} erro={erros['responsavel.nome']} autoComplete="name" />
          <Entrada rotulo="E-mail corporativo" type="email" value={resp.email} onChange={(e) => setResp({ ...resp, email: e.target.value })} erro={erros['responsavel.email']} autoComplete="email" />
          <Entrada
            rotulo="Senha"
            type="password"
            value={resp.senha}
            onChange={(e) => setResp({ ...resp, senha: e.target.value })}
            erro={erros['responsavel.senha']}
            autoComplete="new-password"
            ajuda={`Mínimo de ${SENHA_MINIMO} caracteres. Senhas comuns ou vazadas são recusadas.`}
          />
          <Entrada rotulo="Confirme a senha" type="password" value={resp.confirmar} onChange={(e) => setResp({ ...resp, confirmar: e.target.value })} erro={erros.confirmar} autoComplete="new-password" />
          <div className="flex gap-4">
            <Botao type="button" secundario onClick={() => setPasso(0)}>
              Voltar
            </Botao>
            <Botao type="submit">Continuar</Botao>
          </div>
        </form>
      )}

      {passo === 2 && (
        <form className="crm-secao" onSubmit={concluir} noValidate>
          <fieldset className="grid gap-3">
            <legend className="crm-h3 mb-2">Leia e aceite</legend>
            <Caixa checked={aceites.termos_uso} onChange={(e) => setAceites({ ...aceites, termos_uso: e.target.checked })} rotulo={`Termos de Uso (versão ${DOCUMENTOS_LEGAIS.termos_uso})`} />
            <Caixa
              checked={aceites.politica_privacidade}
              onChange={(e) => setAceites({ ...aceites, politica_privacidade: e.target.checked })}
              rotulo={`Política de Privacidade (versão ${DOCUMENTOS_LEGAIS.politica_privacidade})`}
            />
            <Caixa checked={aceites.dpa} onChange={(e) => setAceites({ ...aceites, dpa: e.target.checked })} rotulo={`Contrato de operador de dados — DPA/LGPD (versão ${DOCUMENTOS_LEGAIS.dpa})`} />
            {erros.aceites && (
              <span className="crm-nota text-estado-barrado" role="alert">
                {erros.aceites}
              </span>
            )}
            <span className="crm-nota">Registramos a versão, a data e o IP de cada aceite.</span>
          </fieldset>
          {erro != null && <Erro erro={erro} />}
          <div className="flex gap-4">
            <Botao type="button" secundario onClick={() => setPasso(1)}>
              Voltar
            </Botao>
            <Botao type="submit" ocupado={ocupado}>
              Criar conta
            </Botao>
          </div>
        </form>
      )}
    </>
  );
}
