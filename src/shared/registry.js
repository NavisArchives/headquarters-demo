// What a project IS to the business. `prospect` is Archivio: a scrape and rebuild
// made to win the work, so it is a potential client, not a tool.
const KINDS = ['business', 'client', 'prospect'];
const PROBES = ['http', 'local', 'none'];
const STAGES = ['not_started', 'active'];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ABSOLUTE_URL = /^https?:\/\//;
const HTTPS_URL = /^https:\/\//;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// A probe reads. It never writes. Two rules enforce that here, so a registry
// edit cannot turn a liveness check into an action:
//   1. only GET and HEAD are spellable;
//   2. no probe URL may point into an /api/ path — those are the endpoints
//      that publish, upload, save, translate or revoke on the other side.
const PROBE_METHODS = ['GET', 'HEAD'];

// The whole link vocabulary. Anything else is a typo, and a typo that renders
// as nothing is exactly the silence this registry exists to prevent.
const LINK_KEYS = ['live', 'admin', 'local', 'tools', 'reference', 'repo'];
const SIMPLE_LINK_KEYS = ['live', 'reference', 'repo'];
const SIMPLE_LINK_FIELDS = ['url', 'label'];
const ADMIN_FIELDS = ['url', 'label', 'how', 'auth', 'local_only', 'note', 'restart'];
const RESTART_FIELDS = ['command', 'note'];
const LOCAL_FIELDS = ['url', 'command', 'service', 'cwd', 'note'];
const TOOL_FIELDS = ['name', 'url', 'command', 'purpose'];
const PROBE_FIELDS = ['probe', 'worker', 'url', 'method', 'expect', 'extra'];
const EXTRA_PROBE_FIELDS = ['id', 'label', 'probe', 'url', 'method', 'expect'];

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v) => typeof v === 'string' && v.trim() !== '';

/** Port a URL addresses, taking the scheme default when none is written. */
export function urlPort(url) {
  try {
    const parsed = new URL(url);
    if (parsed.port) return Number(parsed.port);
    return parsed.protocol === 'https:' ? 443 : 80;
  } catch {
    return null;
  }
}

/** The path a URL addresses, lowercased, or null when it does not parse. */
function urlPath(url) {
  try {
    return new URL(url).pathname.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * True for any path that reaches an API surface: `/api/login`, `/API/login`,
 * or a bare `/api`. Those endpoints act — publish, upload, save, translate,
 * revoke — and a probe must never land on one.
 */
export function touchesApi(url) {
  const path = urlPath(url);
  if (!path) return false;
  return path.includes('/api/') || path === '/api' || path.endsWith('/api');
}

function checkKeys(errors, at, value, allowed) {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      errors.push(`${at}.${key} is not a known key (expected: ${allowed.join(', ')})`);
    }
  }
}

function checkUrl(errors, at, value, { https = false, allowInternal = false } = {}) {
  if (typeof value !== 'string' || value === '') {
    errors.push(`${at} must be a URL string`);
    return;
  }
  if (allowInternal && value.startsWith('/') && !value.startsWith('//')) return;
  if (https ? !HTTPS_URL.test(value) : !ABSOLUTE_URL.test(value)) {
    errors.push(`${at} must be an absolute ${https ? 'https' : 'http(s)'} URL${allowInternal ? ' or a path starting with /' : ''}`);
  }
}

/**
 * A probe spec: where to read, how, and which status codes still count as
 * "something answered". Shared by `status` itself and every `status.extra`.
 */
function checkProbeSpec(errors, at, spec, { requireUrl = false } = {}) {
  if (spec.url !== undefined) {
    checkUrl(errors, `${at}.url`, spec.url);
    if (touchesApi(spec.url)) {
      errors.push(`${at}.url must not probe an /api/ path — probes read, endpoints act`);
    }
  } else if (requireUrl) {
    errors.push(`${at}.url is required`);
  }

  if (spec.method !== undefined && !PROBE_METHODS.includes(spec.method)) {
    errors.push(`${at}.method must be one of ${PROBE_METHODS.join(', ')} — a probe never writes`);
  }

  if (spec.expect !== undefined) {
    if (!Array.isArray(spec.expect) || spec.expect.length === 0
        || !spec.expect.every((c) => Number.isInteger(c) && c >= 100 && c <= 599)) {
      errors.push(`${at}.expect must be a non-empty array of HTTP status codes`);
    }
  }
}

