import { test, expect, assertDetailsStayOpen } from './fixtures';

test('client list includes active and onboarding clients, excludes former clients',async({page,login})=>{
  await login();await page.goto('/klienci');
  await expect(page.getByRole('row').filter({hasText:'Test Active Client'})).toBeVisible();
  await expect(page.getByRole('row').filter({hasText:'Test Onboarding Client'})).toBeVisible();
  await expect(page.getByRole('row').filter({hasText:'Test Former Client'})).toHaveCount(0);
});
test('active A1 keeps client identity and caregiver, archives retain former clients',async({page,login})=>{
  await login();await page.goto('/kadry');await page.getByRole('button',{name:'A1',exact:true}).click();
  const table=page.getByRole('table');
  await expect(table.getByText('Test Active Client',{exact:true})).toBeVisible();
  await expect(table.getByText('Test accountant',{exact:true})).toBeVisible();
  await expect(table.getByText('Test Former Client',{exact:true})).toHaveCount(0);
  await expect(table.getByText('Klient bez nazwy',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:/^Archiwum \(/}).click();
  await expect(table.getByText('Test Former Client',{exact:true})).toBeVisible();
  await expect(table.getByText('Klient bez nazwy',{exact:true})).toHaveCount(0);
});
test('A1 detail window stays open outside the panel',async({page,login})=>{
  await login();await page.goto('/kadry');await page.getByRole('button',{name:'A1',exact:true}).click();
  await page.getByRole('row').filter({hasText:'Test Active Client'}).getByRole('button',{name:'Szczegóły',exact:true}).click();
  await assertDetailsStayOpen(page,'Szczegóły A1');
  await page.getByRole('button',{name:'Zamknij',exact:true}).click();await expect(page.getByText('Szczegóły A1',{exact:true})).toHaveCount(0);
});

test('archive preserves main filters and saves former client edits after reload', async ({page, login}) => {
  await login();
  await page.goto('/klienci');
  const open = page.getByRole('button', {name:'Archiwum', exact:true});
  await expect(page.getByRole('button', {name:'Dodaj klienta'})).toBeVisible();
  await page.getByRole('searchbox').fill('Active');
  await open.click();
  const archive = page.getByRole('dialog', {name:'Archiwum klientów'});
  await expect(archive).toBeVisible();
  expect(await archive.evaluate(el => el.clientWidth / window.innerWidth)).toBeGreaterThan(0.95);
  const former = archive.getByRole('row').filter({hasText:'Test Former Client'});
  await expect(former).toBeVisible();
  await expect(archive.getByText(/Test (Active|Onboarding) Client/)).toHaveCount(0);
  await archive.getByRole('searchbox').fill('missing');
  await expect(former).toHaveCount(0);
  await archive.getByRole('searchbox').clear();
  await former.getByRole('button', {name:'Szczegóły'}).click();
  await archive.getByRole('button', {name:'Edytuj dane'}).click();
  await archive.locator('aside input[value="Test Former Client"]').fill('Updated Former Client');
  await archive.getByRole('button', {name:'Zapisz zmiany'}).click();
  await expect(archive.getByRole('heading', {name:'Updated Former Client'})).toBeVisible();
  await archive.getByRole('button', {name:'Zamknij kartotekę'}).click();
  await archive.getByRole('button', {name:'Zamknij', exact:true}).click();
  await expect(page.getByRole('searchbox')).toHaveValue('Active');
  await page.reload();
  await expect(page.getByText('Test Active Client')).toBeVisible();
  await expect(page.getByText('Updated Former Client')).toHaveCount(0);
  await open.click();
  await expect(archive.getByText('Updated Former Client')).toBeVisible();
});

test('reactivating a former client moves the record back to the main list', async ({page, login}) => {
  await login();
  await page.goto('/klienci');
  await page.getByRole('button', {name:'Archiwum', exact:true}).click();
  const archive = page.getByRole('dialog', {name:'Archiwum klientów'});
  const row = archive.getByRole('row').filter({hasText:'Test Former Client'});
  await row.getByRole('button', {name:'Szczegóły'}).click();
  const card = archive.locator('aside');
  await card.getByRole('button', {name:'Edytuj dane'}).click();
  await card.getByRole('button', {name:'Zawieszony', exact:true}).click();
  await card.getByRole('button', {name:'Aktywny', exact:true}).click();
  await card.getByRole('button', {name:'Zapisz zmiany'}).click();
  await expect(card).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await archive.getByRole('button', {name:'Zamknij', exact:true}).click();
  await expect(page.getByText('Test Former Client')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Test Former Client')).toBeVisible();
});

test('accountant cannot open the client archive', async ({page, login}) => {
  await login('accountant');
  await page.goto('/klienci');
  await expect(page.getByText('Test Active Client')).toBeVisible();
  await expect(page.getByRole('button',{name:'Archiwum', exact:true})).toHaveCount(0);
});

test('manager can pick and save a month inside the client archive', async ({page, login}) => {
  await login('manager');
  await page.goto('/klienci');
  const dialog = page.getByRole('dialog',{name:'Archiwum klientów'});
  const field = dialog.getByText('Pierwszy okres rozliczeniowy',{exact:true}).locator('..');
  async function edit() {
    await page.getByRole('button',{name:'Archiwum', exact:true}).click();
    await dialog.getByRole('row').filter({hasText:'Test Former Client'}).getByRole('button',{name:'Szczegóły'}).click();
    await dialog.getByRole('button',{name:'Edytuj dane'}).click();
  }
  await edit();
  await field.getByRole('button',{name:'Otwórz kalendarz'}).click();
  await dialog.getByRole('button',{name:'maj', exact:true}).click({timeout:5000});
  await expect(field.locator('input').first()).toHaveValue('05.2026');
  await dialog.getByRole('button',{name:'Zapisz zmiany'}).click();
  await expect(dialog.getByRole('button',{name:'Edytuj dane'})).toBeVisible();
  await page.reload();
  await edit();
  await expect(field.locator('input').first()).toHaveValue('05.2026');
});

