import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";

// ============================================================
// Recolhivel — grupo recolhido que abre ao clicar (14/12/2026).
// Padrão único das telas de alunos (professor, secretaria, admin):
// com muito volume, tudo começa FECHADO e o usuário abre o que quer.
// Usa <details> nativo (funciona em Server Component, sem JS).
// O chevron gira por seletor de filho direto do summary, para que
// grupos aninhados não girem juntos.
// ============================================================

type Nivel = 1 | 2 | 3;

const ESTILO: Record<Nivel, { caixa: string; titulo: string }> = {
  1: { caixa: "bg-iw-surface border border-iw-border rounded-2xl shadow-sm", titulo: "px-4 py-3 text-lg font-black uppercase" },
  2: { caixa: "bg-iw-bg/40 border border-iw-border rounded-xl", titulo: "px-4 py-2.5 text-base font-black" },
  3: { caixa: "bg-iw-surface border border-iw-border rounded-lg", titulo: "px-4 py-2 text-sm font-bold" },
};

export default function Recolhivel({
  titulo,
  contagem,
  nivel = 1,
  aberto = false,
  children,
}: {
  titulo: ReactNode;
  contagem?: string;
  nivel?: Nivel;
  aberto?: boolean;
  children: ReactNode;
}) {
  const e = ESTILO[nivel];
  return (
    <details open={aberto} className={`${e.caixa} overflow-hidden [&[open]>summary>svg]:rotate-90`}>
      <summary className={`flex items-center gap-2 cursor-pointer list-none text-black hover:bg-iw-gold/10 ${e.titulo}`}>
        <ChevronRight className="w-4 h-4 shrink-0 transition-transform" />
        <span>{titulo}</span>
        {contagem && <span className="text-sm font-normal">— {contagem}</span>}
      </summary>
      <div className="border-t border-iw-border p-3 space-y-3">{children}</div>
    </details>
  );
}
