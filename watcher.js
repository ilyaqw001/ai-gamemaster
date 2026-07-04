const fs = require('fs');
const path = require('path');

const logPath = path.join(__dirname, 'chat_log.json');
let lastData = "";

console.log("Watcher started. Waiting for player actions...");

fs.watch(logPath, (eventType) => {
  if (eventType === 'change') {
    try {
      const content = fs.readFileSync(logPath, 'utf-8');
      if (content !== lastData) {
        lastData = content;
        const history = JSON.parse(content);
        const lastMsg = history[history.length - 1];
        
        // Only trigger if the last message is from the player
        if (lastMsg && lastMsg.sender === 'player') {
          console.log(`PLAYER_ACTION_TRIGGER: ${lastMsg.text}`);
        }
      }
    } catch (e) {
      // Ignore read errors during rapid writes
    }
  }
});
