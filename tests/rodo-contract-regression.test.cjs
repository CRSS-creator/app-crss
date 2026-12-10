const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/typescript.cjs');
function fixture({ error = null, storageError = null, rows = [] } = {}) {
  const writes = [];
  const api = load('src/lib/rodoProcessingContractService.ts', { '@/lib/supabaseClient': { supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'owner' } } }) },
    storage: { from: () => ({ remove: async () => ({ error: storageError }) }) },
    from: () => ({
      update(payload) { writes.push(payload); return this; },
      insert(payload) { writes.push(payload); return this; },
      select() { return this; }, eq() { return this; },
      single: async () => ({ data: error ? null : { id: 'contract' }, error }),
      order: async () => ({ data: rows, error }),
    }),
  } } });
  return { api, writes };
}
test('partial RODO edits do not overwrite unrelated identity or pricing fields', async () => {
  const { api, writes } = fixture();
  await api.updateRodoProcessingContract('contract', { uwagi: 'Note' });
  assert.deepEqual(Object.keys(writes[0]).sort(), ['updated_at','uwagi']);
  assert.equal(writes[0].uwagi, 'Note');
});
test('RODO creation assigns the current user and normalizes legacy processing scope', async () => {
  const { api, writes } = fixture();
  await api.createRodoProcessingContract({ nazwa_klienta: 'Client', zakres_powierzenia: 'zgodnie z zawartą umową główną' });
  assert.equal(writes[0].created_by, 'owner');
  assert.match(writes[0].zakres_powierzenia, /księgowych/);
});
test('removing a generated RODO PDF retains signed status and signed document path', async () => {
  const { api, writes } = fixture();
  await api.deleteGeneratedRodoProcessingContractPdf({ id:'c',status:'podpisana',wygenerowany_pdf_path:'generated.pdf',podpisany_pdf_path:'signed.pdf' });
  assert.equal(writes[0].status,'podpisana');
  assert.equal(writes[0].wygenerowany_pdf_path,null);
  assert.equal(Object.hasOwn(writes[0],'podpisany_pdf_path'),false);
});
test('failed file deletion leaves RODO metadata unchanged', async () => {
  const { api, writes } = fixture({ storageError: { message:'storage unavailable' } });
  assert.ok((await api.deleteGeneratedRodoProcessingContractPdf({ id:'c',wygenerowany_pdf_path:'file.pdf' })).error);
  assert.equal(writes.length,0);
});
test('RODO listing preserves archived identities and propagates database errors', async () => {
  const record={id:'old',klienci:{status_klienta:'Archiwalny',nazwa:'Former'}};
  const listed=await fixture({rows:[record]}).api.fetchRodoProcessingContracts();
  assert.equal(listed.data[0].klienci.nazwa,'Former');
  const failure={message:'denied'};
  assert.equal((await fixture({error:failure}).api.fetchRodoProcessingContracts()).error,failure);
});
