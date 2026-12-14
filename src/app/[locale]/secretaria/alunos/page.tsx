import { redirect } from "next/navigation";
import Link from "next/link";
import { BookUser, Pencil, CheckCircle2, AlertTriangle, ChevronRight } from "lucide-react";
import ReenviarLinkButton from "@/components/ui/ReenviarLinkButton";
import { createClient } from "@/utils/supabase/server";
import { checkIsSecretario, getNucleosDoEscopo } from "@/utils/secretaria";
import { secretariaReenviarLinkAlunoAction } from "../actions";
import NucleoSelector from "../NucleoSelector";

export const metadata = { title: "Alunos — Área da Secretaria" };

// ============================================================
// /secretaria/alunos — Etapa 1 da Área da Secretaria (04/10/2026).
// Lista enxuta (nome, matrícula, núcleo, status) — sem o detalhe de
// parcelas/avaliações que /professor/alunos tem, porque lá o escopo é
// sempre um professor só; aqui pode ser dezenas de alunos espalhados
// em vários núcleos. Mesmo princípio do Dashboard: client normal
// (RLS), sem filtro manual de unidade — a RLS de ead_alunos (migration
// 062) já faz esse trabalho sozinha.
//
// 14/12/2026, pedido do Joaquim: separar "Alunos novos" (sistema atual,
// agrupados por turma) de "Alunos do sistema antigo (legado)", que fica
// recolhido embaixo. Legado = matrícula CETADP-LEG-* que ainda não foi
// habilitada (status diferente de ATIVO); ao habilitar, o aluno sobe para
// "Alunos novos" sozinho.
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

