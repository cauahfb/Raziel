import { forwardRef, useEffect, useImperativeHandle, useState } from 'react'
import { Plus, Trash2, ChevronDown, ChevronUp, Sparkles } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { formulaError, saveTalentMechanics, translateFormula } from '../lib/talentMechanics'

// Aceita vírgula ou ponto como separador decimal (ex.: 1,5 m).
function parseLocalizedNumber(value: string): number {
  return Number(value.trim().replace(',', '.'))
}
function isValidLocalizedNumber(value: string): boolean {
  return value.trim() !== '' && Number.isFinite(parseLocalizedNumber(value))
}

export type TalentEffectsEditorHandle = { save: (talentId: string) => Promise<void> }

type Group = 'combat' | 'vitality' | 'defense' | 'movement' | 'special'
type Draft = {
  id?: string
  group: Group
  name: string
  target: string
  amount: string
  unit: string
  description: string
  details: string
  scales: boolean
  perLevel: string
  stacking: string
  formula: string
  abilities: string[]
  movementMode: string
  modifier: string
  conditions: string[]
  raw: Record<string,any>
  expanded: boolean
}

const groups: { value: Group; label: string; help: string }[] = [
  { value:'combat', label:'Bônus e atributos', help:'CA, percepção, ataques, testes e outros bônus.' },
  { value:'vitality', label:'Vida e recuperação', help:'PV máximos, cura e regeneração.' },
  { value:'defense', label:'Defesas e resistências', help:'Resistência a dano, imunidades e condições.' },
  { value:'movement', label:'Deslocamento e sentidos', help:'Caminhada, voo, escalada, natação, teleporte e sentidos especiais.' },
  { value:'special', label:'Habilidade especial', help:'Capacidades que precisam de uma descrição própria.' },
]

const targets: Record<Group,{value:string;label:string;unit:string;effectType:string;section:string}[]> = {
  combat: [
    {value:'armor_class',label:'Classe de Armadura (CA)',unit:'pontos',effectType:'numeric_bonus',section:'combat'},
    {value:'perception',label:'Percepção',unit:'pontos',effectType:'numeric_bonus',section:'sense'},
    {value:'initiative',label:'Iniciativa',unit:'pontos',effectType:'numeric_bonus',section:'combat'},
    {value:'attack_roll',label:'Jogadas de ataque (todas)',unit:'pontos',effectType:'numeric_bonus',section:'attack'},
    {value:'weapon_attack_roll',label:'Jogadas de ataque físico (corpo a corpo e à distância)',unit:'pontos',effectType:'numeric_bonus',section:'attack'},
    {value:'spell_attack_roll',label:'Jogadas de ataque mágico',unit:'pontos',effectType:'numeric_bonus',section:'magic'},
    {value:'damage_roll',label:'Rolagens de dano (todas)',unit:'pontos',effectType:'numeric_bonus',section:'attack'},
    {value:'weapon_damage_roll',label:'Dano de ataques físicos',unit:'pontos',effectType:'numeric_bonus',section:'attack'},
    {value:'spell_damage_roll',label:'Dano de ataques mágicos',unit:'pontos',effectType:'numeric_bonus',section:'magic'},
    {value:'saving_throws',label:'Testes de resistência',unit:'pontos',effectType:'numeric_bonus',section:'combat'},
    {value:'ability_checks',label:'Testes de atributo',unit:'pontos',effectType:'numeric_bonus',section:'mind'},
    {value:'spell_save_dc',label:'CD de magia',unit:'pontos',effectType:'numeric_bonus',section:'magic'},
    {value:'passive_perception',label:'Percepção passiva',unit:'pontos',effectType:'numeric_bonus',section:'sense'},
    {value:'skill_check',label:'Testes de perícia (todas)',unit:'pontos',effectType:'numeric_bonus',section:'mind'},
    {value:'concentration_save',label:'Testes para manter concentração',unit:'pontos',effectType:'numeric_bonus',section:'mind'},
    {value:'concentration_advantage',label:'Vantagem para manter concentração',unit:'',effectType:'advantage',section:'magic'},
    {value:'death_save',label:'Testes contra a morte',unit:'pontos',effectType:'numeric_bonus',section:'special_abilities'},
    {value:'death_save_advantage',label:'Vantagem nos testes contra a morte',unit:'',effectType:'advantage',section:'special_abilities'},
  ],
  vitality: [
    {value:'maximum_hit_points',label:'Pontos de vida máximos',unit:'PV',effectType:'numeric_bonus',section:'vitality'},
    {value:'hit_points',label:'Recuperação de pontos de vida',unit:'PV',effectType:'recovery',section:'vitality'},
    {value:'temporary_hit_points',label:'Pontos de vida temporários',unit:'PV',effectType:'recovery',section:'vitality'},
    {value:'regeneration',label:'Regeneração de vida',unit:'PV por turno',effectType:'regeneration',section:'vitality'},
  ],
  defense: [
    ...['acid','cold','fire','force','lightning','necrotic','poison','psychic','radiant','thunder','bludgeoning','piercing','slashing'].map(v=>({value:v,label:({acid:'Ácido',cold:'Frio',fire:'Fogo',force:'Energia',lightning:'Elétrico',necrotic:'Necrótico',poison:'Veneno',psychic:'Psíquico',radiant:'Radiante',thunder:'Trovejante',bludgeoning:'Contundente',piercing:'Perfurante',slashing:'Cortante'} as Record<string,string>)[v],unit:'',effectType:'resistance',section:'resistance'})),
    {value:'conditions',label:'Condições',unit:'',effectType:'condition_modifier',section:'resistance'},
  ],
  movement: [
    {value:'walking_speed',label:'Deslocamento terrestre',unit:'m',effectType:'movement',section:'displacement'},
    {value:'flying_speed',label:'Deslocamento de voo',unit:'m',effectType:'movement',section:'displacement'},
    {value:'climbing_speed',label:'Deslocamento de escalada',unit:'m',effectType:'movement',section:'displacement'},
    {value:'swimming_speed',label:'Deslocamento de natação',unit:'m',effectType:'movement',section:'displacement'},
    {value:'burrowing_speed',label:'Deslocamento de escavação',unit:'m',effectType:'movement',section:'displacement'},
    {value:'gliding_speed',label:'Deslocamento de planagem',unit:'m',effectType:'movement',section:'displacement'},
    {value:'teleport_distance',label:'Distância de teleporte',unit:'m',effectType:'movement',section:'displacement'},
    {value:'darkvision',label:'Visão no escuro',unit:'m',effectType:'sense',section:'sense'},
    {value:'blindsight',label:'Percepção às cegas',unit:'m',effectType:'sense',section:'sense'},
    {value:'truesight',label:'Visão verdadeira',unit:'m',effectType:'sense',section:'sense'},
    {value:'tremorsense',label:'Sentido sísmico',unit:'m',effectType:'sense',section:'sense'},
    {value:'telepathy',label:'Telepatia',unit:'m',effectType:'special_ability',section:'mind'},
  ],
  special: [
    {value:'special_ability',label:'Capacidade especial',unit:'',effectType:'special_ability',section:'special_abilities'},
    {value:'advantage',label:'Vantagem em uma situação',unit:'',effectType:'advantage',section:'special_abilities'},
    {value:'disadvantage',label:'Desvantagem imposta a um alvo',unit:'',effectType:'disadvantage',section:'special_abilities'},
    {value:'damage_modifier',label:'Modificação de dano',unit:'pontos',effectType:'damage_modifier',section:'attack'},
    {value:'rule_suppression',label:'Anulação de uma regra',unit:'',effectType:'rule_suppression',section:'special_abilities'},
    {value:'conditional',label:'Efeito condicional',unit:'',effectType:'conditional',section:'special_abilities'},
  ],
}

