export class UsageError extends Error {}

export function wantsHelp(argv) {
  return argv.includes('--help') || argv.includes('-h');
}

export function parseArgs(argv, { value = [], flags = [] } = {}) {
  const options = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = eq === -1 ? arg : arg.slice(0, eq);
    let val = eq === -1 ? undefined : arg.slice(eq + 1);
    if (flags.includes(name)) {
      options[name] = true;
      continue;
    }
    if (value.includes(name)) {
      if (val === undefined) val = argv[++i];
      if (val === undefined) throw new UsageError(`Missing value for ${name}`);
      options[name] = val;
      continue;
    }
    throw new UsageError(`Unknown option: ${name}`);
  }
  return { positional, options };
}

export function parsePositiveInt(raw, name, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new UsageError(`${name} must be an integer between ${min} and ${max} (got ${raw})`);
  }
  return value;
}
