import { useState } from 'react'
import { FileUp } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { saveTalentMechanics, type ActivityRecord, type EffectRecord } from '../lib/talentMechanics'

type CatalogTalent = { name: string; aliases?: string[]; effects: EffectRecord[]; activities: ActivityRecord[] }
type Row = { id: string; name: string; current: number; mechanics: CatalogTalent; selected: boolean; status: 'pending' | 'saved' | 'error'; message?: string }

const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/** Preenche benefícios e atividades de vários talentos a partir de um arquivo guardado pelo mestre. */
export default function MechanicsImport() {
  const [rows, setRows] = useState<Row[]>([])
  const [missing, setMissing] = useState<string[]>([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function readFile(file: File) {
    setError(''); setMessage(''); setRows([]); setMissing([]); setBusy(true)
    try {
      if (!supabase) throw new Error('Supabase não está configurado.')
      const catalog = JSON.parse(await file.text())
      if (catalog?.source !== 'raziel-mecanicas' || !Array.isArray(catalog.talents)) throw new Error('Este arquivo não é um catálogo de mecânicas do Raziel.')
      const [talents, owners, effects, activities] = await Promise.all([
        supabase.from('talents').select('id,name,is_supreme'),
        supabase.from('compendium_effect_owners').select('id,talent_id'),
        supabase.from('compendium_effects').select('owner_id'),
        supabase.from('compendium_talent_activities').select('talent_id'),
      ])
      const failure = talents.error ?? owners.error ?? effects.error ?? activities.error
      if (failure) throw failure
      const talentByOwner = new Map((owners.data ?? []).map(row => [row.id, String(row.talent_id)]))
      const count = new Map<string, number>()
      const add = (id?: string) => id && count.set(id, (count.get(id) ?? 0) + 1)
      effects.data?.forEach(row => add(talentByOwner.get(row.owner_id)))
      activities.data?.forEach(row => add(String(row.talent_id)))
      const byName = new Map((talents.data ?? []).filter(talent => !talent.is_supreme).map(talent => [normalize(talent.name), talent]))
      const found: Row[] = [], absent: string[] = []
      for (const mechanics of catalog.talents as CatalogTalent[]) {
        const talent = [mechanics.name, ...(mechanics.aliases ?? [])].map(name => byName.get(normalize(name))).find(Boolean)
        if (!talent) { absent.push(mechanics.name); continue }
        const current = count.get(String(talent.id)) ?? 0
        found.push({ id: String(talent.id), name: talent.name, current, mechanics, selected: true, status: 'pending' })
      }
      setRows(found); setMissing(absent)
      if (!found.length) setError('Nenhum talento do arquivo foi encontrado no Compêndio.')
    } catch (err: any) {
      setError(err?.message ?? 'Não foi possível ler o arquivo.')
    } finally { setBusy(false) }
  }

  async function apply() {
    setBusy(true); setError(''); setMessage('')
    let saved = 0, failed = 0
    for (const row of rows.filter(item => item.selected && item.status !== 'saved')) {
      let update: Partial<Row> = { status: 'saved', message: undefined }
      try {
        await saveTalentMechanics(row.id, row.mechanics)
        saved++
      } catch (err: any) {
        failed++
        update = { status: 'error', message: err?.message ?? 'Falha ao gravar.' }
      }
      setRows(current => current.map(item => item.id === row.id ? { ...item, ...update } : item))
    }
    if (failed) setError(`${failed} talento(s) não foram gravados. O motivo aparece na lista.`)
    if (saved) setMessage(`${saved} talento(s) atualizados. Agora use "Sincronizar com Foundry" no Resumo.`)
    setBusy(false)
  }

  const pending = rows.filter(row => row.selected && row.status !== 'saved')
  const replaced = pending.filter(row => row.current > 0).length
  return <details className="mechanics-import">
    <summary>Preencher mecânicas em lote</summary>
    <p>Carregue o arquivo de mecânicas para cadastrar os benefícios e as atividades de vários talentos de uma vez. Nome, descrição, nível e pré-requisitos dos talentos não mudam. Exporte um backup antes de aplicar.</p>
    <div className="mechanics-import-actions">
      <label className="talent-secondary-button"><FileUp size={15}/> Escolher arquivo<input type="file" accept="application/json,.json" hidden disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) void readFile(file) }}/></label>
      {rows.length > 0 && <button type="button" className="talent-primary-button" disabled={busy || !pending.length} onClick={() => void apply()}>{busy ? 'Gravando…' : `Aplicar em ${pending.length} talento(s)`}</button>}
    </div>
    {error && <div className="talent-feedback error" role="alert">{error}</div>}
    {message && <div className="talent-feedback success" role="status">{message}</div>}
    {replaced > 0 && <p>{replaced} talento(s) selecionado(s) já têm mecânica cadastrada, que será <strong>substituída</strong>. Desmarque os que você quer manter.</p>}
    {rows.length > 0 && <ul className="mechanics-import-list">{rows.map(row => <li key={row.id}><label>
      <input type="checkbox" checked={row.selected} disabled={busy || row.status === 'saved'} onChange={event => setRows(current => current.map(item => item.id === row.id ? { ...item, selected: event.target.checked } : item))}/>
      <span>{row.name}{row.message && <><br/><small>{row.message}</small></>}</span>
      <small>{row.status === 'saved' ? 'Gravado' : row.status === 'error' ? 'Falhou' : `${row.mechanics.effects.length} benefício(s) · ${row.mechanics.activities.length} atividade(s)${row.current ? ' · substitui o atual' : ''}`}</small>
    </label></li>)}</ul>}
    {missing.length > 0 && <p>Não encontrados no Compêndio: {missing.join(', ')}.</p>}
  </details>
}
