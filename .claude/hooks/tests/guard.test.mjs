/**
 * Drill for guard.mjs: every rule must refuse or ask on its trigger AND stay silent on the everyday
 * command next to it — a guard that blocks everything is as useless as one that blocks nothing.
 * Run: node --test .claude/hooks/tests
 */
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { FAKE, decisionOf, makeRepo, rm, runHook, sh, tmpDir, write } from './helpers.mjs';

let repo; // HEAD = main, tracking azure/main
let ghRepo; // HEAD = gh/feature, tracking origin (GitHub)
let state;

before(() => {
  state = tmpDir('cdc-guard-state-');
  repo = makeRepo();
  sh(repo, 'remote', 'add', 'origin', 'https://github.com/cdc-platform-org/cdc-platform.git');
  sh(repo, 'remote', 'add', 'fork', 'https://github.com/someone/cdc-platform.git');
  sh(repo, 'remote', 'add', 'azure', 'https://dev.azure.com/iakodigital/cdc-platform/_git/cdc-platform');
  sh(repo, 'config', 'branch.main.remote', 'azure');
  sh(repo, 'config', 'branch.main.merge', 'refs/heads/main');
  write(repo, 'Backend/prisma/migrations/20260101000000_init/migration.sql', 'CREATE TABLE a (id INT);\n');
  ghRepo = makeRepo();
  sh(ghRepo, 'remote', 'add', 'origin', 'https://github.com/cdc-platform-org/cdc-platform.git');
  sh(ghRepo, 'switch', '-q', '-c', 'gh/feature');
  sh(ghRepo, 'config', 'branch.gh/feature.remote', 'origin');
  sh(ghRepo, 'config', 'branch.gh/feature.merge', 'refs/heads/gh/feature');
});
after(() => { rm(repo); rm(ghRepo); rm(state); });

function guard(tool, input, cwd = repo) {
  const r = runHook('guard.mjs', { session_id: 'drill', cwd, tool_name: tool, tool_input: input }, { CDC_HOOK_STATE_DIR: state, CLAUDE_PROJECT_DIR: cwd });
  return { decision: decisionOf(r), reason: r.json?.hookSpecificOutput?.permissionDecisionReason ?? r.stderr };
}

const psEncoded = (text) => Buffer.from(text, 'utf16le').toString('base64');