function checkLinks(errors, at, project) {
  const links = project.links;
  if (links === undefined) return;
  if (!isObject(links)) {
    errors.push(`${at}.links must be an object`);
    return;
  }
  checkKeys(errors, `${at}.links`, links, LINK_KEYS);

  for (const key of SIMPLE_LINK_KEYS) {
    const value = links[key];
    if (value === undefined) continue;
    const kat = `${at}.links.${key}`;
    if (!isObject(value)) {
      errors.push(`${kat} must be an object with a url`);
      continue;
    }
    checkKeys(errors, kat, value, SIMPLE_LINK_FIELDS);
    checkUrl(errors, `${kat}.url`, value.url, { https: true });
    if (value.label !== undefined && !isText(value.label)) {
      errors.push(`${kat}.label must be a non-empty string`);
    }
  }

  if (links.admin !== undefined) {
    const admins = Array.isArray(links.admin) ? links.admin : [links.admin];
    if (Array.isArray(links.admin) && links.admin.length === 0) {
      errors.push(`${at}.links.admin must not be an empty array`);
    }
    admins.forEach((admin, i) => {
      const aat = Array.isArray(links.admin) ? `${at}.links.admin[${i}]` : `${at}.links.admin`;
      if (!isObject(admin)) {
        errors.push(`${aat} must be an object`);
        return;
      }
      checkKeys(errors, aat, admin, ADMIN_FIELDS);
      checkUrl(errors, `${aat}.url`, admin.url, { allowInternal: true });
      // `how` and `auth` are not decoration. Without them the page can show a
      // door but not say who may open it, which is the question being asked.
      if (!isText(admin.how)) errors.push(`${aat}.how is required — say how it is reached`);
      if (!isText(admin.auth)) errors.push(`${aat}.auth is required — say what guards it`);
      if (admin.local_only !== undefined && typeof admin.local_only !== 'boolean') {
        errors.push(`${aat}.local_only must be a boolean`);
      }
      for (const key of ['label', 'note']) {
        if (admin[key] !== undefined && !isText(admin[key])) {
          errors.push(`${aat}.${key} must be a non-empty string`);
        }
      }
      // What to run when the door is shut. The page shows it only then.
      if (admin.restart !== undefined) {
        if (!isObject(admin.restart)) {
          errors.push(`${aat}.restart must be an object`);
        } else {
          checkKeys(errors, `${aat}.restart`, admin.restart, RESTART_FIELDS);
          if (!isText(admin.restart.command)) {
            errors.push(`${aat}.restart.command is required — say what brings it back`);
          }
          if (admin.restart.note !== undefined && !isText(admin.restart.note)) {
            errors.push(`${aat}.restart.note must be a non-empty string`);
          }
        }
      }
    });
  }

  if (links.local !== undefined) {
    const local = links.local;
    const lat = `${at}.links.local`;
    if (!isObject(local)) {
      errors.push(`${lat} must be an object`);
    } else {
      checkKeys(errors, lat, local, LOCAL_FIELDS);
      checkUrl(errors, `${lat}.url`, local.url);

      // One source of truth per port: either the command lives in
      // local.services and this names it, or there is no services block and
      // the command lives here. Never both.
      const hasService = local.service !== undefined;
      const hasCommand = local.command !== undefined;
      if (hasService && hasCommand) {
        errors.push(`${lat} must carry either service or command, not both — the service already has the command`);
      } else if (!hasService && !hasCommand) {
        errors.push(`${lat} needs a service name or a command — otherwise nobody can start it`);
      }
      if (hasCommand && !isText(local.command)) {
        errors.push(`${lat}.command must be a non-empty string`);
      }
      if (hasService) {
        const services = project.local?.services;
        const service = Array.isArray(services)
          ? services.find((s) => s?.id === local.service)
          : undefined;
        if (!service) {
          errors.push(`${lat}.service "${local.service}" matches no local.services entry`);
        } else if (Number.isInteger(service.port) && urlPort(local.url) !== service.port) {
          errors.push(`${lat}.url port does not match local.services "${local.service}" port ${service.port}`);
        }
      }
      if (local.cwd !== undefined && (typeof local.cwd !== 'string' || !local.cwd.startsWith('/'))) {
        errors.push(`${lat}.cwd must be absolute`);
      }
      if (local.note !== undefined && !isText(local.note)) {
        errors.push(`${lat}.note must be a non-empty string`);
      }
    }
  }

  if (links.tools !== undefined) {
    if (!Array.isArray(links.tools) || links.tools.length === 0) {
      errors.push(`${at}.links.tools must be a non-empty array`);
    } else {
      links.tools.forEach((tool, i) => {
        const tat = `${at}.links.tools[${i}]`;
        if (!isObject(tool)) {
          errors.push(`${tat} must be an object`);
          return;
        }
        checkKeys(errors, tat, tool, TOOL_FIELDS);
        if (!isText(tool.name)) errors.push(`${tat}.name is required`);
        // A tool with no purpose is a name nobody can act on.
        if (!isText(tool.purpose)) errors.push(`${tat}.purpose is required`);
        if (tool.url !== undefined) checkUrl(errors, `${tat}.url`, tool.url, { allowInternal: true });
        if (tool.command !== undefined && !isText(tool.command)) {
          errors.push(`${tat}.command must be a non-empty string`);
        }
      });
    }
  }
}

