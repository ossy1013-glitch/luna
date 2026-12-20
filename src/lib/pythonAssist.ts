export interface PySuggestion {
  label: string;
  insertText: string;
  cursorOffset: number; // Offset from start of insertText where caret should land
  kind: 'fn' | 'kw' | 'snip' | 'mod' | 'var' | 'cls';
  detail: string;
}

export interface PyLiveHint {
  line: number;
  message: string;
  fixLabel?: string;
  applyFix?: (code: string) => string;
}

export interface PyIssue {
  id: string;
  line: number;
  severity: 'error' | 'warning';
  category: 'Syntax' | 'Punctuation' | 'Typo' | 'Keyword' | 'Operator' | 'Indentation';
  original: string;
  suggestion: string;
  message: string;
  applyFix?: (code: string) => string;
}

const BUILTIN_SUGGESTIONS: PySuggestion[] = [
  // Core Functions
  { label: 'print', insertText: 'print()', cursorOffset: 6, kind: 'fn', detail: 'print(*values, sep=" ", end="\\n")' },
  { label: 'input', insertText: 'input("")', cursorOffset: 7, kind: 'fn', detail: 'input(prompt) -> str' },
  { label: 'len', insertText: 'len()', cursorOffset: 4, kind: 'fn', detail: 'len(obj) -> int' },
  { label: 'range', insertText: 'range()', cursorOffset: 6, kind: 'fn', detail: 'range(start, stop[, step])' },
  { label: 'int', insertText: 'int()', cursorOffset: 4, kind: 'fn', detail: 'int(x=0) -> integer' },
  { label: 'float', insertText: 'float()', cursorOffset: 6, kind: 'fn', detail: 'float(x=0) -> float' },
  { label: 'str', insertText: 'str()', cursorOffset: 4, kind: 'fn', detail: 'str(obj) -> string' },
  { label: 'bool', insertText: 'bool()', cursorOffset: 5, kind: 'fn', detail: 'bool(x) -> True/False' },
  { label: 'list', insertText: 'list()', cursorOffset: 5, kind: 'fn', detail: 'list(iterable)' },
  { label: 'dict', insertText: 'dict()', cursorOffset: 5, kind: 'fn', detail: 'dict(**kwargs)' },
  { label: 'set', insertText: 'set()', cursorOffset: 4, kind: 'fn', detail: 'set(iterable)' },
  { label: 'tuple', insertText: 'tuple()', cursorOffset: 6, kind: 'fn', detail: 'tuple(iterable)' },
  { label: 'sum', insertText: 'sum()', cursorOffset: 4, kind: 'fn', detail: 'sum(iterable, start=0)' },
  { label: 'min', insertText: 'min()', cursorOffset: 4, kind: 'fn', detail: 'min(iterable)' },
  { label: 'max', insertText: 'max()', cursorOffset: 4, kind: 'fn', detail: 'max(iterable)' },
  { label: 'abs', insertText: 'abs()', cursorOffset: 4, kind: 'fn', detail: 'abs(number)' },
  { label: 'round', insertText: 'round()', cursorOffset: 6, kind: 'fn', detail: 'round(number, ndigits)' },
  { label: 'sorted', insertText: 'sorted()', cursorOffset: 7, kind: 'fn', detail: 'sorted(iterable, reverse=False)' },
  { label: 'reversed', insertText: 'reversed()', cursorOffset: 9, kind: 'fn', detail: 'reversed(seq)' },
  { label: 'enumerate', insertText: 'enumerate()', cursorOffset: 10, kind: 'fn', detail: 'enumerate(iterable, start=0)' },
  { label: 'zip', insertText: 'zip()', cursorOffset: 4, kind: 'fn', detail: 'zip(*iterables)' },
  { label: 'map', insertText: 'map()', cursorOffset: 4, kind: 'fn', detail: 'map(func, iterable)' },
  { label: 'filter', insertText: 'filter()', cursorOffset: 7, kind: 'fn', detail: 'filter(func, iterable)' },
  { label: 'type', insertText: 'type()', cursorOffset: 5, kind: 'fn', detail: 'type(obj)' },
  { label: 'isinstance', insertText: 'isinstance()', cursorOffset: 11, kind: 'fn', detail: 'isinstance(obj, classinfo)' },
  { label: 'open', insertText: 'open("", "r")', cursorOffset: 6, kind: 'fn', detail: 'open(file, mode="r")' },
  { label: 'any', insertText: 'any()', cursorOffset: 4, kind: 'fn', detail: 'any(iterable) -> bool' },
  { label: 'all', insertText: 'all()', cursorOffset: 4, kind: 'fn', detail: 'all(iterable) -> bool' },
  { label: 'pow', insertText: 'pow()', cursorOffset: 4, kind: 'fn', detail: 'pow(base, exp)' },
  { label: 'ord', insertText: 'ord()', cursorOffset: 4, kind: 'fn', detail: 'ord(char) -> int' },
  { label: 'chr', insertText: 'chr()', cursorOffset: 4, kind: 'fn', detail: 'chr(code) -> str' },
  { label: 'format', insertText: 'format()', cursorOffset: 7, kind: 'fn', detail: 'format(value, spec)' },

  // Common methods (work great after dot `.`)
  { label: 'append', insertText: 'append()', cursorOffset: 7, kind: 'fn', detail: 'list.append(item)' },
  { label: 'extend', insertText: 'extend()', cursorOffset: 7, kind: 'fn', detail: 'list.extend(iterable)' },
  { label: 'insert', insertText: 'insert()', cursorOffset: 7, kind: 'fn', detail: 'list.insert(index, item)' },
  { label: 'remove', insertText: 'remove()', cursorOffset: 7, kind: 'fn', detail: 'list.remove(value)' },
  { label: 'pop', insertText: 'pop()', cursorOffset: 4, kind: 'fn', detail: 'list.pop(index=-1)' },
  { label: 'sort', insertText: 'sort()', cursorOffset: 5, kind: 'fn', detail: 'list.sort(reverse=False)' },
  { label: 'split', insertText: 'split()', cursorOffset: 6, kind: 'fn', detail: 'str.split(sep=None)' },
  { label: 'join', insertText: 'join()', cursorOffset: 5, kind: 'fn', detail: 'str.join(iterable)' },
  { label: 'strip', insertText: 'strip()', cursorOffset: 6, kind: 'fn', detail: 'str.strip()' },
  { label: 'replace', insertText: 'replace("", "")', cursorOffset: 9, kind: 'fn', detail: 'str.replace(old, new)' },
  { label: 'lower', insertText: 'lower()', cursorOffset: 7, kind: 'fn', detail: 'str.lower()' },
  { label: 'upper', insertText: 'upper()', cursorOffset: 7, kind: 'fn', detail: 'str.upper()' },
  { label: 'title', insertText: 'title()', cursorOffset: 7, kind: 'fn', detail: 'str.title()' },
  { label: 'startswith', insertText: 'startswith("")', cursorOffset: 12, kind: 'fn', detail: 'str.startswith(prefix)' },
  { label: 'endswith', insertText: 'endswith("")', cursorOffset: 10, kind: 'fn', detail: 'str.endswith(suffix)' },
  { label: 'find', insertText: 'find("")', cursorOffset: 6, kind: 'fn', detail: 'str.find(sub)' },
  { label: 'count', insertText: 'count()', cursorOffset: 6, kind: 'fn', detail: 'seq.count(value)' },
  { label: 'items', insertText: 'items()', cursorOffset: 7, kind: 'fn', detail: 'dict.items()' },
  { label: 'keys', insertText: 'keys()', cursorOffset: 6, kind: 'fn', detail: 'dict.keys()' },
  { label: 'values', insertText: 'values()', cursorOffset: 8, kind: 'fn', detail: 'dict.values()' },
  { label: 'get', insertText: 'get()', cursorOffset: 4, kind: 'fn', detail: 'dict.get(key, default)' },
  { label: 'update', insertText: 'update()', cursorOffset: 7, kind: 'fn', detail: 'dict.update(other)' },

  // mBlock-style Smart Snippets (auto-closes structure + colon + indentation!)
  {
    label: 'for',
    insertText: 'for i in range():\n    ',
    cursorOffset: 15,
    kind: 'snip',
    detail: 'for loop with range() and body',
  },
  {
    label: 'for item in',
    insertText: 'for item in :\n    ',
    cursorOffset: 12,
    kind: 'snip',
    detail: 'for-each loop',
  },
  {
    label: 'if',
    insertText: 'if :\n    ',
    cursorOffset: 3,
    kind: 'snip',
    detail: 'if condition block',
  },
  {
    label: 'ifelse',
    insertText: 'if :\n    \nelse:\n    ',
    cursorOffset: 3,
    kind: 'snip',
    detail: 'if / else block',
  },
  {
    label: 'elif',
    insertText: 'elif :\n    ',
    cursorOffset: 5,
    kind: 'snip',
    detail: 'else-if branch',
  },
  {
    label: 'else',
    insertText: 'else:\n    ',
    cursorOffset: 10,
    kind: 'snip',
    detail: 'else branch',
  },
  {
    label: 'while',
    insertText: 'while :\n    ',
    cursorOffset: 6,
    kind: 'snip',
    detail: 'while loop block',
  },
  {
    label: 'def',
    insertText: 'def name():\n    ',
    cursorOffset: 4,
    kind: 'snip',
    detail: 'define a function',
  },
  {
    label: 'class',
    insertText: 'class Name:\n    def __init__(self):\n        ',
    cursorOffset: 6,
    kind: 'snip',
    detail: 'define a class with __init__',
  },
  {
    label: 'try',
    insertText: 'try:\n    \nexcept Exception as e:\n    print(e)',
    cursorOffset: 9,
    kind: 'snip',
    detail: 'try / except error handler',
  },
  {
    label: 'with',
    insertText: 'with open("", "r") as f:\n    ',
    cursorOffset: 11,
    kind: 'snip',
    detail: 'context manager block',
  },
  {
    label: 'main',
    insertText: 'if __name__ == "__main__":\n    ',
    cursorOffset: 31,
    kind: 'snip',
    detail: 'main entry guard',
  },
  {
    label: 'listcomp',
    insertText: '[x for x in ]',
    cursorOffset: 12,
    kind: 'snip',
    detail: 'list comprehension',
  },
  {
    label: 'lambda',
    insertText: 'lambda x: ',
    cursorOffset: 10,
    kind: 'snip',
    detail: 'inline anonymous function',
  },

  // Keywords
  ...[
    'import',
    'from',
    'as',
    'return',
    'break',
    'continue',
    'pass',
    'True',
    'False',
    'None',
    'and',
    'or',
    'not',
    'in',
    'is',
    'yield',
    'global',
    'nonlocal',
    'raise',
    'assert',
    'async',
    'await',
    'match',
    'case',
    'finally',
    'del',
  ].map((kw): PySuggestion => ({
    label: kw,
    insertText: kw + (['return', 'import', 'from', 'as', 'in', 'is', 'and', 'or', 'not', 'raise', 'assert', 'yield', 'async', 'await', 'match', 'case'].includes(kw) ? ' ' : ''),
    cursorOffset: kw.length + (['return', 'import', 'from', 'as', 'in', 'is', 'and', 'or', 'not', 'raise', 'assert', 'yield', 'async', 'await', 'match', 'case'].includes(kw) ? 1 : 0),
    kind: 'kw',
    detail: 'Python keyword',
  })),

  // Standard library modules
  ...[
    'math',
    'random',
    'json',
    're',
    'datetime',
    'time',
    'statistics',
    'collections',
    'itertools',
    'functools',
    'dataclasses',
    'typing',
    'heapq',
    'bisect',
    'string',
    'decimal',
    'fractions',
    'csv',
    'io',
    'sys',
    'os',
    'copy',
    'enum',
    'abc',
    'hashlib',
    'base64',
    'textwrap',
    'operator',
  ].map((mod): PySuggestion => ({
    label: mod,
    insertText: mod,
    cursorOffset: mod.length,
    kind: 'mod',
    detail: 'Python stdlib module',
  })),
];

