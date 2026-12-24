export const ISLAND_STRICT_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'";

const ISLAND_RUNTIME_PREAMBLE = `(() => {
  const rootEl = document.getElementById('root');
  const hooks = [];
  let hookIdx = 0;
  let rootComp = null;

  function useState(initial) {
    const idx = hookIdx++;
    if (hooks.length <= idx) {
      hooks.push(typeof initial === 'function' ? initial() : initial);
    }
    const setState = next => {
      const resolved = typeof next === 'function' ? next(hooks[idx]) : next;
      if (!Object.is(hooks[idx], resolved)) {
        hooks[idx] = resolved;
        rerender();
      }
    };
    return [hooks[idx], setState];
  }

  const __Frag = Symbol('Fragment');

  function __h(type, props, ...children) {
    return { type, props: props || {}, children: children.flat(Infinity) };
  }

  function createDom(vnode) {
    if (vnode === null || vnode === undefined || typeof vnode === 'boolean') {
      return document.createTextNode('');
    }
    if (typeof vnode === 'string' || typeof vnode === 'number') {
      return document.createTextNode(String(vnode));
    }
    if (vnode.type === __Frag) {
      const frag = document.createDocumentFragment();
      for (const ch of vnode.children) frag.appendChild(createDom(ch));
      return frag;
    }
    if (typeof vnode.type === 'function') {
      return createDom(vnode.type({ ...vnode.props, children: vnode.children }));
    }
    const el = document.createElement(String(vnode.type));
    for (const [key, val] of Object.entries(vnode.props)) {
      if (key === 'children' || val === undefined || val === null || val === false) continue;
      if (key === 'className' || key === 'class') {
        el.className = String(val);
      } else if (key === 'style' && typeof val === 'object') {
        Object.assign(el.style, val);
      } else if (key.startsWith('on') && typeof val === 'function') {
        const evName = key.slice(2).toLowerCase();
        el.addEventListener(evName === 'change' && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') ? 'input' : evName, val);
      } else if (val === true) {
        el.setAttribute(key, '');
      } else {
        el.setAttribute(key, String(val));
      }
    }
    for (const ch of vnode.children) el.appendChild(createDom(ch));
    return el;
  }

  function rerender() {
    if (!rootComp || !rootEl) return;
    hookIdx = 0;
    const tree = createDom(__h(rootComp, null));
    rootEl.replaceChildren(tree);
  }

  globalThis.React = { createElement: __h, Fragment: __Frag, useState };
  globalThis.useState = useState;
  globalThis.__h = __h;
  globalThis.__Frag = __Frag;
  globalThis.__mountIsland = comp => {
    rootComp = comp;
    rerender();
  };
})();`;

const ISLAND_BASE_STYLE = `
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; font-family: system-ui, -apple-system, sans-serif; color: #0f172a; background: #ffffff; }
  #root { padding: 12px 14px; }
  button { padding: 5px 12px; border: 1px solid #cbd5e1; background: #f8fafc; color: #0f172a; font: inherit; font-weight: 600; cursor: pointer; }
  button:hover { background: #e2e8f0; }
  input, select { padding: 4px 8px; border: 1px solid #cbd5e1; font: inherit; }
`;

function resolveIslandLoader(relPath: string): 'html' | 'js' | 'ts' | 'jsx' | 'tsx' | null {
  const lower = relPath.toLowerCase();
  if (lower.endsWith('.island.html')) return 'html';
  if (lower.endsWith('.island.tsx')) return 'tsx';
  if (lower.endsWith('.island.jsx')) return 'jsx';
  if (lower.endsWith('.island.ts')) return 'ts';
  if (lower.endsWith('.island.js')) return 'js';
  return null;
}

