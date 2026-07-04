import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { stateManagerTools, executeStateTool } from "./tools/stateManager.js";
import { widgetControllerTools, executeWidgetTool } from "./tools/widgetController.js";
import { secretNotesTools, executeSecretTool } from "./tools/secretNotes.js";
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { exec, execFile } from 'child_process';
import chokidar from 'chokidar';
import { runLLM, cleanJsonResponse, robustJsonParse, mergeUniqueByName } from './process_universe.js';
import { rollD20, rollDice, resolveSkillCheck, calculateDamage } from './tools/diceEngine.js';
import { evaluateRules, applyEffect } from './tools/rulesEngine.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Background task queue to prevent race conditions on file writes
class FileQueue {
  constructor() {
    this._chain = Promise.resolve();
  }
  enqueue(fn) {
    this._chain = this._chain.then(fn).catch(err => {
      console.error('Background queue task failed:', err.message);
    });
    return this._chain;
  }
}
const backgroundQueue = new FileQueue();

// Initialize the MCP Server (Stdio)
const mcpServer = new Server(
  {
    name: "AI Gamemaster MCP Server",
    version: "1.0.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

mcpServer.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      ...stateManagerTools,
      ...widgetControllerTools,
      ...secretNotesTools,
    ],
  };
});

mcpServer.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;
  let result;
  try {
    if (name === "update_world_state") {
      result = await executeStateTool(name, args);
    } else if (name === "trigger_immersive_widget") {
      result = await executeWidgetTool(name, args);
    } else if (name === "write_secret_notes" || name === "query_lore" || name === "write_narrative") {
      result = await executeSecretTool(name, args);
    } else {
      throw new Error(`Unknown tool: ${name}`);
    }
    return {
      content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    };
  } catch (error) {
    return {
      content: [{ type: "text", text: `Error: ${error.message}` }],
      isError: true,
    };
  }
});

// Start the MCP Stdio server
async function runMcp() {
  const transport = new StdioServerTransport();
  await mcpServer.connect(transport);
  console.error("MCP Server running on stdio");
}
runMcp().catch((err) => console.error("MCP Server error:", err));


// Initialize Express Server for Frontend Sync
const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ limit: '10mb', extended: true }));

const SESSIONS_DIR = path.join(__dirname, '../sessions');
const CONFIG_PATH = path.join(__dirname, '../active_session.json');


// DEFAULT INITIAL STATE VALUES (IN RUSSIAN)
const DEFAULT_WORLD_STATE = {};

const DEFAULT_CHAT_LOG = [];

// Ensure sessions directory exists
if (!fs.existsSync(SESSIONS_DIR)) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
}

// Load or initialize active session name
let activeSession = 'default';
if (fs.existsSync(CONFIG_PATH)) {
  try {
    const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
    if (config.activeSession) activeSession = config.activeSession;
  } catch (e) {
    console.error("Failed to read active session config, using default.");
  }
}

// Helper to get active session folder path
function getSessionDir() {
  const dir = path.join(SESSIONS_DIR, activeSession);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

// Ensure the active session has default files if empty
function initializeSessionFiles(sessionDir) {
  const statePath = path.join(sessionDir, 'world_state.json');
  const chatPath = path.join(sessionDir, 'chat_log.json');
  const devChatPath = path.join(sessionDir, 'dev_chat_log.json');
  const modePath = path.join(sessionDir, 'session_mode.json');
  const widgetsPath = path.join(sessionDir, 'widgets.json');
  const widgetsDir = path.join(sessionDir, 'widgets');
  if (!fs.existsSync(statePath)) {
    fs.writeFileSync(statePath, JSON.stringify(DEFAULT_WORLD_STATE, null, 2));
  }
  if (!fs.existsSync(chatPath)) {
    fs.writeFileSync(chatPath, JSON.stringify(DEFAULT_CHAT_LOG, null, 2));
  }
  if (!fs.existsSync(devChatPath)) {
    fs.writeFileSync(devChatPath, JSON.stringify([], null, 2));
  }
  if (!fs.existsSync(modePath)) {
    fs.writeFileSync(modePath, JSON.stringify({ mode: 'free_chat' }, null, 2));
  }
  if (!fs.existsSync(widgetsPath)) {
    fs.writeFileSync(widgetsPath, JSON.stringify([], null, 2));
  }
  if (!fs.existsSync(widgetsDir)) {
    fs.mkdirSync(widgetsDir, { recursive: true });
  }
}

function getSessionMode(sessionDir) {
  const modePath = path.join(sessionDir, 'session_mode.json');
  if (fs.existsSync(modePath)) {
    try {
      const data = JSON.parse(fs.readFileSync(modePath, 'utf-8'));
      return data.mode || 'free_chat';
    } catch (e) {}
  }
  return 'free_chat';
}

function setSessionMode(sessionDir, mode) {
  const modePath = path.join(sessionDir, 'session_mode.json');
  fs.writeFileSync(modePath, JSON.stringify({ mode }, null, 2));
}

// Initialize current active session
initializeSessionFiles(getSessionDir());

// SSE Tracking
const sseClients = new Set();

app.get('/api/events', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  });
  
  sseClients.add(res);
  
  // Send initial state
  const sessionDir = getSessionDir();
  const statePath = path.join(sessionDir, 'world_state.json');
  const chatPath = path.join(sessionDir, 'chat_log.json');
  const devChatPath = path.join(sessionDir, 'dev_chat_log.json');
  const widgetPath = path.join(sessionDir, 'widget_state.json');
  const secretsPath = path.join(sessionDir, 'gm_secrets.json');
  const widgetsPath = path.join(sessionDir, 'widgets.json');

  const payload = {
    activeSession,
    sessionMode: getSessionMode(sessionDir),
    worldState: fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf-8')) : {},
    chatHistory: fs.existsSync(chatPath) ? JSON.parse(fs.readFileSync(chatPath, 'utf-8')) : [],
    devChatHistory: fs.existsSync(devChatPath) ? JSON.parse(fs.readFileSync(devChatPath, 'utf-8')) : [],
    widgetState: fs.existsSync(widgetPath) ? JSON.parse(fs.readFileSync(widgetPath, 'utf-8')) : null,
    secrets: fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : [],
    activeWidgets: fs.existsSync(widgetsPath) ? JSON.parse(fs.readFileSync(widgetsPath, 'utf-8')) : []
  };

  res.write(`data: ${JSON.stringify({ type: 'state_update', payload })}\n\n`);
  
  req.on('close', () => {
    sseClients.delete(res);
  });
});

