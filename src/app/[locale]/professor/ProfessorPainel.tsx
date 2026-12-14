"use client";

import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  X,
  ChevronDown,
  ChevronRight,
  GraduationCap,
  CheckCircle2,
  Lock,
  Receipt,
  AlertTriangle,
  QrCode,
  Copy,
  Check,
  Pencil,
  BookUser,
} from "lucide-react";
import ReenviarLinkButton from "@/components/ui/ReenviarLinkButton";
import QRCodeLib from "qrcode";
import { montarPayloadPix, DADOS_PIX_CETADP } from "@/utils/financeiro/pix";

// ============================================================
// 21/09/2026, pedido do Joaquim (imagens 4 a 12): a tela /professor
// tinha dois problemas — (1) "Nova Matrícula" abria um formulário fora
// do padrão do projeto (ver ProfessorNovaMatriculaForm.tsx, resolvido à
// parte) e (2) "Meus Alunos" em cards grandes ficava poluído com muita
// gente vinculada. Este componente resolve o pedido de reorganização:
// junta busca + Nova Matrícula no cabeçalho, e troca os cards de aluno
// por uma tabela compacta com linha expansível — mesmas informações de
// antes, só escondidas até o professor pedir.
//
// 27/09/2026, Fase 1 do Painel do Professor (sidebar + rotas separadas):
// este componente deixou de renderizar <TurmasDoProfessor> — "Minhas
// Turmas" agora é uma tela própria (/professor/turmas). Este componente
// (renomeado para refletir o escopo) é só a tela de Alunos, usada em
// /professor/alunos.
// ============================================================

type Media = { media: number | null; aprovado: boolean | null; quantidade: number };
type Parcela = {
  id: string;
  origem_id: string;
  numero_parcela: number;
  total_parcelas: number;
  descricao: string;
  valor_bruto_centavos: number;
  data_vencimento: string;
  status: string;
};
export type LinhaAluno = {
  matriculaId: string;
  courseEditionId: string | null;
  alunoId: string;
  nome: string;
  cpf: string | null;
  email: string | null;
  curso: string;
  numeroMatricula: string;
  status: string;
  dataMatricula: string | null;
  progresso: number;
  testesFinalizados: number;
  media: Media;
  parcelas: { pagas: number; total: number; lista: Parcela[] };
  convitePendente: boolean;
  // 14/12/2026: aluno do sistema antigo (CETADP-LEG-*) ainda não habilitado.
  // Vai para o bloco "Alunos do sistema antigo", recolhido, embaixo.
  legado: boolean;
  // 14/12/2026: núcleo (igreja do aluno) — usado como nível extra na secretaria.
  nucleo: string;
  // false = linha enxuta (sem detalhe expansível): alunos do legado, que não
  // carregam progresso/parcelas na lista (milhares de registros).
  detalhado: boolean;
};

interface Props {
  turmasFiltroOptions: { id: string; label: string }[];
  linhas: LinhaAluno[];
  // Só o professor dá baixa na lista (a secretaria dá baixa pelo Financeiro).
  baixarParcelaAction?: (formData: FormData) => Promise<void> | void;
  reenviarLinkAction: (formData: FormData) => Promise<void> | void;
  // 14/12/2026, pedido do Joaquim: professor e secretaria têm que ser a MESMA
  // tela. Este componente é o padrão único; "modo" só troca os links, o nível
  // de núcleo (secretaria) e a baixa de parcela (só o professor, como hoje).
  modo?: "professor" | "secretaria";
  // string = título da página; null = a página que usa o componente já tem o seu.
  titulo?: string | null;
}