function ehLegadoNaoHabilitado(a: AlunoRow): boolean {
  return typeof a.matricula === "string" && a.matricula.startsWith("CETADP-LEG-") && a.status !== "ATIVO";
}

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
    .select("id, nome_completo, matricula, status, telefone, email, church_id, churches(name)")
    .order("nome_completo");
  if (nucleo) query = query.eq("church_id", nucleo);
  const { data: alunosRaw } = await query;
  const alunos = (alunosRaw ?? []) as AlunoRow[];
  const alunoIds = alunos.map((a) => a.id);

  // "Editar" leva pra ficha de matrícula (mesma tela que /admin usa,
  // EditarMatriculaForm) — já escopada via RLS + assertAlunoNoEscopo,
  // sem precisar duplicar o formulário aqui. Pega a matrícula mais
  // relevante por aluno: EM_ANDAMENTO primeiro, senão a mais recente.
  const { data: matriculasRaw } = alunoIds.length
    ? await supabase
        .from("ead_matriculas")
        .select("id, aluno_id, status, data_matricula, course_edition_id")
        .in("aluno_id", alunoIds)
        .order("data_matricula", { ascending: false })
    : {
        data: [] as {
          id: string;
          aluno_id: string;
          status: string;
          data_matricula: string;
          course_edition_id: string | null;
        }[],
      };
  const matriculaPorAluno = new Map<string, { id: string; course_edition_id: string | null }>();
  for (const m of matriculasRaw ?? []) {
    const atual = matriculaPorAluno.get(m.aluno_id);
    if (!atual || m.status === "EM_ANDAMENTO") {
      matriculaPorAluno.set(m.aluno_id, { id: m.id, course_edition_id: m.course_edition_id });
    }
  }

  // Nome da turma (course_editions) por aluno — consulta separada pra não
  // depender de relacionamento no select.
  const edicaoIds = Array.from(
    new Set(Array.from(matriculaPorAluno.values()).map((m) => m.course_edition_id).filter(Boolean) as string[])
  );
  const { data: edicoesRaw } = edicaoIds.length
    ? await supabase.from("course_editions").select("id, nome, classe").in("id", edicaoIds)
    : { data: [] as { id: string; nome: string | null; classe: string | null }[] };
  const turmaLabelPorEdicao = new Map(
    (edicoesRaw ?? []).map((e) => [e.id, `${e.nome ?? "Turma"}${e.classe ? ` — Classe ${e.classe}` : ""}`])
  );

  const novos = alunos.filter((a) => !ehLegadoNaoHabilitado(a));
  const legados = alunos.filter(ehLegadoNaoHabilitado);

  const novosPorTurma = new Map<string, AlunoRow[]>();
  for (const a of novos) {
    const ed = matriculaPorAluno.get(a.id)?.course_edition_id;
    const label = (ed && turmaLabelPorEdicao.get(ed)) || "Sem turma";
    const lista = novosPorTurma.get(label) ?? [];
    lista.push(a);
    novosPorTurma.set(label, lista);
  }
  const turmasOrdenadas = Array.from(novosPorTurma.entries()).sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));

  function renderTabela(lista: AlunoRow[]) {
    return (
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-iw-border bg-iw-bg/50">
            <th className="py-2.5 px-4 font-semibold text-iw-muted text-left">Nome</th>
            <th className="py-2.5 px-4 font-semibold text-iw-muted text-left">Matrícula</th>
            <th className="py-2.5 px-4 font-semibold text-iw-muted text-left">Núcleo</th>
            <th className="py-2.5 px-4 font-semibold text-iw-muted text-left">Telefone</th>
            <th className="py-2.5 px-4 font-semibold text-iw-muted text-left">Status</th>
            <th className="py-2.5 px-4 font-semibold text-iw-muted text-left">Ações</th>
          </tr>
        </thead>
        <tbody>
          {lista.map((a) => {
            const matriculaId = matriculaPorAluno.get(a.id)?.id;
            return (
              <tr key={a.id} className="border-b border-iw-border/50 last:border-0 hover:bg-iw-bg/30">
                <td className="py-2.5 px-4 text-black font-medium">
                  <Link href={`/secretaria/alunos/${a.id}`} className="underline underline-offset-2 hover:opacity-70">
                    {a.nome_completo}
                  </Link>
                </td>
                <td className="py-2.5 px-4 text-black">{a.matricula ?? "—"}</td>
                <td className="py-2.5 px-4 text-black">{a.churches?.name ?? "—"}</td>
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
                    {matriculaId ? (
                      <Link
                        href={`/admin/matriculas/${matriculaId}?voltarPara=/secretaria/alunos&voltarLabel=Alunos`}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-black bg-black/5 border border-black/15 rounded-lg px-3 py-1.5 shadow-sm hover:bg-black/10 transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" /> Editar
                      </Link>
                    ) : (
                      <span className="text-xs text-black">—</span>
                    )}
                    {matriculaId && (
                      <Link
                        href={`/admin/matriculas/${matriculaId}/financeiro?voltarPara=/secretaria/alunos&voltarLabel=Alunos`}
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
        <>
          <section className="space-y-3">
            <h2 className="text-lg font-black text-black">
              Alunos novos <span className="text-sm font-normal">— {novos.length} (sistema atual)</span>
            </h2>
            {novos.length === 0 ? (
              <div className="bg-iw-surface rounded-2xl border border-iw-border px-5 py-8 text-center text-sm text-black">
                Nenhum aluno novo nos seus núcleos ainda.
              </div>
            ) : (
              turmasOrdenadas.map(([turma, lista]) => (
                <div key={turma} className="bg-iw-surface rounded-2xl border border-iw-border overflow-hidden shadow-sm">
                  <div className="px-4 py-2.5 border-b border-iw-border bg-iw-bg/50 text-sm font-black text-black uppercase">
                    {turma} <span className="font-normal normal-case">({lista.length} aluno{lista.length === 1 ? "" : "s"})</span>
                  </div>
                  {renderTabela(lista)}
                </div>
              ))
            )}
          </section>

          <section>
            <details className="group bg-iw-surface rounded-2xl border border-iw-border overflow-hidden shadow-sm">
              <summary className="flex items-center gap-2 px-4 py-3 cursor-pointer list-none text-black">
                <ChevronRight className="w-4 h-4 transition-transform group-open:rotate-90" />
                <span className="text-lg font-black">Alunos do sistema antigo (legado)</span>
                <span className="text-sm font-normal">
                  — {legados.length} ainda não habilitado{legados.length === 1 ? "" : "s"}. Abra para buscar e habilitar.
                </span>
              </summary>
              {legados.length === 0 ? (
                <div className="px-5 py-6 text-sm text-black border-t border-iw-border">
                  Nenhum aluno do sistema antigo pendente nos seus núcleos.
                </div>
              ) : (
                <div className="border-t border-iw-border overflow-x-auto">{renderTabela(legados)}</div>
              )}
            </details>
          </section>
        </>
      )}
    </div>
  );
}