function broadcastStateUpdate() {
  const sessionDir = getSessionDir();
  const statePath = path.join(sessionDir, 'world_state.json');
  const chatPath = path.join(sessionDir, 'chat_log.json');
  const devChatPath = path.join(sessionDir, 'dev_chat_log.json');
  const widgetPath = path.join(sessionDir, 'widget_state.json');
  const secretsPath = path.join(sessionDir, 'gm_secrets.json');
  const widgetsPath = path.join(sessionDir, 'widgets.json');

  const payload = {
    activeSession,
    sessionMode: getSessionMode(sessionDir),
    worldState: fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf-8')) : {},
    chatHistory: fs.existsSync(chatPath) ? JSON.parse(fs.readFileSync(chatPath, 'utf-8')) : [],
    devChatHistory: fs.existsSync(devChatPath) ? JSON.parse(fs.readFileSync(devChatPath, 'utf-8')) : [],
    widgetState: fs.existsSync(widgetPath) ? JSON.parse(fs.readFileSync(widgetPath, 'utf-8')) : null,
    secrets: fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : [],
    activeWidgets: fs.existsSync(widgetsPath) ? JSON.parse(fs.readFileSync(widgetsPath, 'utf-8')) : []
  };

  const dataString = `data: ${JSON.stringify({ type: 'state_update', payload })}\n\n`;
  for (const client of sseClients) {
    client.write(dataString);
  }
}

let sessionWatcher = null;
function setupWatcher(sessionDir) {
  if (sessionWatcher) {
    sessionWatcher.close();
  }
  sessionWatcher = chokidar.watch(sessionDir, {
    ignoreInitial: true,
    awaitWriteFinish: { stabilityThreshold: 50, pollInterval: 10 }
  });
  sessionWatcher.on('all', (event, filePath) => {
    if (filePath.endsWith('.json') || filePath.endsWith('.txt')) {
      broadcastStateUpdate();
    }
  });
}

setupWatcher(getSessionDir());

// Helper to resolve files in active session
function getFilePath(filename) {
  const sessionDir = getSessionDir();
  return path.join(sessionDir, filename);
}

/**
 * Check whether `entityName` appears in `text` as a whole word.
 * Works for both Latin and Cyrillic scripts by using a Unicode-aware
 * boundary: we assert that the character before/after the name is NOT
 * a word-constituent (letters, digits, underscore) in any script.
 *
 * @param {string} text       — haystack (player message, lowercased)
 * @param {string} entityName — needle (entity name, will be lowercased)
 * @returns {boolean}
 */
