#!/usr/bin/env node
// AI 定性字段补录：给自动登记型号补 name_cn / one_liner_cn / capabilities /
// best_for / avoid_for / speed_tier。只动定性字段，不碰价格、free、verified_date
// （verified_date 是人工核实语义，AI 补录不冒充人工核实；补录痕迹记 data_note）。
// 用法：ENRICH_API_BASE=https://api.hush7.online/v1 ENRICH_API_KEY=... \
//       ENRICH_MODEL=shusheng/deepseek-v4.1-flash-1017 node scripts/ai_enrich.cjs [--limit 24] [--dry-run]
const fs = require('fs')
const path = require('path')

const ROOT = path.resolve(__dirname, '..')
const FILE = path.join(ROOT, 'data/model_variants_extra.json')
const BASE = (process.env.ENRICH_API_BASE || '').replace(/\/$/, '')
const KEY = process.env.ENRICH_API_KEY || ''
const MODEL = process.env.ENRICH_MODEL || 'shusheng/deepseek-v4.1-flash-1017'
const argv = process.argv.slice(2)
const limit = Number(argv[argv.indexOf('--limit') + 1]) || 24
const dry = argv.includes('--dry-run')
const TIERS = ['low', 'medium', 'high', 'top']
const SPEEDS = ['slow', 'medium', 'fast', 'very_fast']
const TODAY = new Date().toISOString().slice(0, 10)

if (!BASE || !KEY) { console.error('缺 ENRICH_API_BASE / ENRICH_API_KEY'); process.exit(1) }

const needsEnrich = (m) =>
  /待复核|自动发现/.test(m.one_liner_cn || '') &&
  !String(m.data_note || '').includes('ai-enriched')

async function enrichOne(m) {
  const prompt = `你是 AI 模型数据编辑。根据型号信息补定性字段，只输出 JSON，不要解释。
型号：${m.name}（${m.model_id}），厂商 ${m.provider_id}，上下文 ${m.context_window}，价格 $${m.input_price_per_mtok}/$${m.output_price_per_mtok} 每M tokens，类型 ${(m.model_type || []).join('/')}。
输出格式：{"name_cn":"中文名（保留英文型号名）","one_liner_cn":"一句话中文定位，30字内，不夸大","speed_tier":"slow|medium|fast|very_fast","capabilities":{"reasoning":{"tier":"low|medium|high|top","basis":"依据一句话"},"coding":{...},"agent":{...},"knowledge":{...},"multilingual":{...}},"best_for":["场景1","场景2"],"avoid_for":["场景1"]}
不确定的能力档位宁可保守（medium），不要编造 benchmark 数字。`
  const res = await fetch(`${BASE}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: prompt }], max_tokens: 1024 }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const data = await res.json()
  const text = data.choices?.[0]?.message?.content || ''
  const json = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1))
  // 校验后才写入
  if (!json.name_cn || !json.one_liner_cn) throw new Error('缺 name_cn/one_liner_cn')
  for (const dim of ['reasoning', 'coding', 'agent', 'knowledge', 'multilingual']) {
    if (!TIERS.includes(json.capabilities?.[dim]?.tier)) throw new Error(`capabilities.${dim} 非法`)
  }
  if (!SPEEDS.includes(json.speed_tier)) json.speed_tier = m.speed_tier || 'medium'
  m.name_cn = json.name_cn
  m.one_liner_cn = json.one_liner_cn
  m.speed_tier = json.speed_tier
  m.capabilities = json.capabilities
  if (Array.isArray(json.best_for)) m.best_for = json.best_for.slice(0, 4)
  if (Array.isArray(json.avoid_for)) m.avoid_for = json.avoid_for.slice(0, 4)
  m.data_note = `${m.data_note || ''} ai-enriched ${TODAY}（定性字段 AI 补录，待人工抽查）`.trim()
  return m.name
}

async function main() {
  const list = JSON.parse(fs.readFileSync(FILE, 'utf8'))
  const targets = list.filter(needsEnrich).slice(0, limit)
  console.log(`待补录 ${list.filter(needsEnrich).length} 个，本批 ${targets.length} 个`)
  let ok = 0
  for (const m of targets) {
    try { console.log('✓', await enrichOne(m)); ok++ }
    catch (e) { console.log('✗', m.name, e.message) }
  }
  if (!dry && ok) fs.writeFileSync(FILE, JSON.stringify(list, null, 2) + '\n')
  console.log(`完成 ${ok}/${targets.length}${dry ? '（dry-run 未落盘）' : ''}`)
}
main()
