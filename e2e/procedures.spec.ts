import { test, expect, BACKEND } from './fixtures';

test('accountant can search and download but cannot add materials',async({page,login})=>{
  await login('accountant');await page.goto('/procedury');
  await expect(page.getByRole('button',{name:'Dodaj',exact:true})).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Procedury',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:'Wzory',exact:true})).toBeVisible();
  await page.getByRole('searchbox',{name:'Szukaj po nazwie pliku'}).fill('Procedure');
  await expect(page.getByText('Test Template',{exact:true})).toHaveCount(0);
  const downloaded=page.waitForEvent('download');await page.getByRole('button',{name:'Pobierz: Test Procedure',exact:true}).click();
  const file=await downloaded;expect(file.suggestedFilename()).toBe('Test Procedure.pdf');expect(await file.failure()).toBeNull();
});
test('owner adds a categorized file and it survives reload with its application name',async({page,login})=>{
  await login();await page.goto('/procedury');await page.getByRole('button',{name:'Dodaj',exact:true}).click();
  await page.getByRole('button',{name:'Kategoria',exact:true}).click();await page.getByRole('button',{name:'Wzór',exact:true}).click();
  await page.getByLabel('Nazwa pliku',{exact:true}).fill('Test New Template');
  await page.locator('input[type="file"]').setInputFiles({name:'original-upload.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-test')});
  await page.getByRole('button',{name:'Dodaj plik',exact:true}).click();
  await expect(page.getByRole('button',{name:'Pobierz: Test New Template',exact:true})).toBeVisible();
  await page.reload();await expect(page.getByRole('button',{name:'Pobierz: Test New Template',exact:true})).toBeVisible();
  const group=page.getByRole('region',{name:'Wzory',exact:true});await expect(group.getByText('Test New Template',{exact:true})).toBeVisible();
});
test('load failure shows retry and recovers without an empty successful list',async({page,login,request})=>{
  await login();await request.post(`${BACKEND}/__test/fail`,{data:{table:'procedury_wzory'}});await page.goto('/procedury');
  await expect(page.getByRole('alert').filter({hasText:'Nie udało się wczytać materiałów.'})).toBeVisible();
  await page.getByRole('button',{name:'Spróbuj ponownie',exact:true}).click();
  await expect(page.getByRole('button',{name:'Pobierz: Test Procedure',exact:true})).toBeVisible();
});
