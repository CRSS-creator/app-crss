import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
const root=resolve(import.meta.dirname,'..');
const plan=JSON.parse(readFileSync(join(root,'tests/coverage-plan.json'),'utf8'));
function pages(dir) {
  return readdirSync(dir,{withFileTypes:true}).flatMap(entry=>{
    const file=join(dir,entry.name);
    return entry.isDirectory()?pages(file):entry.name==='page.tsx'?[relative(join(root,'src/app'),file).replaceAll('\\','/').replace(/\/?page\.tsx$/,'')||'/']:[];
  });
}
const mapped=new Set(plan.modules.flatMap(module=>module.routes));
const missing=pages(join(root,'src/app')).filter(page=>!mapped.has(page));
if(missing.length)throw Error('Add regression scenarios for new pages to tests/coverage-plan.json: '+missing.join(', '));
for(const module of plan.modules) {
  if(!module.tests.length)throw Error('No automatic tests declared for '+module.name);
  for(const file of [...module.tests,...(module.browserTests||[])])if(!existsSync(join(root,file)))throw Error('Missing test file: '+file);
  console.log(`${module.name}: ${module.tests.length} test files; ${module.manual.length} browser/staging checks`);
}
console.log(`Mapped ${pages(join(root,'src/app')).length} pages. This is a scenario inventory, not a coverage percentage.`);