function matchesEntity(text, entityName) {
  if (!entityName) return false;
  const name = entityName.toLowerCase();
  // Escape regex-special characters in the entity name
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // Use a Unicode-aware "not a word character" boundary.
  // \p{L} = any Unicode letter, \p{N} = any Unicode digit.
  // The lookbehind/lookahead assert the name is not glued to adjacent letters.
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`,
    'iu'  // i = case-insensitive, u = Unicode mode
  );
  return pattern.test(text);
}

function getRelevantLore(universeData, playerText) {
  if (!universeData) return [];
  const text = playerText.toLowerCase();
  const matched = [];
  
  const categories = ['characters', 'technology', 'locations', 'world_rules'];
  for (const cat of categories) {
    if (universeData[cat]) {
      for (const item of universeData[cat]) {
        if (item.name && matchesEntity(text, item.name)) {
          matched.push(`- [${cat.toUpperCase()}] ${item.name}: ${item.description}`);
        }
      }
    }
  }
  
  // Include up to 3 world rules as general context
  if (universeData.world_rules) {
    let count = 0;
    for (const rule of universeData.world_rules) {
      const ruleText = `- [WORLD_RULE] ${rule.name}: ${rule.description}`;
      if (!matched.includes(ruleText) && count < 3) {
        matched.push(ruleText);
        count++;
      }
    }
  }
  return matched;
}

async function runToneAnalysis(chatHistory, toneTemplatePath) {
  try {
    const configDir = path.join(__dirname, '../config');
    const tonePromptPath = path.join(configDir, 'tone_analyzer_prompt.txt');
    if (!fs.existsSync(tonePromptPath)) return;
    
    const tonePrompt = fs.readFileSync(tonePromptPath, 'utf-8');
    const lastMessages = chatHistory.slice(-10);
    const historyText = lastMessages.map(m => `${m.sender.toUpperCase()}: ${m.text}`).join('\n');
    
    console.error("Background: Running tone analysis...");
    const toneResult = await runLLM(tonePrompt, historyText);
    if (toneResult) {
      fs.writeFileSync(toneTemplatePath, toneResult.trim(), 'utf-8');
      console.error("Background: Tone template updated.");
    }
  } catch (err) {
    console.error("Background: Tone analysis failed:", err.message);
  }
}

async function runEntityUpdate(playerAction, gmResponse, universeDataPath) {
  try {
    const configDir = path.join(__dirname, '../config');
    const extractorPromptPath = path.join(configDir, 'entity_extractor_prompt.txt');
    if (!fs.existsSync(extractorPromptPath)) return;
    
    const extractorPrompt = fs.readFileSync(extractorPromptPath, 'utf-8');
    const textToAnalyze = `Player: ${playerAction}\nGM: ${gmResponse}`;
    
    console.error("Background: Running entity extraction...");
    const rawRes = await runLLM(extractorPrompt, textToAnalyze);
    let jsonRes;
    try {
      jsonRes = JSON.parse(cleanJsonResponse(rawRes));
    } catch (e) {
      console.error("Background: Failed to parse extractor response JSON:", rawRes);
      return;
    }
    
    let currentData = { characters: [], technology: [], locations: [], world_rules: [] };
    if (fs.existsSync(universeDataPath)) {
      try {
        currentData = JSON.parse(fs.readFileSync(universeDataPath, 'utf-8'));
      } catch (e) {}
    }
    
    let updated = false;
    const categories = ['characters', 'technology', 'locations', 'world_rules'];
    for (const cat of categories) {
      if (jsonRes[cat] && jsonRes[cat].length > 0) {
        const beforeCount = (currentData[cat] || []).length;
        currentData[cat] = mergeUniqueByName(currentData[cat] || [], jsonRes[cat]);
        if (currentData[cat].length > beforeCount) {
          updated = true;
        }
      }
    }
    
    if (updated) {
      fs.writeFileSync(universeDataPath, JSON.stringify(currentData, null, 2), 'utf-8');
      console.error("Background: Universe data updated with new entities.");
    }
  } catch (err) {
    console.error("Background: Entity update failed:", err.message);
  }
}

// API Routes
app.get('/api/state', (req, res) => {
  const path = getFilePath('world_state.json');
  if (fs.existsSync(path)) {
    res.json(JSON.parse(fs.readFileSync(path, 'utf-8')));
  } else {
    res.json({});
  }
});

app.post('/api/state', async (req, res) => {
  try {
    const patch = req.body;
    console.error("Widget requested state update patch:", patch);
    const result = await executeStateTool('update_world_state', { patch });
    broadcastStateUpdate();
    res.json({ success: true, state: result.state });
  } catch (err) {
    console.error("Widget state update failed:", err.message);
    res.status(500).json({ error: err.message });
  }
});


app.get('/api/widget', (req, res) => {
  const path = getFilePath('widget_state.json');
  if (fs.existsSync(path)) {
    res.json(JSON.parse(fs.readFileSync(path, 'utf-8')));
  } else {
    res.json(null);
  }
});

app.post('/api/widgets', (req, res) => {
  try {
    const widgets = req.body;
    const widgetsPath = getFilePath('widgets.json');
    fs.writeFileSync(widgetsPath, JSON.stringify(widgets, null, 2), 'utf-8');
    broadcastStateUpdate();
    res.json({ success: true });
  } catch (err) {
    console.error("Failed to save widgets list:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/widgets/:widgetId/code', (req, res) => {
  const widgetId = req.params.widgetId;
  const filePath = getFilePath(`widgets/${widgetId}.jsx`);
  if (fs.existsSync(filePath)) {
    const code = fs.readFileSync(filePath, 'utf-8');
    res.json({ success: true, code });
  } else {
    res.status(404).json({ error: "Widget code not found" });
  }
});

app.post('/api/widget/callback', (req, res) => {
  const result = req.body;
  const resultPath = getFilePath('widget_result.json');
  const widgetPath = getFilePath('widget_state.json');
  
  fs.writeFileSync(resultPath, JSON.stringify(result, null, 2));
  
  // Clear the active widget once resolved
  if (fs.existsSync(widgetPath)) {
    fs.unlinkSync(widgetPath);
  }
  
  res.json({ success: true });
});

app.get('/api/secrets', (req, res) => {
  const path = getFilePath('gm_secrets.json');
  if (fs.existsSync(path)) {
    res.json(JSON.parse(fs.readFileSync(path, 'utf-8')));
  } else {
    res.json([]);
  }
});

app.get('/api/mode', (req, res) => {
  res.json({ mode: getSessionMode(getSessionDir()) });
});

app.post('/api/mode', (req, res) => {
  const { mode } = req.body;
  if (mode === 'free_chat' || mode === 'game') {
    setSessionMode(getSessionDir(), mode);
    broadcastStateUpdate();
    res.json({ success: true, mode });
  } else {
    res.status(400).json({ error: "Invalid mode" });
  }
});

// GET Chat History
app.get('/api/chat/history', (req, res) => {
  const path = getFilePath('chat_log.json');
  if (fs.existsSync(path)) {
    res.json(JSON.parse(fs.readFileSync(path, 'utf-8')));
  } else {
    res.json([]);
  }
});

// POST Player Message
app.post('/api/chat/message', async (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: "Missing message text" });

  const sessionDir = getSessionDir();
  const currentMode = getSessionMode(sessionDir);
  const chatPath = currentMode === 'free_chat' ? getFilePath('dev_chat_log.json') : getFilePath('chat_log.json');
  let chatHistory = [];
  if (fs.existsSync(chatPath)) {
    chatHistory = JSON.parse(fs.readFileSync(chatPath, 'utf-8'));
  }

  // 1. Read files and configuration
  const statePath = getFilePath('world_state.json');
  const universeDataPath = getFilePath('universe_data.json');
  const toneTemplatePath = getFilePath('tone_template.txt');

  const isFirstTurn = chatHistory.length === 0;
  if (currentMode === 'game' && isFirstTurn && !fs.existsSync(universeDataPath)) {
    console.error("First turn detected and no universe_data.json found. Running Bootstrap Agent...");
    const configDir = path.join(__dirname, '../config');
    const bootstrapPromptPath = path.join(configDir, 'bootstrap_prompt.txt');
    let bootstrapPrompt = "You are a universe creator. Based on the player's initial input, generate a valid JSON object with keys: 'characters', 'technology', 'locations', 'world_rules'. Each should be an array of objects with 'name' and 'description' keys. Generate elements fitting the prompt's theme. DO NOT use markdown code blocks.";
    if (fs.existsSync(bootstrapPromptPath)) {
      bootstrapPrompt = fs.readFileSync(bootstrapPromptPath, 'utf-8');
    }
    try {
      const bootstrapRes = await runLLM(bootstrapPrompt, text);
      const parsedUniverse = JSON.parse(cleanJsonResponse(bootstrapRes));
      fs.writeFileSync(universeDataPath, JSON.stringify(parsedUniverse, null, 2), 'utf-8');
      console.error("Bootstrap Agent created universe_data.json");
    } catch (e) {
      console.error("Bootstrap Agent failed or returned invalid JSON. Falling back to empty.", e.message);
      fs.writeFileSync(universeDataPath, JSON.stringify({ characters: [], technology: [], locations: [], world_rules: [] }, null, 2), 'utf-8');
    }

    const tonePromptPath = path.join(configDir, 'tone_analyzer_prompt.txt');
    if (fs.existsSync(tonePromptPath)) {
      const tonePrompt = fs.readFileSync(tonePromptPath, 'utf-8');
      try {
        const toneRes = await runLLM(tonePrompt, `PLAYER INITIAL INPUT: ${text}`);
        if (toneRes) {
          fs.writeFileSync(toneTemplatePath, toneRes.trim(), 'utf-8');
          console.error("Bootstrap Agent created initial tone_template.txt");
        }
      } catch (e) {
        console.error("Tone generation failed:", e.message);
      }
    }
  }

  let worldState = {};
  if (fs.existsSync(statePath)) {
    try {
      worldState = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    } catch (e) {}
  }

  if (currentMode === 'free_chat') {
    // === FREE CHAT MODE ===
    const configDir = path.join(__dirname, '../config');
    const freeChatPromptPath = path.join(configDir, 'free_chat_prompt.txt');
    let freeChatPrompt = "You are a creative AI assistant. Respond in JSON with { \"response\": \"...\", \"start_game\": false }.";
    if (fs.existsSync(freeChatPromptPath)) {
      freeChatPrompt = fs.readFileSync(freeChatPromptPath, 'utf-8');
    }

    const slideWindow = chatHistory.slice(-10);
    const widgetsPath = getFilePath('widgets.json');
    let activeWidgets = [];
    if (fs.existsSync(widgetsPath)) {
      try {
        activeWidgets = JSON.parse(fs.readFileSync(widgetsPath, 'utf-8'));
      } catch (e) {}
    }
    const widgetContext = activeWidgets.length > 0
      ? `\nActive digital widgets: ${activeWidgets.map(w => w.id).join(', ')}`
      : 'No active widgets.';

    const finalPrompt = `
=== CURRENT ACTIVE SESSION ===
Name: ${activeSession}
World State: ${JSON.stringify(worldState, null, 2)}
Widgets: ${widgetContext}

=== RECENT HISTORY ===
${slideWindow.map(m => `${m.sender.toUpperCase()}: ${m.text}`).join('\n')}

=== NEW PLAYER INPUT ===
PLAYER: ${text}
    `.trim();

    chatHistory.push({ sender: 'player', text, timestamp: new Date().toISOString() });
    fs.writeFileSync(chatPath, JSON.stringify(chatHistory, null, 2));

    try {
      console.error("Running Free Chat session...");
      const rawRes = await runLLM(freeChatPrompt, finalPrompt);
      let jsonRes = { response: "Извините, ошибка формата.", start_game: false };
      try {
        jsonRes = robustJsonParse(rawRes);
      } catch (e) {
        console.error("Failed to parse free chat JSON:", rawRes);
        jsonRes.response = rawRes;
      }

      chatHistory.push({ sender: 'assistant', text: jsonRes.response || "...", timestamp: new Date().toISOString() });
      fs.writeFileSync(chatPath, JSON.stringify(chatHistory, null, 2));

      // If assistant requested world state updates or widget triggers in JSON, execute them manually
      if (jsonRes.tools_to_call && Array.isArray(jsonRes.tools_to_call)) {
        for (const toolCall of jsonRes.tools_to_call) {
          if (toolCall.tool === 'update_world_state' && toolCall.args) {
            console.error("Assistant requested update_world_state via JSON. Applying manual patch.");
            await executeStateTool('update_world_state', { patch: toolCall.args });
          } else if (toolCall.tool === 'trigger_immersive_widget' && toolCall.args) {
            console.error("Assistant requested trigger_immersive_widget via JSON. Applying manual patch.");
            await executeWidgetTool('trigger_immersive_widget', toolCall.args);
          }
        }
      }

      // Handle start_game flag
      if (jsonRes.start_game) {
        console.error("Free chat requested game start. Distilling lore and switching mode...");
        
        chatHistory.push({ sender: 'system', text: "Переключение в режим игры. Идёт компиляция мира...", timestamp: new Date().toISOString() });
        fs.writeFileSync(chatPath, JSON.stringify(chatHistory, null, 2));
        broadcastStateUpdate();

        backgroundQueue.enqueue(async () => {
          const distillationPromptPath = path.join(configDir, 'distillation_prompt.txt');
          if (fs.existsSync(distillationPromptPath)) {
            const distillationPrompt = fs.readFileSync(distillationPromptPath, 'utf-8');
            const fullHistoryText = chatHistory.map(m => `${m.sender.toUpperCase()}: ${m.text}`).join('\n');
            try {
              const rawDistill = await runLLM(distillationPrompt, fullHistoryText);
              const distillJson = JSON.parse(cleanJsonResponse(rawDistill));
              
              if (distillJson.universe_data) {
                fs.writeFileSync(universeDataPath, JSON.stringify(distillJson.universe_data, null, 2));
              }
              if (distillJson.world_state) {
                const mergedState = { ...worldState, ...distillJson.world_state };
                fs.writeFileSync(statePath, JSON.stringify(mergedState, null, 2));
              }
            } catch (e) {
              console.error("Distillation failed:", e.message);
            }
          }
          setSessionMode(sessionDir, 'game');
          chatHistory.push({ sender: 'system', text: "Мир готов. Игра началась!", timestamp: new Date().toISOString() });
          fs.writeFileSync(chatPath, JSON.stringify(chatHistory, null, 2));
          broadcastStateUpdate();
        });
      }

      return res.json({ success: true, history: chatHistory });
    } catch (err) {
      console.error("Error in free chat:", err.message);
      return res.status(500).json({ error: `Free chat failed: ${err.message}` });
    }
  }

  // === GAME MODE ===
  // ── Evaluate declarative rules against current world state ──
  const triggeredRules = evaluateRules(worldState);
  if (triggeredRules.length > 0) {
    console.error(`Rules engine: ${triggeredRules.length} rule(s) triggered —`, triggeredRules.map(r => r.id).join(', '));
    // Apply mechanical effects (e.g. deal_damage) immediately so the GM
    // sees the updated HP when composing its narrative.
    for (const rule of triggeredRules) {
      if (rule.effect) {
        const result = applyEffect(rule.effect, worldState);
        if (result.applied) {
          console.error(`  → Effect applied: ${result.detail}`);
        }
      }
    }
    // Persist the mutated world state back to disk
    fs.writeFileSync(statePath, JSON.stringify(worldState, null, 2));
  }

  let universeData = null;
  if (fs.existsSync(universeDataPath)) {
    try {
      universeData = JSON.parse(fs.readFileSync(universeDataPath, 'utf-8'));
    } catch (e) {}
  }

  let toneTemplate = "Пиши в выразительном литературном стиле с упором на детали окружения.";
  if (fs.existsSync(toneTemplatePath)) {
    toneTemplate = fs.readFileSync(toneTemplatePath, 'utf-8');
  }

  // 2. Local relevant lore search based on player's action
  const relevantLore = getRelevantLore(universeData, text);

  // 3. Step 1: Run Validator Subagent to verify player's action realism and physics
  const configDir = path.join(__dirname, '../config');
  const validatorPromptPath = path.join(configDir, 'validator_prompt.txt');
  let validationResult = { feasible: true, reason: "Действие принято.", recommended_outcome: "success", logic_notes: "Валидация по умолчанию." };

  const widgetsPath = getFilePath('widgets.json');
  let activeWidgets = [];
  if (fs.existsSync(widgetsPath)) {
    try {
      activeWidgets = JSON.parse(fs.readFileSync(widgetsPath, 'utf-8'));
    } catch (e) {}
  }
  const widgetContext = activeWidgets.length > 0
    ? `\n\n=== ACTIVE DIGITAL INTERFACES ===\nThe player currently has access to the following digital terminal/instrument interfaces: ${activeWidgets.map(w => w.id).join(', ')}. If the player's proposed action relates to interacting with these systems, it is highly feasible through remote or direct digital control, overriding physical limitations (e.g. they can adjust reactor values remotely if they have the reactor interface open).`
    : '';

  if (fs.existsSync(validatorPromptPath)) {
    const validatorPrompt = fs.readFileSync(validatorPromptPath, 'utf-8');
    const validatorInput = `
WORLD STATE:
${JSON.stringify(worldState, null, 2)}${widgetContext}

RELEVANT LORE:
${relevantLore.join('\n')}

PROPOSED ACTION:
${text}
    `.trim();

    try {
      console.error("Running validator subagent...");
      const rawVal = await runLLM(validatorPrompt, validatorInput);
      validationResult = JSON.parse(cleanJsonResponse(rawVal));
      console.error("Validation result:", validationResult);
    } catch (err) {
      console.error("Validator failed or returned invalid JSON, skipping validation check:", err.message);
    }
  }

  // 4. Step 2: Compile main GM prompt
  const gmPromptPath = path.join(configDir, 'gm_prompt.txt');
  if (!fs.existsSync(gmPromptPath)) {
    return res.status(500).json({ error: "Missing config/gm_prompt.txt" });
  }
  const gmPrompt = fs.readFileSync(gmPromptPath, 'utf-8');

  // Slide window of last 6 messages
  const slideWindow = chatHistory.slice(-6);

  const finalPrompt = `
=== CURRENT HARD STATE ===
${JSON.stringify(worldState, null, 2)}${widgetContext}

=== RELEVANT LORE AND LAWS ===
${relevantLore.length > 0 ? relevantLore.join('\n') : "No specific lore matched."}

=== STYLE GUIDE (TONE) ===
${toneTemplate}

=== TRIGGERED RULES ===
${triggeredRules.length > 0
  ? triggeredRules.map(r => `- [${r.id}] ${r.description} (effect: ${r.effect})`).join('\n')
  : 'No active rules triggered this turn.'}

=== DICE / SKILL CHECK RESULTS ===
${(() => {
  // If Validator recommended a skill check, roll dice and report results
  if (validationResult.recommended_outcome === 'skill_check') {
    const dc = validationResult.dc || 12;
    const modifier = validationResult.modifier || 0;
    const advantage = validationResult.advantage || false;
    const checkResult = resolveSkillCheck({ dc, modifier, advantage });
    // Stash on validationResult so the rest of the pipeline can see it
    validationResult._diceResult = checkResult;
    return [
      `Skill check rolled! d20 = ${checkResult.roll} + ${checkResult.modifier} = ${checkResult.total} vs DC ${checkResult.dc}`,
      `Result: ${checkResult.success ? 'SUCCESS' : 'FAILURE'}${checkResult.critical ? ' (CRITICAL!)' : ''}${checkResult.fumble ? ' (FUMBLE!)' : ''}`,
      `Margin: ${checkResult.margin >= 0 ? '+' : ''}${checkResult.margin}`,
    ].join('\n');
  }
  return 'No dice roll required for this action.';
})()}

=== ACTION VALIDATION REPORT ===
Player action feasibility verdict:
- Feasible: ${validationResult.feasible}
- Reason/Verdict: ${validationResult.reason}
- Recommended Outcome: ${validationResult.recommended_outcome}
- Logic Notes: ${validationResult.logic_notes}
(You must respect this verdict and use it to determine the logical outcome of the player's action!)

=== RECENT HISTORY ===
${slideWindow.map(m => `${m.sender.toUpperCase()}: ${m.text}`).join('\n')}

=== NEW PLAYER ATTEMPTED ACTION ===
PLAYER: ${text}

Execute the turn. Remember to ALWAYS output valid JSON. Use the write_narrative tool to output the narrative story, update_world_state tool to apply state changes, and write_secret_notes to document your thoughts.
  `.trim();

  // 5. Append player message to history
  chatHistory.push({ sender: 'player', text, timestamp: new Date().toISOString() });
  fs.writeFileSync(chatPath, JSON.stringify(chatHistory, null, 2));

  // 6. Run GM conversation
  try {
    console.error("Running GM session...");
    const rawGmRes = await runLLM(gmPrompt, finalPrompt);
    console.error("GM response generated.");

    // Parse response for fallback narrative writing
    let gmJson = null;
    try {
      gmJson = robustJsonParse(rawGmRes);
    } catch (e) {
      console.error("Failed to parse GM response as JSON. Raw output:", rawGmRes);
    }

    // Refresh chat history to see if GM called write_narrative
    let updatedHistory = JSON.parse(fs.readFileSync(chatPath, 'utf-8'));
    let lastMsg = updatedHistory[updatedHistory.length - 1];

    // Fallback: If GM did not call write_narrative tool, write it manually
    if (lastMsg && lastMsg.sender !== 'gm' && gmJson && gmJson.narrative) {
      console.error("GM did not call write_narrative tool. Applying fallback write.");
      updatedHistory.push({
        sender: 'gm',
        text: gmJson.narrative,
        timestamp: new Date().toISOString()
      });
      fs.writeFileSync(chatPath, JSON.stringify(updatedHistory, null, 2));

      // If gm requested world state updates or widgets in JSON, execute them manually
      if (gmJson.tools_to_call && Array.isArray(gmJson.tools_to_call)) {
        for (const toolCall of gmJson.tools_to_call) {
          if (toolCall.tool === 'update_world_state' && toolCall.args) {
            console.error("GM requested update_world_state via JSON. Applying manual patch.");
            await executeStateTool('update_world_state', { patch: toolCall.args });
          } else if (toolCall.tool === 'trigger_immersive_widget' && toolCall.args) {
            console.error("GM requested trigger_immersive_widget via JSON. Applying manual patch.");
            await executeWidgetTool('trigger_immersive_widget', toolCall.args);
          }
        }
      }
    } else {
      updatedHistory = JSON.parse(fs.readFileSync(chatPath, 'utf-8'));
    }

    if (gmJson && gmJson.switch_to_free_chat) {
      console.error("GM requested switch to free chat.");
      setSessionMode(sessionDir, 'free_chat');
      updatedHistory.push({ sender: 'system', text: "Режим переключен на свободный чат.", timestamp: new Date().toISOString() });
      fs.writeFileSync(chatPath, JSON.stringify(updatedHistory, null, 2));
      broadcastStateUpdate();
    }

    // 7. Background Tasks: Asynchronous Style & Entity analysis
    const playerMessages = updatedHistory.filter(m => m.sender === 'player');
    const finalNarrative = gmJson ? gmJson.narrative : "";

    // Run tone analysis every 5 player turns (queued to prevent race condition)
    if (playerMessages.length > 0 && playerMessages.length % 5 === 0) {
      backgroundQueue.enqueue(() => runToneAnalysis(updatedHistory, toneTemplatePath));
    }

    // Run entity auto-extractor to update lore database (queued)
    if (finalNarrative) {
      backgroundQueue.enqueue(() => runEntityUpdate(text, finalNarrative, universeDataPath));
    }

    res.json({ success: true, history: updatedHistory });

  } catch (err) {
    console.error("Error running GM turn:", err.message);
    res.status(500).json({ error: `GM generation failed: ${err.message}` });
  }
});

