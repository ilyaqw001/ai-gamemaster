import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { execFile } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function runLLMDebugCmd(systemPrompt, userContent, model = 'flash') {
  return new Promise((resolve, reject) => {
    const fullPrompt = `${systemPrompt}\n\n=== TEXT TO ANALYZE ===\n${userContent}`;
    const apiPath = 'C:\\Users\\LIPHEN\\.gemini\\antigravity\\bin\\agentapi.bat';
    const languageServerExe = 'C:\\Users\\LIPHEN\\AppData\\Local\\Programs\\antigravity\\resources\\bin\\language_server.exe';

    const runCmd = (exe, args, opts) => {
      execFile(exe, args, opts, (error, stdout, stderr) => {
        if (error) {
          console.error("Exec error:", error);
          return reject(error);
        }
        console.log("Stdout:", stdout);

        try {
          const output = JSON.parse(stdout);
          const conversationId = output.response.newConversation.conversationId;
          console.log("conversationId:", conversationId);
          const logPath = path.join('C:\\Users\\LIPHEN\\.gemini\\antigravity\\brain', conversationId, '.system_generated/logs/transcript.jsonl');
          console.log("logPath:", logPath);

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
      });
    };

    if (fs.existsSync(languageServerExe)) {
      console.log("Executing language_server directly with prompt size:", fullPrompt.length);
      runCmd(languageServerExe, ['agentapi', 'new-conversation', `--model=${model}`, fullPrompt], { shell: false });
    } else {
      console.log("Executing via agentapi.bat with prompt size:", fullPrompt.length);
      runCmd(apiPath, ['new-conversation', `--model=${model}`, fullPrompt], { shell: true });
    }
  });
}

async function test() {
  const configDir = path.join(__dirname, '../config');
  const entityPrompt = fs.readFileSync(path.join(configDir, 'entity_extractor_prompt.txt'), 'utf-8');
  
  const testChunk = `Элейна — молодая девушка, живущая в жилом блоке Г-14 Оазиса. Она обладает необычной эмпатией к металлу.
Оазис — это технологическое поселение, разделенное на сектора. Сектор В-9 пострадал от аварии.`;

  try {
    const res = await runLLMDebugCmd(entityPrompt, testChunk);
    console.log("Success! Resolved content:\n", res);
  } catch (err) {
    console.error("Test failed:", err);
  }
}

test();