const BUILTIN_CALL_NAMES = BUILTIN_SUGGESTIONS.filter((s) => s.kind === 'fn').map((s) => s.label);

export const STDLIB_MODULES = new Set([
  'math', 'random', 'json', 're', 'datetime', 'time', 'statistics', 'collections',
  'itertools', 'functools', 'dataclasses', 'typing', 'heapq', 'bisect', 'string',
  'decimal', 'fractions', 'csv', 'io', 'sys', 'os', 'copy', 'enum', 'abc',
  'hashlib', 'base64', 'textwrap', 'operator', 'pathlib', 'ast', 'dis', 'traceback',
  'inspect', 'numbers', 'cmath', 'array', 'queue', 'struct', 'zlib', 'gzip',
  'unittest', 'doctest', 'difflib', 'pprint', 'calendar', 'bisect', 'gc', 'weakref',
  '__future__', 'builtins', 'importlib', 'types', 'warnings', 'contextlib',
]);

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function isSubsequence(needle: string, haystack: string): boolean {
  let i = 0;
  for (let j = 0; j < haystack.length && i < needle.length; j++) {
    if (needle[i] === haystack[j]) i++;
  }
  return i === needle.length;
}

export function extractWorkspaceSymbols(files: Array<{ name: string; content: string }>): PySuggestion[] {
  const seen = new Set<string>(BUILTIN_SUGGESTIONS.map((s) => s.label));
  const out: PySuggestion[] = [];

  for (const file of files) {
    const modName = file.name.replace(/\.py$/i, '');
    if (modName && !seen.has(modName)) {
      seen.add(modName);
      out.push({ label: modName, insertText: modName, cursorOffset: modName.length, kind: 'mod', detail: `Local file (${file.name})` });
    }
    const content = file.content || '';
    for (const m of content.matchAll(/^\s*def\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*\(([^)]*)\)/gm)) {
      const name = m[1];
      if (!seen.has(name)) {
        seen.add(name);
        const args = m[2].trim();
        out.push({
          label: name,
          insertText: `${name}()`,
          cursorOffset: args ? name.length + 1 : name.length + 2,
          kind: 'fn',
          detail: `def ${name}(${args})`,
        });
      }
    }
    for (const m of content.matchAll(/^\s*class\s+([a-zA-Z_][a-zA-Z0-9_]*)/gm)) {
      const name = m[1];
      if (!seen.has(name)) {
        seen.add(name);
        out.push({
          label: name,
          insertText: `${name}()`,
          cursorOffset: name.length + 1,
          kind: 'cls',
          detail: `class ${name}`,
        });
      }
    }
    for (const m of content.matchAll(/^\s*([a-zA-Z_][a-zA-Z0-9_]*)\s*=(?!=)/gm)) {
      const name = m[1];
      if (!seen.has(name) && !name.startsWith('__')) {
        seen.add(name);
        out.push({
          label: name,
          insertText: name,
          cursorOffset: name.length,
          kind: 'var',
          detail: `variable (${file.name})`,
        });
      }
    }
  }
  return out;
}