function fmtMoeda(centavos: number) {
  return (centavos / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function fmtData(iso: string | null) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("pt-BR");
}

function normalizar(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

type TipoBusca = "nome" | "cpf" | "matricula";

function BuscaEFiltro({
  tipoBusca, setTipoBusca, busca, setBusca, turmaFiltro, setTurmaFiltro, turmasFiltroOptions, temFiltroAtivo, limpar,
}: {
  tipoBusca: TipoBusca;
  setTipoBusca: (v: TipoBusca) => void;
  busca: string;
  setBusca: (v: string) => void;
  turmaFiltro: string;
  setTurmaFiltro: (v: string) => void;
  turmasFiltroOptions: { id: string; label: string }[];
  temFiltroAtivo: boolean;
  limpar: () => void;
}) {
  const [aberta, setAberta] = useState(false);

  return (
    <div className="relative">
      {/* 22/09/2026, pedido do Joaquim (imagem 6): a caixa de busca estava
          curta e colada no botão "Nova Matrícula" — aumentada (min-width) e
          o espaçamento entre os dois vem do gap-4 no container pai. */}
      <button
        type="button"
        onClick={() => setAberta((v) => !v)}
        className={`flex items-center gap-2 px-4 py-2 min-w-[220px] rounded-lg text-xs font-bold border-[1.5px] transition-colors shrink-0 ${
          temFiltroAtivo
            ? "bg-iw-gold/10 text-iw-navy border-iw-gold"
            : "bg-[#FFFFFF] text-iw-navy border-[#CF8403] hover:bg-iw-gold/10"
        }`}
      >
        <Search className="w-3.5 h-3.5 shrink-0" />
        <span className="flex-1 text-left">{busca.trim() ? busca : "Buscar aluno (nome, CPF ou matrícula)"}</span>
        {temFiltroAtivo && <span className="w-1.5 h-1.5 rounded-full bg-iw-gold shrink-0" />}
      </button>

      {aberta && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setAberta(false)} />
          <div className="absolute z-50 right-0 top-full mt-1 w-72 bg-white border border-iw-border rounded-xl shadow-lg p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-extrabold text-iw-muted uppercase tracking-wider">Buscar aluno</span>
              <button type="button" onClick={() => setAberta(false)} className="text-iw-muted hover:text-iw-navy">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex gap-1.5">
              {([
                ["nome", "Nome"],
                ["cpf", "CPF"],
                ["matricula", "Matrícula"],
              ] as [TipoBusca, string][]).map(([valor, label]) => (
                <button
                  key={valor}
                  type="button"
                  onClick={() => setTipoBusca(valor)}
                  className={`flex-1 text-[11px] font-bold px-2 py-1.5 rounded-lg border transition-colors ${
                    tipoBusca === valor
                      ? "bg-iw-navy text-white border-iw-navy"
                      : "bg-white text-iw-navy border-iw-border hover:bg-iw-bg"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={
                tipoBusca === "nome" ? "Digite o nome..." : tipoBusca === "cpf" ? "Digite o CPF..." : "Digite a matrícula..."
              }
              autoFocus
              className="w-full border border-iw-border rounded-lg px-2.5 py-1.5 text-sm focus:outline-none focus:ring-1 focus:ring-iw-gold/40"
            />

            <div>
              <label className="block text-[10px] font-extrabold text-iw-muted uppercase tracking-wider mb-1">
                Turma
              </label>
              <select
                value={turmaFiltro}
                onChange={(e) => setTurmaFiltro(e.target.value)}
                className="w-full border border-iw-border rounded-lg px-2.5 py-1.5 text-sm bg-white cursor-pointer"
              >
                <option value="">Todas as turmas</option>
                {turmasFiltroOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            {temFiltroAtivo && (
              <button
                type="button"
                onClick={limpar}
                className="w-full text-center text-[11px] font-bold text-iw-muted hover:text-iw-navy py-1"
              >
                Limpar filtros
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default function ProfessorPainel({
  turmasFiltroOptions, linhas, baixarParcelaAction, reenviarLinkAction, modo = "professor", titulo,
}: Props) {
  const secretaria = modo === "secretaria";
  const podeBaixar = !secretaria;
  const voltar = "voltarPara=/secretaria/alunos&voltarLabel=Alunos";
  const hrefFinanceiro = (l: LinhaAluno) =>
    secretaria ? `/admin/matriculas/${l.matriculaId}/financeiro?${voltar}` : `/professor/alunos/financeiro/${l.matriculaId}`;
  const hrefArea = (l: LinhaAluno) =>
    secretaria ? `/secretaria/alunos/${l.alunoId}` : `/professor/alunos/area/${l.matriculaId}`;
  const hrefEditar = (l: LinhaAluno) =>
    secretaria ? `/admin/matriculas/${l.matriculaId}?${voltar}` : `/professor/alunos/editar/${l.matriculaId}`;
  const [tipoBusca, setTipoBusca] = useState<TipoBusca>("nome");
  const [busca, setBusca] = useState("");
  const [turmaFiltro, setTurmaFiltro] = useState("");
  const [expandidos, setExpandidos] = useState<Set<string>>(new Set());

  // 22/09/2026, pedido do Joaquim: ao dar baixa numa parcela, o professor
  // pode querer só gerar o QR Code Pix pro aluno pagar ali (mesma rotina já
  // validada na área do aluno, utils/financeiro/pix.ts) em vez de já marcar
  // como paga — a baixa em si continua manual e separada (formulário abaixo),
  // exatamente como no portal do aluno: gerar QR nunca confirma pagamento.
  const [pixAbertoId, setPixAbertoId] = useState<string | null>(null);
  const [pixQrUrl, setPixQrUrl] = useState<string | null>(null);
  const [pixCopiado, setPixCopiado] = useState(false);

  async function alternarQrPix(p: Parcela) {
    if (pixAbertoId === p.id) {
      setPixAbertoId(null);
      setPixQrUrl(null);
      return;
    }
    setPixAbertoId(p.id);
    setPixQrUrl(null);
    setPixCopiado(false);
    const payload = montarPayloadPix({ valorCentavos: p.valor_bruto_centavos, txid: p.id, descricao: p.descricao });
    const url = await QRCodeLib.toDataURL(payload, { margin: 1, width: 220, errorCorrectionLevel: "M" });
    setPixQrUrl(url);
  }

  function copiarCodigoPix(p: Parcela) {
    const payload = montarPayloadPix({ valorCentavos: p.valor_bruto_centavos, txid: p.id, descricao: p.descricao });
    navigator.clipboard.writeText(payload);
    setPixCopiado(true);
    setTimeout(() => setPixCopiado(false), 2000);
  }

  const temFiltroAtivo = busca.trim().length > 0 || turmaFiltro !== "";

  const linhasFiltradas = useMemo(() => {
    return linhas.filter((l) => {
      if (turmaFiltro && l.courseEditionId !== turmaFiltro) return false;
      const q = busca.trim();
      if (!q) return true;
      if (tipoBusca === "cpf") {
        const digitosQ = q.replace(/\D/g, "");
        const digitosCpf = (l.cpf ?? "").replace(/\D/g, "");
        return digitosQ.length > 0 && digitosCpf.includes(digitosQ);
      }
      if (tipoBusca === "matricula") {
        return l.numeroMatricula.toLowerCase().includes(q.toLowerCase());
      }
      return normalizar(l.nome).includes(normalizar(q));
    });
  }, [linhas, busca, tipoBusca, turmaFiltro]);

  // 30/09/2026, pedido do Joaquim: "Meus Alunos" separado por turma, com
  // subtotal individual por turma e total geral — antes era uma lista
  // plana. Agrupa pelo course_edition_id (turma); quem não tem turma
  // vinculada (cadastro antigo/avulso) cai num grupo "Sem turma vinculada".
  const turmaLabelPorId = useMemo(
    () => new Map(turmasFiltroOptions.map((t) => [t.id, t.label])),
    [turmasFiltroOptions]
  );

  const gruposPorTurma = useMemo(() => {
    const map = new Map<string, { chave: string; label: string; legado: boolean; nucleo: string; linhas: LinhaAluno[] }>();
    for (const l of linhasFiltradas) {
      const nucleo = secretaria ? l.nucleo : "";
      const key = `${l.courseEditionId ?? "__sem_turma__"}|${l.curso}|${l.legado ? "L" : "N"}|${nucleo}`;
      // Turma de curso diferente (Básico/Médio) nunca se mistura: o rótulo leva o curso.
      const label = l.courseEditionId
        ? turmaLabelPorId.get(l.courseEditionId) ?? `${l.curso}`
        : `${l.curso} — sem turma vinculada`;
      if (!map.has(key)) map.set(key, { chave: key, label, legado: l.legado, nucleo, linhas: [] });
      map.get(key)!.linhas.push(l);
    }
    // Novos primeiro, legado depois; dentro de cada bloco, núcleo e depois turma.
    return Array.from(map.values()).sort(
      (a, b) =>
        Number(a.legado) - Number(b.legado) ||
        a.nucleo.localeCompare(b.nucleo, "pt-BR") ||
        a.label.localeCompare(b.label, "pt-BR")
    );
  }, [linhasFiltradas, turmaLabelPorId, secretaria]);

  const totalNovos = linhasFiltradas.filter((l) => !l.legado).length;
  const totalLegado = linhasFiltradas.length - totalNovos;
  const [legadoAberto, setLegadoAberto] = useState(false);
  const [nucleosAbertos, setNucleosAbertos] = useState<Set<string>>(new Set());
  function toggleNucleo(chave: string) {
    setNucleosAbertos((prev) => {
      const next = new Set(prev);
      if (next.has(chave)) next.delete(chave);
      else next.add(chave);
      return next;
    });
  }

  // 15/10/2026, pedido do Joaquim (tela congestionada): a lista abre só com
  // o NOME DE CADA TURMA em evidência; clicar na turma abre/fecha os alunos.
  // Com busca/filtro ativo, todas as turmas abrem sozinhas pra o resultado
  // não ficar escondido.
  const [turmasAbertas, setTurmasAbertas] = useState<Set<string>>(new Set());

  function toggleTurma(label: string) {
    setTurmasAbertas((prev) => {
      const next = new Set(prev);
      if (next.has(label)) next.delete(label);
      else next.add(label);
      return next;
    });
  }

  function toggleExpandido(id: string) {
    setExpandidos((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  return (
    <>
      <div className="mb-4 flex items-start justify-between gap-4 flex-wrap">
        <div>
          {titulo !== null && (
            <>
              <h1 className="text-2xl font-black text-iw-navy">{titulo ?? "Meus alunos"}</h1>
              <p className="text-iw-muted text-sm mt-1">
                {linhasFiltradas.length} de {linhas.length} aluno{linhas.length === 1 ? "" : "s"}
                {temFiltroAtivo ? " (filtro aplicado)" : secretaria ? " nos seus núcleos" : " vinculado" + (linhas.length === 1 ? "" : "s") + " a você"}.
              </p>
            </>
          )}
        </div>
        <div className="flex items-center gap-4 flex-wrap">
          <BuscaEFiltro
            tipoBusca={tipoBusca}
            setTipoBusca={setTipoBusca}
            busca={busca}
            setBusca={setBusca}
            turmaFiltro={turmaFiltro}
            setTurmaFiltro={setTurmaFiltro}
            turmasFiltroOptions={turmasFiltroOptions}
            temFiltroAtivo={temFiltroAtivo}
            limpar={() => {
              setBusca("");
              setTurmaFiltro("");
            }}
          />
        </div>
      </div>

      {linhas.length === 0 ? (
        <div className="bg-iw-surface border border-iw-border rounded-2xl p-10 text-center">
          <GraduationCap className="w-8 h-8 text-iw-muted/40 mx-auto mb-3" />
          <p className="text-iw-muted text-sm">Nenhum aluno vinculado a você ainda.</p>
        </div>
      ) : linhasFiltradas.length === 0 ? (
        <div className="bg-iw-surface border border-iw-border rounded-2xl p-10 text-center">
          <Search className="w-8 h-8 text-iw-muted/40 mx-auto mb-3" />
          <p className="text-iw-muted text-sm">Nenhum aluno encontrado com esse filtro.</p>
        </div>
      ) : (
        <div className="bg-iw-surface border border-iw-border rounded-2xl shadow-sm overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-iw-bg border-b border-iw-border text-left">
                <th className="px-4 py-2.5 text-[10px] font-extrabold text-iw-muted uppercase tracking-wider w-8"></th>
                <th className="px-2 py-2.5 text-[10px] font-extrabold text-iw-muted uppercase tracking-wider">Nome</th>
                <th className="px-2 py-2.5 text-[10px] font-extrabold text-iw-muted uppercase tracking-wider">Matrícula</th>
                <th className="px-2 py-2.5 text-[10px] font-extrabold text-iw-muted uppercase tracking-wider hidden md:table-cell">
                  Curso
                </th>
                <th className="px-2 py-2.5 text-[10px] font-extrabold text-iw-muted uppercase tracking-wider">Status</th>
              </tr>
            </thead>
            <tbody>
              {gruposPorTurma.map((grupo, idx) => {
                const turmaAberta = temFiltroAtivo || turmasAbertas.has(grupo.chave);
                const blocoAberto = !grupo.legado || legadoAberto || temFiltroAtivo;
                const chaveNucleo = `${grupo.legado ? "L" : "N"}|${grupo.nucleo}`;
                const nucleoAberto = !secretaria || temFiltroAtivo || nucleosAbertos.has(chaveNucleo);
                const grupoVisivel = blocoAberto && nucleoAberto;
                const anterior = idx > 0 ? gruposPorTurma[idx - 1] : null;
                const proximo = idx < gruposPorTurma.length - 1 ? gruposPorTurma[idx + 1] : null;
                const primeiroDoBloco = !anterior || anterior.legado !== grupo.legado;
                const ultimoDoBloco = !proximo || proximo.legado !== grupo.legado;
                const primeiroDoNucleo =
                  secretaria && blocoAberto && (primeiroDoBloco || anterior!.nucleo !== grupo.nucleo);
                const totalDoNucleo = secretaria
                  ? gruposPorTurma
                      .filter((g) => g.legado === grupo.legado && g.nucleo === grupo.nucleo)
                      .reduce((soma, g) => soma + g.linhas.length, 0)
                  : 0;
                return (
                <Fragment key={grupo.chave}>
                  {primeiroDoBloco && (
                    <tr
                      onClick={grupo.legado ? () => setLegadoAberto((v) => !v) : undefined}
                      className={`bg-iw-navy/5 border-b border-iw-border ${grupo.legado ? "cursor-pointer hover:bg-iw-gold/10" : ""}`}
                    >
                      <td colSpan={5} className="px-4 py-3 text-[13pt] font-black text-black">
                        <span className="inline-flex items-center gap-2">
                          {grupo.legado &&
                            (legadoAberto || temFiltroAtivo ? (
                              <ChevronDown className="w-4 h-4 shrink-0" />
                            ) : (
                              <ChevronRight className="w-4 h-4 shrink-0" />
                            ))}
                          {grupo.legado ? "Alunos do sistema antigo (legado)" : "Alunos novos"}
                          <span className="font-semibold text-iw-muted text-[11pt]">
                            — {grupo.legado ? totalLegado : totalNovos}
                            {grupo.legado ? " (clique para abrir)" : " (sistema atual)"}
                          </span>
                        </span>
                      </td>
                    </tr>
                  )}
                  {primeiroDoNucleo && (
                    <tr
                      onClick={() => toggleNucleo(chaveNucleo)}
                      className="bg-amber-50/60 border-b border-iw-border cursor-pointer hover:bg-iw-gold/10 transition-colors"
                    >
                      <td colSpan={5} className="px-4 py-3 text-[12.5pt] font-black text-iw-navy">
                        <span className="inline-flex items-center gap-2">
                          {nucleoAberto ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
                          <span className="text-[10px] font-extrabold uppercase tracking-wider text-amber-700 bg-amber-100 rounded px-1.5 py-0.5">
                            núcleo
                          </span>
                          {grupo.nucleo}
                          <span className="font-semibold text-iw-muted text-[11pt]">
                            ({totalDoNucleo} aluno{totalDoNucleo === 1 ? "" : "s"})
                          </span>
                        </span>
                      </td>
                    </tr>
                  )}
                  {grupoVisivel && (
                  <tr
                    onClick={() => toggleTurma(grupo.chave)}
                    className="bg-iw-bg border-b border-iw-border cursor-pointer hover:bg-iw-gold/10 transition-colors"
                  >
                    <td colSpan={5} className="px-4 py-3.5 text-[12.5pt] font-black text-iw-navy uppercase tracking-wide">
                      <span className="inline-flex items-center gap-2">
                        {turmaAberta ? <ChevronDown className="w-4 h-4 shrink-0" /> : <ChevronRight className="w-4 h-4 shrink-0" />}
                        {grupo.label}
                        <span className="font-semibold text-iw-muted normal-case text-[11pt]">
                          ({grupo.linhas.length} aluno{grupo.linhas.length === 1 ? "" : "s"})
                        </span>
                      </span>
                    </td>
                  </tr>
                  )}
                  {grupoVisivel && turmaAberta && grupo.linhas.map((l) => {
                    const aberto = expandidos.has(l.matriculaId);
                    return (
                      <Fragment key={l.matriculaId}>
                    <tr
                      onClick={l.detalhado ? () => toggleExpandido(l.matriculaId) : undefined}
                      className={`border-b border-iw-border/60 last:border-b-0 hover:bg-iw-bg/60 transition-colors ${
                        l.detalhado ? "cursor-pointer" : ""
                      }`}
                    >
                      <td className="px-4 py-2.5 text-iw-muted">
                        {l.detalhado &&
                          (aberto ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />)}
                      </td>
                      <td className="px-2 py-2.5">
                        <p className="font-bold text-iw-navy truncate max-w-[220px]">{l.nome}</p>
                        {l.convitePendente && (
                          <p className="text-[10px] text-amber-700 flex items-center gap-1">
                            <AlertTriangle className="w-3 h-3 shrink-0" /> convite pendente
                          </p>
                        )}
                      </td>
                      <td className="px-2 py-2.5 text-iw-navy">{l.numeroMatricula}</td>
                      <td className="px-2 py-2.5 text-iw-navy truncate max-w-[240px] hidden md:table-cell">{l.curso}</td>
                      <td className="px-2 py-2.5">
                        <div className="flex items-center gap-3">
                          <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#FFFFFF] text-iw-navy border-[1.5px] border-[#CF8403] shrink-0">
                            {l.status}
                          </span>
                          {l.detalhado ? (
                            <>
                              <ReenviarLinkButton
                                action={reenviarLinkAction}
                                campo="aluno_id"
                                valor={l.alunoId}
                                nome={l.nome}
                                email={l.email}
                                tipo="aluno"
                                title="Reenviar link de matrícula/acesso pro aluno"
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-[#FFFFFF] text-iw-navy border-[1.5px] border-[#CF8403] hover:bg-iw-gold/10 transition-colors shrink-0"
                              />
                              {/* 26/10/2026, pedido do Joaquim: editar data e valor das parcelas
                                  (lançados errados). Caixa alta, borda dourada, fundo preto, texto branco. */}
                              <Link
                                href={hrefFinanceiro(l)}
                                onClick={(e) => e.stopPropagation()}
                                title="Editar datas e valores das parcelas deste aluno"
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold uppercase bg-black text-white border-[1.5px] border-[#CF8403] hover:opacity-80 transition-opacity shrink-0"
                              >
                                Financeiro
                              </Link>
                            </>
                          ) : secretaria ? (
                            // Legado: a ficha da matrícula tem o cartão "Habilitar aluno do legado".
                            <Link
                              href={l.matriculaId.startsWith("aluno-") ? hrefArea(l) : hrefEditar(l)}
                              onClick={(e) => e.stopPropagation()}
                              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-black text-white border-[1.5px] border-[#CF8403] hover:opacity-80 transition-opacity shrink-0"
                            >
                              <Pencil className="w-3.5 h-3.5" /> Abrir ficha
                            </Link>
                          ) : (
                            <span className="text-[11px] text-iw-muted">
                              Consulta. Para matricular, use Matrícula com o CPF.
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>

                    {aberto && l.detalhado && (
                      <tr className="border-b border-iw-border/60 last:border-b-0 bg-iw-bg/40">
                        <td colSpan={5} className="px-5 py-4 space-y-3">
                          {l.convitePendente && (
                            <div className="flex items-start gap-1.5 bg-amber-50 border border-amber-200 text-amber-700 text-[11px] px-2.5 py-2 rounded-lg">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                              <span>
                                O e-mail de acesso deste aluno não foi entregue. Peça pra ele reabrir o link da
                                turma e preencher de novo com o mesmo CPF — o convite é reenviado automaticamente.
                              </span>
                            </div>
                          )}

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <div className="flex items-center justify-between text-xs mb-1">
                                <span className="text-iw-muted">Progresso do curso</span>
                                <span className="font-bold text-iw-navy">{l.progresso}%</span>
                              </div>
                              <div className="h-2 rounded-full bg-iw-bg overflow-hidden">
                                <div className="h-full rounded-full bg-iw-blue" style={{ width: `${l.progresso}%` }} />
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-3 text-xs">
                              <div>
                                <p className="text-iw-muted">Testes finalizados</p>
                                <p className="font-bold text-iw-navy">{l.testesFinalizados}</p>
                              </div>
                              <div>
                                <p className="text-iw-muted">Parcelas pagas</p>
                                <p className="font-bold text-iw-navy">
                                  {l.parcelas.pagas}/{l.parcelas.total || "—"}
                                </p>
                              </div>
                            </div>
                          </div>

                          {l.parcelas.lista.length > 0 && (
                            <details className="text-xs border-t border-iw-border pt-2" onClick={(e) => e.stopPropagation()}>
                              <summary className="cursor-pointer list-none flex items-center gap-1.5 font-bold text-iw-navy">
                                <Receipt className="w-3.5 h-3.5 text-iw-gold" /> Ver parcelas
                              </summary>
                              <ul className="mt-2 space-y-1.5">
                                {l.parcelas.lista.map((p) => (
                                  <li key={p.id} className="bg-white rounded-lg px-2.5 py-1.5 space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-iw-navy truncate">
                                        {p.numero_parcela}/{p.total_parcelas} — {fmtMoeda(p.valor_bruto_centavos)} — vence{" "}
                                        {fmtData(p.data_vencimento)}
                                      </span>
                                      {p.status === "PAGO" ? (
                                        <span className="text-iw-success font-bold shrink-0 flex items-center gap-1">
                                          <CheckCircle2 className="w-3 h-3" /> Paga
                                        </span>
                                      ) : !podeBaixar ? (
                                        <span className="text-iw-muted shrink-0">Em aberto. Baixa pelo Financeiro.</span>
                                      ) : (
                                        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                          <button
                                            type="button"
                                            onClick={() => alternarQrPix(p)}
                                            className="flex items-center gap-1 text-[11px] font-bold text-iw-gold hover:text-iw-navy transition-colors"
                                          >
                                            <QrCode className="w-3.5 h-3.5" />
                                            {pixAbertoId === p.id ? "Fechar QR" : "Gerar QR Pix"}
                                          </button>
                                          <form action={baixarParcelaAction} className="flex items-center gap-1">
                                            <input type="hidden" name="id" value={p.id} />
                                            <input type="hidden" name="redirect_to" value="/professor/alunos" />
                                            <select
                                              name="forma_pagamento"
                                              className="bg-white border border-iw-border rounded-md px-1.5 py-1 text-[11px]"
                                              defaultValue="PIX"
                                            >
                                              <option value="PIX">Pix</option>
                                              <option value="DEBITO">Débito</option>
                                              <option value="CREDITO">Crédito</option>
                                              <option value="BOLETO">Boleto</option>
                                              <option value="TRANSFERENCIA">Transferência</option>
                                            </select>
                                            <button
                                              type="submit"
                                              className="bg-iw-blue hover:bg-iw-navy text-white font-bold px-2 py-1 rounded-md text-[11px] transition-colors"
                                            >
                                              Dar baixa
                                            </button>
                                          </form>
                                        </div>
                                      )}
                                    </div>

                                    {pixAbertoId === p.id && (
                                      <div
                                        className="bg-iw-bg border border-iw-border rounded-xl p-3 space-y-2"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        <p className="text-[10px] text-iw-muted">
                                          Pix estático — {fmtMoeda(p.valor_bruto_centavos)} para {DADOS_PIX_CETADP.razaoSocial}.
                                          Depois que o aluno pagar, confira e clique em &ldquo;Dar baixa&rdquo; acima — o QR
                                          Code sozinho não confirma o pagamento.
                                        </p>
                                        {pixQrUrl ? (
                                          // eslint-disable-next-line @next/next/no-img-element
                                          <img src={pixQrUrl} alt="QR Code Pix" className="w-28 h-28 rounded-lg bg-white p-1.5 mx-auto" />
                                        ) : (
                                          <p className="text-[10px] text-iw-muted text-center">Gerando QR…</p>
                                        )}
                                        <button
                                          type="button"
                                          onClick={() => copiarCodigoPix(p)}
                                          className="w-full flex items-center justify-center gap-1.5 bg-white hover:bg-iw-gold/10 border border-iw-border text-iw-navy text-[11px] font-bold py-1.5 rounded-lg transition-colors"
                                        >
                                          {pixCopiado ? <Check className="w-3.5 h-3.5 text-iw-success" /> : <Copy className="w-3.5 h-3.5" />}
                                          {pixCopiado ? "Código copiado!" : "Copiar código Pix (copia e cola)"}
                                        </button>
                                        <p className="text-[10px] text-iw-muted leading-relaxed">
                                          Ou transferência: {DADOS_PIX_CETADP.banco}, agência {DADOS_PIX_CETADP.agencia}, conta{" "}
                                          {DADOS_PIX_CETADP.contaCorrente}, CNPJ {DADOS_PIX_CETADP.cnpjFormatado}.
                                        </p>
                                      </div>
                                    )}
                                  </li>
                                ))}
                              </ul>
                              {/* 22/09/2026, pedido do Joaquim (imagem 9): antes só dava pra
                                  fechar clicando de novo no "Ver parcelas" — sem aviso nenhum
                                  disso. Botão explícito de fechar, sem precisar lembrar do
                                  truque do clique repetido. */}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  (e.currentTarget.closest("details") as HTMLDetailsElement | null)?.removeAttribute("open");
                                }}
                                className="mt-2 text-[11px] font-bold text-iw-muted hover:text-iw-navy"
                              >
                                Fechar parcelas
                              </button>
                            </details>
                          )}

                          <div className="flex items-center gap-2 pt-2 border-t border-iw-border text-xs">
                            {l.media.quantidade === 0 ? (
                              <>
                                <Lock className="w-3.5 h-3.5 text-iw-muted/50" />
                                <span className="text-iw-muted">Sem avaliação finalizada ainda</span>
                              </>
                            ) : l.media.aprovado ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5 text-iw-success" />
                                <span className="text-iw-success font-semibold">
                                  Apto ao certificado (média {l.media.media?.toFixed(1)})
                                </span>
                              </>
                            ) : (
                              <>
                                <Lock className="w-3.5 h-3.5 text-iw-error/60" />
                                <span className="text-iw-error font-semibold">
                                  Abaixo do mínimo (média {l.media.media?.toFixed(1)})
                                </span>
                              </>
                            )}
                          </div>

                          <div className="flex items-center justify-between gap-2 pt-1">
                            <p className="text-[10px] text-iw-muted/60">Matriculado em {fmtData(l.dataMatricula)}</p>
                            {/* 28/09/2026, pedido do Joaquim: "preciso editar aluno, para
                                corrigir dados caso cadastre informação errada pessoal, curso
                                e financeiro, igreja setor, ou seja edição completa" — reaproveita
                                a mesma ficha completa da secretaria (EditarMatriculaForm.tsx),
                                escopada ao próprio professor (ver professor/actions.ts:
                                professorAtualizarMatriculaAction e afins). */}
                            <Link
                              href={hrefArea(l)}
                              onClick={(e) => e.stopPropagation()}
                              className="shrink-0 inline-flex items-center gap-1.5 bg-white hover:bg-black/5 border border-black text-black font-bold text-[11px] px-3 py-1.5 rounded-lg transition-colors"
                            >
                              <BookUser className="w-3.5 h-3.5" />
                              Área do aluno / Testes
                            </Link>
                            <Link
                              href={hrefEditar(l)}
                              onClick={(e) => e.stopPropagation()}
                              className="shrink-0 inline-flex items-center gap-1.5 bg-black hover:opacity-80 border border-black text-white font-bold text-[11px] px-3 py-1.5 rounded-lg transition-opacity"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              Editar cadastro completo
                            </Link>
                          </div>
                        </td>
                      </tr>
                    )}
                      </Fragment>
                    );
                  })}
                  {ultimoDoBloco && (
                    <tr className="bg-iw-bg/60 border-b border-iw-border">
                      <td colSpan={5} className="px-4 py-2.5 text-[11pt] font-black text-iw-navy">
                        {grupo.legado ? "Total alunos antigos" : "Total alunos novos"} —{" "}
                        {grupo.legado ? totalLegado : totalNovos}
                      </td>
                    </tr>
                  )}
                </Fragment>
                );
              })}
              {totalLegado === 0 && (
                <>
                  <tr className="bg-iw-navy/5 border-b border-iw-border">
                    <td colSpan={5} className="px-4 py-3 text-[13pt] font-black text-black">
                      Alunos do sistema antigo (legado){" "}
                      <span className="font-semibold text-iw-muted text-[11pt]">
                        — nenhum aluno do sistema antigo neste filtro.
                      </span>
                    </td>
                  </tr>
                  <tr className="bg-iw-bg/60 border-b border-iw-border">
                    <td colSpan={5} className="px-4 py-2.5 text-[11pt] font-black text-iw-navy">
                      Total alunos antigos — 0
                    </td>
                  </tr>
                </>
              )}
              <tr className="bg-iw-navy/5 border-t-2 border-iw-navy">
                <td colSpan={5} className="px-4 py-3 text-[11pt] font-black text-iw-navy uppercase tracking-wide">
                  Total geral — {linhasFiltradas.length} aluno{linhasFiltradas.length === 1 ? "" : "s"} ({totalNovos} novo
                  {totalNovos === 1 ? "" : "s"} + {totalLegado} antigo{totalLegado === 1 ? "" : "s"})
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