// [expected decision, rule id or null, command, dialect ('bash' | 'ps'), repo ('main' | 'gh')]
const SHELL = [
  ['allow', null, 'git status'],
  ['allow', null, 'git diff --stat && git log --oneline -5'],
  ['allow', null, 'cd Backend && npx tsc --noEmit -p tsconfig.json'],
  ['allow', null, 'pnpm add zod'],
  ['allow', null, 'npm run build'],
  ['allow', null, 'npm --workspace Frontend run check:locales'],
  ['allow', null, 'cat Backend/.env.example'],
  ['allow', null, 'ls -la .env Backend/.env'],
  ['allow', null, 'test -f .env && echo present'],
  ['allow', null, 'git check-ignore -v .env'],
  ['allow', null, 'grep -n "process.env.JWT_SECRET" Backend/src/server.ts'],
  ['allow', null, 'grep -n "^\\.env" .gitignore'],
  ['allow', null, 'rg -n JWT_SECRET'],
  ['allow', null, 'grep -rn JWT_SECRET Backend/src'],
  ['allow', null, 'grep -rn --include=*.ts JWT_SECRET .'],
  ['allow', null, 'find . -maxdepth 3 -name ".env*" -not -path "*/node_modules/*"'],
  ['allow', null, 'git commit -m "chore: ignore .env files; never use --no-verify"'],
  ['allow', null, "git commit -m \"$(cat <<'EOF'\nfix: don't print .env values\n\nCo-Authored-By: Drill <drill@example.invalid>\nEOF\n)\""],
  ['allow', null, "git commit -F- <<'EOF'\nfix: the guard's heredoc mentions cat .env and --force\nEOF"],
  ['allow', null, 'git push -u azure feat/x'],
  ['allow', null, 'git push azure HEAD:refs/heads/feat/x'],
  ['allow', null, 'git fetch azure && git log --oneline azure/main -3'],
  ['allow', null, 'git branch -d feat/old'],
  ['allow', null, 'git restore --staged Backend/src/a.ts'],
  ['allow', null, 'git checkout -b feat/new azure/main'],
  ['allow', null, 'git stash push -m wip'],
  ['allow', null, 'git config --get core.hooksPath'],
  ['allow', null, 'az webapp show -n cdc-api-prod -g rg'],
  ['allow', null, 'az webapp config appsettings list -n x -g y --query "[].name"'],
  ['allow', null, 'curl -s -o /dev/null -w "%{http_code}" https://cdc-api-prod.azurewebsites.net/api/products'],
  ['allow', null, 'npx prisma migrate dev --name add_x'],
  ['allow', null, 'npx prisma generate'],
  ['allow', null, 'vercel --version'],
  ['allow', null, 'gh pr view 12'],
  ['allow', null, 'rm -rf node_modules/.cache Frontend/.next'],
  ['allow', null, 'echo "${#JWT_SECRET}"'],
  ['allow', null, 'test -n "$JWT_SECRET" && echo set'],
  ['allow', null, 'node -e "console.log(process.env.NODE_ENV)"'],
  ['allow', null, 'shutdown /a'],
  ['allow', null, 'Stop-Process -Id 1234 -Force', 'ps'],
  ['allow', null, 'Get-ChildItem -Force -Filter .env*', 'ps'],
  ['allow', null, 'git log --oneline -3; Get-Location', 'ps'],

  ['deny', 'S1', 'cat .env'],
  ['deny', 'S1', 'type Backend\\.env', 'ps'],
  ['deny', 'S1', 'Get-Content Frontend/.env.local | Select-String KEY', 'ps'],
  ['deny', 'S1', 'node -e "console.log(require(\'fs\').readFileSync(\'.env\',\'utf8\'))"'],
  ['deny', 'S1', 'python -c "print(open(\'Backend/.env\').read())"'],
  ['deny', 'S1', 'grep DATABASE_URL Backend/.env'],
  ['deny', 'S1', 'git add .env'],
  ['deny', 'S1', 'echo "JWT_SECRET=x" >> .env'],
  ['deny', 'S1', 'cp .env /tmp/env-backup'],
  ['deny', 'S1', 'bash -c "cat Backend/.env"'],
  ['deny', 'S1', 'pwsh -Command "Get-Content .env"'],
  ['deny', 'S1', 'cmd /c type .env'],
  ['deny', 'S1', 'cat $(echo .env)'],
  ['deny', 'S1', 'cat ~/.ssh/id_ed25519'],
  ['deny', 'S1', 'find . -name .env -exec cat {} \\;'],
  ['deny', 'S1', "node <<'EOF'\nconsole.log(require('fs').readFileSync('.env','utf8'))\nEOF"],
  ['deny', 'S1', "bash <<'EOF'\ncat Backend/.env\nEOF"],
  ['deny', 'S1', "cat <<'EOF' > Backend/.env\nX=1\nEOF"],
  ['deny', 'S1', 'vercel env pull .env.local'],
  ['deny', 'S1', `powershell -EncodedCommand ${psEncoded('Get-Content .env')}`],
  ['ask', 'S1', 'grep -rn JWT_SECRET .'],
  ['ask', 'S1', 'grep -R "STRIPE" Backend'],

  ['deny', 'S2', 'env'],
  ['deny', 'S2', 'printenv'],
  ['deny', 'S2', 'printenv GEMINI_API_KEY'],
  ['deny', 'S2', 'export -p'],
  ['deny', 'S2', 'echo $DATABASE_URL'],
  ['deny', 'S2', 'echo "token: ${GITHUB_TOKEN}"'],
  ['deny', 'S2', 'Get-ChildItem env:', 'ps'],
  ['deny', 'S2', 'gci env:STRIPE_SECRET_KEY', 'ps'],
  ['deny', 'S2', '$env:JWT_SECRET', 'ps'],
  ['deny', 'S2', 'Write-Host $env:AZURE_OPENAI_API_KEY', 'ps'],
  ['deny', 'S2', 'node -e "console.log(process.env)"'],
  ['deny', 'S2', 'node -e "console.log(JSON.stringify(process.env, null, 2))"'],
  ['deny', 'S2', 'node -e "console.log(process.env.STRIPE_SECRET_KEY)"'],
  ['deny', 'S2', 'python -c "import os; print(os.environ)"'],
  ['deny', 'S2', '[Environment]::GetEnvironmentVariables()', 'ps'],
  ['ask', 'S2', 'az webapp config appsettings list -n x -g y'],
  ['ask', 'S2', 'az storage account keys list -n x'],
  ['ask', 'S2', 'az account get-access-token'],

  ['deny', 'S3', 'git push origin main'],
  ['deny', 'S3', 'git push fork feat/x'],
  ['deny', 'S3', 'git push https://github.com/someone/cdc-platform.git HEAD:main'],
  ['deny', 'S3', 'git -C . push origin feat/x'],
  ['deny', 'S3', 'env GIT_TRACE=1 git push origin feat/x'],
  ['deny', 'S3', 'git push', 'bash', 'gh'],
  ['deny', 'S3', 'git push -u', 'bash', 'gh'],
  ['ask', 'S3', 'gh pr create --title x --body y'],
  ['ask', 'S3', 'gh workflow run qa-nightly.yml'],
  ['ask', 'S3', 'gh api -X POST repos/x/y/dispatches'],

  ['deny', 'S4', 'git push --force azure feat/x'],
  ['deny', 'S4', 'git push -f azure feat/x'],
  ['deny', 'S4', 'git push --force-with-lease azure feat/x'],
  ['deny', 'S4', 'git push azure +feat/x'],
  ['deny', 'S4', 'git push -uf azure feat/x'],
  ['deny', 'S4', 'git push --mirror azure'],

  ['deny', 'S5', 'git commit --no-verify -m x'],
  ['deny', 'S5', 'git commit -nm "x"'],
  ['deny', 'S5', 'git commit -am x --no-veri'],
  ['deny', 'S5', 'git -c core.hooksPath=/dev/null commit -m x'],
  ['deny', 'S5', 'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=x git commit -m x'],
  ['deny', 'S5', 'git push --no-verify azure feat/x'],
  ['ask', 'S5', 'git config core.hooksPath /tmp/none'],

  ['ask', 'S6', 'git reset --hard azure/main'],
  ['ask', 'S6', 'git checkout -- .'],
  ['ask', 'S6', 'git restore Frontend/pages/index.tsx'],
  ['ask', 'S6', 'git clean -fd'],
  ['ask', 'S6', 'git stash drop'],
  ['ask', 'S6', 'git branch -D feat/old'],
  ['ask', 'S6', 'git worktree remove --force .claude/worktrees/x'],
  ['ask', 'S6', 'git push azure --delete feat/old'],
  ['deny', 'S6', 'rm -rf .'],
  ['deny', 'S6', 'rm -rf ~'],
  ['deny', 'S6', 'rm -rf .git'],
  ['deny', 'S6', 'Remove-Item -Recurse -Force C:\\', 'ps'],

  ['ask', 'S7', 'pwsh scripts/deploy-prod.ps1 -Sha abc -AcknowledgeStartupMigrations'],
  ['ask', 'S7', '.\\scripts\\deploy-prod.ps1 -Sha abc -FrontendOnly', 'ps'],
  ['ask', 'S7', 'az acr build -r cdcacr -t api:abc Backend'],
  ['ask', 'S7', 'az webapp restart -n cdc-api-prod -g rg'],
  ['ask', 'S7', 'az webapp sitecontainers update -n x -g y --container-name main --image z'],
  ['ask', 'S7', 'az webapp config appsettings set -n x -g y --settings A=1'],
  ['ask', 'S7', 'az postgres flexible-server restart -n db -g rg'],
  ['ask', 'S7', 'az rest --method post --url https://management.azure.com/x'],
  ['ask', 'S7', 'vercel --prod'],
  ['ask', 'S7', 'npx vercel deploy --prod'],
  ['ask', 'S7', 'vercel env pull'],
  ['ask', 'S7', 'npx prisma migrate deploy'],
  ['ask', 'S7', 'pnpm prisma db push'],
  ['ask', 'S7', 'psql -h cdc-db.postgres.database.azure.com -U admin -d cdc'],
  ['ask', 'S7', 'curl -X POST https://cdc-api-prod.azurewebsites.net/api/auth/register -H "Content-Type: application/json" -d "{}"'],
  ['ask', 'S7', 'Invoke-RestMethod -Method Post -Uri https://cdc.org.ge/api/x -Body "{}"', 'ps'],
  ['ask', 'S7', 'git push azure main'],
  ['ask', 'S7', 'git push azure HEAD:main'],
  ['ask', 'S7', 'git push'],
  ['ask', 'S7', 'npm run db:seed'],

  ['ask', 'S8', 'npm install lodash'],
  ['ask', 'S8', 'npm i'],
  ['ask', 'S8', 'yarn add react'],

  ['deny', 'S9', 'shutdown /s /t 60'],
  ['deny', 'S9', 'Stop-Computer -Force', 'ps'],
  ['ask', 'S9', 'taskkill /F /IM node.exe'],
  ['ask', 'S9', 'Stop-Process -Name node', 'ps'],
  ['ask', 'S9', 'Stop-Service postgresql-x64-16', 'ps'],

  ['ask', 'S10', 'rm .claude/hooks/guard.mjs'],
  ['ask', 'S10', 'echo {} > .claude/settings.json'],
  ['ask', 'S10', "sed -i 's/deny/allow/' .claude/settings.json"],
  ['ask', 'S10', 'Set-Content -Path CLAUDE.md -Value x', 'ps'],
  ['ask', 'S10', 'git rm .githooks/pre-commit'],

  ['deny', 'S0', 'powershell -enc AAAAAA=='],

  ['deny', 'S11', `echo "token=${'[' + 'REDACTED:'}jwt]" > notes.txt`],
  ['deny', 'S11', `sed -i 's/old/${'[' + 'REDACTED:'}stripe-live-key]/' Backend/src/config.ts`],
];

