import { redirect } from "next/navigation";
import Link from "next/link";
import { BookUser, Pencil, CheckCircle2, AlertTriangle } from "lucide-react";
import ReenviarLinkButton from "@/components/ui/ReenviarLinkButton";
import Recolhivel from "@/components/ui/Recolhivel";
import { agrupar, ehMatriculaLegado, LIMITE_ABRIR } from "@/utils/agrupar";
import { createClient } from "@/utils/supabase/server";
import { checkIsSecretario, getNucleosDoEscopo } from "@/utils/secretaria";
import { secretariaReenviarLinkAlunoAction } from "../actions";
import NucleoSelector from "../NucleoSelector";

export const metadata = { title: "Alunos — Área da Secretaria" };

// ============================================================
// /secretaria/alunos — Etapa 1 da Área da Secretaria (04/10/2026).
// Lista enxuta (nome, matrícula, núcleo, status) — sem o detalhe de
// parcelas/avaliações que /professor/alunos tem. Mesmo princípio do
// Dashboard: client normal (RLS), sem filtro manual de unidade — a RLS de
// ead_alunos (migration 062) já faz esse trabalho sozinha.
//
// 14/12/2026, pedido do Joaquim: padrão único de telas com muito volume —
// tudo RECOLHIDO, abre ao clicar. Hierarquia: Alunos novos / Alunos do
// sistema antigo (legado) > [Setor, se houver mais de um] > Núcleo >
// Curso + turma > alunos. A divisão é POR MATRÍCULA: aluno que fez Básico e
// Médio aparece nos dois cursos; aluno habilitado do legado tem a matrícula
// nova em "novos" e a antiga (CETADP-LEG-*) em "legado".
// ============================================================

const STATUS_LABEL: Record<string, string> = {
  ATIVO: "Ativo",
  INATIVO: "Inativo",
  CONCLUIDO: "Concluído",
  TRANCADO: "Trancado",
};

