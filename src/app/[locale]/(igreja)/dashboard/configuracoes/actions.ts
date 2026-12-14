"use server";

import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { traduzirErro } from "@/utils/mensagens-erro";
import { checkIsStaff } from "@/utils/staff";
import { registrarAuditoria } from "@/utils/auditoria";
import { dataFimPadrao } from "@/utils/turmas/periodo";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { randomInt } from "crypto";

// Tabelas simples suportadas
type SimpleTable =
  | "ecclesiastical_roles"
  | "settings_professions"
  | "settings_schooling"
  | "settings_civil_status"
  | "settings_gender"
  | "function_roles"
  | "ministerios";

// ── Adicionar item simples ────────────────────────────────────
export async function addSettingItemAction(
  table: SimpleTable,
  formData: FormData
) {
  const name = (formData.get("name") as string)?.trim().toUpperCase();
  if (!name) return { success: false, message: "Nome obrigatório." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  // Sigla é usada só por Cargos hoje (ex.: PASTOR = PR) — as outras
  // tabelas simples nem mandam esse campo no formulário, então o insert
  // fica igual a antes pra elas.
  const siglaRaw = (formData.get("sigla") as string)?.trim().toUpperCase();
  const payload: { name: string; sigla?: string | null } = { name };
  if (siglaRaw !== undefined && siglaRaw !== "") payload.sigla = siglaRaw;

  const { error } = await supabase.from(table).insert(payload);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }

  revalidatePath("/dashboard/configuracoes");
  return { success: true };
}

// ── Remover item simples ──────────────────────────────────────
export async function deleteSettingItemAction(
  table: SimpleTable,
  id: string
) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  const { error } = await supabase.from(table).delete().eq("id", id);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }

  revalidatePath("/dashboard/configuracoes");
  return { success: true };
}

// ── Renomear item simples ──────────────────────────────────────
export async function updateSettingItemAction(
  table: SimpleTable,
  id: string,
  name: string,
  sigla?: string
) {
  const trimmed = name.trim().toUpperCase();
  if (!trimmed) return { success: false, message: "Nome obrigatório." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  const payload: { name: string; sigla?: string | null } = { name: trimmed };
  if (sigla !== undefined) payload.sigla = sigla.trim() ? sigla.trim().toUpperCase() : null;

  const { error } = await supabase.from(table).update(payload).eq("id", id);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }

  revalidatePath("/dashboard/configuracoes");
  return { success: true };
}

