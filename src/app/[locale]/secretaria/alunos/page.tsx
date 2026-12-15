import { redirect } from "next/navigation";
import { BookUser, CheckCircle2, AlertTriangle } from "lucide-react";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { checkIsSecretario, getNucleosDoEscopo } from "@/utils/secretaria";
import { calcularMediaCertificado } from "@/utils/avaliacoes/mediaCertificado";
import { ehMatriculaLegado } from "@/utils/agrupar";
import ProfessorPainel, { type LinhaAluno } from "../../professor/ProfessorPainel";
import { secretariaReenviarLinkAlunoAction } from "../actions";
import NucleoSelector from "../NucleoSelector";

export const metadata = { title: "Alunos — Área da Secretaria" };

// ============================================================
// /secretaria/alunos — Etapa 1 da Área da Secretaria (04/10/2026).
// Mesmo princípio do Dashboard: a LISTA de alunos vem do client normal (RLS,
// sem filtro manual de unidade — a RLS de ead_alunos, migration 062, faz o
// escopo). Só depois, com os ids já dentro do escopo, o detalhe das
// matrículas novas (progresso, avaliações, parcelas) é lido com o client
// administrativo, o mesmo padrão de /professor/alunos.
//
// 14/12/2026, pedido do Joaquim: professor e secretaria são a MESMA tela.
// Este arquivo só monta os dados; a tela é o ProfessorPainel (modo
// "secretaria"): Alunos novos / Alunos do sistema antigo (legado), cada um com
// núcleo > curso e turma > aluno, tudo recolhido, com os totais.
// ============================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = any;

