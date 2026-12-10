const { test } = require('node:test');
const assert = require('node:assert/strict');
const { declarations, load } = require('./helpers/typescript.cjs');
class FixedDate extends Date { constructor(...args) { super(...(args.length ? args : ['2026-12-10T12:00:00Z'])); } }
const names = ['PIPELINE_STAGES','PIPELINE_LABELS','DAY_MS','buildCrmStats','currentStatsRange','countMonthsFromFirstLead','isDateInRange','didReachStage','lostStageIndex','buildStageTimingRows','stageTransitionDays','leadProcessDays','leadStageDates','leadClosedAt','findLastKnownStageIndex','parseDate','pastDate','daysBetween','averageDays','sumMrr'];
const stats = declarations('src/app/crm/page.tsx', names, { Date: FixedDate });
const lead = (id, status, mrr, date) => ({ id, status, etap: 'nowy_lead', szacowany_mrr: mrr, created_at: date, updated_at: date, zamknieta_at: status === 'otwarta' ? null : date });
const leads = [lead('old','otwarta',850,'2026-11-30T10:00:00Z'),lead('new','otwarta','150.00','2026-12-01T10:00:00Z'),lead('won','wygrana',250,'2026-09-01T10:00:00Z'),lead('lost','przegrana',500,'2026-12-02T10:00:00Z')];
test('CRM retains open MRR from previous months, excluding won and lost leads', () => {
  const result = stats.buildCrmStats(leads, 'all', '2026-12');
  assert.equal(result.activeCount, 2); assert.equal(result.activeMrr, 1000);
  assert.equal(result.wonCount, 1); assert.equal(result.wonMrr, 250);
  assert.equal(result.lostCount, 1); assert.equal(result.lostMrr, 500);
});
test('monthly CRM statistics retain their selected period independently of the summary', () => {
  const result = stats.buildCrmStats(leads, 'month', '2026-12');
  assert.equal(result.activeCount, 1); assert.equal(result.activeMrr, 150);
  assert.equal(result.wonCount, 0); assert.equal(result.lostCount, 1);
});
test('CRM add, value edit, status change, and deletion update totals', () => {
  const added = [...leads, lead('added','otwarta',200,'2026-12-10')];
  assert.equal(stats.buildCrmStats(added,'all','2026-12').activeMrr,1200);
  added.at(-1).szacowany_mrr = 400;
  assert.equal(stats.buildCrmStats(added,'all','2026-12').activeMrr,1400);
  added.at(-1).status = 'wygrana';
  assert.equal(stats.buildCrmStats(added,'all','2026-12').activeMrr,1000);
  assert.equal(stats.buildCrmStats(added.filter(l => l.id !== 'old'),'all','2026-12').activeMrr,150);
});
test('empty CRM has finite zero metrics', () => {
  const result = stats.buildCrmStats([], 'all', '2026-12');
  for (const key of ['activeMrr','successRate','valueSuccessRate','averageMonthlyWonMrr','averageMrrPerLead']) assert.equal(result[key],0,key);
});

function deletionFixture({ queryError = null, storageError = null, files = [{ sciezka: 'lead/file.pdf' }] } = {}) {
  const actions = [];
  const api = load('src/lib/crmService.ts', { '@/lib/supabaseClient': { supabase: {
    from: () => ({ select() { return this; }, eq: async () => ({ data: files, error: queryError }) }),
    storage: { from: bucket => ({ remove: async paths => { actions.push(['storage',bucket,paths]); return { error: storageError }; } }) },
    rpc: async (method, args) => { actions.push(['rpc', method, args]); return { error: null }; },
  } } });
  return { api, actions };
}
test('CRM deletion removes files before deleting the lead and its related records', async () => {
  const fixture = deletionFixture(); await fixture.api.deleteCrmLead('lead');
  assert.equal(fixture.actions[0][0], 'storage'); assert.equal(fixture.actions[1][1], 'delete_crm_lead');
  assert.equal(fixture.actions[1][2].public_lead_id, 'lead');
});
for (const failure of ['queryError','storageError']) test(`CRM deletion stops after ${failure}`, async () => {
  const fixture = deletionFixture({ [failure]: { message: 'failed' } });
  assert.ok((await fixture.api.deleteCrmLead('lead')).error);
  assert.equal(fixture.actions.some(action => action[0] === 'rpc'), false);
});
