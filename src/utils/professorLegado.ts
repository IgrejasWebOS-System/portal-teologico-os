// ============================================================
// 15/12/2026, pedido do Joaquim: professor e secretaria tem o mesmo poder sobre os alunos
// do sistema antigo (matricula CETADP-LEG-*). A matricula legada nao tem professor_id, entao
// a regra de "posse" (professor_id === professor.id) bloqueava o professor. Esta regra vale
// a posse normal OU matricula legada de turma do NUCLEO do proprio professor
// (course_editions.unit_id === professores.unit_id). Outro nucleo continua bloqueado.
// ============================================================

export interface MatriculaParaPosse {
  professor_id: string | null;
  matricula: string | null;
  course_edition_id: string | null;
}

export async function professorPodeNaMatricula(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  admin: any,
  professor: { id: string; unit_id: string | null },
  m: MatriculaParaPosse
): Promise<boolean> {
  if (m.professor_id === professor.id) return true;
  if (!professor.unit_id) return false;
  if (!String(m.matricula ?? "").startsWith("CETADP-LEG-")) return false;
  if (!m.course_edition_id) return false;
  const { data: edicao } = await admin
    .from("course_editions")
    .select("unit_id")
    .eq("id", m.course_edition_id)
    .maybeSingle();
  return edicao?.unit_id === professor.unit_id;
}