async function emLotes<T>(ids: string[], tamanho: number, buscar: (lote: string[]) => Promise<T[]>): Promise<T[]> {
  const saida: T[] = [];
  for (let i = 0; i < ids.length; i += tamanho) {
    saida.push(...(await buscar(ids.slice(i, i + tamanho))));
  }
  return saida;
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
    .select("id, user_id, nome_completo, cpf, email, matricula, status, convite_status, church_id, churches(name)")
    .order("nome_completo");
  if (nucleo) query = query.eq("church_id", nucleo);
  const { data: alunosRaw } = await query;
  const alunos = (alunosRaw ?? []) as Row[];
  const alunoPorId = new Map<string, Row>(alunos.map((a) => [a.id, a]));
  const alunoIds = alunos.map((a) => a.id);

  const matriculas = await emLotes<Row>(alunoIds, 150, async (lote) => {
    const { data } = await supabase
      .from("ead_matriculas")
      .select("id, aluno_id, course_id, course_edition_id, curso_nome_snapshot, matricula, status, data_matricula")
      .in("aluno_id", lote);
    return (data ?? []) as Row[];
  });

  // Detalhe (progresso, avaliações, parcelas) só das matrículas NOVAS: o
  // legado são milhares de registros e aparece como linha enxuta.
  // 15/12/2026: aluno do legado já HABILITADO (ATIVO) conta como "novo" (tem parcelas e progresso).
  const novas = matriculas.filter(
    (m) => !ehMatriculaLegado(m.matricula) || alunoPorId.get(m.aluno_id)?.status === "ATIVO"
  );
  const novasIds = novas.map((m) => m.id);
  const admin = createAdminClient();

  const avaliacoes = await emLotes<Row>(novasIds, 150, async (lote) => {
    const { data } = await admin
      .from("avaliacoes")
      .select("matricula_id, tipo, status, nota, lesson_id")
      .in("matricula_id", lote);
    return (data ?? []) as Row[];
  });
  const contas = await emLotes<Row>(novasIds, 150, async (lote) => {
    const { data } = await admin
      .from("fin_contas_receber")
      .select("id, origem_id, numero_parcela, total_parcelas, descricao, valor_bruto_centavos, data_vencimento, status")
      .eq("origem_tipo", "MATRICULA_DIRETA")
      .in("origem_id", lote)
      .order("numero_parcela");
    return (data ?? []) as Row[];
  });
  const userIds = Array.from(
    new Set(novas.map((m) => alunoPorId.get(m.aluno_id)?.user_id).filter(Boolean) as string[])
  );
  const enrollments = await emLotes<Row>(userIds, 150, async (lote) => {
    const { data } = await admin.from("enrollments").select("user_id, course_id, progress_percent").in("user_id", lote);
    return (data ?? []) as Row[];
  });
  const progressoMap = new Map(enrollments.map((e) => [`${e.user_id}:${e.course_id}`, e.progress_percent as number]));

  const avaliacoesPorMatricula = new Map<string, Row[]>();
  for (const a of avaliacoes) {
    const lista = avaliacoesPorMatricula.get(a.matricula_id) ?? [];
    lista.push(a);
    avaliacoesPorMatricula.set(a.matricula_id, lista);
  }
  const parcelasPorMatricula = new Map<string, Row[]>();
  for (const c of contas) {
    const lista = parcelasPorMatricula.get(c.origem_id) ?? [];
    lista.push(c);
    parcelasPorMatricula.set(c.origem_id, lista);
  }

  // Nome da turma — consulta separada pra não depender de relacionamento no select.
  const edicaoIds = Array.from(new Set(matriculas.map((m) => m.course_edition_id).filter(Boolean) as string[]));
  const edicoes = await emLotes<Row>(edicaoIds, 150, async (lote) => {
    const { data } = await supabase.from("course_editions").select("id, nome, classe").in("id", lote);
    return (data ?? []) as Row[];
  });
  const edicaoPorId = new Map(edicoes.map((e) => [e.id, e]));
  const turmasFiltroOptions: { id: string; label: string }[] = [];
  const jaListada = new Set<string>();
  for (const m of matriculas) {
    if (!m.course_edition_id || jaListada.has(m.course_edition_id)) continue;
    jaListada.add(m.course_edition_id);
    const e = edicaoPorId.get(m.course_edition_id);
    turmasFiltroOptions.push({
      id: m.course_edition_id,
      label: `${m.curso_nome_snapshot ?? "Curso"} — ${e?.nome ?? "Turma"}${e?.classe ? ` (Classe ${e.classe})` : ""}`,
    });
  }
  turmasFiltroOptions.sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));

  const linhas: LinhaAluno[] = [];
  const alunosComMatricula = new Set<string>();
  for (const m of matriculas) {
    const a = alunoPorId.get(m.aluno_id);
    if (!a) continue;
    alunosComMatricula.add(a.id);
    const legado = ehMatriculaLegado(m.matricula) && a.status !== "ATIVO";
    const avs = avaliacoesPorMatricula.get(m.id) ?? [];
    const parcelasLista = parcelasPorMatricula.get(m.id) ?? [];
    linhas.push({
      matriculaId: m.id,
      courseEditionId: m.course_edition_id,
      alunoId: a.id,
      nome: a.nome_completo ?? "—",
      cpf: a.cpf ?? null,
      email: a.email ?? null,
      curso: m.curso_nome_snapshot,
      numeroMatricula: m.matricula,
      status: m.status,
      dataMatricula: m.data_matricula,
      progresso: legado || !a.user_id ? 0 : progressoMap.get(`${a.user_id}:${m.course_id}`) ?? 0,
      testesFinalizados: avs.filter((x) => x.tipo === "TESTE_LICAO" && x.status === "FINALIZADA").length,
      media: calcularMediaCertificado(avs),
      parcelas: {
        pagas: parcelasLista.filter((p) => p.status === "PAGO").length,
        total: parcelasLista.length,
        lista: parcelasLista,
      },
      convitePendente: a.convite_status === "FALHOU",
      legado,
      nucleo: a.churches?.name ?? "Sem núcleo",
      detalhado: !legado,
    });
  }
  // Aluno sem nenhuma matrícula: aparece mesmo assim, como linha enxuta.
  for (const a of alunos) {
    if (alunosComMatricula.has(a.id)) continue;
    linhas.push({
      matriculaId: `aluno-${a.id}`,
      courseEditionId: null,
      alunoId: a.id,
      nome: a.nome_completo ?? "—",
      cpf: a.cpf ?? null,
      email: a.email ?? null,
      curso: "Sem matrícula em curso",
      numeroMatricula: a.matricula ?? "—",
      status: a.status,
      dataMatricula: null,
      progresso: 0,
      testesFinalizados: 0,
      media: { media: null, aprovado: null, quantidade: 0 },
      parcelas: { pagas: 0, total: 0, lista: [] },
      convitePendente: false,
      legado: ehMatriculaLegado(a.matricula),
      nucleo: a.churches?.name ?? "Sem núcleo",
      detalhado: false,
    });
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
        <ProfessorPainel
          modo="secretaria"
          titulo={null}
          turmasFiltroOptions={turmasFiltroOptions}
          linhas={linhas}
          reenviarLinkAction={secretariaReenviarLinkAlunoAction}
        />
      )}
    </div>
  );
}
