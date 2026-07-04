import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.join(__dirname, '../../active_session.json');
const SESSIONS_DIR = path.join(__dirname, '../../sessions');

function getActiveSession() {
  let activeSession = 'default';
  if (fs.existsSync(CONFIG_PATH)) {
    try {
      const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
      if (config.activeSession) activeSession = config.activeSession;
    } catch (e) {}
  }
  return activeSession;
}

export const stateManagerTools = [
  {
    name: "update_world_state",
    description: "Update the numeric or string parameters of the world (inventory, HP, time, active rules). Uses a basic merge logic.",
    inputSchema: {
      type: "object",
      properties: {
        patch: {
          type: "object",
          description: "JSON object representing the changes to apply to the world state."
        }
      },
      required: ["patch"]
    }
  }
];

function deepMerge(target, source) {
  const output = { ...(target || {}) };
  for (const key of Object.keys(source)) {
    if (
      source[key] && typeof source[key] === 'object' && !Array.isArray(source[key]) &&
      output[key] && typeof output[key] === 'object' && !Array.isArray(output[key])
    ) {
      output[key] = deepMerge(output[key], source[key]);
    } else {
      output[key] = source[key]; // arrays and primitives: full replacement
    }
  }
  return output;
}

export async function executeStateTool(name, args) {
  if (name !== "update_world_state") throw new Error("Invalid tool");
  
  const { patch } = args;
  const activeSession = getActiveSession();
  const statePath = path.join(SESSIONS_DIR, activeSession, 'world_state.json');
  
  let currentState = {};
  if (fs.existsSync(statePath)) {
    currentState = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
  }
  
  const updatedState = deepMerge(currentState, patch);
  fs.writeFileSync(statePath, JSON.stringify(updatedState, null, 2));
  
  return { success: true, state: updatedState };
}
