import { readJSON } from './util.js';

const schemas = Object.fromEntries(
  ['git', 'npm', 'github', 'gitlab'].map(namespace => [
    namespace,
    readJSON(new URL(`../schema/${namespace}.json`, import.meta.url))
  ])
);

const NAMESPACE_SCHEMAS = new Set(Object.keys(schemas));
const DYNAMIC_NAMESPACES = new Set(['hooks', 'plugins']);
const ARRAY_PATHS = new Set(['github.assets', 'gitlab.assets']);
const EXTRA_LEAVES = {
  'github.update': 'boolean',
  'github.retryMinTimeout': 'mixed',
  'npm.publishPackageManager': 'string'
};
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const ALIASES = { c: 'config', d: 'dry-run', h: 'help', i: 'increment', v: 'version', V: 'verbose' };
const MIRRORS = { config: 'c', 'dry-run': 'd', help: 'h', increment: 'i', version: 'v' };

const TOP_LEVEL = {
  config: 'string',
  'dry-run': 'boolean',
  ci: 'boolean',
  help: 'boolean',
  increment: 'mixed',
  'only-version': 'boolean',
  'release-version': 'boolean',
  changelog: 'boolean',
  quiet: 'boolean',
  version: 'boolean',
  verbose: 'count',
  snapshot: 'mixed',
  preRelease: 'mixed',
  preReleaseId: 'string',
  preReleaseBase: 'string',
  extends: 'string',
  configDir: 'string'
};

const parseError = (code, message) => Object.assign(new Error(message), { code });

const unknownOption = name => parseError('ERR_PARSE_ARGS_UNKNOWN_OPTION', `Unknown option "--${name}"`);

const invalidValue = (name, detail) =>
  parseError(
    'ERR_PARSE_ARGS_INVALID_OPTION_VALUE',
    detail === undefined ? `Option "--${name}" requires a value` : `Invalid value "${detail}" for option "--${name}"`
  );

const stripQuotes = value =>
  typeof value === 'string' &&
  value.length > 1 &&
  ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
    ? value.slice(1, -1)
    : value;

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

const variantList = schema => [schema, ...(schema.anyOf ?? []), ...(schema.oneOf ?? [])];

function getProperties(schema) {
  if (schema.properties) return schema.properties;
  for (const variant of [...(schema.anyOf ?? []), ...(schema.oneOf ?? [])]) {
    const properties = getProperties(variant);
    if (properties) return properties;
  }
  return null;
}

function kindOf(schema, dottedPath) {
  if (dottedPath in EXTRA_LEAVES) return EXTRA_LEAVES[dottedPath];
  if (ARRAY_PATHS.has(dottedPath)) return 'array';

  let hasBoolean = false;
  let hasString = false;
  let hasArray = false;

  for (const node of variantList(schema)) {
    const types = Array.isArray(node.type) ? node.type : node.type ? [node.type] : [];
    for (const type of types) {
      if (type === 'boolean') hasBoolean = true;
      else if (type === 'string' || type === 'integer' || type === 'number') hasString = true;
      else if (type === 'array') hasArray = true;
    }
    if (typeof node.const === 'string') hasString = true;
    if (typeof node.const === 'boolean') hasBoolean = true;
  }

  if (hasArray && !hasString && !hasBoolean) return 'array';
  if (hasBoolean && !hasString && !hasArray) return 'boolean';
  return 'mixed';
}

function resolveLeaf(namespace, segments) {
  const dottedPath = `${namespace}.${segments.join('.')}`;
  if (dottedPath in EXTRA_LEAVES) return { kind: EXTRA_LEAVES[dottedPath], path: segments };

  let node = schemas[namespace];
  const path = [];

  for (let i = 0; i < segments.length; i++) {
    const properties = getProperties(node);
    if (!properties) {
      return { kind: 'mixed', path: [...path, ...segments.slice(i)] };
    }
    const segment = segments[i];
    if (!(segment in properties)) {
      throw unknownOption(dottedPath);
    }
    path.push(segment);
    node = properties[segment];
  }

  return { kind: kindOf(node, dottedPath), path };
}

function resolveOption(name) {
  const segments = name.split('.');
  const [head, ...rest] = segments;

  if (rest.length === 0) {
    if (head in TOP_LEVEL) return { kind: TOP_LEVEL[head], path: [head] };
    if (NAMESPACE_SCHEMAS.has(head) || DYNAMIC_NAMESPACES.has(head)) {
      return { kind: 'namespace', path: [head] };
    }
    throw unknownOption(name);
  }

  if (NAMESPACE_SCHEMAS.has(head)) {
    const leaf = resolveLeaf(head, rest);
    return { kind: leaf.kind, path: [head, ...leaf.path] };
  }

  if (head === 'hooks') return { kind: 'hook', path: ['hooks', rest.join('.')] };

  if (head === 'plugins') {
    const [plugin, ...optionPath] = rest;
    return { kind: 'plugin', path: ['plugins', plugin, ...optionPath] };
  }

  throw unknownOption(name);
}