type ActivityType = 'attack' | 'save' | 'damage' | 'heal' | 'utility'
type ActivityDraft = {
  id?: string
  name: string
  type: ActivityType
  activationType: string
  activationCost: string
  rangeValue: string
  rangeUnit: string
  targetType: string
  targetValue: string
  targetUnits: string
  saveAbility: string
  saveDcType: string
  saveDcValue: string
  attackType: string
  attackAbility: string
  damageFormula: string
  damageType: string
  damageTypes: string[]
  healType: string
  rangeLong: string
  attackRange: string
  targetWidth: string
  targets: string
  condition: string
  rollFormula: string
  rollName: string
  usesScope: string
  appliesConditions: string[]
  appliesDuration: string
  appliesUnits: string
  appliesMinLevel: string
  raw: Record<string,any>
  halfOnSuccess: boolean
  description: string
  usesLimited: boolean
  usesMax: string
  recharge: 'shortRest' | 'longRest' | 'dawn' | 'turnStart' | 'special'
  rechargeSpecial: string
  expanded: boolean
}
const activityTypes: {value:ActivityType;label:string}[] = [
  {value:'attack',label:'Ataque'}, {value:'save',label:'Salvaguarda'},
  {value:'damage',label:'Dano direto'}, {value:'heal',label:'Cura'}, {value:'utility',label:'Utilidade'}
]
const areaTypes = [
  {value:'sphere',label:'Esfera'}, {value:'cone',label:'Cone'}, {value:'line',label:'Linha'},
  {value:'cube',label:'Cubo'}, {value:'cylinder',label:'Cilindro'}
]
const damageTypes = [
  ['acid','Ácido'],['cold','Frio'],['fire','Fogo'],['force','Energia'],['lightning','Elétrico'],
  ['necrotic','Necrótico'],['poison','Veneno'],['psychic','Psíquico'],['radiant','Radiante'],
  ['thunder','Trovejante'],['bludgeoning','Contundente'],['piercing','Perfurante'],['slashing','Cortante']
]
const conditionOptions = [
  ['frightened','Amedrontado'],['grappled','Agarrado'],['stunned','Atordoado'],['prone','Caído'],['blinded','Cego'],['charmed','Enfeitiçado'],
  ['poisoned','Envenenado'],['exhaustion','Exausto'],['restrained','Impedido'],['incapacitated','Incapacitado'],['unconscious','Inconsciente'],
  ['invisible','Invisível'],['paralyzed','Paralisado'],['petrified','Petrificado'],['deafened','Surdo'],['diseased','Doente']
]
const abilityOptions = [['str','Força'],['dex','Destreza'],['con','Constituição'],['int','Inteligência'],['wis','Sabedoria'],['cha','Carisma']]
const activationOptions = [
  ['action','Ação'],['bonus','Ação bônus'],['reaction','Reação'],['turnStart','Início do turno'],['turnEnd','Fim do turno'],['encounter','Início do combate'],
  ['shortRest','Fim do descanso curto'],['longRest','Fim do descanso longo'],['minute','Minuto'],['hour','Hora'],['special','Especial (ao acertar, ao sofrer dano…)']
]
const resistanceOptions = [['resistance','Resistência (metade do dano)'],['immunity','Imunidade'],['vulnerability','Vulnerabilidade']]

