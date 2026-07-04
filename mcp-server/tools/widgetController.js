import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runLLM } from '../process_universe.js';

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

export const widgetControllerTools = [
  {
    name: "trigger_immersive_widget",
    description: "Launch an interactive plugin on the frontend or generate a new one via code.",
    inputSchema: {
      type: "object",
      properties: {
        widget_id: {
          type: "string",
          description: "Unique latin ID for the widget (e.g., 'communicator')"
        },
        action: {
          type: "string",
          description: "Action to perform: 'create' or 'remove'",
          enum: ["create", "remove"],
          default: "create"
        },
        widget_type: {
          type: "string",
          description: "Type of widget: dynamic_qte, interactive_map, puzzle_box, custom_code"
        },
        description: {
          type: "string",
          description: "Description of the widget to be built by the subagent (for custom_code)"
        },
        code: {
          type: "string",
          description: "Optional React/JSX code for custom_code widget_type. If empty, the subagent will generate it based on description."
        },
        config: {
          type: "object",
          description: "Configuration parameters for the widget"
        }
      },
      required: ["widget_id", "widget_type"]
    }
  }
];

export async function executeWidgetTool(name, args) {
  if (name !== "trigger_immersive_widget") throw new Error("Invalid tool");
  
  const activeSession = getActiveSession();
  const sessionDir = path.join(SESSIONS_DIR, activeSession);
  const widgetStatePath = path.join(sessionDir, 'widget_state.json');
  const widgetsListPath = path.join(sessionDir, 'widgets.json');
  const widgetsDir = path.join(sessionDir, 'widgets');

  if (!fs.existsSync(widgetsDir)) {
    fs.mkdirSync(widgetsDir, { recursive: true });
  }

  const action = args.action || 'create';
  const widgetId = args.widget_id;

  if (action === 'remove') {
    if (fs.existsSync(widgetsListPath)) {
      try {
        let widgetsList = JSON.parse(fs.readFileSync(widgetsListPath, 'utf-8'));
        widgetsList = widgetsList.filter(w => w.id !== widgetId);
        fs.writeFileSync(widgetsListPath, JSON.stringify(widgetsList, null, 2));
      } catch (e) {
        console.error("Error updating widgets.json on remove:", e);
      }
    }
    const jsxPath = path.join(widgetsDir, `${widgetId}.jsx`);
    if (fs.existsSync(jsxPath)) {
      fs.unlinkSync(jsxPath);
    }
    fs.writeFileSync(widgetStatePath, JSON.stringify({ action: 'remove', widget_id: widgetId }, null, 2));
    return { success: true, message: `Widget ${widgetId} removed.` };
  }

  if (args.widget_type === 'custom_code' && args.description && !args.code) {
    console.error(`Starting widget generation subagent for description: ${args.description}`);
    const configDir = path.join(__dirname, '../../config');
    const coderPromptPath = path.join(configDir, 'widget_coder_prompt.txt');
    if (fs.existsSync(coderPromptPath)) {
      const coderPrompt = fs.readFileSync(coderPromptPath, 'utf-8');
      
      generateWidgetAsync(args, coderPrompt, widgetStatePath, widgetsDir, widgetsListPath).catch(err => {
        console.error("Widget generation failed:", err);
      });
      
      return { success: true, message: `Widget generation started in background for: ${args.description}` };
    }
  }
  
  if (args.widget_type === 'custom_code' && args.code) {
    fs.writeFileSync(path.join(widgetsDir, `${widgetId}.jsx`), args.code);
  }
  
  let widgetsList = [];
  if (fs.existsSync(widgetsListPath)) {
    try {
      widgetsList = JSON.parse(fs.readFileSync(widgetsListPath, 'utf-8'));
    } catch (e) {}
  }
  const existingIndex = widgetsList.findIndex(w => w.id === widgetId);
  const newEntry = { id: widgetId, title: args.description ? args.description.split('.')[0].split(',')[0].substring(0, 20) : 'Widget', type: args.widget_type, config: args.config || {} };
  if (existingIndex >= 0) {
    widgetsList[existingIndex] = { ...widgetsList[existingIndex], ...newEntry };
  } else {
    widgetsList.push(newEntry);
  }
  fs.writeFileSync(widgetsListPath, JSON.stringify(widgetsList, null, 2));

  fs.writeFileSync(widgetStatePath, JSON.stringify({ action: 'create', widget_id: widgetId, widget_type: args.widget_type, description: args.description, config: args.config }, null, 2));
  
  return { success: true, message: `Widget ${widgetId} triggered.` };
}

async function generateWidgetAsync(args, prompt, statePath, widgetsDir, widgetsListPath) {
  const widgetId = args.widget_id;
  
  const existingJsxPath = path.join(widgetsDir, `${widgetId}.jsx`);
  let existingCodeContext = "";
  if (fs.existsSync(existingJsxPath)) {
    const existingCode = fs.readFileSync(existingJsxPath, 'utf-8');
    existingCodeContext = `\n\n=== EXISTING WIDGET CODE (${widgetId}.jsx) ===\n${existingCode}\nYou are updating this existing widget. Modify it to fulfill the new requirements while preserving its overall structure if appropriate.\n`;
  }

  let otherWidgetsContext = "";
  const files = fs.readdirSync(widgetsDir);
  for (const file of files) {
    if (file.endsWith('.jsx') && file !== `${widgetId}.jsx`) {
      const code = fs.readFileSync(path.join(widgetsDir, file), 'utf-8');
      otherWidgetsContext += `\n--- ${file} ---\n${code}`;
    }
  }
  if (otherWidgetsContext) {
    otherWidgetsContext = `\n\n=== OTHER WIDGETS IN SESSION ===\nPlease analyze the styling, colors, and overall design of the following existing widgets in this session and ensure your new/updated widget matches their style:\n${otherWidgetsContext}\n`;
  }

  const generatedCode = await runLLM(prompt + existingCodeContext + otherWidgetsContext, `USER DESCRIPTION: ${args.description}`);
  let cleanCode = generatedCode.trim();
  if (cleanCode.startsWith('```')) {
    cleanCode = cleanCode.replace(/^```[a-zA-Z]*\n?/, '').replace(/\n?```\s*$/, '');
  }
  
  fs.writeFileSync(path.join(widgetsDir, `${widgetId}.jsx`), cleanCode);

  let widgetsList = [];
  if (fs.existsSync(widgetsListPath)) {
    try {
      widgetsList = JSON.parse(fs.readFileSync(widgetsListPath, 'utf-8'));
    } catch (e) {}
  }
  const existingIndex = widgetsList.findIndex(w => w.id === widgetId);
  const newEntry = { id: widgetId, title: args.description ? args.description.split('.')[0].split(',')[0].substring(0, 20) : 'Widget', type: args.widget_type, config: args.config || {} };
  if (existingIndex >= 0) {
    widgetsList[existingIndex] = { ...widgetsList[existingIndex], ...newEntry };
  } else {
    widgetsList.push(newEntry);
  }
  fs.writeFileSync(widgetsListPath, JSON.stringify(widgetsList, null, 2));
  
  const finalArgs = {
    action: 'create',
    widget_id: widgetId,
    widget_type: args.widget_type,
    description: args.description,
    config: args.config
  };
  fs.writeFileSync(statePath, JSON.stringify(finalArgs, null, 2));
  console.error("Widget generation complete and saved to state.");
}
