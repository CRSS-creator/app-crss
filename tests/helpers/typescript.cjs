const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');

function evaluate(source, imports = {}, globals = {}) {
  const module = { exports: {} };
  const compiled = ts.transpileModule(source, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX,
  }, reportDiagnostics: true });
  const errors = compiled.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error(ts.formatDiagnosticsWithColorAndContext(errors, {
    getCanonicalFileName: x => x, getCurrentDirectory: () => root, getNewLine: () => '\n',
  }));
  vm.runInNewContext(compiled.outputText, {
    exports: module.exports, module, console, URL, Request, Response, Headers,
    setTimeout, clearTimeout, ...globals,
    require(id) {
      if (Object.hasOwn(imports, id)) return imports[id];
      if (id.startsWith('node:') || ['react', 'react/jsx-runtime'].includes(id)) return require(id);
      throw new Error(`Unmocked import: ${id}`);
    },
  }, { timeout: 5000 });
  return module.exports;
}
function load(file, imports, globals) {
  return evaluate(fs.readFileSync(path.join(root, file), 'utf8'), imports, globals);
}
// Test existing private logic without maintaining a second implementation.
function declarations(file, names, globals = {}) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const wanted = new Set(names);
  const found = new Set();
  const nodes = ast.statements.filter(node => {
    if (ts.isFunctionDeclaration(node) && wanted.has(node.name?.text)) { found.add(node.name.text); return true; }
    if (ts.isVariableStatement(node)) {
      const matches = node.declarationList.declarations.filter(d => wanted.has(d.name.getText(ast)));
      matches.forEach(d => found.add(d.name.getText(ast)));
      return matches.length > 0;
    }
    return false;
  });
  function visit(node) {
    if (ts.isFunctionDeclaration(node) && wanted.has(node.name?.text) && !found.has(node.name.text)) {
      nodes.push(node); found.add(node.name.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  for (const name of names) if (!found.has(name)) throw new Error(`Missing declaration ${name} in ${file}`);
  return evaluate(nodes.map(node => node.getText(ast)).join('\n') + `\nmodule.exports={${names.join(',')}};`, {}, globals);
}
module.exports = { load, evaluate, declarations, root };
