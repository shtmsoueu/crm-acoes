/**
 * Repete `tarefa` a cada `intervaloMs`, sem sobrepor execuções (se uma demora, a próxima espera).
 * Erros são registrados e o ciclo continua.
 */
export function repetir(
  nome: string,
  intervaloMs: number,
  tarefa: () => Promise<unknown>,
  log: (m: string) => void = console.error,
) {
  let parado = false;
  let ultimoErro = '';
  let temporizador: NodeJS.Timeout | undefined;
  const rodada = async () => {
    try {
      await tarefa();
      ultimoErro = '';
    } catch (erro) {
      const msg = (erro as Error)?.message ?? String(erro);
      if (msg !== ultimoErro) log(`[worker] ${nome}: ${msg}`);
      ultimoErro = msg;
    }
    if (!parado) temporizador = setTimeout(rodada, intervaloMs);
  };
  temporizador = setTimeout(rodada, 0);
  return () => {
    parado = true;
    clearTimeout(temporizador);
  };
}
