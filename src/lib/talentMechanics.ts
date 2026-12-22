// Regras compartilhadas entre o editor de talentos, o Resumo da Ficha e a exportação para o Foundry.
import { supabase } from './supabase'

export type EffectRecord = {
  name: string
  effect_type: string
  display_section: string
  summary_description: string
  description: string | null
  parameters: Record<string, any>
  scaling: Record<string, any> | null
  stacking_rule: string
}
export type ActivityRecord = { id?: string; name: string; activity_data: Record<string, any> }
export type TalentMechanics = { effects: EffectRecord[]; activities: ActivityRecord[] }

/* ---------- Fórmulas ---------- */

// Termos em português aceitos no editor → dados de rolagem do D&D 5e.
const formulaTerms: [RegExp, string][] = [
  [/\bb[oô]nus de profici[eê]ncia\b|\bprofici[eê]ncia\b|(?<![@\w.])prof\b/gi, '@prof'],
  [/\bn[ií]vel d[eo] personagem\b/gi, '@details.level'],
  [/(?<![@\w])n[ií]vel do talento\b|(?<![@\w])n[ií]vel\b/gi, '@nivel'],
  [/\bfor[cç]a\b/gi, '@abilities.str.mod'], [/\bdestreza\b/gi, '@abilities.dex.mod'],
  [/\bconstitui[cç][aã]o\b/gi, '@abilities.con.mod'], [/\bintelig[eê]ncia\b/gi, '@abilities.int.mod'],
  [/\bsabedoria\b/gi, '@abilities.wis.mod'], [/\bcarisma\b/gi, '@abilities.cha.mod'],
  [/(?<![@\w.])modificador\b|(?<![@\w.])mod\b/gi, '@mod'],
]
const knownData = /^@(prof|mod|nivel|details\.level|abilities\.(str|dex|con|int|wis|cha)\.(mod|value|dc)|skills\.[a-z]{3}\.total|attributes\.[a-z.]+)$/

export function translateFormula(formula: string): string {
  return formulaTerms.reduce((text, [pattern, value]) => text.replace(pattern, value), formula.trim())
}

/** Mensagem de erro quando o Foundry não conseguiria rolar a fórmula; null quando ela é válida. */
export function formulaError(formula: string): string | null {
  const text = translateFormula(formula)
  if (!text) return null
  for (const term of text.match(/@[\w.]+/g) ?? []) if (!knownData.test(term)) return `O termo "${term}" não existe na ficha.`
  const rest = text.replace(/@[\w.]+/g, '1').replace(/\b(min|max|floor|ceil|round)\b/g, '')
  const stray = rest.replace(/(?<=\d|\)|^|[\s(+*/,-])d(?=\d)/gi, '').match(/[^\d\s+\-*/().,]+/)
  if (stray) return `Não entendi "${stray[0]}". Use dados (2d6), números, "proficiência", "nível" ou o nome de um atributo.`
  if ((text.match(/\(/g) ?? []).length !== (text.match(/\)/g) ?? []).length) return 'Falta fechar ou abrir um parêntese.'
  return null
}

// Resolve contas só com números ("2*3", "1+2"), sem executar código.
function arithmetic(text: string): string {
  const clean = text.replace(/\s/g, '')
  if (!/^\d+(\.\d+)?([+*-]\d+(\.\d+)?)+$/.test(clean)) return text
  const total = (clean.match(/[+-]?[^+-]+/g) ?? []).reduce((sum, term) => {
    const sign = term.startsWith('-') ? -1 : 1
    return sum + sign * term.replace(/^[+-]/, '').split('*').reduce((product, factor) => product * Number(factor), 1)
  }, 0)
  return String(Number(total.toFixed(2)))
}

