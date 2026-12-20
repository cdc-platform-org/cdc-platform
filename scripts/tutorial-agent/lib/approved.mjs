// --approved-script of run.mjs: the script an admin prepared, edited and saved on /admin/tutorials (Backend services/videoTutorials/
// agentScripts.ts), handed over by the recorder job (workers/tutorial-recorder). File shape: {"scripts": {"ka": [steps], ...}}.
// Each requested language plays exactly its steps and words: no tool-file text, no model, no translation. Checked here, before
// any voice is paid for, with the same rules as every other storyboard (storyboard.mjs validateSteps).
import { readFileSync } from 'node:fs';
import { validateSteps } from './storyboard.mjs';

/** One validated step list per requested language; a missing or invalid language stops the whole run. */
export function readApproved(file, languages) {
  let scripts;
  try {
    scripts = JSON.parse(readFileSync(file, 'utf8')).scripts;
  } catch {
    throw new Error('The approved script could not be read.');
  }
  if (!scripts || typeof scripts !== 'object') throw new Error('The approved script has no "scripts".');
  const out = {};
  for (const lang of languages) {
    if (!Array.isArray(scripts[lang])) throw new Error(`The approved script has no ${lang} text: prepare and save it at /admin/tutorials.`);
    try {
      out[lang] = validateSteps(scripts[lang]);
    } catch (error) {
      throw new Error(`The approved ${lang} script is not valid: ${error.message}`);
    }
  }
  return out;
}
