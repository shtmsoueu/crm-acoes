// Supervisão do worker no desenvolvimento: se o processo cair, sobe de novo, com espera crescente (1 s até 30 s).
// O `node --watch` sozinho não reinicia um processo que caiu: ele fica esperando um arquivo mudar.
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ESPERA_INICIAL = 1000;
const ESPERA_MAXIMA = 30_000;
/** Ficou este tempo no ar: a próxima queda é outro problema, volta a esperar pouco. */
const ESTAVEL_APOS = 60_000;

export function supervisionar({ iniciar, avisar = (m) => console.error(m) }) {
  let espera = ESPERA_INICIAL;
  let filho;
  let timer;
  let encerrando = false;

  const subir = () => {
    const desde = Date.now();
    filho = iniciar();
    filho.once('exit', (codigo, sinal) => {
      filho = undefined;
      if (encerrando) return;
      if (Date.now() - desde >= ESTAVEL_APOS) espera = ESPERA_INICIAL;
      avisar(`[supervisor] o worker parou (${sinal ?? `código ${codigo}`}). Reiniciando em ${espera / 1000} s.`);
      timer = setTimeout(subir, espera);
      espera = Math.min(espera * 2, ESPERA_MAXIMA);
    });
  };
  subir();

  return {
    encerrar(sinal) {
      encerrando = true;
      clearTimeout(timer);
      filho?.kill(sinal);
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const entrada = fileURLToPath(new URL('./dev.mjs', import.meta.url));
  const supervisor = supervisionar({
    iniciar: () => spawn(process.execPath, [entrada], { stdio: 'inherit' }),
  });
  for (const sinal of ['SIGINT', 'SIGTERM']) process.once(sinal, () => supervisor.encerrar(sinal));
}
