// Logger for a PUBLIC repository's Actions logs: never print document contents, file names,
// order numbers, costs, emails, or secrets. Log counts, stage names, and opaque item ids only.

const SECRET_PATTERNS = [
  /sk-ant-[A-Za-z0-9_-]+/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /ya29\.[A-Za-z0-9._-]+/g,
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
];

export function redact(s) {
  let out = String(s);
  for (const re of SECRET_PATTERNS) out = out.replace(re, "[redacted]");
  return out;
}

const events = [];

export const log = {
  info(msg, data) { emit("info", msg, data); },
  warn(msg, data) { emit("warn", msg, data); },
  error(msg, data) { emit("error", msg, data); },
  /** Everything logged this run, for the internal _log tab. */
  events() { return events.slice(); },
  quiet: false,
};

function emit(level, msg, data) {
  const line = redact(data ? `${msg} ${JSON.stringify(data)}` : msg);
  events.push({ at: new Date().toISOString(), level, line });
  if (!log.quiet) (level === "error" ? console.error : console.log)(`[${level}] ${line}`);
}

/** Converts any thrown error into a short, safe message (no stack traces, no payloads). */
export function safeError(err) {
  const msg = err && err.message ? err.message : String(err);
  return redact(msg).split("\n")[0].slice(0, 200);
}