function CheckList({options,value,onChange}:{options:string[][];value:string[];onChange:(next:string[])=>void}){
  return <div className="raziel-check-list">{options.map(([key,label])=><label className="raziel-effect-check" key={key}><input type="checkbox" checked={value.includes(key)} onChange={e=>onChange(e.target.checked?[...value,key]:value.filter(x=>x!==key))}/> {label}</label>)}</div>
}

const makeActivity = (): ActivityDraft => ({
  id:crypto.randomUUID(), name:'', type:'save', activationType:'action', activationCost:'1',
  rangeValue:'', rangeUnit:'m', targetType:'sphere', targetValue:'', targetUnits:'m',
  saveAbility:'dex', saveDcType:'talent', saveDcValue:'', attackType:'weapon', attackAbility:'best',
  damageFormula:'', damageType:'fire', halfOnSuccess:true, description:'',
  damageTypes:[], healType:'healing', rangeLong:'', attackRange:'melee', targetWidth:'', targets:'', condition:'',
  rollFormula:'', rollName:'', usesScope:'activity', appliesConditions:[], appliesDuration:'', appliesUnits:'rounds', appliesMinLevel:'1', raw:{},
  usesLimited:false, usesMax:'1', recharge:'longRest', rechargeSpecial:'', expanded:true
})
function parseActivity(row:any): ActivityDraft {
  const d=row.activity_data??{}
  return {
    id:row.id, name:row.name??'', type:d.type??'utility',
    activationType:d.activation?.type??'action', activationCost:String(d.activation?.cost??1),
    rangeValue:d.range?.value==null?'':String(d.range.value), rangeUnit:d.range?.unit??'m',
    targetType:d.target?.type??'sphere', targetValue:d.target?.value==null?'':String(d.target.value),
    targetUnits:d.target?.units??'m', saveAbility:Array.isArray(d.save?.ability)?d.save.ability.join('/'):d.save?.ability??'dex',
    saveDcType:d.save?.dc?.type??'ability', saveDcValue:d.save?.dc?.value==null?'':String(d.save.dc.value),
    attackType:d.attack?.type??'spell', attackAbility:d.attack?.ability??'spellcasting',
    damageFormula:d.damage?.formula??d.healing?.formula??'',
    damageType:d.damage?.type??'fire', halfOnSuccess:Boolean(d.damage?.halfOnSuccess),
    description:d.description??'', usesLimited:Boolean(d.uses?.limited ?? (d.uses?.max != null)),
    usesMax:String(d.uses?.maxFormula || (d.uses?.max ?? '1')), recharge:d.uses?.recharge??'longRest',
    rechargeSpecial:d.uses?.special??'',
    damageTypes:d.damage?.types?.length>1?d.damage.types:[], healType:d.healing?.type??'healing', rangeLong:d.range?.long==null?'':String(d.range.long),
    attackRange:d.attack?.range??'melee', targetWidth:d.target?.width==null?'':String(d.target.width), targets:d.targets??'',
    condition:d.activation?.condition??'', rollFormula:d.roll?.formula??'', rollName:d.roll?.name??'', usesScope:d.uses?.scope??'activity',
    appliesConditions:d.applies?.[0]?.conditions??[], appliesDuration:d.applies?.[0]?.duration?.value==null?'':String(d.applies[0].duration.value),
    appliesUnits:d.applies?.[0]?.duration?.units??'rounds', appliesMinLevel:String(d.applies?.[0]?.minLevel??1), raw:d, expanded:false
  }
}

const makeDraft = (): Draft => ({group:'combat',name:'',target:'armor_class',amount:'',unit:'pontos',description:'',details:'',scales:false,perLevel:'',stacking:'additive',formula:'',abilities:[],movementMode:'increase',modifier:'resistance',conditions:[],raw:{},expanded:true})

function parseRecord(row:any): Draft {
  const p=row.parameters??{}, scaling=row.scaling??{}
  let group:Group='special'
  if(row.display_section==='vitality')group='vitality'
  else if(row.display_section==='resistance')group='defense'
  else if(row.display_section==='displacement'||row.display_section==='sense')group='movement'
  else if(['combat','attack','mind','magic'].includes(row.display_section))group='combat'
  const target=String(p.target??'special_ability')
  // O próprio benefício define a categoria: a seção sozinha abria Percepção e Modificação de dano na lista errada.
  group=(Object.keys(targets) as Group[]).find(key=>targets[key].some(x=>x.value===target))??group
  const option=targets[group].find(x=>x.value===target)
  return {id:row.id,group,name:row.name??'',target,amount:p.value==null?'':String(p.value),unit:String(p.unit??option?.unit??''),description:row.summary_description??'',details:row.description??'',scales:scaling.basis==='acquired_levels'||scaling.value_per_level!=null,perLevel:scaling.value_per_level==null?'':String(scaling.value_per_level),stacking:row.stacking_rule??'independent',formula:String(p.formula??''),abilities:p.abilities??(p.ability?[p.ability]:[]),movementMode:p.mode??(target==='walking_speed'?'increase':'grant'),modifier:p.modifier??'resistance',conditions:p.conditions??[],raw:p,expanded:false}
}

