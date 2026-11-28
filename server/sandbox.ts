import vm from 'node:vm';

export interface SandboxResult {
  success: boolean;
  logs: Array<{ level: 'log' | 'warn' | 'error' | 'info'; message: string }>;
  result: string | null;
  error: string | null;
  durationMs: number;
}

function safeFormat(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/**
 * Isolated JavaScript execution sandbox with strict timeout and zero filesystem,
 * network, process, or module-loading capabilities.
 */
export function executeInSandbox(code: string): SandboxResult {
  const started = Date.now();
  const logs: SandboxResult['logs'] = [];

  if (typeof code !== 'string' || code.length > 50000) {
    return {
      success: false,
      logs: [],
      result: null,
      error: 'Code payload must be a string under 50,000 characters.',
      durationMs: 0,
    };
  }

  const pushLog = (level: 'log' | 'warn' | 'error' | 'info', args: unknown[]) => {
    if (logs.length >= 200) return;
    const msg = args.map(safeFormat).join(' ').slice(0, 2000);
    logs.push({ level, message: msg });
  };

  const sandboxGlobals = Object.create(null) as Record<string, unknown>;
  sandboxGlobals.console = Object.freeze({
    log: (...args: unknown[]) => pushLog('log', args),
    warn: (...args: unknown[]) => pushLog('warn', args),
    error: (...args: unknown[]) => pushLog('error', args),
    info: (...args: unknown[]) => pushLog('info', args),
  });
  sandboxGlobals.Math = Math;
  sandboxGlobals.Date = Date;
  sandboxGlobals.JSON = JSON;
  sandboxGlobals.Array = Array;
  sandboxGlobals.Object = Object;
  sandboxGlobals.String = String;
  sandboxGlobals.Number = Number;
  sandboxGlobals.Boolean = Boolean;
  sandboxGlobals.RegExp = RegExp;
  sandboxGlobals.Map = Map;
  sandboxGlobals.Set = Set;
  sandboxGlobals.Promise = Promise;
  sandboxGlobals.Error = Error;
  sandboxGlobals.TypeError = TypeError;
  sandboxGlobals.RangeError = RangeError;
  sandboxGlobals.parseInt = parseInt;
  sandboxGlobals.parseFloat = parseFloat;
  sandboxGlobals.isNaN = isNaN;
  sandboxGlobals.isFinite = isFinite;

  const context = vm.createContext(sandboxGlobals, {
    codeGeneration: { strings: false, wasm: false },
  });

  try {
    const script = new vm.Script(`"use strict";\n${code}`, {
      filename: 'luna-sandbox.js',
    });
    const rawResult = script.runInContext(context, { timeout: 1500 });
    return {
      success: true,
      logs,
      result: rawResult === undefined ? null : safeFormat(rawResult),
      error: null,
      durationMs: Date.now() - started,
    };
  } catch (err) {
    const message = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    return {
      success: false,
      logs,
      result: null,
      error: message,
      durationMs: Date.now() - started,
    };
  }
}
