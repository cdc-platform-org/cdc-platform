/**
 * Production rules of the CDC guard (S7, plus the S2/S3 cases that live in cloud CLIs): deploys,
 * Azure/Vercel changes, database migrations against a non-local DB, write requests to the live API,
 * GitHub changes, and cloud commands that print secrets. All of them ASK — the owner approves them
 * one by one (CLAUDE.md §6: "Deploy only via scripts/deploy-prod.ps1 with explicit approval").
 * Called from lib/guard-shell.mjs for every simple command; cases in tests/guard.test.mjs.
 */
import { cmdName } from './shell.mjs';

const ask = (rule, reason) => ({ decision: 'ask', rule, reason });
const PROD_HOST_RE = /(?:^|[/.@])(?:[\w-]+\.)*(?:azurewebsites\.net|cdc\.org\.ge)(?=[:/?#]|$)/i;
const HTTP_TOOLS = new Set(['curl', 'wget', 'http', 'https', 'xh', 'invoke-webrequest', 'iwr', 'invoke-restmethod', 'irm']);
const LOCAL_DB_RE = /^(?:localhost|127\.0\.0\.1|::1|\[::1\]|host\.docker\.internal|postgres|db)$/i;

/** Args after `tool` when it runs directly or through npx / pnpm dlx|exec / npm exec. */
function toolArgs(c, tool) {
  if (c.name === tool) return c.args;
  const a = c.args;
  let k = -1;
  if (['npx', 'pnpx', 'bunx'].includes(c.name)) k = a.findIndex((x) => !x.startsWith('-'));
  else if ((c.name === 'pnpm' || c.name === 'npm' || c.name === 'yarn') && ['dlx', 'exec'].includes(a[0])) k = a.findIndex((x, j) => j > 0 && !x.startsWith('-'));
  else if (c.name === 'pnpm' || c.name === 'yarn') k = a[0] && !a[0].startsWith('-') ? 0 : -1;
  if (k < 0 || cmdName(a[k]).replace(/@.*$/, '') !== tool) return null;
  return a.slice(k + 1);
}

function azRule(c) {
  const l = c.args.map((x) => x.toLowerCase());
  const [g, s1, s2, s3] = l.filter((x) => !x.startsWith('-'));
  const change = (what) => ask('S7', `\`az ${what}\` changes production Azure resources — the owner's explicit OK is needed (deploys go through scripts/deploy-prod.ps1).`);
  const leak = (what) => ask('S2', `\`az ${what}\` prints secret values into the conversation. List names only (e.g. --query "[].name") or ask the owner.`);
  if (g === 'acr') {
    if (['build', 'run', 'import', 'delete', 'purge'].includes(s1)) return change(`acr ${s1}`);
    if (s1 === 'credential' || (s1 === 'login' && l.includes('--expose-token'))) return leak(`acr ${s1}`);
  }
  if (g === 'webapp' || g === 'functionapp') {
    if (['restart', 'stop', 'start', 'delete', 'deploy', 'up', 'create', 'update', 'scale'].includes(s1)) return change(`${g} ${s1}`);
    if (s1 === 'config' && ['appsettings', 'connection-string'].includes(s2)) {
      if (s3 === 'list') {
        const q = l.indexOf('--query');
        const namesOnly = q >= 0 && /name/.test(l[q + 1] ?? '') && !/value/.test(l[q + 1] ?? '');
        return namesOnly ? null : leak(`${g} config ${s2} list`);
      }
      if (s3 && s3 !== 'show') return change(`${g} config ${s2} ${s3}`);
    }
    if (s1 === 'config' && (s2 === 'set' || ['set', 'add', 'remove', 'delete', 'update', 'create'].includes(s3))) return change(`${g} config ${s2} ${s3 ?? ''}`.trim());
    if (s1 === 'sitecontainers' && !['list', 'show', 'status', 'get-status', 'log'].includes(s2)) return change(`${g} sitecontainers ${s2}`);
    if (s1 === 'deployment') {
      if (/publishing-(?:credentials|profiles)/.test(s2 ?? '')) return leak(`${g} deployment ${s2}`);
      if (!['list', 'show', 'log'].includes(s2)) return change(`${g} deployment ${s2 ?? ''}`.trim());
    }
  }
  if (g === 'containerapp') {
    if (['update', 'up', 'create', 'delete'].includes(s1) || (s1 === 'revision' && ['restart', 'activate', 'deactivate'].includes(s2))) return change(`containerapp ${s1}`);
    if (s1 === 'secret' && ['show', 'list'].includes(s2)) return leak('containerapp secret');
    if (s1 === 'secret') return change(`containerapp secret ${s2 ?? ''}`.trim());
  }
  if (g === 'postgres') {
    if (s2 === 'show-connection-string') return leak(`postgres ${s1} show-connection-string`);
    if (['delete', 'stop', 'restart', 'update', 'create', 'execute', 'restore', 'replica', 'migrate', 'upgrade', 'connect'].includes(s2) ||
        (['parameter', 'firewall-rule', 'db', 'ad-admin', 'identity'].includes(s2) && ['set', 'create', 'update', 'delete'].includes(s3))) return change(`postgres ${s1} ${s2} ${s3 ?? ''}`.trim());
  }
  if (g === 'storage') {
    if (s1 === 'account' && (s2 === 'keys' || s2 === 'show-connection-string')) return leak(`storage account ${s2}`);
    if (s1 === 'account' && ['delete', 'update', 'create'].includes(s2)) return change(`storage account ${s2}`);
    if (['blob', 'container', 'share', 'file', 'fs', 'directory', 'queue', 'table'].includes(s1)) {
      if (s2 === 'generate-sas' || s3 === 'generate-sas') return leak(`storage ${s1} generate-sas`);
      if (['delete', 'delete-batch', 'set-permission', 'undelete'].includes(s2) || s3 === 'delete' ||
          (['lease', 'policy', 'metadata', 'immutability-policy', 'legal-hold'].includes(s2) && s3 && !['show', 'list'].includes(s3))) return change(`storage ${s1} ${s2} ${s3 ?? ''}`.trim());
    }
  }
  if (g === 'keyvault') {
    if (s1 === 'secret' && ['show', 'download', 'backup'].includes(s2)) return leak(`keyvault secret ${s2}`);
    if (['set', 'delete', 'purge', 'recover', 'restore', 'set-attributes'].includes(s2)) return change(`keyvault ${s1} ${s2}`);
  }
  if ((g === 'group' || g === 'resource') && ['delete', 'move'].includes(s1)) return change(`${g} ${s1}`);
  if (g === 'role' && s1 === 'assignment' && ['create', 'delete', 'update'].includes(s2)) return change(`role assignment ${s2}`);
  if (g === 'ad' && ['sp', 'app'].includes(s1) && (s2 === 'create-for-rbac' || (s2 === 'credential' && ['reset', 'create'].includes(s3)))) return leak(`ad ${s1} ${s2}`);
  if (g === 'account' && s1 === 'get-access-token') return leak('account get-access-token');
  if (g === 'cognitiveservices' && s1 === 'account' && s2 === 'keys') return leak('cognitiveservices account keys');
  if (g === 'rest') {
    const k = l.findIndex((x) => x === '--method' || x === '-m');
    const method = k >= 0 ? l[k + 1] : 'get';
    if (!['get', 'head'].includes(method)) return change(`rest --method ${method}`);
  }
  return null;
}

function vercelRule(c) {
  const v = toolArgs(c, 'vercel');
  if (!v) return null;
  const l = v.map((x) => x.toLowerCase());
  const p = l.filter((x) => !x.startsWith('-'));
  if (l.includes('--prod') || l.includes('--production') || ['promote', 'rollback', 'remove', 'rm', 'alias', 'domains', 'dns', 'certs', 'pull'].includes(p[0]) ||
      (p[0] === 'env' && ['add', 'rm', 'remove', 'pull', 'update'].includes(p[1]))) {
    return ask('S7', `\`vercel ${p.join(' ')}\` touches the production Vercel project (deploy, promote, env or domains) — the owner's explicit OK is needed.`);
  }
  return null;
}

function prismaRule(c) {
  const v = toolArgs(c, 'prisma');
  if (!v) return null;
  const [g, s] = v.filter((x) => !x.startsWith('-')).map((x) => x.toLowerCase());
  if ((g === 'migrate' && ['deploy', 'reset', 'resolve'].includes(s)) || (g === 'db' && ['push', 'execute', 'seed'].includes(s))) {
    return ask('S7', `\`prisma ${g} ${s}\` changes a database — confirm DATABASE_URL is the local one (\`npx prisma migrate status\` names the host). Production migrations run only through scripts/deploy-prod.ps1.`);
  }
  return null;
}

function pgRule(c) {
  if (!['psql', 'pg_dump', 'pg_dumpall', 'pg_restore'].includes(c.name)) return null;
  const a = c.args;
  let host = null;
  for (let k = 0; k < a.length; k++) {
    if (a[k] === '-h' || a[k] === '--host') host = a[k + 1];
    else if (a[k].startsWith('--host=')) host = a[k].slice(7);
    else if (/^postgres(?:ql)?:\/\//i.test(a[k])) host = (a[k].match(/@([^/:?]+)/) ?? [])[1] ?? null;
    else if (/\bhost=([^\s]+)/i.test(a[k])) host = a[k].match(/\bhost=([^\s]+)/i)[1];
  }
  return host && !LOCAL_DB_RE.test(host) ? ask('S7', `connects to a non-local database (${host}) — the owner's OK is needed.`) : null;
}

function httpRule(c) {
  if (!HTTP_TOOLS.has(c.name)) return null;
  const a = c.args;
  const url = a.find((x) => PROD_HOST_RE.test(x.replace(/^https?:\/\//i, '/')));
  if (!url) return null;
  let write = ['http', 'https', 'xh'].includes(c.name) && /^(?:post|put|patch|delete)$/i.test(a[0] ?? '');
  for (let k = 0; k < a.length; k++) {
    const x = a[k];
    const next = a[k + 1] ?? '';
    if ((x === '-X' || x === '--request') && !/^(?:get|head|options)$/i.test(next)) write = true;
    if (/^-X[A-Za-z]+$/.test(x) && !/^-X(?:GET|HEAD|OPTIONS)$/i.test(x)) write = true;
    if (/^(?:-d|-F|-T|--data(?:-raw|-binary|-urlencode|-ascii)?|--form(?:-string)?|--json|--upload-file|--post-data|--post-file|--body-data|--body-file)(?:=.*)?$/.test(x)) write = true;
    if (/^-method$/i.test(x) && !/^(?:get|head|options|default)$/i.test(next)) write = true;
    if (/^-(?:body|infile)$/i.test(x)) write = true;
    if (/^--method=/i.test(x) && !/=(?:get|head)$/i.test(x)) write = true;
  }
  return write ? ask('S7', `sends a write request to production (${url}) — it changes live data (for example creates accounts). Read-only GET smoke tests are fine; writes need the owner's OK.`) : null;
}

function ghRule(c) {
  if (c.name !== 'gh') return null;
  const l = c.args.map((x) => x.toLowerCase());
  const [g, s] = l.filter((x) => !x.startsWith('-'));
  const MUTATING = {
    pr: ['create', 'merge', 'close', 'reopen', 'edit', 'comment', 'review', 'ready'],
    issue: ['create', 'close', 'reopen', 'edit', 'comment', 'delete', 'transfer'],
    repo: ['create', 'delete', 'edit', 'fork', 'rename', 'sync', 'archive', 'set-default'],
    release: ['create', 'delete', 'edit', 'upload'],
    workflow: ['run', 'enable', 'disable'],
    run: ['rerun', 'cancel', 'delete'],
    secret: ['set', 'delete', 'remove'],
    variable: ['set', 'delete'],
    gist: ['create', 'edit', 'delete'],
    label: ['create', 'edit', 'delete'],
    cache: ['delete'],
  };
  let mutating = MUTATING[g]?.includes(s) ?? false;
  if (g === 'api') {
    const k = l.findIndex((x) => x === '-x' || x === '--method');
    if (k >= 0 && !['get', 'head'].includes(l[k + 1])) mutating = true;
    if (l.some((x) => ['-f', '--field', '--raw-field', '--input'].includes(x))) mutating = true;
  }
  return mutating ? ask('S3', `\`gh ${g} ${s ?? ''}\` changes GitHub — the project is frozen there (code lives on Azure DevOps) and GitHub activity can start the paid QA autofix.`) : null;
}

function seedRule(c) {
  if (!['npm', 'pnpm', 'yarn'].includes(c.name)) return null;
  return c.args.some((x) => /^db:seed/i.test(x)) ? ask('S7', 'runs a seed script against the database in DATABASE_URL — confirm it is the local one first.') : null;
}

export function prodRules(c) {
  if (/deploy-prod\.ps1/i.test(c.argv.join(' '))) {
    return ask('S7', "runs the production deploy script — only with the owner's explicit OK for this exact commit (CLAUDE.md §6).");
  }
  return (c.name === 'az' ? azRule(c) : null) ?? vercelRule(c) ?? prismaRule(c) ?? pgRule(c) ?? httpRule(c) ?? ghRule(c) ?? seedRule(c);
}
