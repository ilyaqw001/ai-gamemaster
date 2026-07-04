import fs from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Resolve paths dynamically
const AGENTAPI_PATH = process.env.AGENTAPI_PATH || path.join(os.homedir(), '.gemini', 'antigravity', 'bin', 'agentapi.bat');
const LANGUAGE_SERVER_EXE = path.join(os.homedir(), 'AppData', 'Local', 'Programs', 'antigravity', 'resources', 'bin', 'language_server.exe');

// Helper to run LLM locally
export function runLLM(systemPrompt, userContent, model = 'flash') {
  return new Promise((resolve, reject) => {
    const fullPrompt = `${systemPrompt}\n\n=== TEXT TO ANALYZE ===\n${userContent}`;
    
    // Check if we can execute language_server directly to bypass cmd.exe escape/length limits
    if (fs.existsSync(LANGUAGE_SERVER_EXE)) {
      execFile(LANGUAGE_SERVER_EXE, ['agentapi', 'new-conversation', `--model=${model}`, fullPrompt], { shell: false }, (error, stdout, stderr) => {
        if (error) {
          console.error("Direct Exec error:", error);
          return reject(error);
        }
        resolveAndParse(stdout, resolve, reject);
      });
    } else {
      // Fallback to agentapi.bat (requires shell: true on Windows)
      execFile(AGENTAPI_PATH, ['new-conversation', `--model=${model}`, fullPrompt], { shell: true }, (error, stdout, stderr) => {
        if (error) {
          console.error("Fallback Exec error:", error);
          return reject(error);
        }
        resolveAndParse(stdout, resolve, reject);
      });
    }
  });
}

function resolveAndParse(stdout, resolve, reject) {
  try {
    const output = JSON.parse(stdout);
    const conversationId = output.response.newConversation.conversationId;
    const logPath = path.join(os.homedir(), '.gemini', 'antigravity', 'brain', conversationId, '.system_generated/logs/transcript_full.jsonl');

    const startTime = Date.now();
    const poll = () => {
      if (Date.now() - startTime > 120000) { // 120 seconds timeout
        return reject(new Error("LLM call timed out"));
      }
      if (!fs.existsSync(logPath)) {
        setTimeout(poll, 1000);
        return;
      }
      const content = fs.readFileSync(logPath, 'utf-8');
      const lines = content.split('\n').filter(Boolean);
      for (const line of lines) {
        try {
          const step = JSON.parse(line);
          if (step.type === 'PLANNER_RESPONSE' && step.status === 'DONE') {
            // Only resolve if this is the final response (no active tool calls)
            if (!step.tool_calls || step.tool_calls.length === 0) {
              if (step.content) {
                return resolve(step.content);
              }
            }
          }
        } catch (e) {}
      }
      setTimeout(poll, 1000);
    };
    poll();
  } catch (err) {
    reject(err);
  }
}