/** Troca "nível" pelo nível adquirido: "(1+nível)d6" no nível 2 vira "3d6". */
export function resolveFormula(formula: unknown, level: number): string {
  let text = translateFormula(String(formula ?? '')).replace(/@nivel\b/g, String(level))
  text = text.replace(/(^|[\s+*(,-])\(([\d\s.+*-]+)\)/g, (_match, before: string, inner: string) => before + arithmetic(inner))
  return arithmetic(text)
}

/** Atividade pronta para exibir ou exportar, com tudo calculado para o nível atual do talento. */
export function resolveActivity(data: Record<string, any>, level: number): Record<string, any> {
  const next = structuredClone(data ?? {})
  for (const key of ['damage', 'healing', 'roll']) if (next[key]?.formula) next[key].formula = resolveFormula(next[key].formula, level)
  if (typeof next.range?.value === 'string') next.range.value = Number(resolveFormula(next.range.value, level))
  if (typeof next.target?.value === 'string') next.target.value = Number(resolveFormula(next.target.value, level))
  if (next.uses?.maxFormula) next.uses.maxFormula = resolveFormula(next.uses.maxFormula, level)
  if (next.applies) next.applies = next.applies.filter((entry: any) => level >= Number(entry.minLevel ?? 1))
  return next
}

/** Valor numérico de um benefício; null quando é texto ou depende da ficha do Foundry. */
export function effectAmount(effect: { parameters?: any; scaling?: any }, talentLevel: number, characterLevel?: number | null): number | null {
  const formula = String(effect.parameters?.formula ?? '')
  if (formula) {
    const cap = translateFormula(formula).match(/^min\(\s*@details\.level\s*,\s*(\d+)\s*\)$/)
    if (cap && characterLevel) return Math.min(characterLevel, Number(cap[1]))
    const value = Number(resolveFormula(formula, talentLevel))
    return Number.isFinite(value) ? value : null
  }
  const raw = effect.parameters?.value
  if (raw === undefined || raw === null || raw === '') return null
  const base = Number(raw)
  if (!Number.isFinite(base)) return null
  const perLevel = Number(effect.scaling?.value_per_level)
  return effect.scaling?.basis === 'acquired_levels' && Number.isFinite(perLevel) ? base + perLevel * Math.max(0, talentLevel - 1) : base
}

/* ---------- Gravação ---------- */

export async function saveTalentMechanics(talentId: string, mechanics: TalentMechanics): Promise<void> {
  if (!supabase) throw new Error('Supabase não está configurado.')
  const client = supabase
  const { data: owner, error: ownerError } = await client.from('compendium_effect_owners').select('id').eq('talent_id', talentId).maybeSingle()
  if (ownerError) throw ownerError
  let ownerId = owner?.id
  if (!ownerId && mechanics.effects.length) {
    const { data, error } = await client.from('compendium_effect_owners').insert({ talent_id: talentId }).select('id').single()
    if (error) throw error
    ownerId = data.id
  }
  if (ownerId) {
    const { data: previous, error: readError } = await client.from('compendium_effects').select('*').eq('owner_id', ownerId)
    if (readError) throw readError
    const { error: deleteError } = await client.from('compendium_effects').delete().eq('owner_id', ownerId)
    if (deleteError) throw deleteError
    if (mechanics.effects.length) {
      const { error } = await client.from('compendium_effects').insert(mechanics.effects.map((effect, index) => ({
        ...effect, owner_id: ownerId, formula: null, sort_order: index, is_enabled: true,
      })))
      if (error) {
        // O banco recusou a versão nova: devolve os benefícios que já existiam.
        if (previous?.length) {
          const { error: restoreError } = await client.from('compendium_effects').insert(previous)
          if (restoreError) throw new Error(`${error.message}. Os benefícios anteriores também não puderam ser devolvidos: restaure o último backup.`)
        }
        throw error
      }
    }
  }
  // Grava antes de apagar: se falhar, as atividades anteriores continuam no banco.
  const rows = mechanics.activities.map((activity, index) => ({
    id: activity.id ?? crypto.randomUUID(), talent_id: talentId, name: activity.name,
    activity_data: activity.activity_data, sort_order: index, is_enabled: true,
  }))
  if (rows.length) {
    const { error } = await client.from('compendium_talent_activities').upsert(rows, { onConflict: 'id' })
    if (error) throw error
  }
  let removal = client.from('compendium_talent_activities').delete().eq('talent_id', talentId)
  if (rows.length) removal = removal.not('id', 'in', `(${rows.map(row => row.id).join(',')})`)
  const { error: removalError } = await removal
  if (removalError) throw removalError
}

/* ---------- Exportação ---------- */

const limitedUse = /uma vez por descanso (longo|curto)/i

export async function buildFoundryPayload() {
  if (!supabase) throw new Error('A conexão com o Compêndio não está configurada.')
  const client = supabase
  const [talentResult, progressResult, effectResult, activityResult, apexResult] = await Promise.all([
    client.from('talents_player_safe').select('id, tree_key, name, icon_url, description, max_level, points_per_level, is_supreme'),
    client.from('talent_progress_safe').select('talent_id, points'),
    client.from('compendium_effects_player_safe').select('*'),
    client.from('compendium_talent_activities').select('id,talent_id,name,activity_data,sort_order').eq('is_enabled', true).order('sort_order'),
    client.from('talent_tree_apices_safe_v2').select('tree_key, current_points, is_unlocked'),
  ])
  const failure = talentResult.error ?? progressResult.error ?? effectResult.error ?? activityResult.error ?? apexResult.error
  if (failure) throw failure

  const progress = new Map((progressResult.data ?? []).map((row: any) => [String(row.talent_id), Number(row.points ?? 0)]))
  const group = (rows: any[]) => rows.reduce((map: Map<string, any[]>, row) => {
    const key = String(row.talent_id)
    return map.set(key, [...(map.get(key) ?? []), row])
  }, new Map<string, any[]>())
  const effects = group((effectResult.data ?? []).filter((row: any) => row.source_type === 'talent' && row.talent_id))
  const activities = group(activityResult.data ?? [])

  const talents: any[] = (talentResult.data ?? [])
    .filter((talent: any) => !talent.is_supreme && Number(progress.get(String(talent.id)) ?? 0) > 0)
    .map((talent: any) => {
      const id = String(talent.id)
      const level = Number(progress.get(id) ?? 0)
      return {
        id, name: String(talent.name), tree: String(talent.tree_key), level,
        maxLevel: Number(talent.max_level ?? 0), pointsPerLevel: Number(talent.points_per_level ?? 1),
        image: talent.icon_url ?? null, description: talent.description ?? '',
        activities: (activities.get(id) ?? []).map(row => ({ ...resolveActivity(row.activity_data, level), id: String(row.id), name: String(row.name) })),
        effects: (effects.get(id) ?? []).map(effect => ({
          id: String(effect.effect_id ?? effect.id), name: String(effect.effect_name ?? effect.name ?? talent.name),
          type: String(effect.effect_type), section: String(effect.display_section),
          summary: String(effect.summary_description ?? ''), description: effect.description ?? null,
          parameters: effect.parameters?.formula
            ? { ...effect.parameters, formula: resolveFormula(effect.parameters.formula, level) } : effect.parameters ?? {},
          scaling: effect.scaling ?? null, stackingRule: effect.stacking_rule ?? 'independent',
          activation: effect.activation_definition ?? null, trigger: effect.trigger_definition ?? null,
          frequency: effect.frequency_definition ?? null, duration: effect.duration_definition ?? null,
          target: effect.target_definition ?? null, condition: effect.condition_definition ?? null,
        })),
      }
    })

  // Ápices conquistados: ficam em tabela própria e antes nunca chegavam ao Foundry.
  const reached = (apexResult.data ?? []).filter((apex: any) => apex.is_unlocked && Number(apex.current_points) > 0)
  for (const row of reached) {
    const { data, error } = await client.rpc('get_talent_tree_apex_for_player', { p_tree_key: row.tree_key })
    if (error) throw error
    const apex: any = Array.isArray(data) ? data[0] : data
    if (!apex?.name || apex.is_hidden) continue
    const id = `apex-${row.tree_key}`
    const rest = String(apex.description ?? '').match(limitedUse)?.[1]?.toLowerCase()
    talents.push({
      id, name: String(apex.name), tree: String(row.tree_key), level: 1, maxLevel: 1, pointsPerLevel: 1,
      image: apex.icon_url ?? null, description: apex.description ?? '', effects: [],
      activities: rest ? [{
        id: `apex${row.tree_key}`, name: String(apex.name), type: 'utility', activation: { type: 'special', cost: 1 },
        uses: { limited: true, max: 1, recharge: rest === 'longo' ? 'longRest' : 'shortRest' },
      }] : [],
    })
  }

  return {
    schemaVersion: 1, source: 'raziel', exportedAt: new Date().toISOString(), completeSnapshot: true,
    character: { name: 'Novrik', actorUuid: 'Actor.3lDZrLkfuk0vOw5e' },
    system: { foundry: '14', gameSystem: 'dnd5e', gameSystemVersion: '5.3.3' }, talents,
  }
}
