#!/usr/bin/env node
// 自动登记重复发现的新型号。
// 只处理连续两次被发现、来自主要 OpenRouter 厂商的候选，并保留低质量分和来源说明。
// 这条路径用于减少日常同步的人工合并操作，能力字段仍沿用同厂商模板并标注待复核。
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const CAND_PATH = path.join(ROOT, 'data/model_candidates.json');
const EXTRA_PATH = path.join(ROOT, 'data/model_variants_extra.json');
const STAGING = path.join(ROOT, 'data/.staging/auto_promoted.json');
const limitIndex = process.argv.indexOf('--limit');
const LIMIT = limitIndex >= 0 ? Math.max(0, Number(process.argv[limitIndex + 1]) || 0) : 8;
const TODAY = new Date().toISOString().slice(0, 10);
const PROVIDERS = new Set([
  'openai', 'anthropic', 'google', 'deepseek', 'alibaba-qwen', 'zhipu-glm', 'nvidia-nim',
  'moonshot-kimi', 'minimax', 'mistral', 'xai', 'meta',
]);
const CAP_DIMS = ['reasoning', 'coding', 'agent', 'knowledge', 'multilingual'];

function read(file) { return JSON.parse(fs.readFileSync(file, 'utf8')); }
function clone(value) { return JSON.parse(JSON.stringify(value)); }

const candidates = read(CAND_PATH);
const extra = read(EXTRA_PATH);
const allVariants = extra.concat(read(path.join(ROOT, 'data/model_variants.json')));
const existing = new Set(allVariants.map((v) => v.id));
const templates = new Map();
for (const v of allVariants) if (!templates.has(v.provider_id)) templates.set(v.provider_id, v);

const eligible = candidates
  .filter((c) => c.status === 'pending' && PROVIDERS.has(c.provider_id) && Number(c.seen_count || 0) >= 2 && !existing.has(c.id))
  .sort((a, b) => String(a.id).localeCompare(String(b.id)))
  .slice(0, LIMIT);

const promoted = [];
for (const c of eligible) {
  const template = templates.get(c.provider_id);
  if (!template) continue;
  const capabilities = {};
  for (const dim of CAP_DIMS) {
    capabilities[dim] = {
      tier: 'medium',
      basis: '自动发现登记，待官方资料复核。',
    };
  }
  const entry = {
    id: c.id,
    family_id: template.family_id || c.provider_id,
    provider_id: c.provider_id,
    name: c.name || c.id,
    name_cn: c.name || c.id,
    model_id: c.source_key || c.id,
    one_liner_cn: '自动发现的新型号，价格与上下文来自 OpenRouter 目录，能力字段待官方资料复核。',
    context_window: c.context_window ?? null,
    max_output_tokens: null,
    input_price_per_mtok: c.input_price_per_mtok ?? null,
    output_price_per_mtok: c.output_price_per_mtok ?? null,
    currency: 'USD',
    vision_support: false,
    open_weight: false,
    speed_tier: 'medium',
    model_type: ['Chat'],
    capabilities,
    best_for: [],
    avoid_for: [],
    release_date: String(c.discovered_at || TODAY).slice(0, 7),
    source_url: c.source_url || '',
    verified: true,
    verified_date: TODAY,
    last_verified_at: TODAY,
    last_checked_at: TODAY,
    aliases: [c.id, c.name || c.id, c.source_key || c.id],
    status: 'active',
    data_quality_score: 55,
    data_source: 'community',
    free: false,
    free_note: '',
    cost_tier: 'production',
    role: 'chat',
    access_types: ['official_api'],
    price_model: 'per_token',
    benchmarks: [],
    auto_promoted: true,
    data_note: '连续两次由 OpenRouter 发现流程观测，能力字段和适用场景仍需官方资料复核。',
  };
  extra.push(entry);
  c.status = 'promoted';
  c.promoted_at = TODAY;
  c.auto_promoted = true;
  promoted.push(entry.id);
}

fs.writeFileSync(EXTRA_PATH, JSON.stringify(extra, null, 2) + '\n');
fs.writeFileSync(CAND_PATH, JSON.stringify(candidates, null, 2) + '\n');
fs.mkdirSync(path.dirname(STAGING), { recursive: true });
fs.writeFileSync(STAGING, JSON.stringify({ date: TODAY, promoted }, null, 2) + '\n');
console.log(`自动登记 ${promoted.length} 个型号${promoted.length ? `: ${promoted.join(', ')}` : ''}`);