const TalentEffectsEditor=forwardRef<TalentEffectsEditorHandle,{talentId?:string|null}>(function TalentEffectsEditor({talentId},ref){
  const [items,setItems]=useState<Draft[]>([])
  const [activities,setActivities]=useState<ActivityDraft[]>([])
  const [loading,setLoading]=useState(false)
  const [error,setError]=useState('')

  useEffect(()=>{
    let cancelled=false
    async function load(){
      setItems([]);setActivities([]);setError('')
      if(!talentId||!supabase)return
      setLoading(true)
      const [ownerResult,activityResult]=await Promise.all([
        supabase.from('compendium_effect_owners').select('id').eq('talent_id',talentId).maybeSingle(),
        supabase.from('compendium_talent_activities').select('*').eq('talent_id',talentId).order('sort_order')
      ])
      if(ownerResult.error||activityResult.error){if(!cancelled)setError(ownerResult.error?.message??activityResult.error?.message??'Falha ao carregar dados.');setLoading(false);return}
      let effectRows:any[]=[]
      if(ownerResult.data){
        const {data,error:queryError}=await supabase.from('compendium_effects').select('*').eq('owner_id',ownerResult.data.id).order('sort_order')
        if(queryError){if(!cancelled)setError(queryError.message);setLoading(false);return}
        effectRows=data??[]
      }
      if(cancelled)return
      setItems(effectRows.map(parseRecord))
      setActivities((activityResult.data??[]).map(parseActivity))
      setLoading(false)
    }
    void load()
    return()=>{cancelled=true}
  },[talentId])

  useImperativeHandle(ref,()=>({async save(id:string){
    if(loading)throw new Error('Aguarde o carregamento dos efeitos.')
    if(!supabase)throw new Error('Supabase não está configurado.')
    const active=items.filter(x=>x.name.trim()||x.description.trim()||x.amount.trim())
    for(const item of active){
      if(!item.name.trim())throw new Error('Dê um nome ao efeito adicionado.')
      if(!item.description.trim())throw new Error(`A descrição curta de "${item.name}" é obrigatória.`)
      if(item.amount.trim()&&!isValidLocalizedNumber(item.amount))throw new Error(`A quantidade de "${item.name}" deve ser numérica.`)
      if(item.scales&&(!item.perLevel.trim()||!isValidLocalizedNumber(item.perLevel)))throw new Error(`Informe o aumento numérico por nível de "${item.name}".`)
      const invalid=formulaError(item.formula)
      if(invalid)throw new Error(`Fórmula de "${item.name}": ${invalid}`)
      const numericOption=targets[item.group].find(x=>x.value===item.target)
      if(numericOption?.unit&&numericOption.effectType!=='damage_modifier'&&!item.amount.trim()&&!item.formula.trim())throw new Error(`Informe a quantidade de "${item.name}", senão o Foundry não terá o que somar.`)
    }
    const payload=active.map(item=>{
      const option=targets[item.group].find(x=>x.value===item.target)
      const params:Record<string,any>={...item.raw,target:item.target}
      for(const key of ['value','unit','movement_type','formula','ability','abilities','mode','modifier','conditions'])delete params[key]
      if(item.formula.trim())params.formula=translateFormula(item.formula)
      else if(item.amount.trim())params.value=parseLocalizedNumber(item.amount)
      if(item.unit.trim())params.unit=item.unit.trim()
      if(option?.effectType==='movement'){params.movement_type=item.target.replace(/_speed$/,'').replace('_distance','');params.mode=item.movementMode}
      if(['saving_throws','ability_checks'].includes(item.target)&&item.abilities.length)params.abilities=item.abilities
      if(option?.effectType==='resistance'||item.target==='conditions')params.modifier=item.modifier
      if(item.target==='conditions')params.conditions=item.conditions
      return {name:item.name.trim(),effect_type:option?.effectType??'special_ability',display_section:option?.section??'special_abilities',summary_description:item.description.trim(),description:item.details.trim()||null,parameters:params,scaling:item.scales&&!item.formula.trim()?{basis:'acquired_levels',value_per_level:parseLocalizedNumber(item.perLevel)}:null,stacking_rule:item.stacking}
    })
    const activityPayload=activities.filter(x=>x.name.trim()||x.damageFormula.trim()||x.description.trim()).map(a=>{
      if(!a.name.trim())throw new Error('Dê um nome à atividade adicionada.')
      if(a.usesLimited){
        const max=Number(a.usesMax),usesError=formulaError(a.usesMax)
        if(!a.usesMax.trim()||usesError||(Number.isFinite(max)&&(!Number.isInteger(max)||max<1)))throw new Error(`Usos de "${a.name}": ${usesError??'informe um número inteiro maior que zero ou "proficiência".'}`)
        if(a.recharge==='special'&&!a.rechargeSpecial.trim())throw new Error(`Descreva a condição de recarga especial de "${a.name}".`)
      }
      const numeric=(value:string,label:string)=>{if(!value.trim())return null;const n=parseLocalizedNumber(value);if(!Number.isFinite(n)||n<0)throw new Error(`${label} deve ser um número válido.`);return n}
      for(const [formula,label] of [[a.damageFormula,a.type==='heal'?'cura':'dano'],[a.rollFormula,'rolagem']]){const invalid=formulaError(formula);if(invalid)throw new Error(`Fórmula de ${label} de "${a.name}": ${invalid}`)}
      if(['damage','heal'].includes(a.type)&&!a.damageFormula.trim())throw new Error(`Informe a fórmula de "${a.name}".`)
      // Alcance pode depender do nível: "3*nível".
      const distance=(value:string,label:string)=>{if(!/[a-z@]/i.test(value))return numeric(value,label);const invalid=formulaError(value);if(invalid)throw new Error(`${label} de "${a.name}": ${invalid}`);return translateFormula(value)}
      const data:any={type:a.type,description:a.description.trim()||null,activation:{type:a.activationType,cost:numeric(a.activationCost,'Custo de ativação')??1,...(a.condition.trim()?{condition:a.condition.trim()}:{})}}
      if(a.targets)data.targets=a.targets
      const range=distance(a.rangeValue,'Alcance'),long=numeric(a.rangeLong,'Alcance longo')
      if(range!==null)data.range={value:range,unit:a.rangeUnit,...(long!==null&&a.type==='attack'?{long}:{})}
      else if(a.rangeUnit!=='m')data.range={unit:a.rangeUnit}
      const area=distance(a.targetValue,'Tamanho da área'),width=numeric(a.targetWidth,'Largura da linha')
      if(area!==null)data.target={type:a.targetType,value:area,units:a.targetUnits,...(width!==null&&a.targetType==='line'?{width}:{})}
      if(a.type==='save')data.save={ability:a.saveAbility.includes('/')?a.saveAbility.split('/'):a.saveAbility,dc:{type:a.saveDcType,...(a.saveDcType==='fixed'?{value:numeric(a.saveDcValue,'CD')??0}:{})}}
      if(a.type==='attack')data.attack={type:a.attackType,ability:a.attackAbility,range:a.attackRange}
      if(a.type==='damage'||a.type==='save'||a.type==='attack'){
        if(a.damageFormula.trim())data.damage={formula:translateFormula(a.damageFormula),type:a.damageType,...(a.damageTypes.length>1?{types:a.damageTypes}:{}),halfOnSuccess:a.type==='save'&&a.halfOnSuccess}
      }
      if(a.type==='heal'&&a.damageFormula.trim())data.healing={formula:translateFormula(a.damageFormula),type:a.healType}
      if(a.type==='utility'&&a.rollFormula.trim())data.roll={formula:translateFormula(a.rollFormula),name:a.rollName.trim()}
      if(a.appliesConditions.length){const value=numeric(a.appliesDuration,'Duração da condição');data.applies=[{name:a.name.trim(),conditions:a.appliesConditions,minLevel:Number(a.appliesMinLevel)||1,...(value?{duration:{value,units:a.appliesUnits}}:{})},...(a.raw.applies??[]).slice(1)]}
      if(a.usesLimited)data.uses={limited:true,...(Number.isFinite(Number(a.usesMax))?{max:Number(a.usesMax)}:{maxFormula:translateFormula(a.usesMax)}),recharge:a.recharge,...(a.usesScope==='talent'?{scope:'talent'}:{}),...(a.recharge==='special'?{special:a.rechargeSpecial.trim()}: {})}
      return {id:a.id??crypto.randomUUID(),name:a.name.trim(),activity_data:data}
    })
    await saveTalentMechanics(id,{effects:payload,activities:activityPayload})
  }}),[items,activities,loading])

  function patchActivity(i:number,change:Partial<ActivityDraft>){setActivities(current=>current.map((x,n)=>n===i?{...x,...change}:x))}
  function patch(i:number,change:Partial<Draft>){setItems(current=>current.map((x,index)=>index===i?{...x,...change}:x))}
  function changeGroup(i:number,group:Group){
    const first=targets[group][0]
    patch(i,{group,target:first.value,unit:first.unit,movementMode:first.value==='walking_speed'?'increase':'grant'})
  }

  return <section className="raziel-effects-editor">
    <div className="raziel-effects-heading"><div><h3><Sparkles size={16}/> O que esta habilidade concede?</h3><p>Escolha uma categoria simples e descreva o benefício. Os detalhes técnicos são organizados automaticamente.</p></div><button type="button" onClick={()=>setItems(current=>[...current,makeDraft()])}><Plus size={15}/> Adicionar benefício</button></div>
    {loading&&<p className="raziel-effects-empty">Carregando benefícios…</p>}
    {error&&<p className="raziel-effects-error" role="alert">{error}</p>}
    {!items.length&&!loading&&<div className="raziel-effects-empty"><strong>Nenhum benefício cadastrado.</strong><span>Se o talento concede alguma vantagem mecânica, adicione-a aqui. Se for apenas narrativo, não precisa adicionar nada.</span></div>}
    {items.map((item,i)=>{
      const options=targets[item.group]
      const option=options.find(x=>x.value===item.target)??options[0]
      const numeric=Boolean(option.unit)
      return <article className="raziel-effect-card" key={item.id??i}>
        <header className="raziel-effect-card-head"><div><span className="raziel-effect-kicker">BENEFÍCIO {i+1}</span><strong>{item.name||'Novo benefício'}</strong><small>{groups.find(x=>x.value===item.group)?.label} · {option.label}</small></div><div className="raziel-effect-actions"><button type="button" aria-label="Expandir ou recolher" onClick={()=>patch(i,{expanded:!item.expanded})}>{item.expanded?<ChevronUp size={17}/>:<ChevronDown size={17}/>}</button><button type="button" className="danger" aria-label="Remover benefício" onClick={()=>setItems(current=>current.filter((_,n)=>n!==i))}><Trash2 size={16}/></button></div></header>
        {item.expanded&&<div className="raziel-effect-form">
          <label>Nome<input value={item.name} onChange={e=>patch(i,{name:e.target.value})} placeholder="Ex.: Vitalidade Aprimorada"/></label>
          <label>Categoria<select value={item.group} onChange={e=>changeGroup(i,e.target.value as Group)}>{groups.map(g=><option value={g.value} key={g.value}>{g.label}</option>)}</select><small className="raziel-field-help">{groups.find(g=>g.value===item.group)?.help}</small></label>
          <label>Benefício<select value={item.target} onChange={e=>{const next=options.find(x=>x.value===e.target.value)!;patch(i,{target:next.value,unit:next.unit,movementMode:next.value==='walking_speed'?'increase':'grant'})}}>{options.map(x=><option value={x.value} key={x.value}>{x.label}</option>)}</select></label>
          {numeric&&<div className="raziel-effect-two-col"><label>Quantidade<input type="text" inputMode="decimal" value={item.amount} onChange={e=>patch(i,{amount:e.target.value})} placeholder="Ex.: 3"/></label><label>Unidade<input value={item.unit} onChange={e=>patch(i,{unit:e.target.value})} placeholder={option.unit}/></label></div>}
          <label>Descrição curta <small className="raziel-field-help">Será exibida no statblock.</small><input required value={item.description} onChange={e=>patch(i,{description:e.target.value})} placeholder="Ex.: Recebe +3 m de deslocamento terrestre."/></label>
          <label>Detalhes adicionais <small className="raziel-field-help">Opcional. Use para condições, limites e exceções.</small><textarea rows={2} value={item.details} onChange={e=>patch(i,{details:e.target.value})} placeholder="Detalhes que o jogador precisa conhecer…"/></label>
          {numeric&&<label>Fórmula no lugar da quantidade <small className="raziel-field-help">Opcional. Aceita proficiência, nível, nível de personagem e atributos.</small><input value={item.formula} onChange={e=>patch(i,{formula:e.target.value})} placeholder="Ex.: min(nível de personagem, 30)"/></label>}
          {['saving_throws','ability_checks'].includes(item.target)&&<fieldset className="raziel-activity-fieldset"><legend>Quais atributos? (nenhum marcado = todos)</legend><CheckList options={abilityOptions} value={item.abilities} onChange={abilities=>patch(i,{abilities})}/></fieldset>}
          {option.effectType==='movement'&&<label>Como se aplica na ficha?<select value={item.movementMode} onChange={e=>patch(i,{movementMode:e.target.value})}><option value="increase">Soma ao deslocamento atual</option><option value="grant">Concede este deslocamento (vale o maior)</option></select></label>}
          {option.effectType==='resistance'&&<label>Tipo de defesa<select value={item.modifier} onChange={e=>patch(i,{modifier:e.target.value})}>{resistanceOptions.map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>}
          {item.target==='conditions'&&<><label>Efeito sobre as condições<select value={item.modifier} onChange={e=>patch(i,{modifier:e.target.value})}><option value="resistance">Vantagem nos testes (fica no texto)</option><option value="immunity">Imunidade (aplicada na ficha)</option></select></label><CheckList options={conditionOptions} value={item.conditions} onChange={conditions=>patch(i,{conditions})}/></>}
          {numeric&&!item.formula.trim()&&<div className="raziel-effect-scaling"><label className="raziel-effect-check"><input type="checkbox" checked={item.scales} onChange={e=>patch(i,{scales:e.target.checked})}/> A quantidade aumenta a cada nível deste talento</label>{item.scales&&<label>Quantidade adicional por nível<input type="text" inputMode="decimal" value={item.perLevel} onChange={e=>patch(i,{perLevel:e.target.value})} placeholder="Ex.: 5"/></label>}</div>}
          <details className="raziel-effect-advanced"><summary>Regra de acúmulo (opcional)</summary><label>Como este benefício se combina com outros?<select value={item.stacking} onChange={e=>patch(i,{stacking:e.target.value})}><option value="additive">Somar aos demais bônus</option><option value="highest">Considerar apenas o maior</option><option value="override">Substituir o valor anterior</option><option value="independent">Funciona independentemente</option></select></label></details>
        </div>}
      </article>
    })}
    <div className="raziel-activities-editor">
      <div className="raziel-effects-heading">
        <div><h3><Sparkles size={16}/> Ações e atividades no Foundry</h3><p>Cadastre ações executáveis da habilidade. Elas serão exportadas para virar Activities nativas da Feature no D&amp;D 5e.</p></div>
        <button type="button" onClick={()=>setActivities(current=>[...current,makeActivity()])}><Plus size={15}/> Adicionar atividade</button>
      </div>
      {!activities.length&&<div className="raziel-effects-empty"><strong>Nenhuma atividade cadastrada.</strong><span>Use esta área quando o talento permitir executar um ataque, causar dano, exigir salvaguarda, curar ou realizar outra ação.</span></div>}
      {activities.map((a,i)=><article className="raziel-effect-card" key={a.id??`activity-${i}`}>
        <header className="raziel-effect-card-head"><div><span className="raziel-effect-kicker">ATIVIDADE {i+1}</span><strong>{a.name||'Nova atividade'}</strong><small>{activityTypes.find(x=>x.value===a.type)?.label} · {activationOptions.find(([v])=>v===a.activationType)?.[1]??'Ação'}</small></div><div className="raziel-effect-actions"><button type="button" aria-label="Expandir ou recolher" onClick={()=>patchActivity(i,{expanded:!a.expanded})}>{a.expanded?<ChevronUp size={17}/>:<ChevronDown size={17}/>}</button><button type="button" className="danger" aria-label="Remover atividade" onClick={()=>setActivities(current=>current.filter((_,n)=>n!==i))}><Trash2 size={16}/></button></div></header>
        {a.expanded&&<div className="raziel-effect-form">
          <label>Nome da atividade<input value={a.name} onChange={e=>patchActivity(i,{name:e.target.value})} placeholder="Ex.: Sopro dracônico"/></label>
          <div className="raziel-effect-two-col">
            <label>Tipo<select value={a.type} onChange={e=>patchActivity(i,{type:e.target.value as ActivityType})}>{activityTypes.map(t=><option key={t.value} value={t.value}>{t.label}</option>)}</select></label>
            <label>Ativação<select value={a.activationType} onChange={e=>patchActivity(i,{activationType:e.target.value})}>{activationOptions.map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>
          </div>
          <div className="raziel-effect-two-col">
            <label>Alcance<input type="text" value={a.rangeValue} onChange={e=>patchActivity(i,{rangeValue:e.target.value})} placeholder="Opcional"/></label>
            <label>Unidade<select value={a.rangeUnit} onChange={e=>patchActivity(i,{rangeUnit:e.target.value})}><option value="m">Metros</option><option value="self">Pessoal</option><option value="touch">Toque</option><option value="unlimited">Ilimitado</option></select></label>
          </div>
          {a.type==='attack'&&a.attackRange==='ranged'&&<label>Alcance longo<input type="text" inputMode="decimal" value={a.rangeLong} onChange={e=>patchActivity(i,{rangeLong:e.target.value})} placeholder="Ex.: 18"/></label>}
          <div className="raziel-effect-two-col">
            <label>Quem é afetado?<select value={a.targets} onChange={e=>patchActivity(i,{targets:e.target.value})}><option value="">Definir automaticamente</option><option value="self">Você mesmo</option><option value="one">Uma criatura</option><option value="many">Várias criaturas</option></select></label>
            <label>Gatilho <input value={a.condition} onChange={e=>patchActivity(i,{condition:e.target.value})} placeholder="Ex.: ao acertar, uma vez por turno"/></label>
          </div>
          <fieldset className="raziel-activity-fieldset"><legend>Área de efeito (opcional)</legend>
            <div className="raziel-effect-two-col">
              <label>Formato<select value={a.targetType} onChange={e=>patchActivity(i,{targetType:e.target.value})}>{areaTypes.map(t=><option value={t.value} key={t.value}>{t.label}</option>)}</select></label>
              <label>Tamanho<input type="text" inputMode="decimal" value={a.targetValue} onChange={e=>patchActivity(i,{targetValue:e.target.value})} placeholder="Ex.: 6"/></label>
            </div>
            {a.targetType==='line'&&<label>Largura da linha<input type="text" inputMode="decimal" value={a.targetWidth} onChange={e=>patchActivity(i,{targetWidth:e.target.value})} placeholder="Ex.: 1,5"/></label>}
            <label>Unidade<select value={a.targetUnits} onChange={e=>patchActivity(i,{targetUnits:e.target.value})}><option value="m">Metros</option><option value="ft">Pés</option></select></label>
          </fieldset>
          {a.type==='save'&&<fieldset className="raziel-activity-fieldset"><legend>Salvaguarda</legend>
            <div className="raziel-effect-two-col"><label>Atributo<select value={a.saveAbility} onChange={e=>patchActivity(i,{saveAbility:e.target.value})}>{abilityOptions.map(([v,l])=><option value={v} key={v}>{l}</option>)}<option value="str/dex">Força ou Destreza (o alvo escolhe)</option></select></label><label>CD<select value={a.saveDcType} onChange={e=>patchActivity(i,{saveDcType:e.target.value})}><option value="talent">CD de talentos (8 + proficiência + Força ou Destreza)</option><option value="ability">CD de conjuração</option><option value="fixed">CD fixa</option></select></label></div>
            {a.saveDcType==='fixed'&&<label>Valor da CD<input type="text" inputMode="decimal" value={a.saveDcValue} onChange={e=>patchActivity(i,{saveDcValue:e.target.value})}/></label>}
            <label className="raziel-effect-check"><input type="checkbox" checked={a.halfOnSuccess} onChange={e=>patchActivity(i,{halfOnSuccess:e.target.checked})}/> Metade do dano em caso de sucesso</label>
          </fieldset>}
          {a.type==='attack'&&<fieldset className="raziel-activity-fieldset"><legend>Configuração do ataque</legend><div className="raziel-effect-two-col"><label>Categoria<select value={a.attackType} onChange={e=>patchActivity(i,{attackType:e.target.value})}><option value="spell">Ataque mágico</option><option value="weapon">Ataque com arma</option><option value="unarmed">Ataque desarmado</option></select></label><label>Atributo<select value={a.attackAbility} onChange={e=>patchActivity(i,{attackAbility:e.target.value})}><option value="best">Força ou Destreza (o melhor)</option><option value="spellcasting">Conjuração</option><option value="str">Força</option><option value="dex">Destreza</option><option value="none">Sem atributo</option></select></label></div><label>Distância<select value={a.attackRange} onChange={e=>patchActivity(i,{attackRange:e.target.value})}><option value="melee">Corpo a corpo</option><option value="ranged">À distância</option></select></label></fieldset>}
          {['attack','save','damage','heal'].includes(a.type)&&<fieldset className="raziel-activity-fieldset"><legend>{a.type==='heal'?'Cura':'Dano'}</legend><label>Fórmula<input value={a.damageFormula} onChange={e=>patchActivity(i,{damageFormula:e.target.value})} placeholder="Ex.: 1d6 + modificador ou (nível)d4"/><small className="raziel-field-help">Pode usar proficiência, modificador, nível (deste talento), nível de personagem e nomes de atributos.</small></label>{a.type==='heal'&&<label>Tipo<select value={a.healType} onChange={e=>patchActivity(i,{healType:e.target.value})}><option value="healing">Pontos de vida</option><option value="temphp">PV temporários</option></select></label>}{a.type!=='heal'&&<label>Tipo de dano<select value={a.damageType} onChange={e=>patchActivity(i,{damageType:e.target.value})}>{damageTypes.map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label>}{a.type!=='heal'&&<details className="raziel-effect-advanced"><summary>O tipo é escolhido na hora?{a.damageTypes.length>1?` (${a.damageTypes.length} opções)`:''}</summary><CheckList options={damageTypes} value={a.damageTypes} onChange={list=>patchActivity(i,{damageTypes:list})}/></details>}</fieldset>}
          {a.type==='utility'&&<fieldset className="raziel-activity-fieldset"><legend>Rolagem (opcional)</legend><div className="raziel-effect-two-col"><label>Fórmula<input value={a.rollFormula} onChange={e=>patchActivity(i,{rollFormula:e.target.value})} placeholder="Ex.: 1d10 + proficiência"/></label><label>Nome<input value={a.rollName} onChange={e=>patchActivity(i,{rollName:e.target.value})} placeholder="Ex.: Dano reduzido"/></label></div></fieldset>}
          <details className="raziel-effect-advanced"><summary>Condições aplicadas{a.appliesConditions.length?` (${a.appliesConditions.length})`:' (opcional)'}</summary><CheckList options={conditionOptions} value={a.appliesConditions} onChange={appliesConditions=>patchActivity(i,{appliesConditions})}/>
            <div className="raziel-effect-two-col"><label>Duração<input type="text" inputMode="numeric" value={a.appliesDuration} onChange={e=>patchActivity(i,{appliesDuration:e.target.value})} placeholder="Vazio = até ser removida"/></label><label>Unidade<select value={a.appliesUnits} onChange={e=>patchActivity(i,{appliesUnits:e.target.value})}><option value="rounds">Rodadas</option><option value="minutes">Minutos</option><option value="hours">Horas</option></select></label></div>
            <label>A partir do nível<input type="number" min="1" value={a.appliesMinLevel} onChange={e=>patchActivity(i,{appliesMinLevel:e.target.value})}/></label>
          </details>
          <fieldset className="raziel-activity-fieldset"><legend>Usos e recarga</legend>
            <label className="raziel-effect-check"><input type="checkbox" checked={a.usesLimited} onChange={e=>patchActivity(i,{usesLimited:e.target.checked})}/> Esta atividade possui limite de usos</label>
            {a.usesLimited&&<>
              <label>Quantidade máxima de usos<input value={a.usesMax} onChange={e=>patchActivity(i,{usesMax:e.target.value})} placeholder="Ex.: 2 ou proficiência"/></label>
              {activities.length>1&&<label className="raziel-effect-check"><input type="checkbox" checked={a.usesScope==='talent'} onChange={e=>patchActivity(i,{usesScope:e.target.checked?'talent':'activity'})}/> Os usos são divididos com as outras atividades do talento</label>}
              <label>Recuperação dos usos<select value={a.recharge} onChange={e=>patchActivity(i,{recharge:e.target.value as ActivityDraft['recharge']})}><option value="shortRest">Descanso curto</option><option value="longRest">Descanso longo</option><option value="dawn">Amanhecer</option><option value="turnStart">Início do seu turno</option><option value="special">Condição especial</option></select></label>
              {a.recharge==='special'&&<label>Condição de recarga<textarea rows={2} value={a.rechargeSpecial} onChange={e=>patchActivity(i,{rechargeSpecial:e.target.value})} placeholder="Ex.: Ao amanhecer, após completar um ritual…"/></label>}
            </>}
            <small className="raziel-field-help">Sem limite de usos: a atividade permanece ilimitada. A recarga especial será registrada como regra descritiva; não será automatizada pelo Foundry.</small>
          </fieldset>
          <label>Descrição / instruções<textarea rows={2} value={a.description} onChange={e=>patchActivity(i,{description:e.target.value})} placeholder="Regras adicionais, limitações ou observações…"/></label>
        </div>}
      </article>)}
    </div>
  </section>
})
export default TalentEffectsEditor
