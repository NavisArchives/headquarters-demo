const GROUPS = ['business', 'client', 'tool'];
const PROBES = ['http', 'local', 'none'];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const ABSOLUTE_URL = /^https?:\/\//;

/**
 * Validate the project registry.
 * @param {unknown} data
 * @returns {string[]} error strings; empty means valid
 */
export function validateRegistry(data) {
  if (!Array.isArray(data)) return ['registry must be an array'];

  const errors = [];
  const seen = new Set();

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
    if (!GROUPS.includes(p.group)) {
      errors.push(`${at}.group must be one of ${GROUPS.join(', ')}`);
    }

    const probe = p.status?.probe;
    if (!PROBES.includes(probe)) {
      errors.push(`${at}.status.probe must be one of ${PROBES.join(', ')}`);
    }
    if (probe === 'http' && !p.links?.live) {
      errors.push(`${at} uses probe "http" but has no links.live`);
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

    for (const [key, value] of Object.entries(p.links ?? {})) {
      if (typeof value !== 'string' || !ABSOLUTE_URL.test(value)) {
        errors.push(`${at}.links.${key} must be an absolute http(s) URL`);
      }
    }
  });

  return errors;
}
