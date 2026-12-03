export declare function supervisionar(opcoes: {
  iniciar: () => { once(evento: 'exit', ouvinte: (codigo: number | null, sinal: string | null) => void): unknown; kill(sinal: string): unknown };
  avisar?: (mensagem: string) => void;
}): { encerrar(sinal: string): void };