// ── Regiões DF ────────────────────────────────────────────────
export async function addRegiaoDFAction(formData: FormData) {
  const name = (formData.get("name") as string)?.trim();
  if (!name) return { success: false, message: "Nome obrigatório." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("settings_custom_regions")
    .insert({ name: name.toUpperCase(), state_uf: "DF" });

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/regioes-df");
  return { success: true };
}

export async function deleteRegiaoDFAction(id: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("settings_custom_regions")
    .delete()
    .eq("id", id);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/regioes-df");
  return { success: true };
}

export async function updateRegiaoDFAction(id: string, name: string) {
  const trimmed = name.trim().toUpperCase();
  if (!trimmed) return { success: false, message: "Nome obrigatório." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("settings_custom_regions")
    .update({ name: trimmed })
    .eq("id", id);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/regioes-df");
  return { success: true };
}

// ── Setores ───────────────────────────────────────────────────
// M18: agora exige campo_id — com múltiplos Campos/Sedes cadastrados
// (ver migração 070), a antiga regra "só resolve a Sede se existir
// uma única" deixou de funcionar e todo setor criado pela tela nascia
// órfão (unit_id nulo, invisível pra quem depende da hierarquia
// units, como os seletores de Professores e Nova Matrícula Direta).
export async function addSetorAction(formData: FormData) {
  const name = (formData.get("name") as string)?.trim();
  if (!name) return { success: false, message: "Nome obrigatório." };
  const regiaoId = (formData.get("regiao_id") as string) || null;
  const campoId = (formData.get("campo_id") as string) || "";
  if (!campoId) return { success: false, message: "Selecione o Campo." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  const { data: sede } = await supabase
    .from("units")
    .select("id")
    .eq("type", "SEDE")
    .eq("parent_id", campoId)
    .limit(1)
    .maybeSingle();

  if (!sede) {
    return { success: false, message: "Esse Campo não tem uma Sede cadastrada em Units." };
  }

  const { data: newUnit, error: unitError } = await supabase
    .from("units")
    .insert({ type: "SETOR", name: name.toUpperCase(), parent_id: sede.id })
    .select("id")
    .single();

  if (unitError) return { success: false, message: unitError.message };

  const { error } = await supabase
    .from("sectors")
    .insert({ name: name.toUpperCase(), regiao_id: regiaoId, unit_id: newUnit.id });

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/setores");
  return { success: true };
}

export async function deleteSetorAction(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("sectors").delete().eq("id", id);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/setores");
  return { success: true };
}

export async function renameSetorAction(formData: FormData) {
  const setorId = (formData.get("setor_id") as string) || "";
  const name = (formData.get("name") as string)?.trim();
  const unitId = (formData.get("unit_id") as string) || "";
  if (!setorId) return { success: false, message: "Setor inválido." };
  if (!name) return { success: false, message: "Nome obrigatório." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  const upper = name.toUpperCase();
  const { error } = await supabase.from("sectors").update({ name: upper }).eq("id", setorId);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }

  if (unitId) {
    await supabase.from("units").update({ name: upper }).eq("id", unitId);
  }

  revalidatePath("/dashboard/configuracoes/setores");
  return { success: true };
}

export async function updateSetorRegiaoAction(formData: FormData) {
  const setorId = formData.get("setor_id") as string;
  const regiaoId = (formData.get("regiao_id") as string) || null;
  if (!setorId) return { success: false, message: "Setor inválido." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("sectors")
    .update({ regiao_id: regiaoId })
    .eq("id", setorId);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/setores");
  revalidatePath("/dashboard/configuracoes/regioes");
  return { success: true };
}

// ── Busca de membro por matrícula (autofill nome/cargo/telefone) ─
export type MembroEncontrado = {
  id: string;
  full_name: string;
  phone: string | null;
  email: string | null;
  cargo: string | null;
  church_id: string | null;
  registration_number: string | null;
};

export async function buscarMembroPorMatriculaAction(
  matricula: string
): Promise<{ success: boolean; data?: MembroEncontrado; message?: string }> {
  const mat = matricula.trim();
  if (!mat) return { success: false, message: "Digite uma matrícula." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("members")
    .select("id, full_name, phone, email, church_id, registration_number, ecclesiastical_roles(name)")
    .eq("registration_number", mat)
    .maybeSingle();

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  if (!data) return { success: false, message: "Nenhum membro encontrado com essa matrícula." };

  const row = data as unknown as {
    id: string;
    full_name: string | null;
    phone: string | null;
    email: string | null;
    church_id: string | null;
    registration_number: string | null;
    ecclesiastical_roles: { name: string } | null;
  };

  return {
    success: true,
    data: {
      id: row.id,
      full_name: row.full_name ?? "",
      phone: row.phone,
      email: row.email,
      cargo: row.ecclesiastical_roles?.name ?? null,
      church_id: row.church_id,
      registration_number: row.registration_number,
    },
  };
}

// ── Busca de cadastro completo por Matrícula OU CPF ──────────────
// Usada no passo "já tem cadastro?" da Nova Matrícula (admin) — evita
// redigitar os dados de alguém que já é membro de alguma igreja. RLS
// (members_select_scoped) já limita o resultado ao que esse usuário
// logado pode enxergar, então não precisa de checagem extra aqui.
export type MembroCompletoEncontrado = {
  id: string;
  full_name: string;
  cpf: string | null;
  rg: string | null;
  rg_issuer: string | null;
  rg_state: string | null;
  phone: string | null;
  email: string | null;
  birth_date: string | null;
  gender: string | null;
  civil_status: string | null;
  schooling: string | null;
  profession: string | null;
  nationality: string | null;
  nationality_city: string | null;
  nationality_state: string | null;
  spouse_name: string | null;
  mother_name: string | null;
  father_name: string | null;
  address: string | null;
  zip_code: string | null;
  neighborhood: string | null;
  city: string | null;
  state: string | null;
  photo_url: string | null;
  church_id: string | null;
  registration_number: string | null;
  cargo: string | null;
};

const CAMPOS_MEMBRO_COMPLETO =
  "id, full_name, cpf, rg, rg_issuer, rg_state, phone, email, birth_date, gender, civil_status, schooling, profession, nationality, nationality_city, nationality_state, spouse_name, mother_name, father_name, address, zip_code, neighborhood, city, state, photo_url, church_id, registration_number, ecclesiastical_roles(name)";

function mapMembroCompleto(row: Record<string, unknown>): MembroCompletoEncontrado {
  const cargo = (row.ecclesiastical_roles as { name: string } | null)?.name ?? null;
  return {
    id: row.id as string,
    full_name: (row.full_name as string) ?? "",
    cpf: row.cpf as string | null,
    rg: row.rg as string | null,
    rg_issuer: row.rg_issuer as string | null,
    rg_state: row.rg_state as string | null,
    phone: row.phone as string | null,
    email: row.email as string | null,
    birth_date: row.birth_date as string | null,
    gender: row.gender as string | null,
    civil_status: row.civil_status as string | null,
    schooling: row.schooling as string | null,
    profession: row.profession as string | null,
    nationality: row.nationality as string | null,
    nationality_city: row.nationality_city as string | null,
    nationality_state: row.nationality_state as string | null,
    spouse_name: row.spouse_name as string | null,
    mother_name: row.mother_name as string | null,
    father_name: row.father_name as string | null,
    address: row.address as string | null,
    zip_code: row.zip_code as string | null,
    neighborhood: row.neighborhood as string | null,
    city: row.city as string | null,
    state: row.state as string | null,
    photo_url: row.photo_url as string | null,
    church_id: row.church_id as string | null,
    registration_number: row.registration_number as string | null,
    cargo,
  };
}

export async function buscarCadastroCompletoAction(
  identificador: string
): Promise<{ success: boolean; data?: MembroCompletoEncontrado; message?: string }> {
  const termo = identificador.trim();
  if (!termo) return { success: false, message: "Digite a matrícula ou o CPF." };

  const supabase = await createClient();
  const soDigitos = termo.replace(/\D/g, "");
  // CPF sempre tem 11 dígitos — usa isso pra decidir se busca por CPF
  // (formato mascarado "000.000.000-00", igual ao salvo pelo cadastro
  // de membros) ou por matrícula (registration_number, texto livre).
  const { data, error } =
    soDigitos.length === 11
      ? await supabase
          .from("members")
          .select(CAMPOS_MEMBRO_COMPLETO)
          .eq("cpf", termo)
          .maybeSingle()
      : await supabase
          .from("members")
          .select(CAMPOS_MEMBRO_COMPLETO)
          .eq("registration_number", termo)
          .maybeSingle();

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao buscar. Tente novamente." };
  }
  if (!data) return { success: false, message: "Nenhum cadastro encontrado com essa matrícula/CPF." };

  return { success: true, data: mapMembroCompleto(data as unknown as Record<string, unknown>) };
}

// ── Busca de cadastro completo por ID direto (members.id) ──────
// Usada no cadastro de Professor: quando o professor já está vinculado
// a um member_id, este painel busca a ficha completa do membro (só
// leitura — os dados pessoais em si continuam sendo editados no
// cadastro de Membros, não duplicados aqui) pra exibir na tela de
// edição do professor.
export async function buscarMembroCompletoPorIdAction(
  memberId: string
): Promise<{ success: boolean; data?: MembroCompletoEncontrado; message?: string }> {
  if (!memberId) return { success: false, message: "ID do membro não informado." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("members")
    .select(CAMPOS_MEMBRO_COMPLETO)
    .eq("id", memberId)
    .maybeSingle();

  if (error) {
    console.error("[configuracoes/actions] buscarMembroCompletoPorIdAction", error);
    return { success: false, message: "Erro ao buscar ficha do membro." };
  }
  if (!data) return { success: false, message: "Membro não encontrado." };

  return { success: true, data: mapMembroCompleto(data as unknown as Record<string, unknown>) };
}

// ── Busca de membro por nome (retorna vários — nome não é único) ──
export async function buscarMembroPorNomeAction(
  nome: string
): Promise<{ success: boolean; data?: MembroEncontrado[]; message?: string }> {
  const termo = nome.trim();
  if (termo.length < 3) return { success: false, message: "Digite pelo menos 3 letras." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("members")
    .select("id, full_name, phone, email, church_id, registration_number, ecclesiastical_roles(name)")
    .ilike("full_name", `%${termo}%`)
    .order("full_name")
    .limit(8);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  if (!data || data.length === 0) return { success: false, message: "Nenhum membro encontrado com esse nome." };

  const rows = data as unknown as {
    id: string;
    full_name: string | null;
    phone: string | null;
    email: string | null;
    church_id: string | null;
    registration_number: string | null;
    ecclesiastical_roles: { name: string } | null;
  }[];

  return {
    success: true,
    data: rows.map((row) => ({
      id: row.id,
      full_name: row.full_name ?? "",
      phone: row.phone,
      email: row.email,
      cargo: row.ecclesiastical_roles?.name ?? null,
      church_id: row.church_id,
      registration_number: row.registration_number,
    })),
  };
}

// ── Departamentos ─────────────────────────────────────────────
export async function addDepartamentoAction(formData: FormData) {
  const name = (formData.get("name") as string)?.trim();
  if (!name) return { success: false, message: "Nome obrigatório." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("departments")
    .insert({ name: name.toUpperCase() });

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/departamentos");
  return { success: true };
}

export async function deleteDepartamentoAction(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("departments").delete().eq("id", id);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/departamentos");
  return { success: true };
}

// ── Região ────────────────────────────────────────────────────
export async function addRegiaoAction(formData: FormData) {
  const name = (formData.get("name") as string)?.trim();
  if (!name) return { success: false, message: "Nome obrigatório." };

  const supabase = await createClient();
  const { error } = await supabase
    .from("regioes")
    .insert({ name: name.toUpperCase() });

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/regioes");
  return { success: true };
}

export async function deleteRegiaoAction(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("regioes").delete().eq("id", id);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/regioes");
  return { success: true };
}

export async function vincularSetorRegiaoAction(formData: FormData) {
  return updateSetorRegiaoAction(formData);
}

export async function desvincularSetorRegiaoAction(setorId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("sectors")
    .update({ regiao_id: null })
    .eq("id", setorId);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/setores");
  revalidatePath("/dashboard/configuracoes/regioes");
  return { success: true };
}

// ── Professores ───────────────────────────────────────────────

// Resolve os IDs legados (sector_id/church_id) a partir dos units
// escolhidos na cascata, para não quebrar telas que ainda leem
// professores.sector_id/church_id diretamente.
async function resolverBridgeUnits(
  supabase: Awaited<ReturnType<typeof createClient>>,
  unitId: string | null,
  setorUnitId: string | null
): Promise<{ church_id: string | null; sector_id: string | null }> {
  let church_id: string | null = null;
  let sector_id: string | null = null;

  if (unitId) {
    const { data: church } = await supabase
      .from("churches")
      .select("id")
      .eq("unit_id", unitId)
      .maybeSingle();
    church_id = church?.id ?? null;
  }
  if (setorUnitId) {
    const { data: sector } = await supabase
      .from("sectors")
      .select("id")
      .eq("unit_id", setorUnitId)
      .maybeSingle();
    sector_id = sector?.id ?? null;
  }
  return { church_id, sector_id };
}

// Concede (ou promove uma conta já existente a) acesso de nível 4 —
// Usuário-Local — escopado ao unit_id do núcleo de ensino, pro
// professor/responsável gerenciar sozinho matrículas/turmas/alunos
// daquele núcleo. Mesmo padrão de inviteStaffAction (M9), disparado
// direto da tela de Professores (Fase 4 do parecer de Regionais/
// Núcleos de Ensino). Usa o cliente admin (service_role) porque
// convidar via Auth e gravar admin_roles em nome de outra pessoa
// exige privilégio que o usuário comum não tem.
//
// 09/10/2026, BUG achado pelo Joaquim (gravando vídeo de cadastro): professor
// cadastrado por este caminho entrava no /admin com o menu de STAFF e lia a
// lista de usuários, e /professor dizia "convite pendente". Causa: esta
// função (a) promovia profiles.system_role a LOCAL_ADMIN — o que o torna
// "staff" (checkIsStaff) e abre profiles_select_staff (lê TODOS os perfis) —
// e (b) nunca gravava professores.user_id, então o sistema não reconhecia a
// pessoa como professor. Agora segue o mesmo padrão do cadastro público e da
// Secretaria: vincula professores.user_id, envia o convite para
// /definir-senha e NÃO mexe em system_role (professor não é staff; também
// nunca rebaixa/altera a conta de quem já era admin). A linha em admin_roles
// (nível 4, escopo do núcleo) continua sendo gravada.
async function grantNucleoAccess(
  currentUserId: string,
  email: string,
  fullName: string,
  unitId: string,
  professorId?: string
): Promise<string> {
  const admin = createAdminClient();

  const { data: existingProfile } = await admin
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  let targetUserId: string;
  let promovendoExistente = false;

  if (existingProfile?.id) {
    targetUserId = existingProfile.id;
    promovendoExistente = true;
    if (fullName) {
      await admin.from("profiles").update({ full_name: fullName }).eq("id", targetUserId);
    }
  } else {
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: fullName ? { full_name: fullName } : undefined,
      redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/definir-senha`,
    });
    if (inviteError || !invited?.user) {
      if (professorId) {
        await admin
          .from("professores")
          .update({ convite_status: "FALHOU", convite_erro: inviteError?.message ?? "erro desconhecido" })
          .eq("id", professorId);
      }
      return `Professor salvo, mas não foi possível enviar o convite de acesso: ${inviteError?.message ?? "erro desconhecido"}.`;
    }
    targetUserId = invited.user.id;
    await admin.from("profiles").update({ full_name: fullName || null }).eq("id", targetUserId);
  }

  // É professores.user_id que faz o sistema reconhecer a pessoa como professor
  // (checkIsProfessor) e mandá-la pra /professor — mesmo vínculo do cadastro
  // público e da Secretaria.
  if (professorId) {
    const { error: vinculoError } = await admin
      .from("professores")
      .update({
        user_id: targetUserId,
        // O e-mail de login precisa ficar no cadastro (sem ele "Acessar portal
        // do professor" e "Reenviar link" não funcionam) — achado 09/10/2026:
        // professores.email ficava nulo neste fluxo.
        email,
        convite_status: "ENVIADO",
        convite_enviado_em: new Date().toISOString(),
        convite_erro: null,
      })
      .eq("id", professorId);
    if (vinculoError) {
      console.error("[configuracoes/actions] grantNucleoAccess vínculo professores.user_id", vinculoError);
      return `Professor salvo, mas não foi possível vincular o login ao cadastro de professor: ${vinculoError.message}`;
    }
  }

  const { error: roleError } = await admin
    .from("admin_roles")
    .upsert(
      {
        user_id: targetUserId,
        level: 4,
        unit_id: unitId,
        role_title: "Responsável de núcleo de ensino",
        invited_by: currentUserId,
      },
      { onConflict: "user_id,unit_id" }
    );

  if (roleError) {
    return promovendoExistente
      ? `Professor salvo, mas houve erro ao gravar o acesso ao núcleo: ${roleError.message}`
      : `Convite enviado, mas houve erro ao gravar o acesso ao núcleo: ${roleError.message}`;
  }

  // NÃO sincroniza profiles.system_role aqui (ver comentário no topo da
  // função): professor acessa /professor, não o painel de staff.

  return promovendoExistente
    ? `Professor salvo. ${email} já tinha conta — o login foi vinculado ao cadastro de professor (acesso em /professor).`
    : `Professor salvo. Convite de acesso enviado para ${email} (área do professor, escopada a este núcleo).`;
}

// Ficha completa do professor — mesmos campos que `members`/`ead_alunos`
// têm, sempre gravados direto em `professores` (15/09/2026: cadastro
// unificado). Quando o professor é achado via busca de membro, esses
// campos chegam pré-preenchidos pelo formulário (cópia, não referência —
// mesmo padrão de Nova Matrícula); quando não é membro, a secretaria
// preenche na mão. De qualquer forma, `professores` é sempre a fonte de
// verdade pra exibição — não depende de leitura ao vivo de `members`.
function extrairFicha(formData: FormData) {
  return {
    cpf: (formData.get("cpf") as string)?.trim() || null,
    rg: (formData.get("rg") as string)?.trim() || null,
    rg_orgao_emissor: (formData.get("rg_orgao_emissor") as string)?.trim() || null,
    rg_uf: (formData.get("rg_uf") as string)?.trim() || null,
    data_nascimento: (formData.get("data_nascimento") as string) || null,
    genero: (formData.get("genero") as string) || null,
    estado_civil: (formData.get("estado_civil") as string) || null,
    escolaridade: (formData.get("escolaridade") as string) || null,
    profissao: (formData.get("profissao") as string)?.trim() || null,
    naturalidade_cidade: (formData.get("naturalidade_cidade") as string)?.trim() || null,
    naturalidade_estado: (formData.get("naturalidade_estado") as string) || null,
    nacionalidade: (formData.get("nacionalidade") as string)?.trim() || null,
    nome_conjuge: (formData.get("nome_conjuge") as string)?.trim() || null,
    nome_mae: (formData.get("nome_mae") as string)?.trim() || null,
    nome_pai: (formData.get("nome_pai") as string)?.trim() || null,
    cep: (formData.get("cep") as string)?.trim() || null,
    endereco: (formData.get("endereco") as string)?.trim() || null,
    endereco_numero: (formData.get("endereco_numero") as string)?.trim() || null,
    endereco_complemento: (formData.get("endereco_complemento") as string)?.trim() || null,
    bairro: (formData.get("bairro") as string)?.trim() || null,
    cidade: (formData.get("cidade") as string)?.trim() || null,
    estado: (formData.get("estado") as string) || null,
    foto_url: (formData.get("foto_url") as string)?.trim() || null,
    // 27/09/2026, pedido do Joaquim: observação livre dentro da caixa
    // "Acesso ao núcleo de ensino" (ProfessorForm.tsx).
    observacoes: (formData.get("observacoes") as string)?.trim() || null,
  };
}

export async function addProfessorAction(formData: FormData) {
  const nomeCompleto = (formData.get("nome_completo") as string)?.trim();
  if (!nomeCompleto) return { success: false, message: "Nome do professor é obrigatório." };

  // Acesso ao núcleo de ensino virou obrigatório (pedido do Joaquim,
  // 18/09/2026) -- validação repetida aqui porque o client pode ser
  // contornado; sem isso o professor ficaria sem login algum.
  const emailAcessoObrigatorio = ((formData.get("email") as string) || "").trim().toLowerCase();
  if (!emailAcessoObrigatorio || !emailAcessoObrigatorio.includes("@")) {
    return { success: false, message: "Informe um e-mail válido — o acesso ao núcleo de ensino é obrigatório." };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  // 21/09/2026, achado de segurança: esta action nunca checava se quem
  // chama é staff -- só a RLS de `professores` (migration 111) barrava
  // de fato. Checagem explícita aqui é defesa em profundidade, no mesmo
  // padrão de inviteStaffAction (que já checa system_role antes de agir).
  if (!(await checkIsStaff(supabase, user.id))) {
    return { success: false, message: "Acesso restrito à secretaria." };
  }

  const unitId = (formData.get("unit_id") as string) || null;
  const setorUnitId = (formData.get("setor_unit_id") as string) || null;
  const { church_id, sector_id } = await resolverBridgeUnits(supabase, unitId, setorUnitId);

  const memberId = (formData.get("member_id") as string) || null;
  const tipoProfessor = memberId ? "MEMBRO" : "EXTERNO";
  // 28/09/2026, achado do Joaquim: badge "De fora" da lista não pode
  // depender de member_id (só diz se a busca achou membro) — reflete a
  // ROTA de cadastro (só true de verdade em /novo/externo). Setado só na
  // criação; updateProfessorAction nunca grava este campo.
  const veioDeFora = (formData.get("veio_de_fora") as string) === "true";

  // Professor de fora não tem matrícula de Membros pra copiar — ganha um
  // código próprio, gerado uma única vez aqui na criação (mesmo padrão de
  // get_next_matricula_ead, ver migration 105). Professor membro usa a
  // matrícula que o formulário já trouxe da busca (registration_number).
  let matricula = (formData.get("matricula") as string) || null;
  if (tipoProfessor === "EXTERNO" && !matricula) {
    const { data: matriculaGerada, error: matriculaError } = await supabase.rpc("get_next_matricula_professor");
    if (matriculaError) {
      console.error("[configuracoes/actions] get_next_matricula_professor", matriculaError);
      return { success: false, message: "Erro ao gerar o código de cadastro. Tente novamente." };
    }
    matricula = matriculaGerada;
  }

  const payload = {
    unit_id: unitId,
    sector_id,
    church_id,
    tipo_professor: tipoProfessor,
    member_id: memberId,
    veio_de_fora: veioDeFora,
    matricula,
    nome_completo: nomeCompleto,
    cargo: (formData.get("cargo") as string) || null,
    telefone: (formData.get("telefone") as string) || null,
    ...extrairFicha(formData),
  };

  const { data, error } = await supabase
    .from("professores")
    .insert(payload)
    .select("id, nome_completo, church_id")
    .single();
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }

  let avisoAcesso: string | undefined;
  if (!unitId) {
    avisoAcesso = "Professor salvo, mas não foi possível conceder acesso: nenhuma unidade selecionada.";
  } else {
    avisoAcesso = await grantNucleoAccess(user.id, emailAcessoObrigatorio, nomeCompleto, unitId, data.id);
  }

  revalidatePath("/dashboard/configuracoes/professores");
  return { success: true, data, message: avisoAcesso };
}

export async function updateProfessorAction(formData: FormData) {
  const id = (formData.get("id") as string) || "";
  if (!id) return { success: false, message: "ID obrigatório." };

  const nomeCompleto = (formData.get("nome_completo") as string)?.trim();
  if (!nomeCompleto) return { success: false, message: "Nome do professor é obrigatório." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  // 21/09/2026, achado de segurança: idem addProfessorAction -- checagem
  // explícita de staff, além da RLS (migration 111).
  if (!(await checkIsStaff(supabase, user.id))) {
    return { success: false, message: "Acesso restrito à secretaria." };
  }

  const unitId = (formData.get("unit_id") as string) || null;
  const setorUnitId = (formData.get("setor_unit_id") as string) || null;
  const { church_id, sector_id } = await resolverBridgeUnits(supabase, unitId, setorUnitId);

  const memberId = (formData.get("member_id") as string) || null;
  const tipoProfessor = memberId ? "MEMBRO" : "EXTERNO";

  // Matrícula: o formulário já manda de volta a que estava (do membro
  // achado na busca, ou a que já tinha sido gerada pro externo) — só gera
  // uma nova aqui se por algum motivo estiver vazia num professor EXTERNO
  // (ex.: professor tinha vínculo de membro e a secretaria desvinculou).
  let matricula = (formData.get("matricula") as string) || null;
  if (tipoProfessor === "EXTERNO" && !matricula) {
    const { data: matriculaGerada, error: matriculaError } = await supabase.rpc("get_next_matricula_professor");
    if (matriculaError) {
      console.error("[configuracoes/actions] get_next_matricula_professor", matriculaError);
      return { success: false, message: "Erro ao gerar o código de cadastro. Tente novamente." };
    }
    matricula = matriculaGerada;
  }

  const payload = {
    unit_id: unitId,
    sector_id,
    church_id,
    tipo_professor: tipoProfessor,
    member_id: memberId,
    matricula,
    nome_completo: nomeCompleto,
    cargo: (formData.get("cargo") as string) || null,
    telefone: (formData.get("telefone") as string) || null,
    ...extrairFicha(formData),
  };

  const { error } = await supabase.from("professores").update(payload).eq("id", id);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }

  const email = ((formData.get("email") as string) || "").trim().toLowerCase();
  let avisoAcesso: string | undefined;
  if (email) {
    if (!email.includes("@")) {
      avisoAcesso = "Professor salvo, mas o e-mail informado é inválido — acesso não foi concedido.";
    } else if (!unitId) {
      avisoAcesso = "Professor salvo, mas não foi possível conceder acesso: nenhuma unidade selecionada.";
    } else {
      avisoAcesso = await grantNucleoAccess(user.id, email, nomeCompleto, unitId, id);
    }
  }

  revalidatePath("/dashboard/configuracoes/professores");
  return { success: true, message: avisoAcesso };
}

export async function deleteProfessorAction(id: string) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };
  if (!(await checkIsStaff(supabase, user.id))) {
    return { success: false, message: "Acesso restrito à secretaria." };
  }
  const { error } = await supabase.from("professores").delete().eq("id", id);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/professores");
  return { success: true };
}

// ── Vínculos de Turma do professor (professor_turmas) ───────────
// Granularidade decidida com o Joaquim: Turma + Turno + Dia da semana
// (AskUserQuestion, 15/09/2026) — um professor pode ter vários
// vínculos (turmas/turnos/dias diferentes), inclusive duas "salas"
// (Classe A/Classe B) da mesma turma em horários distintos.
export async function addProfessorTurmaAction(formData: FormData) {
  const professorId = (formData.get("professor_id") as string) || "";
  const courseEditionId = (formData.get("course_edition_id") as string) || "";
  const turno = (formData.get("turno") as string) || "";
  const diaSemana = (formData.get("dia_semana") as string) || "";

  if (!professorId) return { success: false, message: "Professor não identificado." };
  if (!courseEditionId) return { success: false, message: "Selecione a turma." };
  if (!turno) return { success: false, message: "Selecione o turno." };
  if (!diaSemana) return { success: false, message: "Selecione o dia da semana." };

  const supabase = await createClient();
  const { error } = await supabase.from("professor_turmas").insert({
    professor_id: professorId,
    course_edition_id: courseEditionId,
    turno,
    dia_semana: diaSemana,
  });

  if (error) {
    console.error("[configuracoes/actions] addProfessorTurmaAction", error);
    if (error.code === "23505") {
      return { success: false, message: "Este professor já tem esse mesmo vínculo (turma + turno + dia)." };
    }
    return { success: false, message: "Erro ao salvar o vínculo. Tente novamente." };
  }

  revalidatePath("/dashboard/configuracoes/professores");
  return { success: true };
}

export async function deleteProfessorTurmaAction(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("professor_turmas").delete().eq("id", id);
  if (error) {
    console.error("[configuracoes/actions] deleteProfessorTurmaAction", error);
    return { success: false, message: "Erro ao remover o vínculo." };
  }
  revalidatePath("/dashboard/configuracoes/professores");
  return { success: true };
}

export async function deleteProfessorTurmaFormAction(id: string) {
  await deleteProfessorTurmaAction(id);
}

// ── Sedes Regionais ──────────────────────────────────────────
export async function promoverSedeAction(formData: FormData) {
  const churchId = (formData.get("church_id") as string) || "";
  if (!churchId) return { success: false, message: "Selecione uma igreja." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  const { error } = await supabase
    .from("churches")
    .update({ is_sede: true })
    .eq("id", churchId);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/acessos/sedes");
  return { success: true };
}

export async function rebaixarSedeAction(id: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("churches")
    .update({ is_sede: false })
    .eq("id", id);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/acessos/sedes");
  return { success: true };
}

export async function rebaixarSedeFormAction(id: string): Promise<void> {
  await rebaixarSedeAction(id);
}

export async function promoverSedeFormAction(formData: FormData): Promise<void> {
  await promoverSedeAction(formData);
}

// ── Líderes de Setor ─────────────────────────────────────────
export async function definirLiderSetorAction(formData: FormData) {
  const setorId = (formData.get("setor_id") as string) || "";
  const churchId = (formData.get("church_id") as string) || "";
  if (!setorId || !churchId) {
    return { success: false, message: "Selecione o setor e a igreja-mãe." };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  const { error } = await supabase
    .from("sectors")
    .update({ mother_church_id: churchId })
    .eq("id", setorId);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/acessos/lideres-setor");
  revalidatePath("/dashboard/configuracoes/setores");
  return { success: true };
}

export async function removerLiderSetorAction(setorId: string) {
  const supabase = await createClient();
  const { error } = await supabase
    .from("sectors")
    .update({ mother_church_id: null })
    .eq("id", setorId);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/acessos/lideres-setor");
  revalidatePath("/dashboard/configuracoes/setores");
  return { success: true };
}

export async function removerLiderSetorFormAction(setorId: string): Promise<void> {
  await removerLiderSetorAction(setorId);
}

export async function definirLiderSetorFormAction(formData: FormData): Promise<void> {
  await definirLiderSetorAction(formData);
}

// ── Matriz de Usuários (RBAC) ────────────────────────────────
// Restrito a GLOBAL_ADMIN via RLS (profiles_update_global_admin) — mesmo
// critério do aviso já exibido na tela ("Master e Super Master").
const NIVEIS_VALIDOS = ["GLOBAL_ADMIN", "SECTOR_ADMIN", "LOCAL_ADMIN", "MEMBER"];

// ============================================================
// Sincronização admin_roles.level ↔ profiles.system_role
//
// admin_roles (level 0-4 + unit_id) é quem manda na visibilidade real
// de dados (RLS escopada — get_accessible_unit_ids()), mas quem manda
// se a pessoa consegue logar em /dashboard é checkIsStaff(), que olha
// só profiles.system_role. Os dois sistemas nunca foram sincronizados
// automaticamente — um operador convidado (inviteStaffAction) ou um
// professor com acesso de núcleo (grantNucleoAccess) ganhava a linha
// em admin_roles mas ficava com system_role='MEMBER' (default do
// trigger handle_new_user()) e não conseguia entrar. Mapeamento:
//   nível 0 (Super-Master)  → GLOBAL_ADMIN (bypassa toda a RLS escopada,
//                              é assim que is_super_master()/GLOBAL_ADMIN
//                              já funcionam nas policies existentes)
//   níveis 1-3 (Master de Campo, Admin de Sede, Admin de Setor) →
//                              SECTOR_ADMIN (escopo maior que uma
//                              igreja só — a visibilidade real continua
//                              vindo de admin_roles/get_accessible_unit_ids(),
//                              este texto só precisa passar em checkIsStaff())
//   nível 4 (Usuário Local)  → LOCAL_ADMIN
// ============================================================
function systemRoleParaLevel(level: number): string {
  if (level === 0) return "GLOBAL_ADMIN";
  if (level === 4) return "LOCAL_ADMIN";
  return "SECTOR_ADMIN";
}

export async function atualizarNivelUsuarioAction(formData: FormData) {
  const userId = (formData.get("user_id") as string) || "";
  const novoNivel = (formData.get("system_role") as string) || "";

  if (!userId || !NIVEIS_VALIDOS.includes(novoNivel)) {
    return { success: false, message: "Dados inválidos." };
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  if (userId === user.id) {
    return { success: false, message: "Você não pode alterar o próprio nível por aqui." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ system_role: novoNivel })
    .eq("id", userId);

  // RLS bloqueia quem não é GLOBAL_ADMIN — o erro do Postgres nesse caso
  // já é claro o suficiente pra repassar como mensagem.
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }

  revalidatePath("/dashboard/configuracoes/acessos/usuarios");
  return { success: true };
}

export async function atualizarNivelUsuarioFormAction(formData: FormData): Promise<void> {
  await atualizarNivelUsuarioAction(formData);
}

// Edita o vínculo completo (nível admin_roles + unidade) de um usuário
// já existente — a peça que faltava: até aqui só quem passava pelo
// convite (inviteStaffAction) ou pela tela de Professores
// (grantNucleoAccess) ganhava admin_roles; editar alguém já cadastrado
// só mudava o texto solto em profiles.system_role. Substitui/limpa
// qualquer admin_roles anterior do usuário antes de gravar o novo —
// simplificação proposital: 1 vínculo principal por usuário nesta
// tela (o banco não impede múltiplos, mas esta UI não gerencia mais
// de um de cada vez).
export async function atualizarVinculoUsuarioAction(formData: FormData) {
  const userId = (formData.get("user_id") as string) || "";
  const levelRaw = (formData.get("level") as string) || "";
  const unitId = ((formData.get("unit_id") as string) || "").trim() || null;
  // Migration 130: CETADP | IGREJA | AMBOS. Vazio = preserva o domínio atual
  // do usuário (ver abaixo), ou CETADP se ele ainda não tinha vínculo.
  const dominioRaw = ((formData.get("dominio") as string) || "").trim().toUpperCase();
  if (dominioRaw && !["CETADP", "IGREJA", "AMBOS"].includes(dominioRaw)) {
    return { success: false, message: "Domínio inválido." };
  }

  if (!userId) return { success: false, message: "Usuário inválido." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };
  if (userId === user.id) {
    return { success: false, message: "Você não pode alterar o próprio acesso por aqui." };
  }

  const { data: meuPerfil } = await supabase
    .from("profiles")
    .select("system_role")
    .eq("id", user.id)
    .single();
  if (meuPerfil?.system_role !== "GLOBAL_ADMIN") {
    return { success: false, message: "Apenas GLOBAL_ADMIN pode alterar o acesso de outros operadores." };
  }

  const admin = createAdminClient();

  // "MEMBER" (ou vazio) = revogar: some com qualquer admin_roles e
  // volta o operador a usuário comum, sem acesso a /dashboard.
  if (levelRaw === "MEMBER" || levelRaw === "") {
    await admin.from("admin_roles").delete().eq("user_id", userId);
    const { error } = await admin.from("profiles").update({ system_role: "MEMBER" }).eq("id", userId);
    if (error) return { success: false, message: "Erro ao salvar: " + error.message };
    revalidatePath("/dashboard/configuracoes/acessos/usuarios");
    return { success: true, message: "Acesso revogado — usuário voltou a MEMBER." };
  }

  const level = Number.parseInt(levelRaw, 10);
  if (Number.isNaN(level) || level < 0 || level > 4) return { success: false, message: "Nível inválido." };
  if (level === 0 && unitId) return { success: false, message: "Super-Master (nível 0) não deve ter unidade selecionada." };
  if (level > 0 && !unitId) return { success: false, message: "Selecione a unidade para esse nível." };

  // Lê o domínio atual ANTES de apagar o vínculo, pra não resetar um
  // AMBOS/IGREJA pra CETADP só porque o formulário não mandou o campo.
  const { data: vinculoAtual } = await admin
    .from("admin_roles")
    .select("dominio")
    .eq("user_id", userId)
    .limit(1)
    .maybeSingle();
  const dominio = level === 0 ? "AMBOS" : dominioRaw || vinculoAtual?.dominio || "CETADP";

  await admin.from("admin_roles").delete().eq("user_id", userId);

  const { error: roleError } = await admin.from("admin_roles").insert({
    user_id: userId,
    level,
    unit_id: level === 0 ? null : unitId,
    dominio,
    invited_by: user.id,
  });
  if (roleError) return { success: false, message: "Erro ao gravar o vínculo: " + roleError.message };

  const { error: profileError } = await admin
    .from("profiles")
    .update({ system_role: systemRoleParaLevel(level) })
    .eq("id", userId);
  if (profileError) return { success: false, message: "Erro ao sincronizar o nível: " + profileError.message };

  revalidatePath("/dashboard/configuracoes/acessos/usuarios");
  return { success: true, message: "Acesso atualizado." };
}

// Nome/e-mail de um operador. O e-mail é a credencial de login real
// (auth.users), não só um campo de exibição em profiles — por isso usa
// o client admin (service role) pra corrigir os dois em conjunto e não
// deixar login e cadastro dessincronizados.
export async function atualizarPerfilUsuarioAction(formData: FormData) {
  const userId = (formData.get("user_id") as string) || "";
  const fullName = ((formData.get("full_name") as string) || "").trim();
  const email = ((formData.get("email") as string) || "").trim().toLowerCase();

  if (!userId) return { success: false, message: "Usuário inválido." };
  if (!email || !email.includes("@")) return { success: false, message: "E-mail inválido." };

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };

  const { data: meuPerfil } = await supabase
    .from("profiles")
    .select("system_role")
    .eq("id", user.id)
    .single();
  if (meuPerfil?.system_role !== "GLOBAL_ADMIN") {
    return { success: false, message: "Apenas GLOBAL_ADMIN pode editar outros operadores." };
  }
  if (userId === user.id) {
    return { success: false, message: "Você não pode alterar seu próprio cadastro por aqui." };
  }

  const admin = createAdminClient();

  const { data: atual } = await admin.from("profiles").select("email").eq("id", userId).single();

  if (atual?.email && atual.email.toLowerCase() !== email) {
    const { error: authError } = await admin.auth.admin.updateUserById(userId, { email });
    if (authError) return { success: false, message: authError.message };
  }

  const { error } = await admin
    .from("profiles")
    .update({ full_name: fullName || null, email })
    .eq("id", userId);

  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }

  revalidatePath("/dashboard/configuracoes/acessos/usuarios");
  return { success: true };
}

// ── Turmas (course_editions) ─────────────────────────────────
// Segue o mesmo padrão redirect-based de admin/patrimonio/actions.ts
// (em vez de retornar {success,message}) porque esta action é usada
// direto em <form action={...}> num Server Component — o tipo do
// action de <form> exige void | Promise<void>, e uma função que só
// termina em redirect() (never) satisfaz isso.
// Mantém os filtros (ano/setor/igreja) na URL depois de qualquer ação
// nessa tela — sem isso, cada Cadastrar/Salvar jogava o usuário de
// volta pra tela sem filtro nenhum, obrigando escolher tudo de novo
// no meio de 6.800+ turmas.
function querystringFiltros(formData: FormData): string {
  const params = new URLSearchParams();
  for (const campo of ["ano", "setor_id", "igreja_id"]) {
    const valor = formData.get(campo) as string;
    if (valor) params.set(campo, valor);
  }
  const qs = params.toString();
  return qs ? "&" + qs : "";
}

export async function addTurmaConfigAction(formData: FormData) {
  const courseId = (formData.get("course_id") as string) || "";
  const unitId = (formData.get("unit_id") as string) || null;
  const nome = (formData.get("nome") as string)?.trim();
  const classe = (formData.get("classe") as string)?.trim().toUpperCase() || null;
  const dataInicio = (formData.get("data_inicio") as string) || null;
  // Cursos de 12 meses: sem data final informada, usa início + 12 meses.
  const dataFim = (formData.get("data_fim") as string) || (dataInicio ? dataFimPadrao(dataInicio) || null : null);
  const filtros = querystringFiltros(formData);

  if (!courseId || !nome) {
    redirect(
      "/dashboard/configuracoes/persona/turmas?error=" +
        encodeURIComponent("Selecione o curso e informe o nome da turma.") + filtros
    );
  }

  const ano = dataInicio ? Number(dataInicio.slice(0, 4)) : new Date().getFullYear();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase.from("course_editions").insert({
    course_id: courseId,
    unit_id: unitId,
    nome: nome!.toUpperCase(),
    classe,
    ano,
    data_inicio: dataInicio,
    data_fim: dataFim,
    status: "ABERTA",
  });

  if (error) {
    console.error("[configuracoes/actions]", error);
    redirect(
      "/dashboard/configuracoes/persona/turmas?error=" + encodeURIComponent("Erro ao salvar. Tente novamente.") + filtros
    );
  }

  revalidatePath("/dashboard/configuracoes/persona/turmas");
  redirect(
    "/dashboard/configuracoes/persona/turmas?msg=" +
      encodeURIComponent(`Turma "${nome}" cadastrada.`) + filtros
  );
}

export async function updateTurmaConfigAction(formData: FormData) {
  const id = (formData.get("id") as string) || "";
  const courseId = (formData.get("course_id") as string) || "";
  const unitId = (formData.get("unit_id") as string) || null;
  const nome = (formData.get("nome") as string)?.trim();
  const classe = (formData.get("classe") as string)?.trim().toUpperCase() || null;
  const dataInicio = (formData.get("data_inicio") as string) || null;
  const dataFim = (formData.get("data_fim") as string) || null;
  const status = (formData.get("status") as string) || "ABERTA";
  const filtros = querystringFiltros(formData);

  if (!id || !courseId || !nome) {
    redirect(
      "/dashboard/configuracoes/persona/turmas?error=" +
        encodeURIComponent("Selecione o curso e informe o nome da turma.") + filtros
    );
  }

  const ano = dataInicio ? Number(dataInicio.slice(0, 4)) : new Date().getFullYear();

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase
    .from("course_editions")
    .update({
      course_id: courseId,
      unit_id: unitId,
      nome: nome!.toUpperCase(),
      classe,
      ano,
      data_inicio: dataInicio,
      data_fim: dataFim,
      status,
    })
    .eq("id", id);

  if (error) {
    console.error("[configuracoes/actions]", error);
    redirect(
      "/dashboard/configuracoes/persona/turmas?error=" + encodeURIComponent("Erro ao salvar. Tente novamente.") + filtros
    );
  }

  revalidatePath("/dashboard/configuracoes/persona/turmas");
  redirect(
    "/dashboard/configuracoes/persona/turmas?msg=" +
      encodeURIComponent(`Turma "${nome}" atualizada.`) + filtros
  );
}

// ── Calendário de aulas por turma (migration 122, 29/09/2026) ───
// Redesenho do fluxo de material didático: material é por AULA, e pra
// saber quando "faltam 10 dias pro fim da aula" o sistema precisa de uma
// data de início/fim por aula dentro de cada turma. Isso não existia —
// foi gerado automaticamente (dividir o período da turma em partes iguais
// pelo nº de aulas) pras 6.800+ turmas já criadas, mas o Joaquim pediu pra
// poder editar/recalcular depois — daí as duas ações abaixo.
export async function atualizarCalendarioAulaAction(formData: FormData) {
  const courseEditionId = (formData.get("course_edition_id") as string) || "";
  const lessonId = (formData.get("lesson_id") as string) || "";
  const dataInicio = (formData.get("data_inicio") as string) || null;
  const dataFim = (formData.get("data_fim") as string) || null;
  const filtros = querystringFiltros(formData);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase
    .from("course_edition_lesson_schedule")
    .update({ data_inicio: dataInicio, data_fim: dataFim, gerado_automaticamente: false })
    .eq("course_edition_id", courseEditionId)
    .eq("lesson_id", lessonId);

  if (error) {
    console.error("[configuracoes/actions] atualizarCalendarioAulaAction", error);
    redirect(
      "/dashboard/configuracoes/persona/turmas?error=" + encodeURIComponent("Erro ao salvar a data da aula.") + filtros
    );
  }

  revalidatePath("/dashboard/configuracoes/persona/turmas");
  redirect(
    "/dashboard/configuracoes/persona/turmas?msg=" + encodeURIComponent("Calendário da aula atualizado.") + filtros
  );
}

export async function recalcularCalendarioTurmaAction(formData: FormData) {
  const courseEditionId = (formData.get("course_edition_id") as string) || "";
  const filtros = querystringFiltros(formData);

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { error } = await supabase.rpc("gerar_calendario_aulas_turma", {
    p_course_edition_id: courseEditionId,
    p_forcar: true,
  });

  if (error) {
    console.error("[configuracoes/actions] recalcularCalendarioTurmaAction", error);
    redirect(
      "/dashboard/configuracoes/persona/turmas?error=" + encodeURIComponent("Erro ao recalcular o calendário.") + filtros
    );
  }

  revalidatePath("/dashboard/configuracoes/persona/turmas");
  redirect(
    "/dashboard/configuracoes/persona/turmas?msg=" +
      encodeURIComponent("Calendário recalculado automaticamente (sobrescreveu ajustes manuais desta turma).") +
      filtros
  );
}

// Turmas de uma igreja/núcleo específico, buscadas sob demanda — usada
// no cascata "Vínculos de Turma" do cadastro de Professor. Mesmo motivo
// de buscarTurmasPorUnidadeAction (admin/matriculas/actions.ts): com
// 6.800+ turmas geradas em lote, pré-carregar tudo estoura o limite
// padrão de 1000 linhas do Supabase.
export async function buscarTurmasPorUnidadeConfigAction(unitId: string) {
  if (!unitId) return [];
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("course_editions")
    .select("id, nome, classe, course_id, unit_id, ano")
    .or(`unit_id.eq.${unitId},unit_id.is.null`)
    .order("nome");

  if (error) {
    console.error("[configuracoes/actions] buscarTurmasPorUnidadeConfigAction", error);
    return [];
  }
  return data ?? [];
}

export async function deleteTurmaAction(id: string) {
  const supabase = await createClient();
  const { error } = await supabase.from("course_editions").delete().eq("id", id);
  if (error) {
    console.error("[configuracoes/actions]", error);
    return { success: false, message: "Erro ao salvar. Tente novamente." };
  }
  revalidatePath("/dashboard/configuracoes/persona/turmas");
  return { success: true };
}

export async function deleteTurmaFormAction(id: string): Promise<void> {
  await deleteTurmaAction(id);
}

// ── Wrappers void — para uso direto em <form action={...}> sem JS
//    (o form action do React/Next exige void | Promise<void>) ──────
export async function deleteProfessorFormAction(id: string): Promise<void> {
  await deleteProfessorAction(id);
}

export async function vincularSetorRegiaoFormAction(formData: FormData): Promise<void> {
  await vincularSetorRegiaoAction(formData);
}

export async function desvincularSetorRegiaoFormAction(id: string): Promise<void> {
  await desvincularSetorRegiaoAction(id);
}

// ── Convite de novo operador (M9 — substitui a senha padrão
//    compartilhada por convite via e-mail do próprio Supabase Auth
//    + admin_roles com nível/unidade real) ─────────────────────
//
// Restrito a GLOBAL_ADMIN por enquanto (mesma regra da RLS de
// admin_roles — ver 059_admin_roles_e_escopo.sql). Usa o cliente
// admin (service_role) porque criar usuário de auth e popular
// admin_roles em nome de outra pessoa legitimamente exige
// privilégio que o usuário comum não tem — a checagem de "quem
// pode convidar" é feita ANTES, aqui embaixo, com o cliente normal.
export async function inviteStaffAction(formData: FormData) {
  const email = ((formData.get("email") as string) || "").trim().toLowerCase();
  const fullName = ((formData.get("full_name") as string) || "").trim();
  const levelRaw = (formData.get("level") as string) || "";
  const unitId = ((formData.get("unit_id") as string) || "").trim() || null;
  const roleTitle = ((formData.get("role_title") as string) || "").trim() || null;
  // Migration 130: domínio do acesso. Padrão CETADP (menor privilégio).
  const dominioRaw = ((formData.get("dominio") as string) || "CETADP").trim().toUpperCase();
  if (!["CETADP", "IGREJA", "AMBOS"].includes(dominioRaw)) {
    return { success: false, message: "Domínio inválido." };
  }

  const level = Number.parseInt(levelRaw, 10);

  if (!email || !email.includes("@")) {
    return { success: false, message: "E-mail inválido." };
  }
  if (Number.isNaN(level) || level < 0 || level > 4) {
    return { success: false, message: "Nível inválido." };
  }
  if (level === 0 && unitId) {
    return { success: false, message: "Super-Master (nível 0) não deve ter unidade selecionada." };
  }
  if (level > 0 && !unitId) {
    return { success: false, message: "Selecione a unidade para esse nível." };
  }

  const supabase = await createClient();
  const { data: { user: currentUser } } = await supabase.auth.getUser();
  if (!currentUser) return { success: false, message: "Não autenticado." };

  const { data: meProfile } = await supabase
    .from("profiles")
    .select("system_role")
    .eq("id", currentUser.id)
    .single();

  if (meProfile?.system_role !== "GLOBAL_ADMIN") {
    return { success: false, message: "Apenas GLOBAL_ADMIN pode convidar novos operadores." };
  }

  const admin = createAdminClient();

  // Alguém com esse e-mail já pode existir (ex: já é aluno de um curso
  // avulso) — inviteUserByEmail falha nesse caso ("e-mail já cadastrado"),
  // e o cenário certo não é erro, é PROMOVER a conta existente: só
  // adiciona o nível de acesso, sem reenviar convite nem mexer na senha
  // que a pessoa já tem.
  const { data: existingProfile } = await admin
    .from("profiles")
    .select("id")
    .eq("email", email)
    .maybeSingle();

  let targetUserId: string;
  let promovendoExistente = false;

  if (existingProfile?.id) {
    targetUserId = existingProfile.id;
    promovendoExistente = true;
    if (fullName) {
      await admin.from("profiles").update({ full_name: fullName }).eq("id", targetUserId);
    }
  } else {
    const { data: invited, error: inviteError } = await admin.auth.admin.inviteUserByEmail(email, {
      data: fullName ? { full_name: fullName } : undefined,
      // 26/11/2026: sem redirectTo o link do convite saía sem destino (modelo de e-mail
      // usa {{ .RedirectTo }}). Mesmo destino dos demais convites do sistema.
      redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/definir-senha`,
    });

    if (inviteError || !invited?.user) {
      return {
        success: false,
        message: inviteError ? traduzirErro(inviteError.message) : "Não foi possível enviar o convite.",
      };
    }

    targetUserId = invited.user.id;

    // handle_new_user() (trigger em auth.users) já criou a linha em
    // profiles — só completa com nome e a flag de troca de senha.
    await admin
      .from("profiles")
      .update({ full_name: fullName || null, must_change_password: true })
      .eq("id", targetUserId);
  }

  const { error: roleError } = await admin.from("admin_roles").insert({
    user_id: targetUserId,
    level,
    unit_id: level === 0 ? null : unitId,
    role_title: roleTitle,
    dominio: level === 0 ? "AMBOS" : dominioRaw,
    invited_by: currentUser.id,
  });

  if (roleError) {
    console.error("[configuracoes/actions] inviteStaffAction admin_roles", roleError);
    // 23505 = violação de unicidade: essa pessoa já tem acesso nessa unidade.
    const detalhe =
      roleError.code === "23505"
        ? "este e-mail já tem um acesso cadastrado nesta unidade. Para mudar o nível ou o domínio, use a edição do acesso na lista de operadores abaixo."
        : traduzirErro(roleError.message);
    return {
      success: false,
      message: promovendoExistente
        ? `Não foi possível gravar o nível de acesso: ${detalhe}`
        : `Convite enviado, mas não foi possível gravar o nível de acesso: ${detalhe}`,
    };
  }

  // Sincroniza profiles.system_role com o level recém-gravado — sem
  // isso a pessoa fica com admin_roles certo mas continua travada em
  // MEMBER e não passa em checkIsStaff() (ver systemRoleParaLevel).
  await admin.from("profiles").update({ system_role: systemRoleParaLevel(level) }).eq("id", targetUserId);

  await registrarAuditoria(admin, {
    ator: { userId: currentUser.id },
    papel: "ADMIN_GLOBAL",
    acao: "CONCEDER_ACESSO",
    entidade: "admin_roles",
    entidadeId: targetUserId,
    detalhe: { email, level, unit_id: level === 0 ? null : unitId, dominio: level === 0 ? "AMBOS" : dominioRaw, conta_existente: promovendoExistente },
  });

  // 07/12/2026: conta que foi bloqueada (ex.: desativada como professor ANTES de virar
  // secretário — caso Ademir) continua bloqueada depois de ganhar o acesso: a pessoa tem a
  // senha certa e mesmo assim recebe "User is banned". Não desbloqueio sozinho (o bloqueio pode
  // ter outro motivo), mas aviso na hora para o admin liberar de propósito.
  let avisoBloqueio = "";
  if (promovendoExistente) {
    const { data: contaAuth } = await admin.auth.admin.getUserById(targetUserId);
    const bloqueadoAte = contaAuth?.user?.banned_until;
    if (bloqueadoAte && new Date(bloqueadoAte).getTime() > Date.now()) {
      avisoBloqueio =
        " ATENÇÃO: esta conta está BLOQUEADA no login (provavelmente por ter sido desativada como professor). O acesso foi gravado, mas ela só consegue entrar depois que o bloqueio for liberado.";
    }
  }

  revalidatePath("/dashboard/configuracoes/acessos/usuarios");
  return {
    success: true,
    message: promovendoExistente
      ? `${email} já tinha conta — nível de acesso adicionado.${avisoBloqueio}`
      : `Convite enviado para ${email}.`,
  };
}

export async function inviteStaffFormAction(formData: FormData): Promise<void> {
  await inviteStaffAction(formData);
}

// ── AÇÃO: ACESSAR O PORTAL DO PROFESSOR (30/09/2026, pedido do Joaquim)
// ────────────────────────────────────────────────────────────────────
// Da lista de Professores, a secretaria/admin global pode entrar na área
// de trabalho de um professor específico pra ver o que ele vê (suporte,
// conferência). Escolha travada com o Joaquim: entra com a sessão REAL do
// professor (não um modo "visualização" só de leitura) — mesmo mecanismo
// do convite por e-mail (auth.admin.generateLink), só que o link é aberto
// direto pelo admin em vez de mandado por e-mail. Isso troca a sessão do
// navegador pra a do professor (é um login de verdade) — por isso o botão
// abre numa aba nova, e fica a cargo do admin logar de novo (ou usar uma
// aba anônima em paralelo) pra continuar como admin global.
export async function acessarPortalProfessorAction(
  professorId: string
): Promise<{ success: boolean; url?: string; message?: string }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };
  if (!(await checkIsStaff(supabase, user.id))) {
    return { success: false, message: "Acesso restrito à secretaria." };
  }

  const admin = createAdminClient();
  const { data: professor } = await admin
    .from("professores")
    .select("email, user_id")
    .eq("id", professorId)
    .maybeSingle();

  if (!professor?.user_id) {
    return { success: false, message: "Este professor ainda não tem acesso criado (convite pendente)." };
  }
  if (!professor.email) {
    return { success: false, message: "Este professor não tem e-mail de login cadastrado." };
  }

  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: professor.email,
    options: { redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/professor` },
  });

  if (error || !data?.properties?.action_link) {
    console.error("[configuracoes/actions] acessarPortalProfessorAction", error);
    return { success: false, message: "Erro ao gerar o link de acesso." };
  }

  return { success: true, url: data.properties.action_link };
}

// ── Senha provisória e link de acesso (26/11/2026, pedido do Joaquim) ──────
// Caso Ademir Mendes: o link de e-mail falhava e o operador ficava sem entrar.
// Duas saídas, só para GLOBAL_ADMIN, nunca para a própria conta:
//   1) definirSenhaProvisoriaUsuarioAction: define uma senha provisória na hora
//      e marca must_change_password; no primeiro login o middleware leva a
//      pessoa para /trocar-senha, onde ela cria a senha definitiva.
//   2) gerarLinkAcessoUsuarioAction: gera um link novo de criação de senha,
//      mostrado ao admin para copiar e enviar (WhatsApp etc.), sem depender de
//      e-mail nem do modelo de e-mail do Supabase.
// A senha provisória é devolvida UMA vez ao admin e não é gravada em log.

function gerarSenhaProvisoria(): string {
  const maiusculas = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const minusculas = "abcdefghijkmnpqrstuvwxyz";
  const numeros = "23456789";
  const todos = maiusculas + minusculas + numeros;
  const pick = (s: string) => s[randomInt(s.length)];
  const chars = [pick(maiusculas), pick(minusculas), pick(numeros)];
  while (chars.length < 10) chars.push(pick(todos));
  // embaralha (Fisher-Yates) para a ordem das 3 classes não ser previsível
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}

async function exigirGlobalAdminParaOutroUsuario(
  userId: string
): Promise<{ ok: true; adminUserId: string } | { ok: false; message: string }> {
  if (!userId) return { ok: false, message: "Usuário inválido." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Não autenticado." };
  if (userId === user.id) {
    return { ok: false, message: "Você não pode alterar a própria senha por aqui." };
  }
  const { data: meuPerfil } = await supabase
    .from("profiles")
    .select("system_role")
    .eq("id", user.id)
    .single();
  if (meuPerfil?.system_role !== "GLOBAL_ADMIN") {
    return { ok: false, message: "Apenas GLOBAL_ADMIN pode gerar senha ou link de outros operadores." };
  }
  return { ok: true, adminUserId: user.id };
}

export async function definirSenhaProvisoriaUsuarioAction(
  userId: string
): Promise<{ success: boolean; senha?: string; message?: string }> {
  const check = await exigirGlobalAdminParaOutroUsuario(userId);
  if (!check.ok) return { success: false, message: check.message };

  const admin = createAdminClient();
  const senha = gerarSenhaProvisoria();

  const { error: authError } = await admin.auth.admin.updateUserById(userId, {
    password: senha,
    email_confirm: true,
  });
  if (authError) {
    console.error("[configuracoes/actions] definirSenhaProvisoriaUsuarioAction", authError.message);
    return { success: false, message: "Não foi possível definir a senha: " + traduzirErro(authError.message) };
  }

  const { error: profileError } = await admin
    .from("profiles")
    .update({ must_change_password: true })
    .eq("id", userId);
  if (profileError) {
    console.error("[configuracoes/actions] definirSenhaProvisoriaUsuarioAction profiles", profileError.message);
    return {
      success: false,
      message:
        "A senha foi definida, mas não consegui exigir a troca no primeiro acesso. Tente de novo antes de enviar a senha.",
    };
  }

  await registrarAuditoria(admin, {
    ator: { userId: check.adminUserId },
    papel: "ADMIN_GLOBAL",
    acao: "DEFINIR_SENHA_PROVISORIA",
    entidade: "profiles",
    entidadeId: userId,
    detalhe: {},
  });

  return { success: true, senha };
}

export async function gerarLinkAcessoUsuarioAction(
  userId: string
): Promise<{ success: boolean; url?: string; message?: string }> {
  const check = await exigirGlobalAdminParaOutroUsuario(userId);
  if (!check.ok) return { success: false, message: check.message };

  const admin = createAdminClient();
  const { data: perfil } = await admin.from("profiles").select("email").eq("id", userId).maybeSingle();
  if (!perfil?.email) return { success: false, message: "Este usuário não tem e-mail cadastrado." };

  const { data, error } = await admin.auth.admin.generateLink({
    type: "recovery",
    email: perfil.email,
  });
  const tokenHash = data?.properties?.hashed_token;
  if (error || !tokenHash) {
    console.error("[configuracoes/actions] gerarLinkAcessoUsuarioAction", error?.message);
    return { success: false, message: "Não foi possível gerar o link de acesso." };
  }

  await registrarAuditoria(admin, {
    ator: { userId: check.adminUserId },
    papel: "ADMIN_GLOBAL",
    acao: "GERAR_LINK_ACESSO",
    entidade: "profiles",
    entidadeId: userId,
    detalhe: {},
  });

  // Link próprio do app (token_hash + type): o /auth/callback mostra o botão
  // "Continuar" e só consome o token no clique; leva para /definir-senha.
  const url = `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback?next=/definir-senha&token_hash=${encodeURIComponent(tokenHash)}&type=recovery`;
  return { success: true, url };
}

// ── "Entrar como" (09/12/2026, pedido do Joaquim) ───────────────────────────
// Só o GLOBAL_ADMIN, nunca na própria conta. Gera um link de entrada (magic link)
// com a SESSÃO REAL da pessoa — mesmo mecanismo de acessarPortalProfessorAction —,
// sem mexer na senha dela, e abre direto na área certa: secretaria (nível 1-3),
// admin (nível 0), professor ativo ou portal do aluno. Entrar substitui a sessão do
// navegador: o admin deve abrir o link numa janela anônima. Fica registrado na auditoria.
export async function entrarComoUsuarioAction(
  userId: string
): Promise<{ success: boolean; url?: string; destino?: string; message?: string }> {
  if (!userId) return { success: false, message: "Usuário inválido." };
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { success: false, message: "Não autenticado." };
  if (userId === user.id) return { success: false, message: "Você já está logado nesta conta." };
  const { data: meuPerfil } = await supabase
    .from("profiles")
    .select("system_role")
    .eq("id", user.id)
    .single();
  if (meuPerfil?.system_role !== "GLOBAL_ADMIN") {
    return { success: false, message: "Apenas GLOBAL_ADMIN pode entrar como outro usuário." };
  }

  const admin = createAdminClient();
  const { data: alvo } = await admin.from("profiles").select("email, full_name").eq("id", userId).maybeSingle();
  if (!alvo?.email) return { success: false, message: "Este usuário não tem e-mail de login cadastrado." };

  // Conta bloqueada não entra nem por link: avisa em vez de gerar um link que falharia.
  const { data: contaAuth } = await admin.auth.admin.getUserById(userId);
  const bloqueadoAte = contaAuth?.user?.banned_until;
  if (bloqueadoAte && new Date(bloqueadoAte).getTime() > Date.now()) {
    return { success: false, message: "Esta conta está BLOQUEADA no login. Libere o bloqueio antes de entrar como ela." };
  }

  // Destino por papel: o mais "alto" primeiro.
  const [{ data: papeis }, { data: prof }] = await Promise.all([
    admin.from("admin_roles").select("level").eq("user_id", userId),
    admin.from("professores").select("id").eq("user_id", userId).eq("ativo", true).limit(1).maybeSingle(),
  ]);
  const niveis = ((papeis ?? []) as { level: number }[]).map((p) => p.level);
  let destino = "/portal";
  if (niveis.includes(0)) destino = "/admin";
  else if (niveis.some((n) => n >= 1 && n <= 3)) destino = "/secretaria";
  else if (prof) destino = "/professor";

  const { data, error } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email: alvo.email,
    options: { redirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/auth/callback?next=${destino}` },
  });
  if (error || !data?.properties?.action_link) {
    console.error("[configuracoes/actions] entrarComoUsuarioAction", error?.message);
    return { success: false, message: "Não foi possível gerar o link de entrada." };
  }

  await registrarAuditoria(admin, {
    ator: { userId: user.id },
    papel: "ADMIN_GLOBAL",
    acao: "ENTRAR_COMO_USUARIO",
    entidade: "profiles",
    entidadeId: userId,
    detalhe: { email: alvo.email, destino },
  });

  return { success: true, url: data.properties.action_link, destino };
}
