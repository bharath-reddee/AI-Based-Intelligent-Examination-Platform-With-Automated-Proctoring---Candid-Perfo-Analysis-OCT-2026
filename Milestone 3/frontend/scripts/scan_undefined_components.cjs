const fs = require('fs');
const path = require('path');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  list.forEach((file) => {
    const full = path.join(dir, file);
    const stat = fs.statSync(full);
    if (stat && stat.isDirectory()) {
      results = results.concat(walk(full));
    } else if (file.endsWith('.jsx')) {
      results.push(full);
    }
  });
  return results;
}

const lucidePackage = require('lucide-react');
const availableLucideIcons = new Set(Object.keys(lucidePackage));

const files = walk(path.join(__dirname, '../src'));
let issues = [];

files.forEach((filePath) => {
  const code = fs.readFileSync(filePath, 'utf8');

  // Collect imported symbols
  const importedSymbols = new Set();
  const importRegex = /import\s+(?:\{([^}]+)\}|([A-Za-z0-9_]+))\s+from\s+['"]([^'"]+)['"]/g;
  let match;
  while ((match = importRegex.exec(code)) !== null) {
    if (match[1]) {
      match[1].split(',').forEach((sym) => {
        const parts = sym.trim().split(/\s+as\s+/);
        const name = parts[parts.length - 1].trim();
        if (name) importedSymbols.add(name);
      });
    }
    if (match[2]) {
      importedSymbols.add(match[2].trim());
    }
  }

  // Collect local declarations (const X, let X, var X, function X, class X)
  const localDefRegex = /(?:const|let|var|function|class)\s+([A-Za-z0-9_]+)/g;
  while ((match = localDefRegex.exec(code)) !== null) {
    importedSymbols.add(match[1]);
  }

  // Common builtins
  const builtIns = new Set(['React', 'Fragment', 'Suspense', 'StrictMode']);

  // Check 1: Used as JSX element <ComponentName
  const jsxTagRegex = /<([A-Z][A-Za-z0-9_]*)/g;
  const missing = new Map();
  while ((match = jsxTagRegex.exec(code)) !== null) {
    const tag = match[1];
    if (!importedSymbols.has(tag) && !builtIns.has(tag)) {
      missing.set(tag, 'JSX Tag <' + tag + ' />');
    }
  }

  // Check 2: Used as icon prop or object property: icon: ComponentName, icon={ComponentName}
  const iconPropRegex = /(?:icon|Icon)\s*[:=]\s*\{?\s*([A-Z][A-Za-z0-9_]*)\s*\}?/g;
  while ((match = iconPropRegex.exec(code)) !== null) {
    const iconName = match[1];
    if (availableLucideIcons.has(iconName) && !importedSymbols.has(iconName) && !builtIns.has(iconName)) {
      missing.set(iconName, 'Passed as icon: ' + iconName);
    }
  }

  if (missing.size > 0) {
    issues.push({
      file: path.relative(path.join(__dirname, '..'), filePath),
      missing: Array.from(missing.entries()).map(([name, reason]) => ({
        name,
        reason,
        isLucide: availableLucideIcons.has(name),
      })),
    });
  }
});

console.log('FOCUSED JSX & COMPONENT USAGE SCAN:');
if (issues.length === 0) {
  console.log('SUCCESS: No missing component or icon imports found in JSX or icon props!');
} else {
  issues.forEach((issue) => {
    console.log(`\nFile: ${issue.file}`);
    issue.missing.forEach((item) => {
      console.log(`  - ${item.name} (${item.reason}) -> ${item.isLucide ? 'LUCIDE ICON MISSING IMPORT!' : 'UNDEFINED'}`);
    });
  });
}
