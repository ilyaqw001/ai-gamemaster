import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const CONFIG_PATH = path.join(__dirname, '../../active_session.json');
const SESSIONS_DIR = path.join(__dirname, '../../sessions');

export const secretNotesTools = [
  {
    name: "write_secret_notes",
    description: "Write hidden thoughts, trap parameters, and NPC secrets.",
    inputSchema: {
      type: "object",
      properties: {
        notes: {
          type: "string",
          description: "The secret content."
        },
        key_triggers: {
          type: "array",
          items: { type: "string" },
          description: "Keywords to trigger these notes later."
        }
      },
      required: ["notes"]
    }
  },
  {
    name: "query_lore",
    description: "Search the knowledge base (RAG) of the active universe for game rules or lore.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "The search query to match against lore chunks."
        }
      },
      required: ["query"]
    }
  },
  {
    name: "write_narrative",
    description: "Write story description, dialogues or action outcomes to the player's adventure log.",
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description: "The story text to present to the player."
        }
      },
      required: ["text"]
    }
  }
];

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

function searchLore(loreText, query, topK = 3) {
  if (!loreText) return [];
  // Split into chunks by paragraphs or double newlines
  const chunks = loreText.split(/\n\s*\n/).map(c => c.trim()).filter(Boolean);
  
  const queryTerms = query.toLowerCase().split(/\s+/).filter(t => t.length > 2);
  if (queryTerms.length === 0) {
    return chunks.slice(0, topK);
  }
  
  const scored = chunks.map(chunk => {
    const chunkLower = chunk.toLowerCase();
    let score = 0;
    queryTerms.forEach(term => {
      if (chunkLower.includes(term)) {
        score += 1;
        // Exact query bonus
        if (chunkLower.indexOf(query.toLowerCase()) !== -1) score += 5;
      }
    });
    return { chunk, score };
  });
  
  return scored
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .map(item => item.chunk)
    .slice(0, topK);
}

export async function executeSecretTool(name, args) {
  const activeSession = getActiveSession();
  const secretsPath = path.join(SESSIONS_DIR, activeSession, 'gm_secrets.json');

  if (name === "write_secret_notes") {
    let secrets = [];
    if (fs.existsSync(secretsPath)) {
      secrets = JSON.parse(fs.readFileSync(secretsPath, 'utf-8'));
    }
    secrets.push({
      timestamp: new Date().toISOString(),
      ...args
    });
    fs.writeFileSync(secretsPath, JSON.stringify(secrets, null, 2));
    return { success: true, message: "Secret recorded." };
  } 
  
  else if (name === "query_lore") {
    const lorePath = path.join(SESSIONS_DIR, activeSession, 'lore.txt');
    if (!fs.existsSync(lorePath)) {
      return { 
        success: false, 
        message: "Knowledge base (lore.txt) is not uploaded yet for this universe. Place lore.txt in the session folder." 
      };
    }
    const loreText = fs.readFileSync(lorePath, 'utf-8');
    const results = searchLore(loreText, args.query);
    return { 
      success: true, 
      query: args.query,
      results: results.length > 0 ? results : ["No matching lore found."] 
    };
  } 
  
  else if (name === "write_narrative") {
    const chatLogPath = path.join(SESSIONS_DIR, activeSession, 'chat_log.json');
    let chatHistory = [];
    if (fs.existsSync(chatLogPath)) {
      chatHistory = JSON.parse(fs.readFileSync(chatLogPath, 'utf-8'));
    }
    chatHistory.push({
      sender: "gm",
      text: args.text,
      timestamp: new Date().toISOString()
    });
    fs.writeFileSync(chatLogPath, JSON.stringify(chatHistory, null, 2));
    return { success: true, message: "Narrative updated on UI." };
  }
  
  throw new Error("Invalid tool");
}
