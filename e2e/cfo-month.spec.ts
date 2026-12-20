import { test, expect, BACKEND } from './fixtures';

test('CFO owner fills only fixed costs, saves and reopens monthly checks', async ({page,login}) => {
  await login();
  let current = '';
  let saved: Record<string, unknown> | undefined;
  const member = {id:'test-person',full_name:'Test CFO',role:'accountant',aktywne:true};
  await page.route(BACKEND+'/rest/v1/**', async route => {
    const req = route.request(), url = new URL(req.url());
    const table = url.pathname.split('/').pop()!;
    const query = url.searchParams;
    if (table === 'profiles' && query.has('role') && query.has('aktywne'))
      return route.fulfill({json:[member]});
    if (table === 'cfo_koszty_pracownikow') {
      if (req.method() === 'POST') {
        saved = {...req.postDataJSON(),id:'current'};
        return route.fulfill({json:saved});
      }
      const date = query.get('okres') || '';
      if (date.startsWith('eq.') && !current) current = date;
      if (date.startsWith('eq.') && date !== current)
        return route.fulfill({json:[{id:'prev',osoba_id:member.id,okres:date.slice(3),podstawa:5000,
          zespol:'ksiegowy',w_capacity:true,wymiar_etatu:1,zus_pracodawcy:900,benefity:50,premie:250}]});
      return route.fulfill({json:saved?[saved]:[]});
    }
    if (req.method()==='GET' && (table.startsWith('cfo_') ||
        ['faktury','faktury_pozycje','czas_pracy','korekty_czasu_zadan'].includes(table)))
      return route.fulfill({json:[]});
    await route.fallback();
  });
  await page.goto('/cfo');
  const checks=page.getByRole('region',{name:'Kontrola danych miesiąca'});
  await expect(checks).toContainText('Test CFO');
  await checks.getByRole('button',{name:'Zespół'}).click();
  await page.getByRole('button',{name:/Uzupełnij puste wiersze/}).click();
  await expect(page.getByRole('row').filter({hasText:'Test CFO'}).getByRole('spinbutton').nth(1)).toHaveValue('5000');
  expect(saved).toBeUndefined();
  await page.getByRole('button',{name:'Zapisz zespół'}).click();
  await expect.poll(()=>saved).toMatchObject({podstawa:5000,premie:0,okres:current.slice(3)});
  await page.reload();
  await expect(checks).toBeVisible();
  await expect(checks).not.toContainText('Test CFO');
  await checks.getByRole('button',{name:'Cash flow'}).click();
  await expect(page.getByRole('heading',{name:'Rozliczenie wynagrodzeń i podatków'})).toBeVisible();
});