describe('guard: shell commands', () => {
  for (const [expected, rule, command, dialect = 'bash', which = 'main'] of SHELL) {
    test(`${expected.padEnd(5)} ${rule ?? '  '} ${dialect === 'ps' ? '[ps] ' : ''}${command.replace(/\n/g, '⏎').slice(0, 90)}`, () => {
      const r = guard(dialect === 'ps' ? 'PowerShell' : 'Bash', { command }, which === 'gh' ? ghRepo : repo);
      assert.equal(r.decision, expected, r.reason);
      if (rule) assert.match(r.reason, new RegExp(`^GUARD\\[${rule}\\]`));
    });
  }
});

// [expected, rule, tool, input]
const EDITS = [
  ['deny', 'E1', 'Write', { file_path: 'Backend/.env', content: 'X=1' }],
  ['deny', 'E1', 'Edit', { file_path: 'Frontend/.env.local', old_string: 'a', new_string: 'b' }],
  ['allow', null, 'Write', { file_path: 'Backend/.env.example', content: 'GEMINI_API_KEY=\nDATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/DB\n' }],
  ['deny', 'E2', 'Write', { file_path: 'Backend/src/config.ts', content: `const key = '${FAKE.stripe}';` }],
  ['deny', 'E2', 'Edit', { file_path: 'Backend/src/a.ts', old_string: 'x', new_string: FAKE.privateKey }],
  ['deny', 'E2', 'MultiEdit', { file_path: 'Backend/src/a.ts', edits: [{ old_string: 'a', new_string: 'b' }, { old_string: 'c', new_string: `url = "${FAKE.dbUrl}"` }] }],
  ['deny', 'E2', 'Write', { file_path: 'Frontend/src/x.ts', content: `const g = "${FAKE.google}";` }],
  ['allow', null, 'Write', { file_path: 'Backend/src/b.ts', content: 'const url = "postgresql://postgres:postgres@localhost:5432/cdc_platform";' }],
  ['allow', null, 'Write', { file_path: 'Backend/src/c.ts', content: 'const key = process.env.STRIPE_SECRET_KEY;' }],
  ['deny', 'E4', 'Write', { file_path: 'Frontend/pnpm-lock.yaml', content: 'x' }],
  ['deny', 'E4', 'Edit', { file_path: 'package-lock.json', old_string: 'a', new_string: 'b' }],
  ['ask', 'E5', 'Edit', { file_path: 'Backend/prisma/migrations/20260101000000_init/migration.sql', old_string: 'a', new_string: 'b' }],
  ['allow', null, 'Write', { file_path: 'Backend/prisma/migrations/20261121000000_new/migration.sql', content: 'ALTER TABLE a ADD COLUMN b INT;' }],
  ['ask', 'E3', 'Edit', { file_path: '.claude/settings.json', old_string: 'a', new_string: 'b' }],
  ['ask', 'E3', 'Write', { file_path: '.claude/hooks/guard.mjs', content: '' }],
  ['ask', 'E3', 'Edit', { file_path: 'CLAUDE.md', old_string: 'a', new_string: 'b' }],
  ['ask', 'E3', 'Write', { file_path: '.githooks/pre-commit', content: '' }],
  ['allow', null, 'Write', { file_path: '.claude/worktrees/feat-x/Frontend/src/a.tsx', content: 'export {};' }],
  ['allow', null, 'Edit', { file_path: 'Frontend/src/components/a.tsx', old_string: 'a', new_string: 'b' }],
  ['allow', null, 'Write', { file_path: path.join(os.homedir(), '.claude', 'projects', 'x', 'memory', 'note.md'), content: 'x' }],
  ['deny', 'E6', 'Write', { file_path: 'Backend/src/x.ts', content: `const k = "${'[' + 'REDACTED:'}stripe-live-key]";` }],
  ['deny', 'E6', 'Edit', { file_path: 'Backend/src/y.ts', old_string: 'a', new_string: `JWT_SECRET=${'[' + 'REDACTED:'}env-assignment]` }],
  ['allow', null, 'Edit', { file_path: 'docs/AGENT_HARNESS.md', old_string: 'a', new_string: 'the sentinel writes [REDACTED:…] markers' }],
];

describe('guard: file edits', () => {
  for (const [expected, rule, tool, input] of EDITS) {
    test(`${expected.padEnd(5)} ${rule ?? '  '} ${tool} ${input.file_path}`, () => {
      const r = guard(tool, input);
      assert.equal(r.decision, expected, r.reason);
      if (rule) assert.match(r.reason, new RegExp(`^GUARD\\[${rule}\\]`));
      if (rule === 'E2') assert.ok(!r.reason.includes(FAKE.stripe) && !r.reason.includes(FAKE.google), 'the reason must not repeat the credential');
    });
  }
});

describe('guard: failure modes', () => {
  test('an unreadable payload is blocked, not waved through (X1)', () => {
    const r = runHook('guard.mjs', 'this is not json', { CDC_HOOK_STATE_DIR: state });
    assert.equal(r.code, 2);
    assert.match(r.stderr, /GUARD\[X1\]/);
  });
  test('tools the guard does not judge pass silently', () => {
    assert.equal(guard('Read', { file_path: 'README.md' }).decision, 'allow');
  });
});
