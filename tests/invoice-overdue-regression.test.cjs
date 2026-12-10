const { test } = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./helpers/typescript.cjs');
const { isOverdueCollectionInvoice, isCorrectionInvoice }=load('src/lib/invoiceCollection.ts');
test('ordinary overdue invoices remain collectible',()=>assert.equal(isOverdueCollectionInvoice({status:'przeterminowana',typ:'sprzedaz',kategoria:'standardowa'}),true));
for(const invoice of [{typ:'korekta'},{kategoria:'korekta'}])test(`corrections cannot enter overdue collection: ${JSON.stringify(invoice)}`,()=>{
  assert.equal(isCorrectionInvoice(invoice),true);
  assert.equal(isOverdueCollectionInvoice({...invoice,status:'przeterminowana'}),false);
});
for(const status of ['oplacona','szkic','anulowana','wystawiona'])test(`non-overdue status is not collectible: ${status}`,()=>assert.equal(isOverdueCollectionInvoice({status}),false));