export function cleanJsonResponse(text) {
  let cleaned = text.trim();
  // Strip markdown code fences (```json ... ``` or ``` ... ```)
  if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```\s*$/, '');
  }
  cleaned = cleaned.trim();

  // Try to extract a JSON object from surrounding text
  // Find the first '{' and the last '}'
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.substring(firstBrace, lastBrace + 1);
  }

  return cleaned.trim();
}

// Robust JSON parser that tries multiple strategies
export function robustJsonParse(rawText) {
  const cleaned = cleanJsonResponse(rawText);

  // Strategy 1: Direct parse
  try {
    return JSON.parse(cleaned);
  } catch (e) {
    // continue to fallbacks
  }

  // Strategy 2: Try to extract "response" and "tools_to_call" via regex
  const result = { response: "", start_game: false, tools_to_call: [] };

  // Extract "response" field value
  const responseMatch = cleaned.match(/"response"\s*:\s*"((?:[^"\\]|\\.)*)"/s);
  if (responseMatch) {
    try {
      result.response = JSON.parse('"' + responseMatch[1] + '"');
    } catch (e) {
      result.response = responseMatch[1];
    }
  }

  // Extract "start_game" flag
  const startGameMatch = cleaned.match(/"start_game"\s*:\s*(true|false)/);
  if (startGameMatch) {
    result.start_game = startGameMatch[1] === 'true';
  }

  // Extract "switch_to_free_chat" flag (for GM mode)
  const switchMatch = cleaned.match(/"switch_to_free_chat"\s*:\s*(true|false)/);
  if (switchMatch) {
    result.switch_to_free_chat = switchMatch[1] === 'true';
  }

  // Extract "narrative" field (for GM mode)
  const narrativeMatch = cleaned.match(/"narrative"\s*:\s*"((?:[^"\\]|\\.)*)"/s);
  if (narrativeMatch) {
    try {
      result.narrative = JSON.parse('"' + narrativeMatch[1] + '"');
    } catch (e) {
      result.narrative = narrativeMatch[1];
    }
  }

  // Extract "gm_secret_notes" field (for GM mode)
  const secretMatch = cleaned.match(/"gm_secret_notes"\s*:\s*"((?:[^"\\]|\\.)*)"/s);
  if (secretMatch) {
    try {
      result.gm_secret_notes = JSON.parse('"' + secretMatch[1] + '"');
    } catch (e) {
      result.gm_secret_notes = secretMatch[1];
    }
  }

  // Extract tools_to_call array: try to find and parse the array portion
  const toolsMatch = cleaned.match(/"tools_to_call"\s*:\s*(\[[\s\S]*\])\s*\}?\s*$/);
  if (toolsMatch) {
    try {
      result.tools_to_call = JSON.parse(toolsMatch[1]);
    } catch (e) {
      // Try extracting individual tool objects
      const toolPattern = /\{\s*"tool"\s*:\s*"([^"]+)"\s*,\s*"args"\s*:\s*(\{[^}]*(?:\{[^}]*\}[^}]*)*\})\s*\}/g;
      let match;
      while ((match = toolPattern.exec(cleaned)) !== null) {
        try {
          result.tools_to_call.push({ tool: match[1], args: JSON.parse(match[2]) });
        } catch (e2) {
          // For trigger_immersive_widget, extract widget_type and code separately
          if (match[1] === 'trigger_immersive_widget') {
            const wtMatch = match[2].match(/"widget_type"\s*:\s*"([^"]+)"/);
            const codeMatch = match[2].match(/"code"\s*:\s*"([\s\S]*)"\s*$/);
            if (wtMatch) {
              const toolArgs = { widget_type: wtMatch[1] };
              if (codeMatch) {
                toolArgs.code = codeMatch[1];
              }
              result.tools_to_call.push({ tool: match[1], args: toolArgs });
            }
          }
        }
      }
    }
  }

  if (result.response || result.narrative) {
    console.error("Used fallback regex parser to extract JSON fields.");
    return result;
  }

  // Strategy 3: Last resort - treat entire text as the response
  console.error("All JSON parse strategies failed, using raw text as response.");
  result.response = rawText.trim();
  return result;
}

export function mergeUniqueByName(arr1, arr2) {
  const map = new Map();
  for (const item of [...(arr1 || []), ...(arr2 || [])]) {
    if (item && item.name) {
      const key = item.name.trim().toLowerCase();
      map.set(key, item);
    }
  }
  return Array.from(map.values());
}

async function processUniverse(lorePath, sessionDir) {
  console.log(`Processing universe from ${lorePath} inside session ${sessionDir}...`);
  if (!fs.existsSync(lorePath)) {
    throw new Error(`Lore file not found: ${lorePath}`);
  }

  const rawText = fs.readFileSync(lorePath, 'utf-8');
  const configDir = path.join(__dirname, '../config');
  const entityPrompt = fs.readFileSync(path.join(configDir, 'entity_extractor_prompt.txt'), 'utf-8');
  const tonePrompt = fs.readFileSync(path.join(configDir, 'tone_analyzer_prompt.txt'), 'utf-8');

  // 1. Extract Tone Template from the last chunk of text
  const toneChunk = rawText.slice(-4000); // last 4k characters to fit Windows CLI limit
  let toneTemplate = "Пиши в выразительном литературном стиле с упором на детали окружения.";
  try {
    console.log("Analyzing style and tone...");
    const toneResult = await runLLM(tonePrompt, toneChunk);
    if (toneResult) {
      toneTemplate = toneResult.trim();
      console.log("Tone analyzed successfully.");
    }
  } catch (err) {
    console.error("Failed to analyze tone, using default:", err.message);
  }
  fs.writeFileSync(path.join(sessionDir, 'tone_template.txt'), toneTemplate, 'utf-8');

  // 2. Chunk processing for Entity Extraction
  const chunkSize = 4000; // 4k characters to fit Windows CLI limit
  const chunks = [];
  for (let i = 0; i < rawText.length; i += chunkSize) {
    chunks.push(rawText.slice(i, i + chunkSize));
  }

  console.log(`Split lore into ${chunks.length} chunks. Extracting entities...`);

  let universeData = {
    characters: [],
    technology: [],
    locations: [],
    world_rules: []
  };

  for (let idx = 0; idx < chunks.length; idx++) {
    console.log(`Extracting chunk ${idx + 1}/${chunks.length}...`);
    try {
      const rawRes = await runLLM(entityPrompt, chunks[idx]);
      const jsonRes = JSON.parse(cleanJsonResponse(rawRes));
      
      universeData.characters = mergeUniqueByName(universeData.characters, jsonRes.characters);
      universeData.technology = mergeUniqueByName(universeData.technology, jsonRes.technology);
      universeData.locations = mergeUniqueByName(universeData.locations, jsonRes.locations);
      universeData.world_rules = mergeUniqueByName(universeData.world_rules, jsonRes.world_rules);
    } catch (err) {
      console.error(`Error processing chunk ${idx + 1}:`, err.message);
    }
  }

  fs.writeFileSync(
    path.join(sessionDir, 'universe_data.json'),
    JSON.stringify(universeData, null, 2),
    'utf-8'
  );
  console.log("Universe data structured successfully:", {
    characters: universeData.characters.length,
    technology: universeData.technology.length,
    locations: universeData.locations.length,
    world_rules: universeData.world_rules.length
  });
}

// Run if called directly
const args = process.argv.slice(2);
if (args.length >= 2) {
  processUniverse(args[0], args[1])
    .then(() => process.exit(0))
    .catch((err) => {
      console.error("Process universe failed:", err);
      process.exit(1);
    });
}