export function getClosestSuggestions(
  prefix: string,
  workspaceSymbols: PySuggestion[],
  afterDot: boolean,
  limit = 7,
): PySuggestion[] {
  const q = prefix.trim().toLowerCase();
  const pool = [...workspaceSymbols, ...BUILTIN_SUGGESTIONS];

  if (!q) {
    if (afterDot) {
      return BUILTIN_SUGGESTIONS.filter((s) =>
        ['append', 'extend', 'split', 'join', 'strip', 'replace', 'lower', 'upper', 'items', 'keys', 'values', 'get', 'sort', 'pop'].includes(s.label),
      ).slice(0, limit);
    }
    return BUILTIN_SUGGESTIONS.filter((s) =>
      ['print', 'input', 'for', 'if', 'def', 'while', 'class', 'import'].includes(s.label),
    ).slice(0, limit);
  }

  const scored: Array<{ s: PySuggestion; score: number }> = [];
  for (const s of pool) {
    if (afterDot && (s.kind === 'kw' || s.kind === 'snip' || s.kind === 'mod')) continue;
    const lbl = s.label.toLowerCase();
    if (lbl === q) continue; // Already typed exact match

    let score = 0;
    if (lbl.startsWith(q)) {
      score = 100 - (lbl.length - q.length) * 0.5;
    } else if (lbl.includes(q)) {
      score = 72 - lbl.indexOf(q);
    } else if (q.length >= 2 && isSubsequence(q, lbl)) {
      score = 52 - (lbl.length - q.length) * 0.8;
    } else if (q.length >= 3) {
      const dist = levenshtein(q, lbl);
      if (dist <= 2) {
        score = 48 - dist * 12;
      }
    }

    if (score > 0) {
      if (s.kind === 'snip') score += 4;
      if (s.kind === 'fn') score += 2;
      scored.push({ s, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((x) => x.s);
}

/**
 * Splits a Python line into its code portion (outside string literals and comments)
 * so Grammarly-style checks never flag words inside quotes or comments.
 */
function stripStringsAndComments(line: string): string {
  let out = '';
  let q: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (!q && ch === '#') break;
    if (q) {
      if (ch === '\\') {
        out += '  ';
        i++;
        continue;
      }
      if (line.slice(i, i + q.length) === q) {
        out += ' '.repeat(q.length);
        i += q.length - 1;
        q = null;
      } else {
        out += ' ';
      }
      continue;
    }
    const triple = line.slice(i, i + 3);
    if (triple === '"""' || triple === "'''") {
      q = triple;
      out += '   ';
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      q = ch;
      out += ' ';
      continue;
    }
    out += ch;
  }
  return out;
}

/**
 * Grammarly-style client-side analyzer returning all detected Python mistakes
 * with clear original -> suggested fixes so we can ALWAYS ask the user before applying.
 */
export function analyzePythonIssues(code: string, workspaceSymbols: PySuggestion[]): PyIssue[] {
  const lines = code.split('\n');
  const issues: PyIssue[] = [];
  const seen = new Set<string>();

  const pushIssue = (issue: PyIssue) => {
    if (seen.has(issue.id)) return;
    seen.add(issue.id);
    issues.push(issue);
  };

  // 1. Check bracket / paren / brace balance and unclosed quotes
  const openMap: Record<string, string> = { '(': ')', '[': ']', '{': '}' };
  const closeMap: Record<string, string> = { ')': '(', ']': '[', '}': '{' };
  const stack: Array<{ ch: string; line: number }> = [];
  let inQuote: string | null = null;
  let quoteLine = 1;

  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (!inQuote && ch === '#') break;
      if (inQuote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (line.slice(i, i + inQuote.length) === inQuote) {
          i += inQuote.length - 1;
          inQuote = null;
        }
        continue;
      }
      const triple = line.slice(i, i + 3);
      if (triple === '"""' || triple === "'''") {
        inQuote = triple;
        quoteLine = li + 1;
        i += 2;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inQuote = ch;
        quoteLine = li + 1;
        continue;
      }
      if (openMap[ch]) {
        stack.push({ ch, line: li + 1 });
      } else if (closeMap[ch]) {
        const top = stack[stack.length - 1];
        if (top && top.ch === closeMap[ch]) {
          stack.pop();
        } else {
          const lineNum = li + 1;
          const col = i;
          pushIssue({
            id: `extra-close-${lineNum}-${col}-${ch}`,
            line: lineNum,
            severity: 'error',
            category: 'Punctuation',
            original: ch,
            suggestion: '(remove)',
            message: `Extra closing "${ch}" with no matching "${closeMap[ch]}".`,
            applyFix: (src: string) => {
              const arr = src.split('\n');
              const target = arr[lineNum - 1] || '';
              if (target[col] === ch) {
                arr[lineNum - 1] = `${target.slice(0, col)}${target.slice(col + 1)}`;
              } else {
                const pos = target.lastIndexOf(ch);
                if (pos >= 0) arr[lineNum - 1] = `${target.slice(0, pos)}${target.slice(pos + 1)}`;
              }
              return arr.join('\n');
            },
          });
        }
      }
    }

    // Single-line quote left open at end of line
    if (inQuote === '"' || inQuote === "'") {
      const q = inQuote;
      const lineNum = li + 1;
      const snippet = line.trim().slice(-24);
      pushIssue({
        id: `unclosed-quote-${lineNum}-${q}`,
        line: lineNum,
        severity: 'error',
        category: 'Punctuation',
        original: snippet,
        suggestion: `${snippet}${q}`,
        message: `Unclosed quote ${q} at the end of line ${lineNum}.`,
        applyFix: (src: string) => {
          const arr = src.split('\n');
          if (arr[lineNum - 1] !== undefined) {
            arr[lineNum - 1] = `${arr[lineNum - 1]}${q}`;
          }
          return arr.join('\n');
        },
      });
      inQuote = null; // continue scanning remaining lines for additional mistakes
    }
  }

  if (inQuote) {
    const q = inQuote;
    pushIssue({
      id: `unclosed-triple-${quoteLine}`,
      line: quoteLine,
      severity: 'error',
      category: 'Punctuation',
      original: `${q}...`,
      suggestion: `${q}...${q}`,
      message: `Unclosed triple quote ${q} started on line ${quoteLine}.`,
      applyFix: (src: string) => `${src}${q}`,
    });
  }

  for (const missing of [...stack].reverse()) {
    const closer = openMap[missing.ch];
    const lineNum = missing.line;
    const rawLine = (lines[lineNum - 1] || '').trimEnd();
    pushIssue({
      id: `unclosed-bracket-${lineNum}-${missing.ch}`,
      line: lineNum,
      severity: 'error',
      category: 'Punctuation',
      original: rawLine.trim().slice(-24) || missing.ch,
      suggestion: `${rawLine.trim().slice(-24)}${closer}`,
      message: `Missing closing "${closer}" for "${missing.ch}" opened on line ${lineNum}.`,
      applyFix: (src: string) => {
        const arr = src.split('\n');
        const idx = Math.min(arr.length - 1, lineNum - 1);
        const hashIdx = arr[idx].indexOf('#');
        if (hashIdx >= 0) {
          arr[idx] = `${arr[idx].slice(0, hashIdx).trimEnd()}${closer} ${arr[idx].slice(hashIdx)}`;
        } else {
          arr[idx] = `${arr[idx].trimEnd()}${closer}`;
        }
        return arr.join('\n');
      },
    });
  }

  // 2. Per-line checks for colons, assignment-in-condition, JS-isms, and builtin typos
  const knownNames = new Set([
    ...BUILTIN_CALL_NAMES,
    ...workspaceSymbols.map((s) => s.label),
  ]);

  let insideTriple = false;
  let tripleChar = '';

  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    const lineNum = li + 1;

    // Skip lines completely inside multi-line triple-quoted strings
    if (insideTriple) {
      if (raw.includes(tripleChar)) {
        insideTriple = false;
      }
      continue;
    }
    const tripleMatch = raw.match(/("""|''')/);
    if (tripleMatch) {
      const tok = tripleMatch[1];
      const count = raw.split(tok).length - 1;
      if (count % 2 === 1) {
        insideTriple = true;
        tripleChar = tok;
      }
      continue;
    }

    const codeOnly = stripStringsAndComments(raw).trimEnd();
    const trimmed = codeOnly.trim();
    if (!trimmed) continue;

    // 2a. `else if` -> `elif`
    if (/^else\s+if\b/.test(trimmed)) {
      pushIssue({
        id: `elseif-${lineNum}`,
        line: lineNum,
        severity: 'error',
        category: 'Keyword',
        original: 'else if',
        suggestion: 'elif',
        message: 'Python uses "elif" instead of "else if".',
        applyFix: (src: string) => {
          const arr = src.split('\n');
          arr[lineNum - 1] = (arr[lineNum - 1] || '').replace(/\belse\s+if\b/, 'elif');
          return arr.join('\n');
        },
      });
    }

    // 2b. Missing ":" at end of compound block headers
    if (/^(def|class|if|elif|else|for|while|try|except|finally|with)\b/.test(trimmed)) {
      if (!trimmed.endsWith(':') && !trimmed.endsWith('\\') && !trimmed.endsWith(',')) {
        const preview = trimmed.slice(-24);
        pushIssue({
          id: `missing-colon-${lineNum}`,
          line: lineNum,
          severity: 'error',
          category: 'Syntax',
          original: preview,
          suggestion: `${preview}:`,
          message: `Compound statement is missing ":" at the end of line ${lineNum}.`,
          applyFix: (src: string) => {
            const arr = src.split('\n');
            const target = arr[lineNum - 1] || '';
            const hashIdx = target.indexOf('#');
            if (hashIdx >= 0) {
              arr[lineNum - 1] = `${target.slice(0, hashIdx).trimEnd()}: ${target.slice(hashIdx)}`;
            } else {
              arr[lineNum - 1] = `${target.trimEnd()}:`;
            }
            return arr.join('\n');
          },
        });
      }
    }

    // 2c. Single "=" assignment inside if/elif/while condition (e.g. `if x = 5:`)
    const condMatch = trimmed.match(/^(if|elif|while)\s+(.+?):?\s*$/);
    if (condMatch) {
      const condBody = condMatch[2];
      // Match single `=` not preceded by !, <, >, =, : and not followed by =
      const eqMatch = condBody.match(/(?<![!<>=:])=(?![=])/);
      if (eqMatch) {
        const rawTrim = raw.trim();
        pushIssue({
          id: `assign-in-cond-${lineNum}`,
          line: lineNum,
          severity: 'error',
          category: 'Operator',
          original: '=',
          suggestion: '==',
          message: `Use "==" to compare values in "${condMatch[1]}" instead of "=" (assignment).`,
          applyFix: (src: string) => {
            const arr = src.split('\n');
            const target = arr[lineNum - 1] || '';
            arr[lineNum - 1] = target.replace(/(?<![!<>=:])=(?![=])/, '==');
            return arr.join('\n');
          },
        });
        void rawTrim;
      }
    }

    // 2d. `console.log(` -> `print(`
    if (/\bconsole\.log\s*\(/.test(codeOnly)) {
      pushIssue({
        id: `console-log-${lineNum}`,
        line: lineNum,
        severity: 'error',
        category: 'Keyword',
        original: 'console.log',
        suggestion: 'print',
        message: 'Python uses print() instead of console.log().',
        applyFix: (src: string) => {
          const arr = src.split('\n');
          arr[lineNum - 1] = (arr[lineNum - 1] || '').replace(/\bconsole\.log\b/g, 'print');
          return arr.join('\n');
        },
      });
    }

    // 2e. `true` / `false` / `null` -> `True` / `False` / `None`
    const jsLiteralMap: Array<{ wrong: string; right: string }> = [
      { wrong: 'true', right: 'True' },
      { wrong: 'false', right: 'False' },
      { wrong: 'null', right: 'None' },
    ];
    for (const pair of jsLiteralMap) {
      const re = new RegExp(`(?<![.\\w])${pair.wrong}(?!\\w)`);
      if (re.test(codeOnly)) {
        pushIssue({
          id: `js-lit-${pair.wrong}-${lineNum}`,
          line: lineNum,
          severity: 'error',
          category: 'Keyword',
          original: pair.wrong,
          suggestion: pair.right,
          message: `Python is case-sensitive: use "${pair.right}" instead of "${pair.wrong}".`,
          applyFix: (src: string) => {
            const arr = src.split('\n');
            const target = arr[lineNum - 1] || '';
            const safeRe = new RegExp(`(?<![.\\w])${pair.wrong}(?!\\w)`, 'g');
            // Avoid replacing inside quoted strings on the same line
            const hashIdx = target.indexOf('#');
            const codePart = hashIdx >= 0 ? target.slice(0, hashIdx) : target;
            const commentPart = hashIdx >= 0 ? target.slice(hashIdx) : '';
            arr[lineNum - 1] = codePart.replace(safeRe, pair.right) + commentPart;
            return arr.join('\n');
          },
        });
      }
    }

    // 2f. `&&` / `||` -> `and` / `or`
    if (codeOnly.includes('&&')) {
      pushIssue({
        id: `op-and-${lineNum}`,
        line: lineNum,
        severity: 'error',
        category: 'Operator',
        original: '&&',
        suggestion: 'and',
        message: 'Python uses the word "and" instead of "&&".',
        applyFix: (src: string) => {
          const arr = src.split('\n');
          arr[lineNum - 1] = (arr[lineNum - 1] || '').replace(/&&/g, 'and');
          return arr.join('\n');
        },
      });
    }
    if (codeOnly.includes('||')) {
      pushIssue({
        id: `op-or-${lineNum}`,
        line: lineNum,
        severity: 'error',
        category: 'Operator',
        original: '||',
        suggestion: 'or',
        message: 'Python uses the word "or" instead of "||".',
        applyFix: (src: string) => {
          const arr = src.split('\n');
          arr[lineNum - 1] = (arr[lineNum - 1] || '').replace(/\|\|/g, 'or');
          return arr.join('\n');
        },
      });
    }

    // 2g. Likely typo in standalone function calls like `prnt("hi")` -> `print`
    for (const m of codeOnly.matchAll(/(?<![.\w])([a-zA-Z_][a-zA-Z0-9_]*)\s*\(/g)) {
      const fnName = m[1];
      if (knownNames.has(fnName) || fnName.length < 3) continue;
      if (new RegExp(`\\b(def|class|if|elif|while|for|return|assert|yield|except)\\s+${fnName}\\b`).test(codeOnly)) {
        continue;
      }
      if (fnName === 'console') continue;
      let bestMatch = '';
      let bestDist = 3;
      for (const candidate of BUILTIN_CALL_NAMES) {
        const d = levenshtein(fnName.toLowerCase(), candidate.toLowerCase());
        if (d > 0 && d < bestDist) {
          bestDist = d;
          bestMatch = candidate;
        }
      }
      if (bestMatch) {
        pushIssue({
          id: `typo-${lineNum}-${fnName}`,
          line: lineNum,
          severity: 'warning',
          category: 'Typo',
          original: fnName,
          suggestion: bestMatch,
          message: `Possible typo: did you mean "${bestMatch}" instead of "${fnName}"?`,
          applyFix: (src: string) => {
            const arr = src.split('\n');
            arr[lineNum - 1] = (arr[lineNum - 1] || '').replace(new RegExp(`(?<![.\\w])${fnName}(?=\\s*\\()`), bestMatch);
            return arr.join('\n');
          },
        });
      }
    }
  }

  // 3. IndentationError detection & exact auto-fix (skipping multi-line brackets & triple-quoted strings)
  const indentStack: number[] = [0];
  let expectsIndent = false;
  let parentIndentForBlock = 0;
  let bracketDepth = 0;
  let indentInsideTriple = false;
  let indentTripleChar = '';

  const formatIndentLabel = (spaces: number) =>
    spaces === 0 ? '0 spaces (no indent)' : `${spaces} space${spaces === 1 ? '' : 's'}`;

  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    const lineNum = li + 1;

    if (indentInsideTriple) {
      if (raw.includes(indentTripleChar)) indentInsideTriple = false;
      continue;
    }
    const tripleTok = raw.match(/("""|''')/);
    if (tripleTok && (raw.split(tripleTok[1]).length - 1) % 2 === 1) {
      // Check if triple-quote starts at a bad indent before entering
      const strippedTriple = stripStringsAndComments(raw);
      void strippedTriple;
      indentInsideTriple = true;
      indentTripleChar = tripleTok[1];
      expectsIndent = false;
      continue;
    }

    const codePortion = stripStringsAndComments(raw);
    const trimmedCode = codePortion.trim();
    if (!trimmedCode) {
      // Ignore blank or comment-only lines for indentation stack tracking
      continue;
    }

    // Track continuation lines inside (), [], {} so wrapped arguments aren't flagged
    const startsInContinuation = bracketDepth > 0;
    let deltaBrackets = 0;
    for (const ch of codePortion) {
      if (ch === '(' || ch === '[' || ch === '{') deltaBrackets++;
      else if (ch === ')' || ch === ']' || ch === '}') deltaBrackets--;
    }

    if (!startsInContinuation) {
      const leadingMatch = raw.match(/^([ \t]*)/);
      const rawLeading = leadingMatch ? leadingMatch[1] : '';
      const hasTabs = rawLeading.includes('\t');
      const currentIndent = rawLeading.replace(/\t/g, '    ').length;
      const topIndent = indentStack[indentStack.length - 1];

      let targetIndent = currentIndent;
      let reason = '';

      if (expectsIndent) {
        const expected = parentIndentForBlock + 4;
        if (currentIndent <= parentIndentForBlock) {
          targetIndent = expected;
          reason = `Expected indented block after ":" on line ${lineNum - 1} (${formatIndentLabel(expected)}).`;
        } else if (currentIndent !== expected) {
          // Accept consistent non-4-space indents? Snap to 4-space block standard for clarity.
          targetIndent = expected;
          reason = `Inconsistent indentation: expected ${formatIndentLabel(expected)} after ":".`;
        }
        indentStack.push(targetIndent);
        expectsIndent = false;
      } else if (currentIndent > topIndent) {
        targetIndent = topIndent;
        reason = `Unexpected indentation (${formatIndentLabel(currentIndent)}). Expected ${formatIndentLabel(topIndent)}.`;
      } else if (currentIndent < topIndent) {
        if (!indentStack.includes(currentIndent)) {
          // Pick closest valid enclosing indent level in stack
          let best = 0;
          for (const lvl of indentStack) {
            if (Math.abs(lvl - currentIndent) <= Math.abs(best - currentIndent)) {
              best = lvl;
            }
          }
          targetIndent = best;
          reason = `Unindent does not match any outer block (${formatIndentLabel(currentIndent)}). Align to ${formatIndentLabel(targetIndent)}.`;
        }
        while (indentStack.length > 1 && indentStack[indentStack.length - 1] > targetIndent) {
          indentStack.pop();
        }
      }

      if (hasTabs && !reason) {
        reason = 'Tab character used for indentation. Use 4 spaces per indent level.';
      }

      if (reason || hasTabs) {
        const fixedSpaces = ' '.repeat(Math.max(0, targetIndent));
        const readable = raw.trim().slice(0, 18);
        const originalLabel = hasTabs
          ? `${rawLeading.replace(/\t/g, '→').replace(/ /g, '·')}${readable}`
          : `${formatIndentLabel(currentIndent)}: ${readable}`;
        const suggestionLabel = `${formatIndentLabel(targetIndent)}: ${readable}`;
        pushIssue({
          id: `indent-${lineNum}-${targetIndent}`,
          line: lineNum,
          severity: 'error',
          category: 'Indentation',
          original: originalLabel,
          suggestion: suggestionLabel,
          message: reason,
          applyFix: (src: string) => {
            const arr = src.split('\n');
            const target = arr[lineNum - 1] || '';
            arr[lineNum - 1] = `${fixedSpaces}${target.replace(/^[ \t]*/, '')}`;
            return arr.join('\n');
          },
        });
      }

      // Check whether this logical line opens a new block (Wait until continuation ends if multiline)
      if (bracketDepth + deltaBrackets <= 0 && trimmedCode.endsWith(':')) {
        // Ignore single-line suite like `if x: return 1`
        const isBlockHeader = /^(async\s+def|def|class|if|elif|else|for|async\s+for|while|try|except|finally|with|async\s+with|match|case)\b/.test(
          trimmedCode,
        );
        if (isBlockHeader) {
          expectsIndent = true;
          parentIndentForBlock = targetIndent;
        }
      }
    } else if (bracketDepth + deltaBrackets <= 0 && trimmedCode.endsWith(':')) {
      expectsIndent = true;
      parentIndentForBlock = indentStack[indentStack.length - 1];
    }

    bracketDepth = Math.max(0, bracketDepth + deltaBrackets);
  }

  return issues.sort((a, b) => a.line - b.line);
}

/**
 * Applies a chosen list of Grammarly-style fixes after explicit user approval.
 */
export function applyPythonFixes(code: string, selectedIssues: PyIssue[]): string {
  let next = code;
  for (const issue of selectedIssues) {
    if (issue.applyFix) {
      next = issue.applyFix(next);
    }
  }
  return next;
}

/**
 * Backwards-compatible helper returning the single highest-priority hint.
 */
export function analyzePythonHints(code: string, workspaceSymbols: PySuggestion[]): PyLiveHint | null {
  const first = analyzePythonIssues(code, workspaceSymbols)[0];
  if (!first) return null;
  return {
    line: first.line,
    message: first.message,
    fixLabel: first.applyFix ? `Change to ${first.suggestion}` : undefined,
    applyFix: first.applyFix,
  };
}

export function needsExternalPackages(code: string, localFiles: Array<{ name: string }>): boolean {
  const localMods = new Set(localFiles.map((f) => f.name.replace(/\.py$/i, '')));
  for (const m of code.matchAll(/^\s*(?:import|from)\s+([a-zA-Z_][a-zA-Z0-9_]*)/gm)) {
    const root = m[1];
    if (!STDLIB_MODULES.has(root) && !localMods.has(root)) {
      return true;
    }
  }
  return false;
}
