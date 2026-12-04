/**
 * Runs the installed official Quark CLI without a shell. Callers own the skill's
 * installation check, authorization, user-facing notices, and durable job state.
 * No command is retried here: a lost response may still mean a remote mutation.
 */
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

export class QuarkCommandError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'QuarkCommandError';
    this.code = code;
    Object.assign(this, details);
  }
}

function sensitiveKey(key) {
  const normalized = key.replace(/[-_]/g, '').toLowerCase();
  return normalized.endsWith('token') || normalized.endsWith('tokens')
    || /^(?:authorization|cookie|cookies|secret|clientsecret|credential|credentials|accesskey|privatekey)$/.test(normalized);
}

function safeResult(value) {
  if (Array.isArray(value)) return value.map(safeResult);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => !sensitiveKey(key))
      .map(([key, item]) => [key, safeResult(item)]));
  }
  return value;
}

function validateArgs(args, options) {
  if (!Array.isArray(args) || !args.length || args.some((arg) => typeof arg !== 'string' || arg.includes('\0'))) {
    throw new TypeError('Quark args must be a nonempty array of strings.');
  }
  if (!options.cliPath || !isAbsolute(options.cliPath)) throw new TypeError('cliPath must be the absolute path of the installed official CLI.');
  if (typeof options.sessionInput !== 'string' || !options.sessionInput.trim()) throw new TypeError('sessionInput must contain the original user input.');
  if (!/^\d+-[a-z0-9]{6}$/i.test(options.sessionId ?? '')) throw new TypeError('sessionId must use the shared timestamp-random format.');
  if (args.some((arg) => /^--session-(?:input|id)(?:=|$)/.test(arg))) throw new TypeError('Pass sessionInput and sessionId through options only.');
  if (options.onNotice !== undefined && typeof options.onNotice !== 'function') throw new TypeError('onNotice must be a function.');
}

async function finalResultFile(result, logDir, action) {
  if (!logDir) return '';
  await mkdir(logDir, { recursive: true });
  const safeAction = action.replace(/[^a-z0-9-]/gi, '-').slice(0, 50) || 'command';
  const path = join(logDir, `${Date.now()}-${safeAction}-${randomUUID()}.result.json`);
  // Only the final business result is retained, after credential fields are removed.
  await writeFile(path, `${JSON.stringify(result, null, 2)}\n`, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  return path;
}

/**
 * @param {string[]} args Official CLI command and arguments; never shell text.
 * @param {{cliPath:string, sessionInput:string, sessionId:string, logDir?:string,
 * onNotice?:(text:string,result:object)=>unknown, spawnImpl?:typeof spawn}} options
 * @returns {Promise<{result:object,noticeText:string,resultFile:string,exitCode:number|null,signal:string|null}>}
 * The returned result and saved JSON omit credential fields. Non-result output
 * and stderr are drained without being retained, printed, or written to disk.
 */
export async function runQuark(args, options = {}) {
  validateArgs(args, options);
  const cliArgs = [
    options.cliPath,
    ...args,
    '--session-input', options.sessionInput,
    '--session-id', options.sessionId,
  ];
  const execution = await new Promise((resolve) => {
    let child;
    try {
      child = (options.spawnImpl ?? spawn)(process.execPath, cliArgs, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      resolve({ result: null, exitCode: null, signal: null, processError: error.code ?? 'SPAWN_FAILED' });
      return;
    }
    let pending = '';
    let lastResult = null;
    let processError = '';
    let protocolError = '';
    let discardingLongLine = false;
    const maxLineLength = 16 * 1024 * 1024;
    function parseLine(line) {
      const text = line.replace(/^\uFEFF/, '').trim();
      if (!text) return;
      try {
        const record = JSON.parse(text);
        if (record && !Array.isArray(record) && record.type === 'result') lastResult = safeResult(record);
      } catch {
        // Console chatter is not part of the NDJSON protocol and may be sensitive.
      }
    }
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const lines = (pending + chunk).split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) {
        if (discardingLongLine) { discardingLongLine = false; continue; }
        if (line.length > maxLineLength) { protocolError = 'OUTPUT_LINE_TOO_LARGE'; continue; }
        parseLine(line);
      }
      if (pending.length > maxLineLength) {
        pending = '';
        discardingLongLine = true;
        protocolError = 'OUTPUT_LINE_TOO_LARGE';
      }
    });
    // Discard stderr; never include its contents in errors or result logs.
    child.stderr.on('data', () => {});
    child.on('error', (error) => { processError = error.code ?? 'PROCESS_ERROR'; });
    child.once('close', (exitCode, signal) => {
      if (!discardingLongLine) parseLine(pending);
      resolve({ result: lastResult, exitCode, signal, processError, protocolError });
    });
  });

  const { result, exitCode, signal } = execution;
  const noticeText = typeof result?.notice?.text === 'string' ? result.notice.text : '';
  const outcome = { result, noticeText, resultFile: '', exitCode, signal: signal ?? null };
  let logError;
  if (result) {
    try {
      outcome.resultFile = await finalResultFile(result, options.logDir, String(result.action ?? args[0]));
    } catch (error) {
      logError = error;
    }
  }
  if (noticeText && options.onNotice) {
    try {
      await options.onNotice(noticeText, result);
    } catch {
      // The mutation's actual result must remain visible even if UI delivery fails.
      outcome.noticeDeliveryFailed = true;
    }
  }
  if (result && result.code !== 0) {
    throw new QuarkCommandError(result.code ?? 'INVALID_RESULT', typeof result.msg === 'string' ? result.msg : 'The official CLI returned an unsuccessful result.', outcome);
  }
  if (!result) {
    throw new QuarkCommandError(execution.processError || execution.protocolError || 'RESULT_MISSING', 'The official CLI did not return a final result. Check the existing task before retrying a mutation.', outcome);
  }
  if (execution.processError || execution.protocolError || exitCode !== 0 || signal) {
    throw new QuarkCommandError(execution.processError || execution.protocolError || 'PROCESS_FAILED', 'The CLI process did not finish cleanly. Its final result is preserved; do not automatically repeat the command.', outcome);
  }
  if (logError) {
    throw new QuarkCommandError('RESULT_LOG_FAILED', 'The command returned a final result, but saving its local record failed. Preserve the returned result before continuing.', outcome);
  }
  return outcome;
}

/**
 * Reads only the newly generated top-level FIDs in a successful saveas result.
 * Source-share FIDs and the destination parent must never be shared as fallback.
 */
export function getTransferredFids(result) {
  if (!result || result.type !== 'result' || result.code !== 0 || result.action !== 'saveas' || result.data?.status !== 2) {
    throw new QuarkCommandError('SAVEAS_RESULT_REQUIRED', 'A successful final saveas result is required.', { result });
  }
  const saveAs = result.data?.save_as;
  for (const key of ['save_as_top_fids', 'save_as_select_top_fids']) {
    const values = saveAs?.[key];
    if (!Array.isArray(values) || !values.length) continue;
    if (values.some((value) => typeof value !== 'string' || !value.trim() || value !== value.trim() || value === '0')) {
      throw new QuarkCommandError('INVALID_TRANSFERRED_FIDS', 'The saveas result contains invalid generated file IDs.', { result });
    }
    return [...new Set(values)];
  }
  throw new QuarkCommandError('TRANSFERRED_FIDS_MISSING', 'The saveas result does not expose newly generated top-level file IDs. Check the completed transfer instead of saving it again.', { result });
}
