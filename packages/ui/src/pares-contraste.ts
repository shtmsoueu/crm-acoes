/**
 * Pares semânticos de TEXTO do shell que o CI verifica (DT-05). Mínimo 4,5:1.
 * `texto` e `fundo` são caminhos em docs/11-design-tokens.json.
 * `mistura` descreve fundos derivados em CSS com color-mix (selos de estado).
 *
 * Pares de credor NÃO entram aqui: pertencem às peças do cliente e são
 * checados no editor de Brand Kit (doc 03), não no shell.
 */
export interface ParContraste {
  nome: string;
  texto: string;
  fundo: string;
  mistura?: { porcentagem: number; base: string };
}

const fundosNeutros = ['semantico.superficie.pagina', 'semantico.superficie.card', 'semantico.superficie.cabecalho-tabela'];
/** Texto de estado só vai sobre página e card (nunca sobre o cabeçalho de tabela — ver PARES_PROIBIDOS). */
const fundosDeEstado = ['semantico.superficie.pagina', 'semantico.superficie.card'];
const fases = ['antecipacao', 'preventivo', 'atraso', 'ultimo-aviso', 'quebra', 'pos-quebra'];
const canais = ['sms', 'email', 'whatsapp', 'ligacao'];

/** Porcentagem do color-mix dos selos de estado em componentes.css (manter em sincronia). */
export const MISTURA_SELO_ESTADO = 6;

export const PARES_CONTRASTE: ParContraste[] = [
  ...fundosNeutros.flatMap((fundo) => [
    { nome: `texto principal sobre ${fundo}`, texto: 'semantico.texto.principal', fundo },
    { nome: `texto secundário sobre ${fundo}`, texto: 'semantico.texto.secundario', fundo },
  ]),
  ...fundosDeEstado.flatMap((fundo) => [
    { nome: `estado OK (texto) sobre ${fundo}`, texto: 'primitivo.estado.ok-texto', fundo },
    { nome: `estado Atenção (texto) sobre ${fundo}`, texto: 'primitivo.estado.atencao-texto', fundo },
    { nome: `estado Barrado sobre ${fundo}`, texto: 'primitivo.estado.barrado', fundo },
  ]),
  { nome: 'botão primário (ação)', texto: 'semantico.acao.texto', fundo: 'semantico.acao.fundo' },
  { nome: 'texto sobre escuro (ação)', texto: 'semantico.texto.sobre-escuro', fundo: 'semantico.acao.fundo' },
  ...fases.map((f) => ({ nome: `selo de fase ${f}`, texto: `semantico.fase-texto.${f}`, fundo: `primitivo.fase.${f}` })),
  { nome: 'Tinta sobre fundo Atenção (A3)', texto: 'primitivo.neutro.tinta', fundo: 'primitivo.estado.atencao' },
  { nome: 'branco sobre Barrado', texto: 'primitivo.neutro.branco', fundo: 'primitivo.estado.barrado' },
  ...canais.map((c) => ({ nome: `chip de canal ${c}`, texto: 'semantico.texto.principal', fundo: `primitivo.canal-fundo.${c}` })),
  {
    nome: 'chip pressionado (fundo ação suave)',
    texto: 'semantico.texto.principal',
    fundo: 'semantico.acao.fundo',
    mistura: { porcentagem: 6, base: 'primitivo.neutro.branco' },
  },
  ...(['ok-texto', 'atencao-texto', 'barrado'] as const).map((e) => ({
    nome: `selo de estado ${e} (fundo misturado)`,
    texto: `primitivo.estado.${e}`,
    fundo: `primitivo.estado.${e}`,
    mistura: { porcentagem: MISTURA_SELO_ESTADO, base: 'primitivo.neutro.branco' },
  })),
];

/**
 * Combinações que REPROVAM com os tokens atuais e por isso são proibidas no shell.
 * O teste confirma que continuam reprovando; se um token mudar e passar, revise a regra.
 */
export const PARES_PROIBIDOS: ParContraste[] = [
  { nome: 'branco sobre Preventivo (A1)', texto: 'primitivo.neutro.branco', fundo: 'primitivo.fase.preventivo' },
  { nome: 'branco sobre Atraso (A1)', texto: 'primitivo.neutro.branco', fundo: 'primitivo.fase.atraso' },
  { nome: 'estado OK (fundo) como texto (A2)', texto: 'primitivo.estado.ok', fundo: 'primitivo.neutro.branco' },
  { nome: 'estado Atenção (fundo) como texto (A3)', texto: 'primitivo.estado.atencao', fundo: 'primitivo.neutro.branco' },
  {
    nome: 'estado OK (texto) sobre cabeçalho de tabela (Cinza 20): 4,47:1',
    texto: 'primitivo.estado.ok-texto',
    fundo: 'semantico.superficie.cabecalho-tabela',
  },
];
