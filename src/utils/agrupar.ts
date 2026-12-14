// Agrupa itens por uma chave de texto e devolve os grupos em ordem alfabética
// (pt-BR). Usado pelas telas de alunos para montar Tipo > Setor > Núcleo > Turma.
// Grupos "Sem ..." vão para o fim da lista.
export function agrupar<T>(itens: T[], chave: (item: T) => string): [string, T[]][] {
  const mapa = new Map<string, T[]>();
  for (const item of itens) {
    const k = chave(item);
    const lista = mapa.get(k);
    if (lista) lista.push(item);
    else mapa.set(k, [item]);
  }
  return Array.from(mapa.entries()).sort((a, b) => {
    const aSem = a[0].startsWith("Sem ");
    const bSem = b[0].startsWith("Sem ");
    if (aSem !== bSem) return aSem ? 1 : -1;
    return a[0].localeCompare(b[0], "pt-BR");
  });
}

// Regra do legado: a matrícula do curso veio do sistema antigo (CETADP-LEG-...).
export function ehMatriculaLegado(numero: string | null | undefined): boolean {
  return !!numero && numero.startsWith("CETADP-LEG-");
}

// Abre os filhos sozinhos quando há poucos itens (não vale esconder 5 linhas).
export const LIMITE_ABRIR = 15;