/**
 * Validate the project registry.
 * @param {unknown} data
 * @returns {string[]} error strings; empty means valid
 */
export function validateRegistry(data) {
  if (!Array.isArray(data)) return ['registry must be an array'];

  const errors = [];
  const seen = new Set();
  const parents = [];

  data.forEach((project, index) => {
    const at = `projects[${index}]`;
    const p = project ?? {};

    if (typeof p.slug !== 'string' || !SLUG.test(p.slug)) {
      errors.push(`${at}.slug must be kebab-case`);
    } else if (seen.has(p.slug)) {
      errors.push(`${at}.slug duplicates "${p.slug}"`);
    } else {
      seen.add(p.slug);
    }

    if (!p.name) errors.push(`${at}.name is required`);
    if (!p.description) errors.push(`${at}.description is required`);
    if (!KINDS.includes(p.kind)) {
      errors.push(`${at}.kind must be one of ${KINDS.join(', ')}`);
    }
    if (p.stage !== undefined && !STAGES.includes(p.stage)) {
      errors.push(`${at}.stage must be one of ${STAGES.join(', ')}`);
    }
    // A not-started project that lives inside another one says so, by slug,
    // so the page can link there instead of showing four empty rows.
    if (p.parent !== undefined) {
      if (typeof p.parent !== 'string' || !SLUG.test(p.parent)) {
        errors.push(`${at}.parent must be kebab-case`);
      } else if (p.parent === p.slug) {
        errors.push(`${at}.parent cannot be itself`);
      } else {
        parents.push([at, p.parent]);
      }
    }

    const status = isObject(p.status) ? p.status : {};
    const probe = status.probe;
    if (!PROBES.includes(probe)) {
      errors.push(`${at}.status.probe must be one of ${PROBES.join(', ')}`);
    }
    if (isObject(p.status)) {
      checkKeys(errors, `${at}.status`, status, PROBE_FIELDS);
      checkProbeSpec(errors, `${at}.status`, status);
      if (status.extra !== undefined) {
        if (!Array.isArray(status.extra) || status.extra.length === 0) {
          errors.push(`${at}.status.extra must be a non-empty array`);
        } else {
          const ids = new Set();
          status.extra.forEach((extra, i) => {
            const eat = `${at}.status.extra[${i}]`;
            if (!isObject(extra)) {
              errors.push(`${eat} must be an object`);
              return;
            }
            checkKeys(errors, eat, extra, EXTRA_PROBE_FIELDS);
            if (typeof extra.id !== 'string' || !SLUG.test(extra.id)) {
              errors.push(`${eat}.id must be kebab-case`);
            } else if (ids.has(extra.id)) {
              errors.push(`${eat}.id duplicates "${extra.id}"`);
            } else {
              ids.add(extra.id);
            }
            if (!isText(extra.label)) errors.push(`${eat}.label is required`);
            if (extra.probe !== 'http') errors.push(`${eat}.probe must be "http"`);
            checkProbeSpec(errors, eat, extra, { requireUrl: true });
          });
        }
      }
    }
    if (probe === 'http' && !p.links?.live?.url && !status.url) {
      errors.push(`${at} uses probe "http" but has no links.live.url`);
    }
    // With no status.url, links.live.url IS what gets probed, so it carries
    // the probe rule too.
    if (probe === 'http' && !status.url && p.links?.live?.url && touchesApi(p.links.live.url)) {
      errors.push(`${at}.links.live.url is probed, so it must not be an /api/ path`);
    }
    if (probe === 'local' && !p.local) {
      errors.push(`${at} uses probe "local" but has no local block`);
    }

    if (p.local) {
      if (typeof p.local.path !== 'string' || !p.local.path.startsWith('/')) {
        errors.push(`${at}.local.path must be absolute`);
      }
      if (!Array.isArray(p.local.services) || p.local.services.length === 0) {
        errors.push(`${at}.local.services must be a non-empty array`);
      } else {
        const ids = new Set();
        p.local.services.forEach((service, serviceIndex) => {
          const sat = `${at}.local.services[${serviceIndex}]`;
          const s = service ?? {};
          if (typeof s.id !== 'string' || !SLUG.test(s.id)) {
            errors.push(`${sat}.id must be kebab-case`);
          } else if (ids.has(s.id)) {
            errors.push(`${sat}.id duplicates "${s.id}"`);
          } else {
            ids.add(s.id);
          }
          if (!s.label) errors.push(`${sat}.label is required`);
          if (!Array.isArray(s.run) || s.run.length === 0
              || !s.run.every((a) => typeof a === 'string')) {
            errors.push(`${sat}.run must be a non-empty argv array`);
          }
          if (!Number.isInteger(s.port)) errors.push(`${sat}.port must be an integer`);
          // Some services exist on the card but must never be started from
          // HQ: launchd owns them, or a human does. `manual` says so, and the
          // Mac bridge refuses to run them.
          if (s.manual !== undefined && typeof s.manual !== 'boolean') {
            errors.push(`${sat}.manual must be a boolean`);
          }
          if (s.env !== undefined) {
            if (typeof s.env !== 'object' || s.env === null || Array.isArray(s.env)) {
              errors.push(`${sat}.env must be an object`);
            } else if (!Object.values(s.env).every((v) => typeof v === 'string')) {
              errors.push(`${sat}.env values must all be strings`);
            }
          }
        });
      }
    }

    if (p.notes !== undefined) {
      if (!Array.isArray(p.notes) || p.notes.length === 0) {
        errors.push(`${at}.notes must be a non-empty array`);
      } else {
        p.notes.forEach((note, i) => {
          const nat = `${at}.notes[${i}]`;
          if (!isObject(note)) {
            errors.push(`${nat} must be an object`);
            return;
          }
          checkKeys(errors, nat, note, ['date', 'text']);
          // Undated state rots silently. A date lets the page say how old it is.
          if (typeof note.date !== 'string' || !DATE.test(note.date)) {
            errors.push(`${nat}.date must be YYYY-MM-DD`);
          }
          if (!isText(note.text)) errors.push(`${nat}.text is required`);
        });
      }
    }

    checkLinks(errors, at, p);
  });

  for (const [at, parent] of parents) {
    if (!seen.has(parent)) errors.push(`${at}.parent "${parent}" is not a project in this registry`);
  }

  return errors;
}