const STATUS_COR: Record<string, string> = {
  ATIVO: "bg-iw-success/10 text-iw-success",
  INATIVO: "bg-iw-muted/10 text-iw-muted",
  CONCLUIDO: "bg-iw-blue/10 text-iw-blue",
  TRANCADO: "bg-iw-error/10 text-iw-error",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AlunoRow = any;

type Linha = {
  chave: string;
  aluno: AlunoRow;
  matriculaId: string | null;
  numeroMatricula: string;
  tipo: "novo" | "legado";
  setor: string;
  nucleo: string;
  turma: string;
};

export default async function AlunosSecretariaPage({
  searchParams,
}: {
  searchParams: Promise<{ nucleo?: string; msg?: string; error?: string }>;
}) {
  const { nucleo, msg, error } = await searchParams;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const secretario = await checkIsSecretario(supabase, user.id);
  if (!secretario) redirect("/login");

  const nucleos = await getNucleosDoEscopo(supabase);

  let query = supabase
    .from("ead_alunos")
    .select("id, nome_completo, matricula, status, telefone, email, church_id, sector_id, churches(name)")
    .order("nome_completo");
  if (nucleo) query = query.eq("church_id", nucleo);
  const { data: alunosRaw } = await query;
  const alunos = (alunosRaw ?? []) as AlunoRow[];
  const alunoIds = alunos.map((a) => a.id);

  const { data: matriculasRaw } = alunoIds.length
    ? await supabase
        .from("ead_matriculas")
        .select("id, aluno_id, status, data_matricula, course_edition_id, matricula, curso_nome_snapshot")
        .in("aluno_id", alunoIds)
        .order("data_matricula", { ascending: false })
    : {
        data: [] as {
          id: string;
          aluno_id: string;
          status: string;
          data_matricula: string;
          course_edition_id: string | null;
          matricula: string;
          curso_nome_snapshot: string | null;
        }[],
      };

  // Nome da turma e do setor — consultas separadas pra não depender de
  // relacionamento no select.
  const edicaoIds = Array.from(
    new Set((matriculasRaw ?? []).map((m) => m.course_edition_id).filter(Boolean) as string[])
  );
  const [{ data: edicoesRaw }, { data: setoresRaw }] = await Promise.all([
    edicaoIds.length
      ? supabase.from("course_editions").select("id, nome, classe").in("id", edicaoIds)
      : Promise.resolve({ data: [] as { id: string; nome: string | null; classe: string | null }[] }),
    supabase.from("sectors").select("id, name"),
  ]);
  const edicaoPorId = new Map((edicoesRaw ?? []).map((e) => [e.id, e]));
  const setorPorId = new Map((setoresRaw ?? []).map((s) => [s.id, s.name as string]));
  const alunoPorId = new Map(alunos.map((a) => [a.id, a]));

  const linhas: Linha[] = [];
  const alunosComMatricula = new Set<string>();
  for (const m of matriculasRaw ?? []) {
    const a = alunoPorId.get(m.aluno_id);
    if (!a) continue;
    alunosComMatricula.add(a.id);
    const ed = m.course_edition_id ? edicaoPorId.get(m.course_edition_id) : null;
    const turmaNome = ed ? `${ed.nome ?? "Turma"}${ed.classe ? ` (Classe ${ed.classe})` : ""}` : "sem turma";
    linhas.push({
      chave: m.id,
      aluno: a,
      matriculaId: m.id,
      numeroMatricula: m.matricula,
      tipo: ehMatriculaLegado(m.matricula) ? "legado" : "novo",
      setor: a.sector_id ? setorPorId.get(a.sector_id) ?? "Sem setor" : "Sem setor",
      nucleo: a.churches?.name ?? "Sem núcleo",
      turma: `${m.curso_nome_snapshot ?? "Curso"} — ${turmaNome}`,
    });
  }
  // Aluno sem nenhuma matrícula: aparece mesmo assim (legado se a ficha for LEG).
  for (const a of alunos) {
    if (alunosComMatricula.has(a.id)) continue;
    linhas.push({
      chave: `aluno-${a.id}`,
      aluno: a,
      matriculaId: null,
      numeroMatricula: a.matricula ?? "—",
      tipo: ehMatriculaLegado(a.matricula) ? "legado" : "novo",
      setor: a.sector_id ? setorPorId.get(a.sector_id) ?? "Sem setor" : "Sem setor",
      nucleo: a.churches?.name ?? "Sem núcleo",
      turma: "Sem matrícula em curso",
    });
  }

  const haVariosSetores = new Set(linhas.map((l) => l.setor)).size > 1;
  const contarAlunos = (ls: Linha[]) => new Set(ls.map((l) => l.aluno.id)).size;
  const rotuloAlunos = (n: number) => `${n} aluno${n === 1 ? "" : "s"}`;

  function renderTabela(ls: Linha[]) {
    return (
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-iw-border bg-iw-bg/50">
            <th className="py-2 px-4 font-semibold text-iw-muted text-left">Nome</th>
            <th className="py-2 px-4 font-semibold text-iw-muted text-left">Matrícula</th>
            <th className="py-2 px-4 font-semibold text-iw-muted text-left">Telefone</th>
            <th className="py-2 px-4 font-semibold text-iw-muted text-left">Status</th>
            <th className="py-2 px-4 font-semibold text-iw-muted text-left">Ações</th>
          </tr>
        </thead>
        <tbody>
          {ls.map((l) => {
            const a = l.aluno;
            return (
              <tr key={l.chave} className="border-b border-iw-border/50 last:border-0 hover:bg-iw-bg/30">
                <td className="py-2.5 px-4 text-black font-medium">
                  <Link href={`/secretaria/alunos/${a.id}`} className="underline underline-offset-2 hover:opacity-70">
                    {a.nome_completo}
                  </Link>
                </td>
                <td className="py-2.5 px-4 text-black">{l.numeroMatricula}</td>
                <td className="py-2.5 px-4 text-black">{a.telefone ?? "—"}</td>
                <td className="py-2.5 px-4">
                  <span
                    className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold ${STATUS_COR[a.status] ?? "bg-iw-muted/10 text-black"}`}
                  >
                    {STATUS_LABEL[a.status] ?? a.status}
                  </span>
                </td>
                <td className="py-2.5 px-4">
                  <div className="flex items-center gap-2 flex-wrap">
                    <Link
                      href={`/secretaria/alunos/${a.id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-black bg-black/5 border border-black/15 rounded-lg px-3 py-1.5 shadow-sm hover:bg-black/10 transition-colors"
                    >
                      <BookUser className="w-3.5 h-3.5" /> Área do aluno
                    </Link>
                    {l.matriculaId ? (
                      <Link
                        href={`/admin/matriculas/${l.matriculaId}?voltarPara=/secretaria/alunos&voltarLabel=Alunos`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-black bg-black/5 border border-black/15 rounded-lg px-3 py-1.5 shadow-sm hover:bg-black/10 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Editar
                      </Link>
                    ) : (
                      <span className="text-xs text-black">—</span>
                    )}
                    {l.matriculaId && (
                      <Link
                        href={`/admin/matriculas/${l.matriculaId}/financeiro?voltarPara=/secretaria/alunos&voltarLabel=Alunos`}
                        title="Editar datas e valores das parcelas deste aluno"
                        className="inline-flex items-center text-xs font-bold uppercase bg-black text-white border-[1.5px] border-[#CF8403] rounded-lg px-3 py-1.5 hover:opacity-80 transition-opacity"
                      >
                        Financeiro
                      </Link>
                    )}
                    <ReenviarLinkButton
                      action={secretariaReenviarLinkAlunoAction}
                      campo="aluno_id"
                      valor={a.id}
                      nome={a.nome_completo}
                      email={a.email ?? null}
                      tipo="aluno"
                    />
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    );
  }

  // Núcleo > Curso + turma > tabela
  function renderNucleos(ls: Linha[]) {
    const abrir = ls.length <= LIMITE_ABRIR;
    return agrupar(ls, (l) => l.nucleo).map(([nome, doNucleo]) => (
      <Recolhivel key={nome} nivel={2} titulo={nome} contagem={rotuloAlunos(contarAlunos(doNucleo))} aberto={abrir}>
        {agrupar(doNucleo, (l) => l.turma).map(([turma, daTurma]) => (
          <Recolhivel
            key={turma}
            nivel={3}
            titulo={turma}
            contagem={rotuloAlunos(contarAlunos(daTurma))}
            aberto={abrir}
          >
            <div className="overflow-x-auto -m-3">{renderTabela(daTurma)}</div>
          </Recolhivel>
        ))}
      </Recolhivel>
    ));
  }

  function renderBloco(ls: Linha[]) {
    if (!haVariosSetores) return renderNucleos(ls);
    const abrir = ls.length <= LIMITE_ABRIR;
    return agrupar(ls, (l) => l.setor).map(([setor, doSetor]) => (
      <Recolhivel key={setor} nivel={2} titulo={setor} contagem={rotuloAlunos(contarAlunos(doSetor))} aberto={abrir}>
        {renderNucleos(doSetor)}
      </Recolhivel>
    ));
  }

  const novas = linhas.filter((l) => l.tipo === "novo");
  const legadas = linhas.filter((l) => l.tipo === "legado");

  return (
    <div className="max-w-5xl mx-auto space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-iw-gold/10 flex items-center justify-center shrink-0">
            <BookUser className="w-5 h-5 text-iw-gold" />
          </div>
          <h1 className="text-2xl font-black text-black">
            Alunos{" "}
            <span className="text-base font-normal text-black">
              - <span className="text-base font-black">{alunos.length}</span> aluno{alunos.length === 1 ? "" : "s"}{" "}
              nos seus núcleos.
            </span>
          </h1>
        </div>
        <NucleoSelector nucleos={nucleos} />
      </div>

      {msg && (
        <div className="flex items-center gap-2 bg-iw-success/8 border border-iw-success/30 text-iw-success px-4 py-3 rounded-xl text-sm font-medium">
          <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
        </div>
      )}
      {error && (
        <div className="flex items-center gap-2 bg-iw-error/8 border border-iw-error/30 text-iw-error px-4 py-3 rounded-xl text-sm font-medium">
          <AlertTriangle className="w-4 h-4 shrink-0" /> {error}
        </div>
      )}

      {alunos.length === 0 ? (
        <div className="bg-iw-surface rounded-2xl border border-iw-gold overflow-hidden shadow-sm px-5 py-12 text-center">
          <BookUser className="w-10 h-10 text-iw-muted/30 mx-auto mb-3" />
          <p className="text-black text-sm font-medium">Nenhum aluno cadastrado nos seus núcleos ainda.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <Recolhivel
            nivel={1}
            titulo="Alunos novos"
            contagem={`${rotuloAlunos(contarAlunos(novas))} (sistema atual)`}
            aberto
          >
            {novas.length === 0 ? (
              <p className="text-sm text-black">Nenhum aluno novo nos seus núcleos ainda.</p>
            ) : (
              renderBloco(novas)
            )}
          </Recolhivel>

          <Recolhivel
            nivel={1}
            titulo="Alunos do sistema antigo (legado)"
            contagem={`${rotuloAlunos(contarAlunos(legadas))}. Abra para buscar e habilitar`}
          >
            {legadas.length === 0 ? (
              <p className="text-sm text-black">Nenhum aluno do sistema antigo nos seus núcleos.</p>
            ) : (
              renderBloco(legadas)
            )}
          </Recolhivel>
        </div>
      )}
    </div>
  );
}