function assignOption(result, path, value, mode = 'set') {
  for (const segment of path) {
    if (UNSAFE_KEYS.has(segment)) {
      throw new Error(`Unsafe option path "${path.join('.')}"`);
    }
  }

  let node = result;
  for (const segment of path.slice(0, -1)) {
    if (node[segment] === undefined) {
      node[segment] = {};
    } else if (!isObject(node[segment])) {
      throw new Error(`Conflicting option "--${path.join('.')}"`);
    }
    node = node[segment];
  }

  const leaf = path.at(-1);
  const existing = node[leaf];

  if (mode === 'array') {
    if (existing === undefined) node[leaf] = [value];
    else if (Array.isArray(existing)) existing.push(value);
    else throw new Error(`Conflicting option "--${path.join('.')}"`);
    return;
  }

  if (mode === 'append') {
    if (existing === undefined) node[leaf] = value;
    else if (Array.isArray(existing)) existing.push(value);
    else node[leaf] = [existing, value];
    return;
  }

  if (existing !== undefined && isObject(existing) !== isObject(value)) {
    throw new Error(`Conflicting option "--${path.join('.')}"`);
  }
  node[leaf] = value;
}

export function parseCliArguments(args) {
  const result = {};
  const positionals = [];
  let endOfOptions = false;
  let verboseState;
  let i = 0;

  const peek = () => (i < args.length ? args[i] : undefined);
  const isValueToken = token => token !== undefined && !token.startsWith('-');

  const bumpVerbose = () => {
    verboseState = (typeof verboseState === 'number' ? verboseState : 0) + 1;
  };

  const parseBoolean = (raw, name) => {
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    throw invalidValue(name, raw);
  };

  const parseMixed = raw => {
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return raw;
  };

  const setOption = (path, value, mode) => {
    assignOption(result, path, value, mode);
    if (path.length === 1 && path[0] in MIRRORS) {
      result[MIRRORS[path[0]]] = value;
    }
  };

  const applyOption = (name, inline, hasInline, negated) => {
    if (hasInline) inline = stripQuotes(inline);
    const { kind, path } = resolveOption(name);
    const display = `--${name}`;

    const requireValue = () => {
      if (hasInline) return stripQuotes(inline);
      const token = peek();
      if (isValueToken(token)) {
        i++;
        return stripQuotes(token);
      }
      throw invalidValue(name);
    };

    const consumeBooleanLiteral = () => {
      const token = peek();
      if (token === 'true' || token === 'false') {
        i++;
        return token === 'true';
      }
      return undefined;
    };

    switch (kind) {
      case 'boolean': {
        let value;
        if (negated) value = false;
        else if (hasInline) value = parseBoolean(inline, name);
        else value = consumeBooleanLiteral() ?? true;
        setOption(path, value);
        break;
      }
      case 'mixed':
      case 'namespace': {
        let value;
        if (negated) value = false;
        else if (hasInline) value = parseMixed(inline);
        else if (kind === 'mixed') {
          value = consumeBooleanLiteral();
          if (value === undefined) {
            const token = peek();
            value = isValueToken(token) ? (i++, stripQuotes(token)) : true;
          }
        } else {
          value = true;
        }
        setOption(path, value);
        break;
      }
      case 'string': {
        setOption(path, negated ? false : requireValue());
        break;
      }
      case 'array': {
        if (negated) setOption(path, false);
        else setOption(path, requireValue(), 'array');
        break;
      }
      case 'hook': {
        if (negated) {
          setOption(path, false);
          break;
        }
        const token = hasInline ? undefined : peek();
        if (!hasInline && !isValueToken(token)) {
          throw new Error(`Option "${display}" requires a command`);
        }
        if (!hasInline) i++;
        setOption(path, hasInline ? stripQuotes(inline) : stripQuotes(token), 'append');
        break;
      }
      case 'plugin': {
        let value;
        if (negated) value = false;
        else if (hasInline) value = stripQuotes(inline);
        else value = true;
        setOption(path, value, 'append');
        break;
      }
      case 'count': {
        if (negated) verboseState = false;
        else if (hasInline) {
          if (inline === 'false') verboseState = false;
          else if (inline === 'true') bumpVerbose();
          else if (/^\d+$/.test(inline)) verboseState = Number(inline);
          else throw invalidValue(name, inline);
        } else bumpVerbose();
        break;
      }
      default:
        throw unknownOption(name);
    }
  };

  const applyShort = token => {
    let body = token.slice(1);
    let inline;
    let hasInline = false;
    const eq = body.indexOf('=');
    if (eq !== -1) {
      inline = body.slice(eq + 1);
      hasInline = true;
      body = body.slice(0, eq);
    }

    const chars = [...body];
    const known = chars.length > 0 && chars.every(char => char in ALIASES);
    if (!known) throw unknownOption(token);

    chars.forEach((char, index) => {
      const last = index === chars.length - 1;
      applyOption(ALIASES[char], last ? inline : undefined, last && hasInline, false);
    });
  };

  const applyLong = token => {
    let body = token.slice(2);
    let inline;
    let hasInline = false;
    const eq = body.indexOf('=');
    if (eq !== -1) {
      inline = body.slice(eq + 1);
      hasInline = true;
      body = body.slice(0, eq);
    }

    let name = body;
    let negated = false;
    if (name.startsWith('no-')) {
      negated = true;
      name = name.slice(3);
    }
    if (!name) throw unknownOption(body);

    applyOption(name, inline, hasInline && !negated, negated);
  };

  while (i < args.length) {
    const token = args[i++];
    if (endOfOptions) {
      positionals.push(token);
    } else if (token === '--') {
      endOfOptions = true;
    } else if (token.startsWith('--')) {
      applyLong(token);
    } else if (token.startsWith('-') && token !== '-') {
      applyShort(token);
    } else {
      positionals.push(token);
    }
  }

  if (positionals.length > 1) {
    throw new Error(`Unexpected positional argument "${positionals[1]}"`);
  }
  if (positionals.length === 1) {
    setOption(['increment'], positionals[0]);
  }
  if (verboseState !== undefined) {
    result.verbose = verboseState;
  }

  return result;
}

export default parseCliArguments;