/** Every probe a registry would issue, flattened: `{ slug, id, url, method, expect }`. */
export function probeTargets(registry) {
  const targets = [];
  for (const project of registry ?? []) {
    const status = project?.status ?? {};
    if (status.probe === 'http') {
      const url = status.url ?? project.links?.live?.url;
      if (url) {
        targets.push({
          slug: project.slug, id: 'live', url, method: status.method ?? 'HEAD', expect: status.expect,
        });
      }
    }
    for (const extra of status.extra ?? []) {
      targets.push({
        slug: project.slug, id: extra.id, url: extra.url, method: extra.method ?? 'HEAD', expect: extra.expect,
      });
    }
  }
  return targets;
}

/**
 * Every service HQ could address, flattened: `{ slug, name, port, url, manual }`.
 * The same flattening the Mac bridge does over the same file — this side uses
 * it to refuse an unknown slug/name pair before any request leaves the Worker.
 */
export function localServices(registry) {
  const out = [];
  for (const project of registry ?? []) {
    const services = project?.local?.services;
    if (!Array.isArray(services)) continue;
    const link = project.links?.local ?? {};
    for (const service of services) {
      if (!service?.id || !Number.isInteger(service.port)) continue;
      out.push({
        slug: project.slug,
        name: service.id,
        label: service.label ?? service.id,
        port: service.port,
        url: link.service === service.id && link.url ? link.url : `http://localhost:${service.port}`,
        manual: service.manual === true,
      });
    }
  }
  return out;
}