// DELETE Chat Message
app.post('/api/chat/delete', (req, res) => {
  const { timestamp } = req.body;
  if (!timestamp) return res.status(400).json({ error: "Missing timestamp" });
  
  const sessionDir = getSessionDir();
  const currentMode = getSessionMode(sessionDir);
  const chatPath = currentMode === 'free_chat' ? getFilePath('dev_chat_log.json') : getFilePath('chat_log.json');
  if (fs.existsSync(chatPath)) {
    try {
      let chatHistory = JSON.parse(fs.readFileSync(chatPath, 'utf-8'));
      chatHistory = chatHistory.filter(m => m.timestamp !== timestamp);
      fs.writeFileSync(chatPath, JSON.stringify(chatHistory, null, 2), 'utf-8');
      broadcastStateUpdate();
      return res.json({ success: true, history: chatHistory });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }
  res.status(404).json({ error: "Chat history not found" });
});

// EDIT Chat Message
app.post('/api/chat/edit', (req, res) => {
  const { timestamp, text } = req.body;
  if (!timestamp || text === undefined) return res.status(400).json({ error: "Missing parameters" });
  
  const sessionDir = getSessionDir();
  const currentMode = getSessionMode(sessionDir);
  const chatPath = currentMode === 'free_chat' ? getFilePath('dev_chat_log.json') : getFilePath('chat_log.json');
  if (fs.existsSync(chatPath)) {
    try {
      let chatHistory = JSON.parse(fs.readFileSync(chatPath, 'utf-8'));
      chatHistory = chatHistory.map(m => m.timestamp === timestamp ? { ...m, text } : m);
      fs.writeFileSync(chatPath, JSON.stringify(chatHistory, null, 2), 'utf-8');
      broadcastStateUpdate();
      return res.json({ success: true, history: chatHistory });
    } catch (e) {
      return res.status(500).json({ error: e.message });
    }
  }
  res.status(404).json({ error: "Chat history not found" });
});

// GET Sessions list (returns list of folders representing universes)
app.get('/api/sessions', (req, res) => {
  try {
    const folders = fs.readdirSync(SESSIONS_DIR).filter(file => {
      return fs.statSync(path.join(SESSIONS_DIR, file)).isDirectory();
    });
    res.json({ list: folders, active: activeSession });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST New Session (creates and populates a new session directory, then marks it active)
app.post('/api/sessions/new', (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: "Missing session name" });
  
  const targetDir = path.join(SESSIONS_DIR, name);
  try {
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    
    // Populate defaults
    initializeSessionFiles(targetDir);
    
    // Make active
    activeSession = name;
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ activeSession }, null, 2));
    
    setupWatcher(targetDir);
    broadcastStateUpdate();
    
    res.json({ success: true, active: activeSession });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST Load Session (simply sets active pointer to name)
app.post('/api/sessions/load', (req, res) => {
  const { name } = req.body;
  if (!name) return res.status(400).json({ error: "Missing session name" });
  
  const targetDir = path.join(SESSIONS_DIR, name);
  if (!fs.existsSync(targetDir)) {
    return res.status(404).json({ error: "Session not found" });
  }
  
  try {
    activeSession = name;
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ activeSession }, null, 2));
    
    // Ensure files are present
    initializeSessionFiles(targetDir);
    
    setupWatcher(targetDir);
    broadcastStateUpdate();
    
    res.json({ success: true, active: activeSession });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST Upload Lore for active session
app.post('/api/sessions/lore', (req, res) => {
  const { text } = req.body;
  if (!text) return res.status(400).json({ error: "Missing lore text" });
  
  try {
    const lorePath = getFilePath('lore.txt');
    fs.writeFileSync(lorePath, text, 'utf-8');
    
    // Trigger background process_universe.js script
    const sessionDir = getSessionDir();
    const scriptPath = path.join(__dirname, 'process_universe.js');
    console.error(`Starting background universe processing for: ${lorePath}`);
    
    exec(`node "${scriptPath}" "${lorePath}" "${sessionDir}"`, (error, stdout, stderr) => {
      if (error) {
        console.error("Error processing universe lore:", error.message);
      } else {
        console.error("Universe lore processed successfully:", stdout);
      }
    });

    res.json({ success: true, message: "Lore uploaded successfully. Processing started in the background." });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const PORT = 3000;

import('http').then(({ createServer }) => {
  const server = createServer(app);
  
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Attempting to free port...`);
      const cmd = process.platform === 'win32'
        ? `powershell -Command "$conn = Get-NetTCPConnection -LocalPort ${PORT} -ErrorAction SilentlyContinue; if ($conn -and $conn.OwningProcess -gt 4) { Stop-Process -Id $conn.OwningProcess -Force }"`
        : `fuser -k ${PORT}/tcp`;
      
      exec(cmd, (error) => {
        if (error) {
          console.error(`Failed to free port ${PORT}:`, error.message);
          console.error("MCP Server will continue running, but Express sync server will be disabled.");
        } else {
          console.error(`Successfully freed port ${PORT}. Retrying listen in 1s...`);
          setTimeout(() => {
            server.listen(PORT, () => {
              console.error(`Express Sync Server running on port ${PORT} after retry`);
            });
          }, 1000);
        }
      });
    } else {
      console.error("Express server error:", err);
    }
  });

  server.listen(PORT, () => {
    console.error(`Express Sync Server running on port ${PORT}`);
  });
}).catch(err => console.error("Failed to start server", err));