function validateAndPrepareModuleSource(source: string): string {
  // Strip type-only imports and optional `import ... from 'react'` convenience imports; reject all other imports.
  const lines = source.split(/\r?\n/);
  const rewrittenLines: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^import\s+type\b/.test(trimmed)) {
      continue;
    }
    const importMatch = /^import\s+[\s\S]*?\s+from\s+['"]([^'"]+)['"]\s*;?$/.exec(trimmed) ??
      /^import\s+['"]([^'"]+)['"]\s*;?$/.exec(trimmed);
    if (importMatch) {
      if (importMatch[1] === 'react') continue;
      throw new Error(`Disallowed import "${importMatch[1]}" in sandbox island (external/module imports are blocked).`);
    }
    if (/\bimport\s*\(/.test(trimmed)) {
      throw new Error('Dynamic import() is disallowed in sandbox islands.');
    }
    rewrittenLines.push(line);
  }

  let prepared = rewrittenLines.join('\n');
  let hasDefaultComponent = false;

  if (/^\s*export\s+default\s+function\b/m.test(prepared)) {
    hasDefaultComponent = true;
    prepared = prepared.replace(
      /^\s*export\s+default\s+function\s*([A-Za-z_$][\w$]*)?/m,
      (_m, name: string | undefined) => `function ${name || '__IslandDefault'}`,
    );
    const fnNameMatch = /function\s+([A-Za-z_$][\w$]*)/.exec(
      /^\s*export\s+default\s+function\s*([A-Za-z_$][\w$]*)?/m.exec(rewrittenLines.join('\n'))?.[0]
        ?.replace(/export\s+default\s+/, '') ?? '',
    );
    const compIdent = fnNameMatch?.[1] || '__IslandDefault';
    prepared += `\n;if (typeof ${compIdent} === 'function') globalThis.__mountIsland(${compIdent});`;
  } else if (/^\s*export\s+default\b/m.test(prepared)) {
    hasDefaultComponent = true;
    prepared = prepared.replace(/^\s*export\s+default\b/m, 'const __IslandDefault =');
    prepared += `\n;if (typeof __IslandDefault === 'function') globalThis.__mountIsland(__IslandDefault);`;
  }
  void hasDefaultComponent;
  return prepared;
}

export function compileSandboxIslandDocument(relPath: string, rawSource: string): string {
  if (rawSource.length > 512_000) {
    throw new Error('Sandbox island source must be 512 KB or smaller.');
  }
  const loader = resolveIslandLoader(relPath);
  if (!loader) {
    throw new Error(`Unsupported sandbox island extension: ${relPath}`);
  }

  const cspMeta = `<meta charset="UTF-8" /><meta http-equiv="Content-Security-Policy" content="${ISLAND_STRICT_CSP}" />`;

  if (loader === 'html') {
    const stripped = rawSource.replace(
      /<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi,
      '',
    );
    if (/<head\b[^>]*>/i.test(stripped)) {
      return stripped.replace(/<head\b[^>]*>/i, match => `${match}${cspMeta}`);
    }
    return `<!doctype html>\n<html lang="en">\n<head>${cspMeta}<style>${ISLAND_BASE_STYLE}</style></head>\n<body>${stripped}</body>\n</html>`;
  }

  const preparedSource = validateAndPrepareModuleSource(rawSource);
  const transpiler = new Bun.Transpiler({
    loader,
    tsconfig: JSON.stringify({
      compilerOptions: {
        jsx: 'react',
        jsxFactory: '__h',
        jsxFragmentFactory: '__Frag',
      },
    }),
  });
  const jsCode = transpiler.transformSync(preparedSource).replace(/<\/script/gi, '<\\/script');

  return [
    '<!doctype html>',
    '<html lang="en">',
    `<head>${cspMeta}<style>${ISLAND_BASE_STYLE}</style></head>`,
    '<body>',
    '  <div id="root"></div>',
    `  <script>${ISLAND_RUNTIME_PREAMBLE}</script>`,
    `  <script>(() => {\n${jsCode}\n})();</script>`,
    '</body>',
    '</html>',
  ].join('\n');
}
